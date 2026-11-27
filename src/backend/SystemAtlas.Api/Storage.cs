using Microsoft.EntityFrameworkCore;

namespace SystemAtlas;

internal sealed class AtlasDb(DbContextOptions<AtlasDb> options) : DbContext(options)
{
    public DbSet<Project> Projects => Set<Project>();
    public DbSet<ScanRecord> Scans => Set<ScanRecord>();
    public DbSet<Note> Notes => Set<Note>();

    protected override void OnModelCreating(ModelBuilder builder)
    {
        builder.Entity<Project>().HasIndex(project => project.Root).IsUnique();
        builder.Entity<ScanRecord>().HasIndex(scan => new { scan.ProjectId, scan.Id });
        builder.Entity<ScanRecord>().HasOne<Project>().WithMany().HasForeignKey(scan => scan.ProjectId).OnDelete(DeleteBehavior.Cascade);
        builder.Entity<Note>().HasKey(note => new { note.ProjectId, note.Target });
        builder.Entity<Note>().HasOne<Project>().WithMany().HasForeignKey(note => note.ProjectId).OnDelete(DeleteBehavior.Cascade);
    }
}

internal sealed class Project
{
    public Guid Id { get; set; }
    public required string Name { get; set; }
    public required string Root { get; set; }
}

internal sealed class ScanRecord
{
    public long Id { get; set; }
    public Guid ProjectId { get; set; }
    public DateTimeOffset StartedAt { get; set; }
    public DateTimeOffset? FinishedAt { get; set; }
    public required string Status { get; set; }
    public string? Message { get; set; }
    public string? Data { get; set; }
}

internal sealed class Note
{
    public Guid ProjectId { get; set; }
    public required string Target { get; set; }
    public required string Text { get; set; }
}

