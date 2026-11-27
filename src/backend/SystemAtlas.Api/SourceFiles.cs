using System.Security.Cryptography;

namespace SystemAtlas;

internal static class SourceFiles
{
    private static readonly HashSet<string> Excluded = new(StringComparer.OrdinalIgnoreCase)
    {
        ".git", "node_modules", "bin", "obj", "dist", "build", "coverage", ".vs", ".idea", ".angular", ".next", "vendor", ".data"
    };

    public static string ValidateRoot(string source)
    {
        if (!Path.IsPathFullyQualified(source) || source.StartsWith(@"\\") || source.StartsWith("//"))
        {
            throw new ArgumentException("Enter an absolute path on a local drive.");
        }

        var root = Path.TrimEndingDirectorySeparator(Path.GetFullPath(source));
        var directory = new DirectoryInfo(root);
        if (!directory.Exists)
        {
            throw new DirectoryNotFoundException("The source folder does not exist.");
        }

        for (var current = directory; current is not null; current = current.Parent)
        {
            if (current.Attributes.HasFlag(FileAttributes.ReparsePoint))
            {
                throw new ArgumentException("Choose a source path without junctions or symbolic links.");
            }
        }
        return root;
    }

    public static IEnumerable<string> Enumerate(string root, CancellationToken token)
    {
        var pending = new Stack<string>();
        pending.Push(root);
        while (pending.TryPop(out var folder))
        {
            foreach (var entry in new DirectoryInfo(folder).EnumerateFileSystemInfos())
            {
                token.ThrowIfCancellationRequested();
                if (entry.Attributes.HasFlag(FileAttributes.ReparsePoint) || entry.Name.StartsWith('.'))
                {
                    continue;
                }
                if (entry is DirectoryInfo)
                {
                    if (!Excluded.Contains(entry.Name)) pending.Push(entry.FullName);
                    continue;
                }
                if (entry is FileInfo file && file.Length <= 2_000_000 && IsSupported(file.Name))
                {
                    yield return Relative(root, file.FullName);
                }
            }
        }
    }

    public static bool IsSupported(string name)
    {
        if (new[] { "secret", "credential", "password", "privatekey" }.Any(fragment => name.Contains(fragment, StringComparison.OrdinalIgnoreCase)))
        {
            return false;
        }
        return name.EndsWith("-vi.xml", StringComparison.OrdinalIgnoreCase)
            || Path.GetExtension(name).ToLowerInvariant() is ".cs" or ".csproj" or ".sln" or ".slnx" or ".ts" or ".tsx" or ".js" or ".jsx" or ".html";
    }

    public static string Relative(string root, string path) => Path.GetRelativePath(root, path).Replace('\\', '/');

    public static string Hash(string contents) => Convert.ToHexString(SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(contents)));

    public static string? OpenIndexedFile(string root, string relative)
    {
        if (Path.IsPathRooted(relative) || !IsSupported(relative)) return null;
        var current = ValidateRoot(root);
        foreach (var part in relative.Split('/'))
        {
            if (part is "." or ".." or "" || part.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0) return null;
            current = Path.Combine(current, part);
            if (!Path.Exists(current) || File.GetAttributes(current).HasFlag(FileAttributes.ReparsePoint)) return null;
        }
        return new FileInfo(current) is { Exists: true, Length: <= 2_000_000 } ? current : null;
    }
}

