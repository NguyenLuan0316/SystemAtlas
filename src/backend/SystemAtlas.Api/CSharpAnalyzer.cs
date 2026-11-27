using System.Text.RegularExpressions;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace SystemAtlas;

internal static partial class CSharpAnalyzer
{
    private static readonly Lazy<MetadataReference[]> References = new(() =>
        ((string?)AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES") ?? "").Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries)
        .Where(path => Path.GetFileName(path).StartsWith("System.", StringComparison.Ordinal) || Path.GetFileName(path).StartsWith("Microsoft.AspNetCore", StringComparison.Ordinal) || Path.GetFileName(path).StartsWith("Microsoft.Extensions", StringComparison.Ordinal) || Path.GetFileName(path) is "mscorlib.dll" or "netstandard.dll")
        .Distinct(StringComparer.OrdinalIgnoreCase).Select(path => MetadataReference.CreateFromFile(path)).ToArray());

    private static readonly SymbolDisplayFormat IdentityFormat = new(
        globalNamespaceStyle: SymbolDisplayGlobalNamespaceStyle.Omitted,
        typeQualificationStyle: SymbolDisplayTypeQualificationStyle.NameAndContainingTypesAndNamespaces,
        memberOptions: SymbolDisplayMemberOptions.IncludeContainingType | SymbolDisplayMemberOptions.IncludeParameters | SymbolDisplayMemberOptions.IncludeExplicitInterface,
        parameterOptions: SymbolDisplayParameterOptions.IncludeType | SymbolDisplayParameterOptions.IncludeParamsRefOut,
        genericsOptions: SymbolDisplayGenericsOptions.IncludeTypeParameters);

    public static AnalyzerOutput Analyze(IReadOnlyDictionary<string, string> files, CancellationToken token)
    {
        var output = new AnalyzerOutput([], [], [], [], []);
        var trees = files.Where(pair => pair.Key.EndsWith(".cs", StringComparison.OrdinalIgnoreCase))
            .Select(pair => CSharpSyntaxTree.ParseText(pair.Value, path: pair.Key, cancellationToken: token)).ToList();
        if (trees.Count == 0) return output;

        trees.Add(CSharpSyntaxTree.ParseText("global using System; global using System.Collections.Generic; global using System.Linq; global using System.Threading; global using System.Threading.Tasks; global using Microsoft.AspNetCore.Builder; global using Microsoft.AspNetCore.Http; global using Microsoft.Extensions.DependencyInjection;", path: "__ImplicitUsings", cancellationToken: token));
        var compilation = CSharpCompilation.Create("SourceAnalysis", trees, References.Value, new CSharpCompilationOptions(OutputKind.ConsoleApplication));
        var index = new Dictionary<ISymbol, AtlasNode>(SymbolEqualityComparer.Default);
        var entries = new List<(SyntaxNode Declaration, ISymbol Symbol, SemanticModel Model)>();
        const string language = "cs:root";
        output.Nodes.Add(new(language, "C# / .NET", "Module", "code:root"));
        foreach (var project in files.Keys.Where(file => Path.GetExtension(file) is ".csproj" or ".sln" or ".slnx").Order())
        {
            output.Nodes.Add(new($"cs:project:{project}", Path.GetFileNameWithoutExtension(project), Path.GetExtension(project) == ".csproj" ? "Project" : "Solution", language, Detail: project));
        }

        foreach (var tree in trees.Where(tree => tree.FilePath != "__ImplicitUsings"))
        {
            token.ThrowIfCancellationRequested();
            var model = compilation.GetSemanticModel(tree);
            foreach (var declaration in tree.GetRoot(token).DescendantNodes())
            {
                if (declaration is not (BaseTypeDeclarationSyntax or BaseMethodDeclarationSyntax or PropertyDeclarationSyntax or EventDeclarationSyntax or VariableDeclaratorSyntax or EnumMemberDeclarationSyntax)) continue;
                var symbol = model.GetDeclaredSymbol(declaration, token);
                if (symbol is null || symbol.Kind is not (SymbolKind.NamedType or SymbolKind.Method or SymbolKind.Property or SymbolKind.Field or SymbolKind.Event)) continue;
                if (symbol is IMethodSymbol { MethodKind: MethodKind.AnonymousFunction or MethodKind.LocalFunction }) continue;
                var parent = symbol.ContainingType is { } type ? Id(type) : Scope(tree.FilePath, symbol, output);
                var detail = symbol.ToDisplayString(SymbolDisplayFormat.CSharpErrorMessageFormat);
                var fingerprint = declaration is BaseTypeDeclarationSyntax typeDeclaration
                    ? SourceFiles.Hash(string.Concat(typeDeclaration.ChildTokens().Select(piece => piece.Text)) + typeDeclaration.BaseList)
                    : SourceFiles.Hash(declaration.ToString());
                var node = new AtlasNode(Id(symbol), Label(symbol), Kind(symbol), parent, Location(declaration), detail, fingerprint);
                if (index.TryAdd(symbol, node)) output.Nodes.Add(node);
                entries.Add((declaration, symbol, model));
            }
        }

        var unresolved = 0;
        foreach (var (declaration, symbol, model) in entries)
        {
            token.ThrowIfCancellationRequested();
            var source = Id(symbol);
            if (symbol is INamedTypeSymbol type)
            {
                Add(type.BaseType, "Inherits", declaration);
                foreach (var contract in type.Interfaces)
                {
                    Add(contract, "Implements", declaration);
                    foreach (var member in contract.GetMembers())
                    {
                        var implementation = type.FindImplementationForInterfaceMember(member);
                        if (implementation is not null && index.TryGetValue(implementation, out var implementationNode) && index.TryGetValue(member, out var contractNode))
                        {
                            output.Edges.Add(new(implementationNode.Id, contractNode.Id, "Implements", Location(declaration)));
                        }
                    }
                }
                continue;
            }

            Discover(symbol, declaration, output);
            foreach (var usage in declaration.DescendantNodes())
            {
                if (usage is InvocationExpressionSyntax invocation)
                {
                    var target = model.GetSymbolInfo(invocation, token).Symbol;
                    if (target is IMethodSymbol method)
                    {
                        Add(method.ReducedFrom ?? method, "Calls", invocation);
                        DiscoverRegistration(method, source, invocation, output, Add);
                    }
                    else if (target is null)
                    {
                        unresolved++;
                        var site = Location(invocation);
                        var id = $"cs:unresolved:{source}:{site.Line}:{invocation.SpanStart}";
                        output.Nodes.Add(new(id, invocation.Expression.ToString(), "Unresolved", Evidence: site, Detail: "Roslyn could not resolve this call in the static compilation."));
                        output.Edges.Add(new(source, id, "Unresolved", site));
                    }
                }
                if (usage is ObjectCreationExpressionSyntax creation) Add(model.GetSymbolInfo(creation, token).Symbol, "Calls", creation);
                if (usage is SimpleNameSyntax name) Add(model.GetSymbolInfo(name, token).Symbol, "References", name);
            }

            void Add(ISymbol? target, string kind, SyntaxNode site)
            {
                if (target is null || !index.TryGetValue(target.OriginalDefinition, out var destination) || destination.Id == source) return;
                output.Edges.Add(new(source, destination.Id, kind, Location(site)));
            }
        }
        foreach (var tree in trees.Where(tree => tree.FilePath != "__ImplicitUsings"))
        {
            var model = compilation.GetSemanticModel(tree);
            var invocations = tree.GetRoot(token).DescendantNodes().OfType<InvocationExpressionSyntax>()
                .Where(call => call.FirstAncestorOrSelf<GlobalStatementSyntax>() is not null).ToArray();
            if (invocations.Length == 0) continue;
            var entry = $"cs:entry:{tree.FilePath}";
            output.Nodes.Add(new(entry, Path.GetFileName(tree.FilePath), "File", language, Location(invocations[0]), "Top-level entry point"));
            foreach (var invocation in invocations)
            {
                if (model.GetSymbolInfo(invocation, token).Symbol is not IMethodSymbol method) continue;
                Add(method, "Calls", invocation);
                DiscoverRegistration(method, entry, invocation, output, Add);
            }

            void Add(ISymbol? target, string kind, SyntaxNode site)
            {
                if (target is not null && index.TryGetValue(target.OriginalDefinition, out var node))
                {
                    output.Edges.Add(new(entry, node.Id, kind, Location(site)));
                }
            }
        }
        if (unresolved > 0) output.Issues.Add($"{unresolved} C# invocation(s) unresolved in the static compilation.");
        return output;
    }

    private static void DiscoverRegistration(IMethodSymbol method, string source, InvocationExpressionSyntax site, AnalyzerOutput output, Action<ISymbol?, string, SyntaxNode> add)
    {
        if (method.Name is ("AddScoped" or "AddTransient" or "AddSingleton" or "AddHostedService") &&
            method.ContainingNamespace.ToDisplayString() == "Microsoft.Extensions.DependencyInjection")
        {
            foreach (var type in method.TypeArguments) add(type, "Injects", site);
        }
        if (method.Name is not ("MapGet" or "MapPost" or "MapPut" or "MapPatch" or "MapDelete")) return;
        if (!method.ContainingNamespace.ToDisplayString().StartsWith("Microsoft.AspNetCore", StringComparison.Ordinal)) return;
        var route = site.ArgumentList.Arguments.FirstOrDefault()?.Expression as LiteralExpressionSyntax;
        if (route is null || !route.IsKind(SyntaxKind.StringLiteralExpression)) return;
        var verb = method.Name[3..].ToUpperInvariant();
        var path = route.Token.ValueText;
        var evidence = Location(site);
        var id = $"cs:route:{verb}:{path}:{source}";
        if (output.Nodes.Any(node => node.Id == id)) return;
        output.Nodes.Add(new(id, $"{verb} {path}", "Endpoint", source, evidence, $"Minimal API {verb} {path}", SourceFiles.Hash(site.ToString())));
        var parts = path.Split('/', StringSplitOptions.RemoveEmptyEntries);
        var group = parts.FirstOrDefault(part => !part.Equals("api", StringComparison.OrdinalIgnoreCase)) ?? "Endpoints";
        var action = parts.LastOrDefault(part => part != group && !part.StartsWith('{')) ?? $"{MethodLabel(verb, path)} {Words(group)}";
        output.Features.Add(new(id, Words(group), Words(action), "Feature"));
        output.Http.Add(new(id, verb, path, true, evidence));
    }

    private static void Discover(ISymbol symbol, SyntaxNode declaration, AnalyzerOutput output)
    {
        if (symbol is not IMethodSymbol { MethodKind: MethodKind.Ordinary } method) return;
        var attributes = method.GetAttributes();
        var http = attributes.FirstOrDefault(attribute => attribute.AttributeClass?.Name is "HttpGetAttribute" or "HttpPostAttribute" or "HttpPutAttribute" or "HttpPatchAttribute" or "HttpDeleteAttribute");
        var owner = method.ContainingType.Name;
        var isController = owner.EndsWith("Controller", StringComparison.Ordinal);
        if (http is not null && isController)
        {
            var area = owner[..^"Controller".Length];
            var verb = http.AttributeClass!.Name[4..^"Attribute".Length].ToUpperInvariant();
            var prefix = AttributeRoute(method.ContainingType.GetAttributes().FirstOrDefault(attribute => attribute.AttributeClass?.Name == "RouteAttribute"));
            var segment = AttributeRoute(http);
            var route = (segment.StartsWith('/') || segment.StartsWith("~/") ? segment.TrimStart('~') : string.Join("/", new[] { prefix, segment }.Where(value => value.Length > 0)))
                .Replace("[controller]", area, StringComparison.OrdinalIgnoreCase).Replace("[action]", method.Name, StringComparison.OrdinalIgnoreCase);
            var path = "/" + route.Trim('/');
            var site = Location(declaration);
            var endpoint = $"cs:endpoint:{verb}:{path}:{Id(method)}";
            var authorize = method.GetAttributes().Concat(method.ContainingType.GetAttributes())
                .Any(attribute => attribute.AttributeClass?.ToDisplayString() == "Microsoft.AspNetCore.Authorization.AuthorizeAttribute");
            var detail = authorize ? $"{verb} {path} · [Authorize] declared" : $"{verb} {path}";
            output.Nodes.Add(new(endpoint, $"{verb} {path}", "Endpoint", Id(method.ContainingType), site, detail, SourceFiles.Hash(detail)));
            output.Edges.Add(new(endpoint, Id(method), "Routes to", site));
            output.Http.Add(new(Id(method), verb, path, true, site));
            var groupName = DisplayValue(method.ContainingType, "Name") as string ?? Words(area);
            var label = DisplayValue(method, "Name") as string ?? Words(method.Name);
            output.Features.Add(new(Id(method), groupName, label, "Feature", Description: DisplayValue(method, "Description") as string,
                Order: DisplayValue(method, "Order") as int? ?? 100, GroupOrder: DisplayValue(method.ContainingType, "Order") as int? ?? 100));
        }
        else if (method.IsOverride && method.Name == "ExecuteAsync" && method.ContainingType.BaseType?.Name == "BackgroundService")
        {
            output.Features.Add(new(Id(method), "Background services", Words(owner), "Feature"));
        }
    }

    private static object? DisplayValue(ISymbol symbol, string property) => symbol.GetAttributes()
        .FirstOrDefault(attribute => attribute.AttributeClass?.ToDisplayString() == "System.ComponentModel.DataAnnotations.DisplayAttribute")
        ?.NamedArguments.FirstOrDefault(argument => argument.Key == property).Value.Value;

    private static string AttributeRoute(AttributeData? attr) => attr?.ConstructorArguments.FirstOrDefault().Value as string ?? "";
    private static string Scope(string file, ISymbol symbol, AnalyzerOutput output)
    {
        var project = output.Nodes.Where(node => node.Kind == "Project").Select(node => (Node: node, Folder: Path.GetDirectoryName(node.Detail!)?.Replace('\\', '/') ?? ""))
            .Where(item => item.Folder.Length == 0 || file.StartsWith(item.Folder + "/", StringComparison.OrdinalIgnoreCase))
            .OrderByDescending(item => item.Folder.Length).FirstOrDefault().Node?.Id ?? "cs:root";
        var name = symbol.ContainingNamespace?.ToDisplayString();
        if (string.IsNullOrEmpty(name) || symbol.ContainingNamespace!.IsGlobalNamespace) return project;
        var id = $"{project}:ns:{name}";
        if (!output.Nodes.Any(node => node.Id == id)) output.Nodes.Add(new(id, name, "Namespace", project));
        return id;
    }

    private static Evidence Location(SyntaxNode syntax)
    {
        var lines = syntax.SyntaxTree.GetLineSpan(syntax.Span);
        return new(lines.Path, lines.StartLinePosition.Line + 1, lines.EndLinePosition.Line + 1);
    }

    private static string Id(ISymbol symbol) => "cs:" + symbol.OriginalDefinition.ToDisplayString(IdentityFormat);
    private static string Label(ISymbol symbol) => symbol switch
    {
        IMethodSymbol { MethodKind: MethodKind.Constructor } method => $"{method.ContainingType.Name}()",
        IMethodSymbol method => $"{method.Name}({string.Join(", ", method.Parameters.Select(parameter => parameter.Type.ToDisplayString(SymbolDisplayFormat.MinimallyQualifiedFormat)))})",
        _ => symbol.Name
    };

    private static string Kind(ISymbol symbol) => symbol switch
    {
        INamedTypeSymbol type => type.TypeKind.ToString(),
        IMethodSymbol { MethodKind: MethodKind.Constructor } => "Constructor",
        _ => symbol.Kind.ToString()
    };

    internal static string Words(string raw)
    {
        var value = WordBoundary().Replace(raw.Replace('-', ' ').Replace('_', ' '), " ").Trim();
        if (value.EndsWith(" Async", StringComparison.Ordinal)) value = value[..^6];
        return value.Length == 0 ? raw : char.ToUpperInvariant(value[0]) + value[1..];
    }

    private static string MethodLabel(string verb, string route) => verb switch
    {
        "GET" => route.Contains('{') ? "View" : "List",
        "POST" => "Add",
        "DELETE" => "Remove",
        _ => "Update"
    };

    [GeneratedRegex("(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])")]
    private static partial Regex WordBoundary();
}

