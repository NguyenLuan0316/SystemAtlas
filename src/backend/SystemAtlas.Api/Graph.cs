namespace SystemAtlas;

public sealed record Evidence(string File, int Line, int EndLine);
public sealed record AtlasNode(string Id, string Label, string Kind, string? Parent = null, Evidence? Evidence = null, string? Detail = null, string? Fingerprint = null, string[]? Symbols = null, string? Change = null);
public sealed record AtlasEdge(string Source, string Target, string Kind, Evidence? Evidence = null)
{
    public string Id => $"{Source}::{Kind}::{Target}";
}
public sealed record HttpEvidence(string Symbol, string Method, string Path, bool IsEndpoint, Evidence Evidence);
public sealed record Discovery(string Symbol, string Group, string Label, string Kind, string? ParentSymbol = null, string? Description = null, int Order = 100, int GroupOrder = 100);
public sealed record Navigation(List<AtlasNode> Items, Evidence Evidence, int Alternatives);
public sealed record AnalyzerOutput(List<AtlasNode> Nodes, List<AtlasEdge> Edges, List<Discovery> Features, List<HttpEvidence> Http, List<string> Issues, Navigation? Navigation = null);
public sealed record AtlasGraph(List<AtlasNode> Nodes, List<AtlasEdge> Edges);
public sealed record Snapshot(AtlasGraph Feature, AtlasGraph Code, Dictionary<string, string> Files, List<string> Issues, string? Branch, string? Commit);

