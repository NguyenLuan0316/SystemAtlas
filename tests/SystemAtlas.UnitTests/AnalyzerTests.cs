using Xunit;

namespace SystemAtlas;

public sealed class AnalyzerTests
{
    [Fact]
    public void UsesSemanticResolutionForOverloads()
    {
        Dictionary<string, string> files = new()
        {
            ["Cart.cs"] = """
                namespace Shop;
                public class Cart
                {
                    public int Remove(int id) => id;
                    public string Remove(string sku) => sku;
                    public int Update() => Remove(12);
                    public void Broken() => Missing();
                }
                """
        };
        var result = CSharpAnalyzer.Analyze(files, CancellationToken.None);
        var update = Assert.Single(result.Nodes, item => item.Label == "Update()");
        var overload = Assert.Single(result.Nodes, item => item.Label == "Remove(int)");
        var unresolved = Assert.Single(result.Nodes, item => item.Kind == "Unresolved");
        var call = Assert.Single(result.Edges, item => item.Source == update.Id && item.Kind == "Calls");
        Assert.Equal(overload.Id, call.Target);
        Assert.Equal("Cart.cs", call.Evidence!.File);
        Assert.Contains(result.Edges, item => item.Kind == "Unresolved" && item.Target == unresolved.Id);
    }

    [Fact]
    public void NodeIdentitySurvivesLineChanges()
    {
        var original = new Dictionary<string, string> { ["Example.cs"] = "class Example { void Execute() {} }" };
        var changed = new Dictionary<string, string> { ["Example.cs"] = "\n\n" + original["Example.cs"] };
        var first = Assert.Single(CSharpAnalyzer.Analyze(original, CancellationToken.None).Nodes, node => node.Kind == "Method");
        var second = Assert.Single(CSharpAnalyzer.Analyze(changed, CancellationToken.None).Nodes, node => node.Kind == "Method");
        Assert.Equal(first.Id, second.Id);
        Assert.Equal(first.Fingerprint, second.Fingerprint);
        Assert.NotEqual(first.Evidence!.Line, second.Evidence!.Line);
    }

    [Fact]
    public void DisallowsNonLocalAndTraversalPaths()
    {
        Assert.Throws<ArgumentException>(() => SourceFiles.ValidateRoot("relative"));
        Assert.Null(SourceFiles.OpenIndexedFile(Directory.GetCurrentDirectory(), "../Example.cs"));
        Assert.False(SourceFiles.IsSupported("ApiCredentials.cs"));
    }
}

