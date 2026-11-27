using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using SystemAtlas;

var app = await Program.CreateAppAsync(WebApplication.CreateBuilder(args));
await app.RunAsync();

public partial class Program
{
    public static async Task<WebApplication> CreateAppAsync(WebApplicationBuilder builder)
    {
        var dataDir = builder.Configuration["ATLAS_DATA"] ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "SystemAtlas");
        Directory.CreateDirectory(dataDir);
        builder.Services.AddDbContextFactory<AtlasDb>(options => options.UseSqlite(new Microsoft.Data.Sqlite.SqliteConnectionStringBuilder { DataSource = Path.Combine(dataDir, "atlas.sqlite") }.ToString()));
        builder.Services.AddSingleton<Scanner>();
        builder.Services.AddSingleton<ScanJobs>();
        var app = builder.Build();
        var desktopToken = builder.Configuration["ATLAS_DESKTOP_TOKEN"];

        app.Use(async (context, next) =>
        {
            var request = context.Request;
            var host = request.Host.Host;
            if (host is not ("127.0.0.1" or "localhost" or "[::1]") ||
                request.Headers.TryGetValue("Origin", out var origin) && (!Uri.TryCreate(origin, UriKind.Absolute, out var uri) || !uri.IsLoopback) ||
                desktopToken is not null && !string.Equals(request.Headers["X-SystemAtlas-Desktop"], desktopToken, StringComparison.Ordinal))
            {
                context.Response.StatusCode = StatusCodes.Status403Forbidden;
                return;
            }

            try
            {
                await next();
            }
            catch (Exception exception) when (exception is ArgumentException or DirectoryNotFoundException or UnauthorizedAccessException or IOException)
            {
                await Results.Problem(exception.Message, statusCode: 400).ExecuteAsync(context);
            }
        });

        if (Directory.Exists(app.Environment.WebRootPath))
        {
            app.UseDefaultFiles();
            app.UseStaticFiles();
        }

        await using (var db = await app.Services.GetRequiredService<IDbContextFactory<AtlasDb>>().CreateDbContextAsync())
        {
            await db.Database.EnsureCreatedAsync();
            await db.Scans.Where(scan => scan.Status == "Running").ExecuteUpdateAsync(update => update.SetProperty(scan => scan.Status, "Interrupted").SetProperty(scan => scan.Message, "The application closed during this scan."));
        }

        var api = app.MapGroup("/api");
        api.MapGet("/health", () => Results.Ok(new { status = "ok" }));
        api.MapGet("/folders", (string? path) =>
        {
            if (string.IsNullOrWhiteSpace(path)) return Results.Ok(new { path = "", parent = (string?)null, folders = DriveInfo.GetDrives().Where(drive => drive.DriveType == DriveType.Fixed && drive.IsReady).Select(drive => new { name = drive.Name, path = drive.RootDirectory.FullName }).ToArray() });
            var root = SourceFiles.ValidateRoot(path);
            var directory = new DirectoryInfo(root);
            var folders = directory.EnumerateDirectories().Where(item => (item.Attributes & (FileAttributes.ReparsePoint | FileAttributes.Hidden | FileAttributes.System)) == 0)
                .OrderBy(item => item.Name, StringComparer.OrdinalIgnoreCase).Select(item => new { name = item.Name, path = item.FullName }).ToArray();
            return Results.Ok(new { path = root, parent = directory.Parent?.FullName ?? "", folders });
        });
        api.MapGet("/projects", async (AtlasDb db, CancellationToken token) => await db.Projects.AsNoTracking().OrderBy(project => project.Name).ToListAsync(token));
        api.MapPost("/projects", async (ProjectInput input, AtlasDb db, CancellationToken token) =>
        {
            if (string.IsNullOrWhiteSpace(input.Root)) return Results.BadRequest(new { detail = "Enter the source folder." });
            var root = SourceFiles.ValidateRoot(input.Root.Trim());
            var existing = (await db.Projects.ToListAsync(token)).FirstOrDefault(item => string.Equals(item.Root, root, OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal));
            if (existing is not null) return Results.Ok(existing);

            var name = string.IsNullOrWhiteSpace(input.Name) ? new DirectoryInfo(root).Name : input.Name.Trim();
            var project = new Project { Id = Guid.NewGuid(), Name = name, Root = root };
            db.Projects.Add(project);
            await db.SaveChangesAsync(token);
            return Results.Created($"/api/projects/{project.Id}", project);
        });
        api.MapDelete("/projects/{id:guid}", async (Guid id, AtlasDb db, ScanJobs jobs, CancellationToken token) =>
        {
            if (jobs.Get(id) is not null) return Results.Conflict(new { detail = "Cancel the active scan before removing this project." });
            var count = await db.Projects.Where(item => item.Id == id).ExecuteDeleteAsync(token);
            return count == 0 ? Results.NotFound() : Results.NoContent();
        });
        api.MapPost("/projects/{id:guid}/scan", async (Guid id, AtlasDb db, ScanJobs jobs, CancellationToken token) =>
        {
            var project = await db.Projects.FindAsync([id], token);
            return project is null ? Results.NotFound() : jobs.Start(project) ? Results.Accepted() : Results.Conflict(new { detail = "A scan is already running." });
        });
        api.MapDelete("/projects/{id:guid}/scan", (Guid id, ScanJobs jobs) =>
        {
            jobs.Get(id)?.Cancel();
            return Results.NoContent();
        });
        api.MapGet("/projects/{id:guid}/scan", async (Guid id, AtlasDb db, ScanJobs jobs, CancellationToken token) =>
        {
            var current = jobs.Get(id)?.Progress;
            var history = await db.Scans.AsNoTracking().Where(scan => scan.ProjectId == id).OrderByDescending(scan => scan.Id).Take(20)
                .Select(scan => new { scan.Id, scan.Status, scan.StartedAt, scan.FinishedAt, scan.Message }).ToArrayAsync(token);
            return Results.Ok(new { current, history });
        });
        api.MapGet("/projects/{id:guid}/snapshot", async (Guid id, bool? previous, AtlasDb db, CancellationToken token) =>
        {
            var snapshots = await db.Scans.AsNoTracking().Where(scan => scan.ProjectId == id && scan.Status == "Completed").OrderByDescending(scan => scan.Id).Take(2).ToListAsync(token);
            if (snapshots.Count == 0 || previous == true && snapshots.Count < 2) return Results.NoContent();
            var record = snapshots[previous == true ? 1 : 0];
            var snapshot = Parse(record);
            var baseline = previous == true || snapshots.Count < 2 ? null : Parse(snapshots[1]);
            var feature = Diff(snapshot.Feature, baseline?.Feature);
            var code = Diff(snapshot.Code, baseline?.Code);
            var fileChanges = new List<object>();
            if (baseline is not null)
            {
                foreach (var file in snapshot.Files)
                {
                    if (!baseline.Files.TryGetValue(file.Key, out var old)) fileChanges.Add(new { path = file.Key, change = "Added" });
                    else if (old != file.Value) fileChanges.Add(new { path = file.Key, change = "Modified" });
                }
                fileChanges.AddRange(baseline.Files.Keys.Where(path => !snapshot.Files.ContainsKey(path)).Select(path => new { path, change = "Removed" }));
            }

            return Results.Ok(new { record.Id, record.FinishedAt, snapshot.Branch, snapshot.Commit, snapshot.Issues, fileChanges, feature, code });
        });
        api.MapGet("/projects/{id:guid}/source", async (Guid id, string file, int? line, int? endLine, AtlasDb db, CancellationToken token) =>
        {
            var project = await db.Projects.FindAsync([id], token);
            if (project is null) return Results.NotFound();
            var data = await db.Scans.AsNoTracking().Where(scan => scan.ProjectId == id && scan.Status == "Completed").OrderByDescending(scan => scan.Id).Select(scan => scan.Data).FirstOrDefaultAsync(token);
            if (data is null || !JsonSerializer.Deserialize<Snapshot>(data, Scanner.Json)!.Files.TryGetValue(file, out var expectedHash)) return Results.NotFound();
            var path = SourceFiles.OpenIndexedFile(project.Root, file);
            if (path is null) return Results.NotFound();
            var contents = await File.ReadAllTextAsync(path, token);
            var lines = contents.Replace("\r\n", "\n").Split('\n');
            var first = Math.Clamp(line ?? 1, 1, lines.Length);
            var last = Math.Min(lines.Length, Math.Clamp(endLine ?? first + 35, first, first + 159));
            return Results.Ok(new { first, last, changed = SourceFiles.Hash(contents) != expectedHash, lines = lines.Skip(first - 1).Take(last - first + 1).Select(RedactSourceLine) });
        });
        api.MapGet("/projects/{id:guid}/notes", async (Guid id, AtlasDb db, CancellationToken token) =>
            await db.Notes.AsNoTracking().Where(note => note.ProjectId == id).ToDictionaryAsync(note => note.Target, note => note.Text, token));
        api.MapPut("/projects/{id:guid}/notes", async (Guid id, NoteInput input, AtlasDb db, CancellationToken token) =>
        {
            if (string.IsNullOrWhiteSpace(input.Target) || input.Text.Length > 25_000) return Results.BadRequest();
            if (!await db.Projects.AnyAsync(project => project.Id == id, token)) return Results.NotFound();
            var note = await db.Notes.FindAsync([id, input.Target], token);
            if (note is null) db.Notes.Add(new Note { ProjectId = id, Target = input.Target, Text = input.Text });
            else note.Text = input.Text;
            await db.SaveChangesAsync(token);
            return Results.NoContent();
        });
        return app;
    }

    private static Snapshot Parse(ScanRecord record) => JsonSerializer.Deserialize<Snapshot>(record.Data!, Scanner.Json)!;

    private static AtlasGraph Diff(AtlasGraph current, AtlasGraph? old)
    {
        if (old is null) return current;
        var baseline = old.Nodes.ToDictionary(node => node.Id);
        var currentIds = current.Nodes.Select(node => node.Id).ToHashSet();
        var oldEdges = old.Edges.SelectMany(edge => new[] { (Key: edge.Source, edge.Id), (Key: edge.Target, edge.Id) }).ToLookup(edge => edge.Key, edge => edge.Id);
        var newEdges = current.Edges.SelectMany(edge => new[] { (Key: edge.Source, edge.Id), (Key: edge.Target, edge.Id) }).ToLookup(edge => edge.Key, edge => edge.Id);
        var nodes = current.Nodes.Select(node =>
        {
            if (!baseline.TryGetValue(node.Id, out var previous)) return node with { Change = "Added" };
            if (node.Fingerprint != previous.Fingerprint || node.Parent != previous.Parent || !oldEdges[node.Id].ToHashSet().SetEquals(newEdges[node.Id])) return node with { Change = "Modified" };
            return node;
        }).Concat(old.Nodes.Where(node => !currentIds.Contains(node.Id)).Select(node => node with { Change = "Removed" })).ToList();
        var ids = current.Edges.Select(edge => edge.Id).ToHashSet();
        var edges = current.Edges.Concat(old.Edges.Where(edge => !ids.Contains(edge.Id) && (!currentIds.Contains(edge.Source) || !currentIds.Contains(edge.Target)))).ToList();
        return new(nodes, edges);
    }

    private static string RedactSourceLine(string line)
    {
        string[] patterns = ["password", "connectionstring", "api_key", "apikey", "private key", "clientsecret", "client_secret", "bearer "];
        return (line.Contains('"') || line.Contains('\'')) && patterns.Any(pattern => line.Contains(pattern, StringComparison.OrdinalIgnoreCase))
            ? "[Redacted sensitive source line]" : line;
    }
}

internal sealed record ProjectInput(string Root, string? Name);
internal sealed record NoteInput(string Target, string Text);

