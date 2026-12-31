using System.Text.Json;
using DTeacher.Api.Endpoints;
using DTeacher.Core.Agents;
using DTeacher.Core.Entities;
using DTeacher.Core.Services;
using DTeacher.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DTeacher.Api.Agents.Tools;

public sealed class GetStudyOverviewTool(DTeacherDbContext db) : IAgentTool
{
    public string Name => "get_study_overview";
    public string DisplayName => "查询学习概览";
    public string Description => "查询今日待复习数、新卡总数、今日已完成、连续打卡、各卡组统计及薄弱标签排行榜。";
    public string ParametersSchemaJson => """{"type":"object","properties":{}}""";

    public async Task<AgentToolExecutionResult> ExecuteAsync(string argumentsJson, CancellationToken ct = default)
    {
        var now = DateTimeOffset.UtcNow;
        var todayLocal = DateTimeOffset.Now.Date;

        var decks = await db.Decks
            .AsNoTracking()
            .Select(d => new { d.Id, d.Name, d.ModuleType })
            .ToListAsync(ct);

        var items = await db.KnowledgeItems
            .AsNoTracking()
            .Include(i => i.MemoryState)
            .Select(i => new
            {
                i.Id,
                i.DeckId,
                i.TagsJson,
                State = i.MemoryState != null ? i.MemoryState.State : MemoryStage.New,
                DueAt = i.MemoryState != null ? i.MemoryState.DueAt : now,
                Lapses = i.MemoryState != null ? i.MemoryState.Lapses : 0
            })
            .ToListAsync(ct);

        var logs = await db.ReviewLogs
            .AsNoTracking()
            .Select(r => new { r.ItemId, r.FinalRating, r.EvaluationJson, r.ReviewedAt })
            .ToListAsync(ct);

        var dueToday = items.Count(i => i.State != MemoryStage.New && i.DueAt <= now);
        var newTotal = items.Count(i => i.State == MemoryStage.New);
        var relearningCount = items.Count(i => i.State == MemoryStage.Relearning);

        var countByDate = logs
            .GroupBy(l => l.ReviewedAt.ToLocalTime().Date)
            .ToDictionary(g => g.Key, g => g.Count());
        var completedToday = countByDate.GetValueOrDefault(todayLocal, 0);

        var streak = 0;
        for (var d = 0; d < 90; d++)
        {
            var date = todayLocal.AddDays(-d);
            if (countByDate.GetValueOrDefault(date, 0) > 0) streak++;
            else if (d > 0) break;
        }

        var logsByItem = logs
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

        var tagCounts = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        var activeMistakeCount = 0;
        foreach (var it in items)
        {
            var status = MistakePolicy.Evaluate(it.State, it.Lapses, logsByItem.GetValueOrDefault(it.Id) ?? []);
            if (!status.IsActiveMistake) continue;
            activeMistakeCount++;
            foreach (var tag in ParseTags(it.TagsJson))
                tagCounts[tag] = tagCounts.GetValueOrDefault(tag, 0) + 1;
        }

        var weakTags = tagCounts
            .OrderByDescending(kv => kv.Value)
            .Take(8)
            .Select(kv => new { tag = kv.Key, count = kv.Value })
            .ToList();

        var deckStats = decks.Select(d =>
        {
            var di = items.Where(i => i.DeckId == d.Id).ToList();
            return new
            {
                id = d.Id,
                name = d.Name,
                moduleType = d.ModuleType,
                total = di.Count,
                due = di.Count(i => i.State != MemoryStage.New && i.DueAt <= now),
                newCount = di.Count(i => i.State == MemoryStage.New)
            };
        }).ToList();

        var plan = await PlanEndpoints.LoadPlanAsync(db, ct);
        object? studyPlanSummary = null;
        if (plan.Enabled)
        {
            var todayDate = DateOnly.FromDateTime(todayLocal);
            var tomorrowDate = todayDate.AddDays(1);
            var summary = StudyPlanHelper.BuildTodaySummary(plan, todayDate);
            var (_, todayEffective) = StudyPlanHelper.GetEffectiveTasksForDate(plan, todayDate);
            var (_, tomorrowEffective) = StudyPlanHelper.GetEffectiveTasksForDate(plan, tomorrowDate);
            var completedSet = plan.CompletedTaskKeys.ToHashSet(StringComparer.Ordinal);
            var todayTasks = todayEffective.Select(x => new
            {
                x.Task.Id,
                x.Task.Title,
                x.Task.TimeSlot,
                x.Task.DurationMinutes,
                x.Task.DeckId,
                x.Task.Mode,
                x.Task.TargetCount,
                x.Source,
                completed = completedSet.Contains($"{summary.Date}:{x.Task.Id}")
            }).ToList();

            var tomorrowTasks = tomorrowEffective.Select(x => new
            {
                x.Task.Id,
                x.Task.Title,
                x.Task.TimeSlot,
                x.Task.Mode,
                x.Task.TargetCount,
                x.Source
            }).ToList();

            studyPlanSummary = new
            {
                plan.PlanName,
                plan.GoalTitle,
                plan.TargetDate,
                summary.CountdownDays,
                summary.IsRestDay,
                summary.EffectiveTargetCount,
                summary.TotalTasksCount,
                summary.CompletedTasksCount,
                todayTasks,
                tomorrowTasks
            };
        }

        var output = JsonSerializer.Serialize(new
        {
            dueToday,
            newTotal,
            relearningCount,
            activeMistakeCount,
            totalItems = items.Count,
            completedToday,
            streakDays = streak,
            weakTags,
            decks = deckStats,
            studyPlan = studyPlanSummary
        });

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
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToList();
        }
        catch
        {
            return [];
        }
    }
}
