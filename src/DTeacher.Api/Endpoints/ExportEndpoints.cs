using System.Text;
using System.Text.Json;
using DTeacher.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DTeacher.Api.Endpoints;

public static class ExportEndpoints
{
    public static void MapExportEndpoints(this RouteGroupBuilder api)
    {
        api.MapGet("/export/backup", async (DTeacherDbContext db, string format = "json", CancellationToken ct = default) =>
        {
            var decks = await db.Decks.AsNoTracking().OrderBy(d => d.CreatedAt).ToListAsync(ct);
            var items = await db.KnowledgeItems.AsNoTracking().Include(i => i.MemoryState).OrderBy(i => i.CreatedAt).ToListAsync(ct);
            var logs = await db.ReviewLogs.AsNoTracking().OrderByDescending(r => r.ReviewedAt).Take(1000).ToListAsync(ct);
            var studyPlan = await PlanEndpoints.LoadPlanAsync(db, ct);

            if (string.Equals(format, "markdown", StringComparison.OrdinalIgnoreCase))
            {
                var sb = new StringBuilder();
                sb.AppendLine("# D老师学习助手 — 知识库导出");
                sb.AppendLine($"> 导出时间：{DateTimeOffset.Now:yyyy-MM-dd HH:mm:ss}");
                sb.AppendLine();

                foreach (var deck in decks)
                {
                    sb.AppendLine($"## {deck.Name} ({deck.ModuleType})");
                    if (!string.IsNullOrWhiteSpace(deck.Description))
                        sb.AppendLine($"> {deck.Description}");
                    sb.AppendLine();

                    foreach (var item in items.Where(i => i.DeckId == deck.Id))
                    {
                        sb.AppendLine($"### {item.Title}");
                        sb.AppendLine($"- 状态：{item.MemoryState?.State} | 复习次数：{item.MemoryState?.Reps ?? 0} | 遗忘：{item.MemoryState?.Lapses ?? 0}");
                        sb.AppendLine("```json");
                        sb.AppendLine(item.PayloadJson);
                        sb.AppendLine("```");
                        sb.AppendLine();
                    }
                }

                var bytes = Encoding.UTF8.GetBytes(sb.ToString());
                return Results.File(bytes, "text/markdown; charset=utf-8", $"d_teacher_backup_{DateTime.Now:yyyyMMdd}.md");
            }

            var backup = new
            {
                exportedAt = DateTimeOffset.UtcNow,
                decks,
                items = items.Select(ItemEndpoints.ToItemDto),
                studyPlan,
                recentReviewLogs = logs.Select(l => new
                {
                    l.Id,
                    l.SessionId,
                    l.ItemId,
                    quizType = l.QuizType.ToString(),
                    l.UserAnswer,
                    l.HintUsedCount,
                    l.SuggestedRating,
                    l.FinalRating,
                    l.DurationMs,
                    l.ReviewedAt
                })
            };

            var jsonBytes = JsonSerializer.SerializeToUtf8Bytes(backup, new JsonSerializerOptions
            {
                WriteIndented = true,
                PropertyNamingPolicy = JsonNamingPolicy.CamelCase
            });

            return Results.File(jsonBytes, "application/json; charset=utf-8", $"d_teacher_backup_{DateTime.Now:yyyyMMdd}.json");
        });
    }
}
