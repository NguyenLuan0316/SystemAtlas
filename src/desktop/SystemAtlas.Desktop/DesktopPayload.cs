using System.IO;
using System.IO.Compression;
using System.Security.Cryptography;

namespace SystemAtlas.Desktop;

internal static class DesktopPayload
{
    public static string Extract(string data)
    {
        using var payload = typeof(DesktopPayload).Assembly.GetManifestResourceStream("SystemAtlas.Payload.zip")
            ?? throw new InvalidOperationException("Build the Windows executable with scripts/publish-windows.ps1.");
        var version = Convert.ToHexString(SHA256.HashData(payload))[..24];
        var directory = Path.Combine(data, "runtime", version);
        if (IsReady(directory)) return directory;

        Directory.CreateDirectory(directory);
        payload.Position = 0;
        ZipFile.ExtractToDirectory(payload, directory, overwriteFiles: true);
        File.WriteAllText(Path.Combine(directory, ".ready"), version);
        if (!IsReady(directory)) throw new InvalidDataException("The SystemAtlas runtime payload is incomplete.");
        return directory;
    }

    private static bool IsReady(string directory) =>
        File.Exists(Path.Combine(directory, ".ready")) &&
        File.Exists(Path.Combine(directory, "wwwroot", "index.html")) &&
        File.Exists(Path.Combine(directory, "analyzer", "node.exe")) &&
        File.Exists(Path.Combine(directory, "analyzer", "analyze.mjs")) &&
        File.Exists(Path.Combine(directory, "analyzer", "feature-navigation.mjs")) &&
        File.Exists(Path.Combine(directory, "analyzer", "node_modules", "typescript", "lib", "typescript.js")) &&
        File.Exists(Path.Combine(directory, "analyzer", "node_modules", "@angular", "compiler", "package.json"));
}

