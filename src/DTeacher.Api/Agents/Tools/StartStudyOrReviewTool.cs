using System.Text.Json;
using DTeacher.Core.Agents;
using DTeacher.Core.Entities;
using DTeacher.Core.Services;
using DTeacher.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DTeacher.Api.Agents.Tools;

public sealed class StartStudyOrReviewTool(
    DTeacherDbContext db,
    SessionOrchestrator orchestrator) : IAgentTool
{
    public string Name => "start_study_or_review";
    public string DisplayName => "生成学习任务";
    public string Description => "为用户创建可直接点击跳转的「抽查会话」或「自由复习入口」行动卡。";
    public string ParametersSchemaJson =>
        """
        {
          "type": "object",
          "properties": {
            "actionType": { "type": "string", "enum": ["quiz", "review"], "description": "quiz=创建抽查会话, review=打开自由复习/速览页" },
            "label": { "type": "string", "description": "简洁的按钮文案，例如：开始 10 题抽查" },
            "deckId": { "type": "string", "description": "可选，指定卡组 ID" },
            "itemIds": { "type": "array", "items": { "type": "string" }, "description": "可选，指定要抽查的知识点 ID 列表" },
            "mode": { "type": "string", "enum": ["Daily", "Cram", "Interview", "Feynman"], "description": "抽查模式，默认 Daily" },
            "mistakesOnly": { "type": "boolean", "description": "是否仅针对错题本" },
            "limit": { "type": "integer", "description": "题量上限，默认 10，最大 30" }
          },
          "required": ["actionType"]
        }
        """;

    public async Task<AgentToolExecutionResult> ExecuteAsync(string argumentsJson, CancellationToken ct = default)
    {
        var actionType = "quiz";
        string? label = null;
        string? deckId = null;
        List<string> itemIds = [];
        var mode = StudyMode.Daily;
        var mistakesOnly = false;
        var limit = 10;

        try
        {
            using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(argumentsJson) ? "{}" : argumentsJson);
            var root = doc.RootElement;
            if (root.TryGetProperty("actionType", out var at) && at.ValueKind == JsonValueKind.String)
                actionType = at.GetString()?.Trim().ToLowerInvariant() == "review" ? "review" : "quiz";
            if (root.TryGetProperty("label", out var lb) && lb.ValueKind == JsonValueKind.String)
                label = string.IsNullOrWhiteSpace(lb.GetString()) ? null : lb.GetString()!.Trim();
            if (root.TryGetProperty("deckId", out var dp) && dp.ValueKind == JsonValueKind.String)
                deckId = string.IsNullOrWhiteSpace(dp.GetString()) ? null : dp.GetString()!.Trim();
            if (root.TryGetProperty("mode", out var mp) && mp.ValueKind == JsonValueKind.String &&
                Enum.TryParse<StudyMode>(mp.GetString(), ignoreCase: true, out var parsedMode))
                mode = parsedMode;
            if (root.TryGetProperty("mistakesOnly", out var mo) && (mo.ValueKind == JsonValueKind.True || mo.ValueKind == JsonValueKind.False))
                mistakesOnly = mo.GetBoolean();
            if (root.TryGetProperty("limit", out var lp) && lp.ValueKind == JsonValueKind.Number && lp.TryGetInt32(out var lv))
                limit = Math.Clamp(lv, 1, 30);
            if (root.TryGetProperty("itemIds", out var ip) && ip.ValueKind == JsonValueKind.Array)
            {
                itemIds = ip.EnumerateArray()
                    .Where(e => e.ValueKind == JsonValueKind.String)
                    .Select(e => e.GetString()?.Trim() ?? string.Empty)
                    .Where(s => !string.IsNullOrEmpty(s))
                    .Distinct(StringComparer.Ordinal)
                    .ToList();
            }
        }
        catch
        {
            // keep defaults
        }

        if (actionType == "review")
        {
            var queryParts = new List<string>();
            if (mistakesOnly) queryParts.Add("mistakesOnly=1");
            else if (!string.IsNullOrWhiteSpace(deckId)) queryParts.Add($"deckId={Uri.EscapeDataString(deckId)}");

            var path = queryParts.Count > 0 ? $"/review?{string.Join("&", queryParts)}" : "/review";
            var actionLabel = label ?? (mistakesOnly ? "去速览错题" : "进入自由复习");
            var action = new AgentClientAction("navigate", actionLabel, path, mistakesOnly ? "错题速览" : "自由复习");

            return new AgentToolExecutionResult(
                JsonSerializer.Serialize(new { ok = true, actionType = "review", targetPath = path, label = actionLabel }),
                action);
        }

        var now = DateTimeOffset.UtcNow;
        var query = db.KnowledgeItems
            .AsNoTracking()
            .Include(i => i.MemoryState)
            .AsQueryable();

        if (!string.IsNullOrWhiteSpace(deckId))
            query = query.Where(i => i.DeckId == deckId);

        if (itemIds.Count > 0)
            query = query.Where(i => itemIds.Contains(i.Id));

        var items = await query.ToListAsync(ct);
        if (items.Count == 0)
        {
            return new AgentToolExecutionResult(
                JsonSerializer.Serialize(new { ok = false, error = "当前筛选条件下没有可抽查的知识点。" }));
        }

        var ids = items.Select(i => i.Id).ToList();
        var rawRatings = await db.ReviewLogs
            .AsNoTracking()
            .Where(r => ids.Contains(r.ItemId))
            .Select(r => new { r.ItemId, r.FinalRating, r.EvaluationJson, r.ReviewedAt })
            .ToListAsync(ct);

        if (mistakesOnly)
        {
            var logsByItem = rawRatings
                .GroupBy(r => r.ItemId, StringComparer.Ordinal)
                .ToDictionary(
                    g => g.Key,
                    g => g.OrderByDescending(x => x.ReviewedAt)
                        .Select(x =>
                        {
                            var (score, fallback) = MistakePolicy.ParseEvaluationSummary(x.EvaluationJson);
                            return new ReviewHistoryEntry(x.FinalRating, score, fallback, x.ReviewedAt);
                        })
                        .ToList(),
                    StringComparer.Ordinal);

            items = items
                .Where(i => MistakePolicy.Evaluate(
                    i.MemoryState?.State ?? MemoryStage.New,
                    i.MemoryState?.Lapses ?? 0,
                    logsByItem.GetValueOrDefault(i.Id) ?? []).IsActiveMistake)
                .ToList();

            if (items.Count == 0)
            {
                return new AgentToolExecutionResult(
                    JsonSerializer.Serialize(new { ok = false, error = "当前没有待强化错题。" }));
            }
        }

        var lastRatings = rawRatings
            .GroupBy(r => r.ItemId, StringComparer.Ordinal)
            .ToDictionary(g => g.Key, g => (int?)g.OrderByDescending(x => x.ReviewedAt).First().FinalRating);

        var candidates = items.Select(i =>
        {
            var ms = i.MemoryState;
            return new QueueCandidate(
                i.Id,
                i.DeckId,
                ms?.State ?? MemoryStage.New,
                ms?.DueAt ?? now,
                ms?.LastReviewAt,
                i.CreatedAt,
                ms?.Lapses ?? 0,
                lastRatings.GetValueOrDefault(i.Id));
        });

        var queue = orchestrator.BuildQueue(candidates, mode, limit, limit, now);
        if (queue.Count == 0)
            queue = orchestrator.BuildQueue(candidates, StudyMode.Cram, limit, limit, now);

        var session = new StudySession
        {
            Id = Guid.NewGuid().ToString("N"),
            Mode = mode,
            DeckId = deckId,
            FilterJson = JsonSerializer.Serialize(new { source = "agent", mistakesOnly, limit }),
            QueueJson = JsonSerializer.Serialize(queue),
            TotalCount = queue.Count,
            CompletedCount = 0,
            StartedAt = now
        };

        db.StudySessions.Add(session);
        await db.SaveChangesAsync(ct);

        var quizPath = $"/study/{session.Id}";
        var quizLabel = label ?? $"开始 {queue.Count} 题抽查";
        var quizAction = new AgentClientAction("navigate", quizLabel, quizPath, $"共 {queue.Count} 题");

        return new AgentToolExecutionResult(
            JsonSerializer.Serialize(new
            {
                ok = true,
                actionType = "quiz",
                sessionId = session.Id,
                count = queue.Count,
                mode = mode.ToString(),
                targetPath = quizPath
            }),
            quizAction);
    }
}
