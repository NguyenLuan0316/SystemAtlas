using System.Collections.Concurrent;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;

namespace SystemAtlas;

internal sealed class ScanJobs(IDbContextFactory<AtlasDb> factory, Scanner scanner, ILogger<ScanJobs> logger, IHostApplicationLifetime lifetime)
{
    private readonly ConcurrentDictionary<Guid, RunningScan> _active = new();

    public RunningScan? Get(Guid id) => _active.GetValueOrDefault(id);

    public bool Start(Project project)
    {
        var scan = new RunningScan();
        if (!_active.TryAdd(project.Id, scan)) return false;
        _ = Task.Run(() => RunAsync(project, scan));
        return true;
    }

    private async Task RunAsync(Project project, RunningScan scan)
    {
        using var shutdown = lifetime.ApplicationStopping.Register(scan.Cancel);
        ScanRecord? record = null;
        try
        {
            await using var db = await factory.CreateDbContextAsync();
            record = new ScanRecord { ProjectId = project.Id, StartedAt = DateTimeOffset.UtcNow, Status = "Running" };
            db.Scans.Add(record);
            await db.SaveChangesAsync();
            try
            {
                var snapshot = await scanner.ScanAsync(project.Name, project.Root, scan.Report, scan.Token);
                scan.Report("Saving snapshot", 95);
                record.Data = JsonSerializer.Serialize(snapshot, Scanner.Json);
                scan.Token.ThrowIfCancellationRequested();
                record.Status = "Completed";
            }
            catch (OperationCanceledException) when (scan.Token.IsCancellationRequested)
            {
                record.Data = null;
                record.Status = "Cancelled";
                record.Message = "Scan cancelled.";
            }
            catch (Exception exception)
            {
                logger.LogWarning(exception, "Analysis failed for project {ProjectId}", project.Id);
                record.Data = null;
                record.Status = "Failed";
                record.Message = exception.Message;
            }
            record.FinishedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync();
        }
        catch (Exception exception)
        {
            logger.LogError(exception, "Could not save scan {ScanId} for project {ProjectId}", record?.Id, project.Id);
        }
        finally
        {
            _active.TryRemove(project.Id, out _);
        }
    }
}

internal sealed class RunningScan
{
    private readonly CancellationTokenSource _source = new();
    public CancellationToken Token => _source.Token;
    public ScanProgress Progress { get; private set; } = new("Indexing source files", 5);
    public void Report(string phase, int percent) => Progress = new(phase, percent);
    public void Cancel() => _source.Cancel();
}

internal sealed record ScanProgress(string Phase, int Percent);

