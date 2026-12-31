using System.Globalization;

namespace DTeacher.Core.Entities;

public sealed record StudyScheduleTask
{
    public string Id { get; init; } = string.Empty;
    public string Title { get; init; } = string.Empty;
    public string TimeSlot { get; init; } = string.Empty;
    public int DurationMinutes { get; init; } = 20;
    public string? DeckId { get; init; }
    public string Mode { get; init; } = "Daily";
    public int TargetCount { get; init; } = 10;
    public string Note { get; init; } = string.Empty;
}

public sealed record StudyScheduleDay
{
    public int DayOfWeek { get; init; }
    public bool IsRestDay { get; init; }
    public int? DailyTargetCount { get; init; }
    public List<StudyScheduleTask> Tasks { get; init; } = [];
}

public sealed record StudyPlanConfig
{
    public bool Enabled { get; init; }
    public string PlanName { get; init; } = "我的学习计划";
    public string GoalTitle { get; init; } = string.Empty;
    public string? TargetDate { get; init; }
    public int DailyTargetCount { get; init; } = 20;
    public int DailyMinutesTarget { get; init; } = 30;
    public List<StudyScheduleDay> WeeklySchedule { get; init; } = [];
    public List<string> CompletedTaskKeys { get; init; } = [];
    public DateTimeOffset UpdatedAt { get; init; } = DateTimeOffset.UtcNow;
}

public sealed record TodayPlanSummary(
    string Date,
    int DayOfWeek,
    bool IsRestDay,
    int EffectiveTargetCount,
    int? CountdownDays,
    int TotalTasksCount,
    int CompletedTasksCount
);

public static class StudyPlanHelper
{
    private static readonly Dictionary<string, string> ModeMap = new(StringComparer.OrdinalIgnoreCase)
    {
        ["Daily"] = "Daily",
        ["Review"] = "Review",
        ["Cram"] = "Cram",
        ["Interview"] = "Interview",
        ["Feynman"] = "Feynman",
        ["Mistakes"] = "Mistakes"
    };

    public static IReadOnlyCollection<string> AllowedModes => ModeMap.Values;

    public static int ToIsoDayOfWeek(DayOfWeek dow) =>
        dow == DayOfWeek.Sunday ? 7 : (int)dow;

    public static StudyPlanConfig CreateDefault(DateTimeOffset? now = null)
    {
        var days = Enumerable.Range(1, 7)
            .Select(d => new StudyScheduleDay
            {
                DayOfWeek = d,
                IsRestDay = false,
                DailyTargetCount = null,
                Tasks = []
            })
            .ToList();

        return new StudyPlanConfig
        {
            Enabled = false,
            PlanName = "我的学习计划",
            GoalTitle = string.Empty,
            TargetDate = null,
            DailyTargetCount = 20,
            DailyMinutesTarget = 30,
            WeeklySchedule = days,
            CompletedTaskKeys = [],
            UpdatedAt = now ?? DateTimeOffset.UtcNow
        };
    }

    public static StudyPlanConfig Normalize(
        StudyPlanConfig? raw,
        DateOnly todayLocal,
        DateTimeOffset? now = null)
    {
        if (raw is null)
            return CreateDefault(now);

        var timestamp = now ?? DateTimeOffset.UtcNow;

        var normalizedPlanName = string.IsNullOrWhiteSpace(raw.PlanName)
            ? "我的学习计划"
            : raw.PlanName.Trim();
        var normalizedGoalTitle = (raw.GoalTitle ?? string.Empty).Trim();

        string? normalizedTargetDate = null;
        if (!string.IsNullOrWhiteSpace(raw.TargetDate) &&
            DateOnly.TryParseExact(
                raw.TargetDate.Trim(),
                "yyyy-MM-dd",
                CultureInfo.InvariantCulture,
                DateTimeStyles.None,
                out var parsedTarget))
        {
            normalizedTargetDate = parsedTarget.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        }

        var dayLookup = new Dictionary<int, StudyScheduleDay>();
        if (raw.WeeklySchedule is not null)
        {
            foreach (var day in raw.WeeklySchedule)
            {
                if (day is null || day.DayOfWeek < 1 || day.DayOfWeek > 7)
                    continue;
                if (dayLookup.ContainsKey(day.DayOfWeek))
                    continue;

                var normalizedTasks = new List<StudyScheduleTask>();
                if (day.Tasks is not null)
                {
                    foreach (var task in day.Tasks)
                    {
                        if (task is null) continue;
                        var taskId = string.IsNullOrWhiteSpace(task.Id)
                            ? Guid.NewGuid().ToString("N")[..10]
                            : task.Id.Trim();
                        var title = string.IsNullOrWhiteSpace(task.Title)
                            ? "学习任务"
                            : task.Title.Trim();
                        var timeSlot = (task.TimeSlot ?? string.Empty).Trim();
                        var duration = Math.Clamp(task.DurationMinutes <= 0 ? 20 : task.DurationMinutes, 5, 240);
                        var deckId = string.IsNullOrWhiteSpace(task.DeckId) ? null : task.DeckId.Trim();
                        var mode = !string.IsNullOrWhiteSpace(task.Mode) && ModeMap.TryGetValue(task.Mode.Trim(), out var canonicalMode)
                            ? canonicalMode
                            : "Daily";
                        var targetCount = Math.Clamp(task.TargetCount <= 0 ? 10 : task.TargetCount, 1, 200);
                        var note = (task.Note ?? string.Empty).Trim();

                        normalizedTasks.Add(new StudyScheduleTask
                        {
                            Id = taskId,
                            Title = title,
                            TimeSlot = timeSlot,
                            DurationMinutes = duration,
                            DeckId = deckId,
                            Mode = mode,
                            TargetCount = targetCount,
                            Note = note
                        });
                    }
                }

                int? dayTarget = day.DailyTargetCount.HasValue
                    ? Math.Clamp(day.DailyTargetCount.Value, 1, 500)
                    : null;

                dayLookup[day.DayOfWeek] = new StudyScheduleDay
                {
                    DayOfWeek = day.DayOfWeek,
                    IsRestDay = day.IsRestDay,
                    DailyTargetCount = dayTarget,
                    Tasks = normalizedTasks
                };
            }
        }

        var weekly = Enumerable.Range(1, 7)
            .Select(d => dayLookup.TryGetValue(d, out var existing)
                ? existing
                : new StudyScheduleDay
                {
                    DayOfWeek = d,
                    IsRestDay = false,
                    DailyTargetCount = null,
                    Tasks = []
                })
            .ToList();

        var cutoffDate = todayLocal.AddDays(-90);
        var seenKeys = new HashSet<string>(StringComparer.Ordinal);
        var completedKeys = new List<string>();
        if (raw.CompletedTaskKeys is not null)
        {
            foreach (var rawKey in raw.CompletedTaskKeys)
            {
                if (string.IsNullOrWhiteSpace(rawKey)) continue;
                var key = rawKey.Trim();
                var colonIdx = key.IndexOf(':');
                if (colonIdx <= 0 || colonIdx == key.Length - 1) continue;

                var datePart = key[..colonIdx];
                if (!DateOnly.TryParseExact(
                        datePart,
                        "yyyy-MM-dd",
                        CultureInfo.InvariantCulture,
                        DateTimeStyles.None,
                        out var keyDate))
                {
                    continue;
                }

                if (keyDate < cutoffDate) continue;
                if (seenKeys.Add(key))
                    completedKeys.Add(key);
            }
        }

        return new StudyPlanConfig
        {
            Enabled = raw.Enabled,
            PlanName = normalizedPlanName,
            GoalTitle = normalizedGoalTitle,
            TargetDate = normalizedTargetDate,
            DailyTargetCount = Math.Clamp(raw.DailyTargetCount <= 0 ? 20 : raw.DailyTargetCount, 1, 500),
            DailyMinutesTarget = Math.Clamp(raw.DailyMinutesTarget <= 0 ? 30 : raw.DailyMinutesTarget, 5, 600),
            WeeklySchedule = weekly,
            CompletedTaskKeys = completedKeys,
            UpdatedAt = timestamp
        };
    }

    public static StudyPlanConfig ToggleTaskCompletion(
        StudyPlanConfig plan,
        string dateStr,
        string taskId,
        bool completed,
        DateOnly todayLocal,
        DateTimeOffset? now = null)
    {
        if (string.IsNullOrWhiteSpace(dateStr) ||
            !DateOnly.TryParseExact(
                dateStr.Trim(),
                "yyyy-MM-dd",
                CultureInfo.InvariantCulture,
                DateTimeStyles.None,
                out var parsedDate))
        {
            throw new ArgumentException("日期格式必须为 yyyy-MM-dd。", nameof(dateStr));
        }

        if (string.IsNullOrWhiteSpace(taskId))
            throw new ArgumentException("任务 ID 不能为空。", nameof(taskId));

        var key = $"{parsedDate:yyyy-MM-dd}:{taskId.Trim()}";
        var nextKeys = new List<string>(plan.CompletedTaskKeys ?? []);
        if (completed)
        {
            if (!nextKeys.Contains(key, StringComparer.Ordinal))
                nextKeys.Add(key);
        }
        else
        {
            nextKeys.RemoveAll(k => string.Equals(k, key, StringComparison.Ordinal));
        }

        return Normalize(plan with { CompletedTaskKeys = nextKeys }, todayLocal, now);
    }

    public static TodayPlanSummary BuildTodaySummary(StudyPlanConfig plan, DateOnly todayLocal)
    {
        var isoDay = ToIsoDayOfWeek(todayLocal.DayOfWeek);
        var dateStr = todayLocal.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        var todayDay = plan.WeeklySchedule.FirstOrDefault(d => d.DayOfWeek == isoDay)
            ?? new StudyScheduleDay { DayOfWeek = isoDay };

        var effectiveTarget = todayDay.IsRestDay
            ? 0
            : (todayDay.DailyTargetCount ?? plan.DailyTargetCount);

        int? countdownDays = null;
        if (!string.IsNullOrWhiteSpace(plan.TargetDate) &&
            DateOnly.TryParseExact(
                plan.TargetDate.Trim(),
                "yyyy-MM-dd",
                CultureInfo.InvariantCulture,
                DateTimeStyles.None,
                out var parsedTarget))
        {
            countdownDays = parsedTarget.DayNumber - todayLocal.DayNumber;
        }

        var completedSet = (plan.CompletedTaskKeys ?? [])
            .ToHashSet(StringComparer.Ordinal);
        var totalTasks = todayDay.Tasks.Count;
        var completedTasks = todayDay.Tasks.Count(t => completedSet.Contains($"{dateStr}:{t.Id}"));

        return new TodayPlanSummary(
            Date: dateStr,
            DayOfWeek: isoDay,
            IsRestDay: todayDay.IsRestDay,
            EffectiveTargetCount: effectiveTarget,
            CountdownDays: countdownDays,
            TotalTasksCount: totalTasks,
            CompletedTasksCount: completedTasks
        );
    }
}
