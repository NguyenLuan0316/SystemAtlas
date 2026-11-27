using System.Diagnostics;
using System.IO.Enumeration;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace SystemAtlas;

internal sealed partial class Scanner(IConfiguration configuration, IWebHostEnvironment environment)
{
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private readonly string _frontendAnalyzer = configuration["ATLAS_ANALYZER"] ?? Path.GetFullPath(Path.Combine(environment.ContentRootPath, "../../frontend/analyze.mjs"));
    private readonly string _nodeExecutable = configuration["ATLAS_NODE"] ?? "node";

    public async Task<Snapshot> ScanAsync(string name, string root, Action<string, int> progress, CancellationToken token)
    {
        root = SourceFiles.ValidateRoot(root);
        var contents = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var hashes = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var include = Patterns("ATLAS_INCLUDE");
        var exclude = Patterns("ATLAS_EXCLUDE");
        var files = SourceFiles.Enumerate(root, token).Where(file =>
            (include.Length == 0 || Matches(include, file)) && !Matches(exclude, file)).Order(StringComparer.Ordinal).ToArray();
        var ignored = await GitIgnoreAsync(root, files, token);
        foreach (var file in files.Where(file => !ignored.Contains(file)))
        {
            var text = await File.ReadAllTextAsync(Path.Combine(root, file), token);
            if (text.Contains('\0')) continue;
            contents.Add(file, text);
            hashes.Add(file, SourceFiles.Hash(text));
        }
        progress("Resolving C# symbols", 30);
        var analysis = CSharpAnalyzer.Analyze(contents, token);
        if (contents.Keys.Any(path => Path.GetExtension(path) is ".ts" or ".tsx" or ".js" or ".jsx"))
        {
            progress("Analyzing frontend", 55);
            var frontend = await RunFrontendAsync(contents, token);
            analysis.Nodes.AddRange(frontend.Nodes);
            analysis.Edges.AddRange(frontend.Edges);
            analysis.Features.AddRange(frontend.Features);
            analysis.Http.AddRange(frontend.Http);
            analysis.Issues.AddRange(frontend.Issues);
            analysis = analysis with { Navigation = frontend.Navigation };
        }

        progress("Building graph", 80);
        LinkHttp(analysis);
        analysis.Nodes.Insert(0, new("code:root", name, "System"));
        foreach (var node in analysis.Nodes.Where(node => node.Parent is not null))
        {
            analysis.Edges.Add(new(node.Parent!, node.Id, "Contains"));
        }
        var feature = BuildFeatures(name, analysis);
        var branch = await GitAsync(root, "branch", "--show-current", token);
        var commit = await GitAsync(root, "rev-parse", "--short", token, "HEAD");
        return new(feature, new(analysis.Nodes.DistinctBy(node => node.Id).ToList(), analysis.Edges.DistinctBy(edge => edge.Id).ToList()), hashes, analysis.Issues, branch, commit);
    }

    private static AtlasGraph BuildFeatures(string name, AnalyzerOutput analysis)
    {
        if (analysis.Navigation is { Items.Count: > 0 } navigation)
        {
            return BuildNavigationFeatures(name, navigation, analysis);
        }
        var nodes = new Dictionary<string, AtlasNode> { ["feature:root"] = new("feature:root", name, "System", Detail: "Root of the discovered feature hierarchy.") };
        var source = analysis.Nodes.DistinctBy(node => node.Id).ToDictionary(node => node.Id);
        var mappings = new Dictionary<string, string>();
        var implementations = new Dictionary<string, string>();
        var knownFeatures = analysis.Features.ToLookup(feature => feature.Symbol);
        var incoming = analysis.Edges.Where(edge => edge.Kind is "Calls" or "HTTP calls" or "Routes to").ToLookup(edge => edge.Target);
        var semanticEdges = analysis.Edges.Where(edge => edge.Kind is "Calls" or "HTTP calls" or "Routes to" or "Implements").ToLookup(edge => edge.Source);

        var discoveries = analysis.Features.Select(entry =>
        {
            var screenId = entry.Kind == "Screen" ? entry.Symbol : entry.ParentSymbol;
            if (screenId is null) return entry;
            var actions = analysis.Features.Where(action => action.ParentSymbol == screenId).Select(action => action.Symbol);
            var groups = actions.SelectMany(Walk).SelectMany(symbol => knownFeatures[symbol])
                .Where(feature => feature.Kind == "Feature" && feature.ParentSymbol is null && feature.Symbol.StartsWith("cs:", StringComparison.Ordinal))
                .DistinctBy(feature => feature.Group).ToArray();
            return groups.Length == 1 ? entry with { Group = groups[0].Group, GroupOrder = groups[0].GroupOrder } : entry;
        }).ToArray();

        foreach (var entry in discoveries.OrderBy(feature => feature.ParentSymbol is not null).ThenBy(feature => feature.GroupOrder).ThenBy(feature => feature.Group).ThenBy(feature => feature.Order).ThenBy(feature => feature.Label))
        {
            var group = $"feature:group:{Key(entry.Group)}";
            nodes.TryAdd(group, new(group, entry.Group, "Module", "feature:root", Detail: "Group inferred from controller, route or component names."));
            var parent = entry.ParentSymbol is not null && mappings.TryGetValue(entry.ParentSymbol, out var screen) ? screen : group;
            var id = $"{parent}/{entry.Kind.ToLowerInvariant()}:{Key(entry.Label)}";
            var label = entry.Label;
            var code = source[entry.Symbol];
            var connected = Walk(entry.Symbol).Concat(FrontendEvidence(entry.Symbol)).Distinct().ToArray();
            var fingerprint = SourceFiles.Hash(string.Join('|', connected.Order(StringComparer.Ordinal).Select(symbol => symbol + ":" + source[symbol].Fingerprint)));
            var symbols = nodes.TryGetValue(id, out var previous) ? previous.Symbols!.Concat(connected).Distinct().ToArray() : connected;
            if (previous is not null) fingerprint = SourceFiles.Hash(previous.Fingerprint + fingerprint);
            nodes[id] = new(id, label, entry.Kind, parent, code.Evidence, entry.Description ?? (entry.Kind == "Screen" ? "Screen inferred from a component declaration." : "Functionality inferred from a source action or endpoint."), fingerprint, symbols);
            mappings[entry.Symbol] = id;
            var direct = semanticEdges[entry.Symbol].Where(edge => edge.Kind == "Calls" && source.TryGetValue(edge.Target, out var target) && target.Label == code.Label).Select(edge => edge.Target).Distinct().ToArray();
            if (direct.Length == 1) implementations.TryAdd(direct[0], id);
        }

        var edges = nodes.Values.Where(node => node.Parent is not null).Select(node => new AtlasEdge(node.Parent!, node.Id, "Contains")).ToList();
        foreach (var (symbol, entry) in mappings)
        {
            if (nodes[entry].Kind == "Screen" && nodes.Values.Any(node => node.Parent == entry)) continue;
            foreach (var destination in Walk(symbol).Skip(1))
            {
                if ((mappings.TryGetValue(destination, out var target) || implementations.TryGetValue(destination, out target)) && entry != target)
                {
                    edges.Add(new(entry, target, "Related", source[destination].Evidence));
                }
            }
        }
        return new(nodes.Values.ToList(), edges.DistinctBy(edge => edge.Id).ToList());

        IEnumerable<string> FrontendEvidence(string symbol)
        {
            if (!symbol.StartsWith("cs:", StringComparison.Ordinal)) yield break;
            var requestedBy = incoming[symbol].Where(edge => edge.Kind is "HTTP calls" or "Routes to" && source.ContainsKey(edge.Source));
            var seen = new HashSet<string>(StringComparer.Ordinal);
            var queue = new Queue<(string Id, int Depth)>();
            foreach (var edge in requestedBy)
            {
                if (seen.Add(edge.Source)) queue.Enqueue((edge.Source, 0));
            }
            while (queue.TryDequeue(out var item) && seen.Count <= 100)
            {
                yield return item.Id;
                if (item.Depth >= 3 || item.Id.StartsWith("cs:", StringComparison.Ordinal)) continue;
                foreach (var edge in incoming[item.Id])
                {
                    if (source.ContainsKey(edge.Source) && seen.Add(edge.Source))
                    {
                        queue.Enqueue((edge.Source, item.Depth + 1));
                    }
                }
            }
        }

        IEnumerable<string> Walk(string seed)
        {
            var pending = new Queue<(string Id, int Depth)>();
            var seen = new HashSet<string>(StringComparer.Ordinal) { seed };
            pending.Enqueue((seed, 0));
            while (pending.TryDequeue(out var item) && seen.Count <= 150)
            {
                yield return item.Id;
                if (item.Depth >= 5 || item.Depth > 0 && knownFeatures.Contains(item.Id)) continue;
                foreach (var edge in semanticEdges[item.Id])
                {
                    if (source.ContainsKey(edge.Target) && seen.Add(edge.Target))
                    {
                        pending.Enqueue((edge.Target, item.Depth + 1));
                    }
                }
            }
        }
    }

    private static AtlasGraph BuildNavigationFeatures(string name, Navigation navigation, AnalyzerOutput analysis)
    {
        var detail = navigation.Alternatives > 1
            ? "Cây chức năng theo cấu hình menu có cấu trúc phân nhóm sâu nhất trong mã nguồn."
            : "Cây chức năng theo cấu hình menu trong mã nguồn.";
        var nodes = new List<AtlasNode> { new("feature:root", name, "System", Evidence: navigation.Evidence, Detail: detail) };
        var source = analysis.Nodes.DistinctBy(node => node.Id).ToDictionary(node => node.Id);
        var outgoing = analysis.Edges.Where(edge => edge.Kind is "Calls" or "HTTP calls").ToLookup(edge => edge.Source);
        foreach (var item in navigation.Items)
        {
            var related = new HashSet<string>(item.Symbols ?? []);
            var queue = new Queue<(string Id, int Depth)>(related.Select(id => (id, 0)));
            while (queue.TryDequeue(out var current) && current.Depth < 3 && related.Count < 100)
            {
                foreach (var edge in outgoing[current.Id].Take(100 - related.Count))
                {
                    if (source.ContainsKey(edge.Target) && related.Add(edge.Target)) queue.Enqueue((edge.Target, current.Depth + 1));
                }
            }
            var fingerprint = SourceFiles.Hash(string.Join('|', related.Order(StringComparer.Ordinal).Select(id => id + ":" + source.GetValueOrDefault(id)?.Fingerprint)));
            nodes.Add(item with { Symbols = related.ToArray(), Fingerprint = fingerprint });
        }
        return new(nodes, navigation.Items.Select(item => new AtlasEdge(item.Parent!, item.Id, "Contains")).ToList());
    }

    private static void LinkHttp(AnalyzerOutput analysis)
    {
        var endpoints = analysis.Http.Where(item => item.IsEndpoint).ToLookup(item => item.Method);
        foreach (var call in analysis.Http.Where(item => !item.IsEndpoint))
        {
            var candidates = endpoints[call.Method].Where(endpoint => MatchRoute(endpoint.Path, call.Path)).ToArray();
            if (candidates.Length != 1)
            {
                analysis.Issues.Add($"{call.Evidence.File}:{call.Evidence.Line} · {call.Method} {call.Path} has {candidates.Length} matching local endpoints.");
            }
            foreach (var endpoint in candidates)
            {
                analysis.Edges.Add(new(call.Symbol, endpoint.Symbol, candidates.Length == 1 ? "HTTP calls" : "Candidate endpoint", call.Evidence));
            }
        }
    }

    private static bool MatchRoute(string pattern, string call)
    {
        if (!call.StartsWith('/') && Uri.TryCreate(call, UriKind.Absolute, out var uri)) call = uri.AbsolutePath;
        var actual = call.Split('?', '#')[0].Split('/', StringSplitOptions.RemoveEmptyEntries);
        var expected = pattern.Split('/', StringSplitOptions.RemoveEmptyEntries);
        return actual.Length == expected.Length && expected.Zip(actual).All(pair => pair.First.StartsWith('{') || pair.First.Equals(pair.Second, StringComparison.OrdinalIgnoreCase));
    }

    private async Task<AnalyzerOutput> RunFrontendAsync(Dictionary<string, string> files, CancellationToken token)
    {
        if (!File.Exists(_frontendAnalyzer)) throw new InvalidOperationException("The TypeScript analyzer could not be located.");
        var start = new ProcessStartInfo(_nodeExecutable) { RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true, UseShellExecute = false, CreateNoWindow = true };
        start.StandardInputEncoding = new System.Text.UTF8Encoding(false);
        start.StandardOutputEncoding = System.Text.Encoding.UTF8;
        start.ArgumentList.Add(_frontendAnalyzer);
        using var process = Process.Start(start) ?? throw new InvalidOperationException("Could not start the TypeScript analyzer.");
        using var stop = token.Register(() => StopProcess(process));
        var stdout = process.StandardOutput.ReadToEndAsync(token);
        var stderr = process.StandardError.ReadToEndAsync(token);
        var selected = files.Where(pair => Path.GetExtension(pair.Key) is ".ts" or ".tsx" or ".js" or ".jsx" or ".html"
            || pair.Key.EndsWith("-vi.xml", StringComparison.OrdinalIgnoreCase)).ToDictionary();
        try
        {
            await process.StandardInput.WriteAsync(JsonSerializer.Serialize(selected, Json).AsMemory(), token);
            process.StandardInput.Close();
            await process.WaitForExitAsync(token);
        }
        catch (IOException) when (!token.IsCancellationRequested)
        {
            await process.WaitForExitAsync(token);
        }
        if (process.ExitCode != 0)
        {
            throw new InvalidOperationException("The frontend analyzer failed: " + (await stderr).Split('\n').FirstOrDefault(line => line.Contains("Error:"))?.Trim());
        }
        return JsonSerializer.Deserialize<AnalyzerOutput>(await stdout, Json) ?? throw new InvalidOperationException("The frontend analyzer returned an empty result.");
    }

    private string[] Patterns(string name) => (configuration[name] ?? "").Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
    private static bool Matches(string[] patterns, string file) => patterns.Any(pattern => FileSystemName.MatchesSimpleExpression(pattern, file, ignoreCase: OperatingSystem.IsWindows()));

    private static async Task<HashSet<string>> GitIgnoreAsync(string root, string[] files, CancellationToken token)
    {
        var ignored = new HashSet<string>(StringComparer.Ordinal);
        if (files.Length == 0 || !Path.Exists(Path.Combine(root, ".git"))) return ignored;
        var start = new ProcessStartInfo("git") { WorkingDirectory = root, RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true, UseShellExecute = false, CreateNoWindow = true };
        var utf8 = new System.Text.UTF8Encoding(false);
        start.StandardInputEncoding = utf8;
        start.StandardOutputEncoding = utf8;
        foreach (var argument in new[] { "check-ignore", "--stdin", "-z" }) start.ArgumentList.Add(argument);
        try
        {
            using var process = Process.Start(start);
            if (process is null) return ignored;
            using var stop = token.Register(() => StopProcess(process));
            var output = process.StandardOutput.ReadToEndAsync(token);
            var error = process.StandardError.ReadToEndAsync(token);
            try
            {
                await process.StandardInput.WriteAsync((string.Join('\0', files) + '\0').AsMemory(), token);
                process.StandardInput.Close();
            }
            catch (IOException) when (!token.IsCancellationRequested)
            {
                // Older Git installations and inaccessible repositories may close stdin early.
            }
            await process.WaitForExitAsync(token);
            await error;
            var result = await output;
            if (process.ExitCode == 0) ignored.UnionWith(result.Split('\0', StringSplitOptions.RemoveEmptyEntries));
        }
        catch (System.ComponentModel.Win32Exception)
        {
            return ignored;
        }
        return ignored;
    }

    private static void StopProcess(Process process)
    {
        try
        {
            if (!process.HasExited) process.Kill(entireProcessTree: true);
        }
        catch (InvalidOperationException) { }
    }

    private static async Task<string?> GitAsync(string root, string command, string option, CancellationToken token, string? value = null)
    {
        var start = new ProcessStartInfo("git") { WorkingDirectory = root, RedirectStandardOutput = true, RedirectStandardError = true, UseShellExecute = false, CreateNoWindow = true };
        start.ArgumentList.Add(command);
        start.ArgumentList.Add(option);
        if (value is not null) start.ArgumentList.Add(value);
        try
        {
            using var process = Process.Start(start);
            if (process is null) return null;
            using var stop = token.Register(() => StopProcess(process));
            var output = process.StandardOutput.ReadToEndAsync(token);
            var error = process.StandardError.ReadToEndAsync(token);
            await process.WaitForExitAsync(token);
            await error;
            var result = (await output).Trim();
            return process.ExitCode == 0 && result.Length > 0 ? result : null;
        }
        catch (System.ComponentModel.Win32Exception)
        {
            return null;
        }
    }

    private static string Key(string name) => Gap().Replace(name.ToLowerInvariant(), "-").Trim('-');

    [GeneratedRegex(@"[^\p{L}\p{N}]+")]
    private static partial Regex Gap();
}

