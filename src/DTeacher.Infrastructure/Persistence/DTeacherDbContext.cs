using System.Globalization;
using DTeacher.Core.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;

namespace DTeacher.Infrastructure.Persistence;

public sealed class UtcDateTimeOffsetConverter() : ValueConverter<DateTimeOffset, string>(
    v => v.ToUniversalTime().ToString("O", CultureInfo.InvariantCulture),
    s => DateTimeOffset.Parse(s, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind));

public sealed class NullableUtcDateTimeOffsetConverter() : ValueConverter<DateTimeOffset?, string?>(
    v => v.HasValue ? v.Value.ToUniversalTime().ToString("O", CultureInfo.InvariantCulture) : null,
    s => string.IsNullOrEmpty(s) ? null : DateTimeOffset.Parse(s, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind));

public sealed class DTeacherDbContext(DbContextOptions<DTeacherDbContext> options) : DbContext(options)
{
    public DbSet<Deck> Decks => Set<Deck>();
    public DbSet<KnowledgeItem> KnowledgeItems => Set<KnowledgeItem>();
    public DbSet<MemoryState> MemoryStates => Set<MemoryState>();
    public DbSet<StudySession> StudySessions => Set<StudySession>();
    public DbSet<ReviewLog> ReviewLogs => Set<ReviewLog>();
    public DbSet<AppSetting> AppSettings => Set<AppSetting>();

    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        base.ConfigureConventions(configurationBuilder);
        configurationBuilder.Properties<DateTimeOffset>().HaveConversion<UtcDateTimeOffsetConverter>();
        configurationBuilder.Properties<DateTimeOffset?>().HaveConversion<NullableUtcDateTimeOffsetConverter>();
    }

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        modelBuilder.Entity<Deck>(entity =>
        {
            entity.ToTable("DECKS");
            entity.HasKey(d => d.Id);
            entity.Property(d => d.Name).IsRequired().HasMaxLength(200);
            entity.Property(d => d.ModuleType).IsRequired().HasMaxLength(64);
            entity.HasMany(d => d.Items)
                .WithOne(i => i.Deck)
                .HasForeignKey(i => i.DeckId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<KnowledgeItem>(entity =>
        {
            entity.ToTable("KNOWLEDGE_ITEMS");
            entity.HasKey(i => i.Id);
            entity.Property(i => i.ModuleType).IsRequired().HasMaxLength(64);
            entity.Property(i => i.Title).IsRequired().HasMaxLength(300);
            entity.HasIndex(i => new { i.DeckId, i.ModuleType })
                .HasDatabaseName("IX_KnowledgeItems_DeckId_ModuleType");

            entity.HasOne(i => i.MemoryState)
                .WithOne(m => m.Item)
                .HasForeignKey<MemoryState>(m => m.ItemId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasMany(i => i.ReviewLogs)
                .WithOne(r => r.Item)
                .HasForeignKey(r => r.ItemId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<MemoryState>(entity =>
        {
            entity.ToTable("MEMORY_STATES");
            entity.HasKey(m => m.ItemId);
            entity.Property(m => m.State).HasConversion<string>().HasMaxLength(32);
            entity.HasIndex(m => new { m.DueAt, m.State })
                .HasDatabaseName("IX_MemoryStates_DueAt_State");
        });

        modelBuilder.Entity<StudySession>(entity =>
        {
            entity.ToTable("STUDY_SESSIONS");
            entity.HasKey(s => s.Id);
            entity.Property(s => s.Mode).HasConversion<string>().HasMaxLength(32);
            entity.HasMany(s => s.ReviewLogs)
                .WithOne(r => r.Session)
                .HasForeignKey(r => r.SessionId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<ReviewLog>(entity =>
        {
            entity.ToTable("REVIEW_LOGS");
            entity.HasKey(r => r.Id);
            entity.Property(r => r.QuizType).HasConversion<string>().HasMaxLength(32);
            entity.HasIndex(r => new { r.ItemId, r.ReviewedAt })
                .HasDatabaseName("IX_ReviewLogs_ItemId_ReviewedAt");
            entity.HasIndex(r => r.SessionId)
                .HasDatabaseName("IX_ReviewLogs_SessionId");
        });

        modelBuilder.Entity<AppSetting>(entity =>
        {
            entity.ToTable("APP_SETTINGS");
            entity.HasKey(s => s.Key);
            entity.Property(s => s.Key).HasMaxLength(128);
        });
    }
}
