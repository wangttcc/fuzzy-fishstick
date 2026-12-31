using DTeacher.Core.Entities;
using DTeacher.Core.Modules;
using DTeacher.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DTeacher.Api.Endpoints;

public sealed record CreateDeckRequest(
    string Name,
    string? Description,
    string ModuleType,
    int DailyNewLimit = 20,
    double TargetRetention = 0.9
);

public sealed record UpdateDeckRequest(
    string? Name,
    string? Description,
    int? DailyNewLimit,
    double? TargetRetention
);

public static class DeckEndpoints
{
    public static void MapDeckEndpoints(this RouteGroupBuilder api)
    {
        api.MapGet("/decks", async (DTeacherDbContext db, CancellationToken ct) =>
        {
            var now = DateTimeOffset.UtcNow;
            var decks = await db.Decks
                .AsNoTracking()
                .OrderBy(d => d.CreatedAt)
                .ToListAsync(ct);

            var itemStats = await db.KnowledgeItems
                .AsNoTracking()
                .Include(i => i.MemoryState)
                .Select(i => new
                {
                    i.DeckId,
                    State = i.MemoryState != null ? i.MemoryState.State : MemoryStage.New,
                    DueAt = i.MemoryState != null ? i.MemoryState.DueAt : now
                })
                .ToListAsync(ct);

            var grouped = itemStats.GroupBy(x => x.DeckId).ToDictionary(g => g.Key, g => g.ToList());

            var result = decks.Select(d =>
            {
                var list = grouped.GetValueOrDefault(d.Id) ?? [];
                var total = list.Count;
                var newCount = list.Count(x => x.State == MemoryStage.New);
                var dueCount = list.Count(x => x.State != MemoryStage.New && x.DueAt <= now);
                var learningCount = list.Count(x => x.State is MemoryStage.Learning or MemoryStage.Relearning);

                return new
                {
                    d.Id,
                    d.Name,
                    d.Description,
                    d.ModuleType,
                    d.DailyNewLimit,
                    d.TargetRetention,
                    d.CreatedAt,
                    d.UpdatedAt,
                    totalCount = total,
                    newCount,
                    dueCount,
                    learningCount
                };
            });

            return Results.Ok(result);
        });

        api.MapPost("/decks", async (
            CreateDeckRequest req,
            DTeacherDbContext db,
            ModuleRegistry registry,
            CancellationToken ct) =>
        {
            if (string.IsNullOrWhiteSpace(req.Name))
                return Results.BadRequest(new { error = "卡组名称不能为空。" });

            if (!registry.TryGet(req.ModuleType, out _))
                return Results.BadRequest(new { error = $"未知的学科模块类型：{req.ModuleType}" });

            var now = DateTimeOffset.UtcNow;
            var deck = new Deck
            {
                Id = Guid.NewGuid().ToString("N"),
                Name = req.Name.Trim(),
                Description = (req.Description ?? string.Empty).Trim(),
                ModuleType = req.ModuleType.Trim(),
                DailyNewLimit = Math.Clamp(req.DailyNewLimit, 1, 200),
                TargetRetention = Math.Clamp(req.TargetRetention, 0.7, 0.99),
                CreatedAt = now,
                UpdatedAt = now
            };

            db.Decks.Add(deck);
            await db.SaveChangesAsync(ct);

            return Results.Created($"/api/decks/{deck.Id}", new
            {
                deck.Id,
                deck.Name,
                deck.Description,
                deck.ModuleType,
                deck.DailyNewLimit,
                deck.TargetRetention,
                deck.CreatedAt,
                deck.UpdatedAt,
                totalCount = 0,
                newCount = 0,
                dueCount = 0,
                learningCount = 0
            });
        });

        api.MapPut("/decks/{id}", async (
            string id,
            UpdateDeckRequest req,
            DTeacherDbContext db,
            CancellationToken ct) =>
        {
            var deck = await db.Decks.FindAsync([id], ct);
            if (deck is null) return Results.NotFound(new { error = "卡组不存在。" });

            if (!string.IsNullOrWhiteSpace(req.Name)) deck.Name = req.Name.Trim();
            if (req.Description is not null) deck.Description = req.Description.Trim();
            if (req.DailyNewLimit.HasValue) deck.DailyNewLimit = Math.Clamp(req.DailyNewLimit.Value, 1, 200);
            if (req.TargetRetention.HasValue) deck.TargetRetention = Math.Clamp(req.TargetRetention.Value, 0.7, 0.99);
            deck.UpdatedAt = DateTimeOffset.UtcNow;

            await db.SaveChangesAsync(ct);

            var now = DateTimeOffset.UtcNow;
            var itemStats = await db.KnowledgeItems
                .AsNoTracking()
                .Include(i => i.MemoryState)
                .Where(i => i.DeckId == deck.Id)
                .Select(i => new
                {
                    State = i.MemoryState != null ? i.MemoryState.State : MemoryStage.New,
                    DueAt = i.MemoryState != null ? i.MemoryState.DueAt : now
                })
                .ToListAsync(ct);

            return Results.Ok(new
            {
                deck.Id,
                deck.Name,
                deck.Description,
                deck.ModuleType,
                deck.DailyNewLimit,
                deck.TargetRetention,
                deck.CreatedAt,
                deck.UpdatedAt,
                totalCount = itemStats.Count,
                newCount = itemStats.Count(x => x.State == MemoryStage.New),
                dueCount = itemStats.Count(x => x.State != MemoryStage.New && x.DueAt <= now),
                learningCount = itemStats.Count(x => x.State is MemoryStage.Learning or MemoryStage.Relearning)
            });
        });

        api.MapDelete("/decks/{id}", async (string id, DTeacherDbContext db, CancellationToken ct) =>
        {
            var deck = await db.Decks.FindAsync([id], ct);
            if (deck is null) return Results.NotFound(new { error = "卡组不存在。" });

            db.Decks.Remove(deck);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });
    }
}
