using System.Text.Json;
using DTeacher.Core.Modules;
using DTeacher.Infrastructure.Seeds;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace DTeacher.Infrastructure.Persistence;

public static class SqliteInitializer
{
    public static async Task InitializeAsync(IServiceProvider services, CancellationToken ct = default)
    {
        using var scope = services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<DTeacherDbContext>();

        var connStr = db.Database.GetConnectionString();
        if (!string.IsNullOrWhiteSpace(connStr))
        {
            var builder = new Microsoft.Data.Sqlite.SqliteConnectionStringBuilder(connStr);
            if (!string.IsNullOrWhiteSpace(builder.DataSource) &&
                !string.Equals(builder.DataSource, ":memory:", StringComparison.OrdinalIgnoreCase))
            {
                var dir = Path.GetDirectoryName(Path.GetFullPath(builder.DataSource));
                if (!string.IsNullOrEmpty(dir))
                    Directory.CreateDirectory(dir);
            }
        }

        await db.Database.MigrateAsync(ct);
        await db.Database.ExecuteSqlRawAsync("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;", ct);
        await SeedData.EnsureSeededAsync(db, ct);
        await UnescapeExistingKnowledgeItemsAsync(db, ct);
    }

    private static async Task UnescapeExistingKnowledgeItemsAsync(DTeacherDbContext db, CancellationToken ct)
    {
        var items = await db.KnowledgeItems
            .Where(i => i.PayloadJson.Contains("\\u") || i.TagsJson.Contains("\\u"))
            .ToListAsync(ct);

        if (items.Count == 0) return;

        var changed = false;
        foreach (var item in items)
        {
            if (item.PayloadJson.Contains("\\u", StringComparison.Ordinal))
            {
                try
                {
                    using var doc = JsonDocument.Parse(item.PayloadJson);
                    var rewritten = JsonSerializer.Serialize(doc.RootElement, ModuleJson.Options);
                    if (!string.Equals(rewritten, item.PayloadJson, StringComparison.Ordinal))
                    {
                        item.PayloadJson = rewritten;
                        changed = true;
                    }
                }
                catch
                {
                    // skip malformed historical json safely
                }
            }

            if (item.TagsJson.Contains("\\u", StringComparison.Ordinal))
            {
                try
                {
                    using var doc = JsonDocument.Parse(item.TagsJson);
                    var rewritten = JsonSerializer.Serialize(doc.RootElement, ModuleJson.Options);
                    if (!string.Equals(rewritten, item.TagsJson, StringComparison.Ordinal))
                    {
                        item.TagsJson = rewritten;
                        changed = true;
                    }
                }
                catch
                {
                    // skip malformed historical json safely
                }
            }
        }

        if (changed)
            await db.SaveChangesAsync(ct);
    }
}
