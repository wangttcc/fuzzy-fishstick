using System.Text.Json;
using DTeacher.Core.Agents;
using DTeacher.Core.Entities;
using DTeacher.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DTeacher.Api.Agents.Tools;

public sealed class SearchItemsTool(DTeacherDbContext db) : IAgentTool
{
    public string Name => "search_items";
    public string DisplayName => "搜索知识题库";
    public string Description => "按关键词、卡组 ID 或记忆状态（New/Learning/Review/Relearning）搜索知识点。";
    public string ParametersSchemaJson =>
        """
        {
          "type": "object",
          "properties": {
            "keyword": { "type": "string", "description": "可选，搜索标题或内容" },
            "deckId": { "type": "string", "description": "可选，按卡组 ID 筛选" },
            "state": { "type": "string", "description": "可选，记忆状态: New | Learning | Review | Relearning" },
            "limit": { "type": "integer", "description": "返回上限，默认 10，最大 20" }
          }
        }
        """;

    public async Task<AgentToolExecutionResult> ExecuteAsync(string argumentsJson, CancellationToken ct = default)
    {
        string? keyword = null;
        string? deckId = null;
        string? stateStr = null;
        var limit = 10;

        try
        {
            using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(argumentsJson) ? "{}" : argumentsJson);
            var root = doc.RootElement;
            if (root.TryGetProperty("keyword", out var kp) && kp.ValueKind == JsonValueKind.String)
                keyword = string.IsNullOrWhiteSpace(kp.GetString()) ? null : kp.GetString()!.Trim();
            if (root.TryGetProperty("deckId", out var dp) && dp.ValueKind == JsonValueKind.String)
                deckId = string.IsNullOrWhiteSpace(dp.GetString()) ? null : dp.GetString()!.Trim();
            if (root.TryGetProperty("state", out var sp) && sp.ValueKind == JsonValueKind.String)
                stateStr = string.IsNullOrWhiteSpace(sp.GetString()) ? null : sp.GetString()!.Trim();
            if (root.TryGetProperty("limit", out var lp) && lp.ValueKind == JsonValueKind.Number && lp.TryGetInt32(out var lv))
                limit = Math.Clamp(lv, 1, 20);
        }
        catch
        {
            // keep defaults
        }

        var query = db.KnowledgeItems
            .AsNoTracking()
            .Include(i => i.MemoryState)
            .Include(i => i.Deck)
            .AsQueryable();

        if (!string.IsNullOrWhiteSpace(deckId))
            query = query.Where(i => i.DeckId == deckId);

        if (!string.IsNullOrWhiteSpace(keyword))
            query = query.Where(i => i.Title.Contains(keyword) || i.PayloadJson.Contains(keyword));

        if (!string.IsNullOrWhiteSpace(stateStr) && Enum.TryParse<MemoryStage>(stateStr, ignoreCase: true, out var st))
            query = query.Where(i => (i.MemoryState != null ? i.MemoryState.State : MemoryStage.New) == st);

        var items = await query
            .OrderByDescending(i => i.MemoryState != null ? i.MemoryState.Lapses : 0)
            .ThenBy(i => i.MemoryState != null ? i.MemoryState.DueAt : i.CreatedAt)
            .Take(limit)
            .ToListAsync(ct);

        var results = items.Select(i => new
        {
            id = i.Id,
            title = i.Title,
            deckId = i.DeckId,
            deckName = i.Deck?.Name ?? "",
            moduleType = i.ModuleType,
            state = (i.MemoryState?.State ?? MemoryStage.New).ToString(),
            lapses = i.MemoryState?.Lapses ?? 0,
            tags = ParseTags(i.TagsJson)
        }).ToList();

        var output = JsonSerializer.Serialize(new { totalReturned = results.Count, items = results });
        return new AgentToolExecutionResult(output);
    }

    private static List<string> ParseTags(string? tagsJson)
    {
        if (string.IsNullOrWhiteSpace(tagsJson)) return [];
        try
        {
            return (JsonSerializer.Deserialize<List<string>>(tagsJson) ?? [])
                .Where(t => !string.IsNullOrWhiteSpace(t))
                .Select(t => t.Trim())
                .ToList();
        }
        catch
        {
            return [];
        }
    }
}
