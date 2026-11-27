using System.IO;
using Microsoft.Extensions.DependencyInjection;

namespace SystemAtlas.Desktop;

internal static class PackageCheck
{
    public static int Run(string data, string report)
    {
        try
        {
            var result = CheckAsync(data).GetAwaiter().GetResult();
            File.WriteAllText(report, result);
            return 0;
        }
        catch (Exception exception)
        {
            File.WriteAllText(report, exception.ToString());
            return 1;
        }
    }

    private static async Task<string> CheckAsync(string data)
    {
        var test = Path.Combine(Path.GetTempPath(), "SystemAtlas-check-" + Guid.NewGuid().ToString("N"));
        var source = Path.Combine(test, "source");
        Directory.CreateDirectory(source);
        try
        {
            await File.WriteAllTextAsync(Path.Combine(source, "Demo.cs"), """
                class Demo
                {
                    public void Run() => FollowUp();
                    private void FollowUp() {}
                }
                """);
            await File.WriteAllTextAsync(Path.Combine(source, "demo.ts"), "export function start() { finish(); } function finish() {}");
            await using var app = await DesktopApp.CreateServerAsync(Path.Combine(test, "data"), data, "package-check");
            var root = app.Environment.WebRootPath;
            if (!File.Exists(Path.Combine(root, "index.html")) || !Directory.EnumerateFiles(Path.Combine(root, "assets"), "*.js").Any())
            {
                throw new InvalidDataException("The packaged frontend is missing.");
            }
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(45));
            var snapshot = await app.Services.GetRequiredService<Scanner>().ScanAsync("Package check", source, (_, _) => { }, timeout.Token);
            if (!snapshot.Code.Edges.Any(edge => edge.Kind == "Calls" && edge.Source.StartsWith("cs:")) ||
                !snapshot.Code.Edges.Any(edge => edge.Kind == "Calls" && edge.Source.StartsWith("ts:")))
            {
                throw new InvalidDataException("The package could not resolve the C# and TypeScript sample calls.");
            }
            return "OK: bundled frontend, SQLite, Roslyn and Node/TypeScript.";
        }
        finally
        {
            Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
            Directory.Delete(test, recursive: true);
        }
    }
}

