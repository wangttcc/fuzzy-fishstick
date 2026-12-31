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

public sealed record StudyReminderSettings
{
    public bool Enabled { get; init; } = true;
    public string DailySummaryTime { get; init; } = "21:00";
    public int AdvanceMinutes { get; init; }
    public bool EnableSound { get; init; } = true;
    public bool EnableDesktopNotification { get; init; } = true;
}

public sealed record StudyDatePlan
{
    public string Date { get; init; } = string.Empty;
    public string Note { get; init; } = string.Empty;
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
    public StudyReminderSettings Reminder { get; init; } = new();
    public List<StudyDatePlan> DatePlans { get; init; } = [];
    public DateTimeOffset UpdatedAt { get; init; } = DateTimeOffset.UtcNow;
}

public sealed record EffectivePlanTask(
    StudyScheduleTask Task,
    string Source // "weekly" | "date"
);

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
            Reminder = new StudyReminderSettings(),
            DatePlans = [],
            UpdatedAt = now ?? DateTimeOffset.UtcNow
        };
    }

    private static StudyScheduleTask NormalizeTask(StudyScheduleTask task)
    {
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

        return new StudyScheduleTask
        {
            Id = taskId,
            Title = title,
            TimeSlot = timeSlot,
            DurationMinutes = duration,
            DeckId = deckId,
            Mode = mode,
            TargetCount = targetCount,
            Note = note
        };
    }

    private static bool TryParseTimeSlot(string? raw, out string normalized)
    {
        normalized = string.Empty;
        if (string.IsNullOrWhiteSpace(raw)) return true;
        var s = raw.Trim();
        if (TimeOnly.TryParseExact(s, "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out var t))
        {
            normalized = t.ToString("HH:mm", CultureInfo.InvariantCulture);
            return true;
        }
        return false;
    }

    private static StudyReminderSettings NormalizeReminder(StudyReminderSettings? raw)
    {
        if (raw is null) return new StudyReminderSettings();
        var summaryTime = TryParseTimeSlot(raw.DailySummaryTime, out var parsed)
            ? parsed
            : "21:00";

        return new StudyReminderSettings
        {
            Enabled = raw.Enabled,
            DailySummaryTime = summaryTime,
            AdvanceMinutes = Math.Clamp(raw.AdvanceMinutes, 0, 60),
            EnableSound = raw.EnableSound,
            EnableDesktopNotification = raw.EnableDesktopNotification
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

                var normalizedTasks = (day.Tasks ?? [])
                    .Where(t => t is not null)
                    .Select(NormalizeTask)
                    .ToList();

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

        var dateMin = todayLocal.AddDays(-7);
        var dateMax = todayLocal.AddDays(365);
        var datePlanMap = new Dictionary<string, StudyDatePlan>(StringComparer.Ordinal);
        if (raw.DatePlans is not null)
        {
            foreach (var dp in raw.DatePlans)
            {
                if (dp is null || string.IsNullOrWhiteSpace(dp.Date)) continue;
                if (!DateOnly.TryParseExact(
                        dp.Date.Trim(),
                        "yyyy-MM-dd",
                        CultureInfo.InvariantCulture,
                        DateTimeStyles.None,
                        out var parsedDate))
                {
                    continue;
                }
                if (parsedDate < dateMin || parsedDate > dateMax) continue;

                var key = parsedDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
                if (datePlanMap.ContainsKey(key)) continue;

                var note = (dp.Note ?? string.Empty).Trim();
                var tasks = (dp.Tasks ?? [])
                    .Where(t => t is not null)
                    .Select(NormalizeTask)
                    .ToList();

                if (tasks.Count == 0 && string.IsNullOrEmpty(note)) continue;

                datePlanMap[key] = new StudyDatePlan
                {
                    Date = key,
                    Note = note,
                    Tasks = tasks
                };
            }
        }

        var datePlans = datePlanMap.Values
            .OrderBy(p => p.Date, StringComparer.Ordinal)
            .ToList();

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
            Reminder = NormalizeReminder(raw.Reminder),
            DatePlans = datePlans,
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
        var parsedDate = ParseDateOrThrow(dateStr, nameof(dateStr));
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

    public static StudyPlanConfig AddDateTask(
        StudyPlanConfig plan,
        string dateStr,
        StudyScheduleTask task,
        DateOnly todayLocal,
        DateTimeOffset? now = null)
    {
        var parsedDate = ParseDateOrThrow(dateStr, nameof(dateStr));
        var dateKey = parsedDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        var normalizedTask = NormalizeTask(task with { Id = string.IsNullOrWhiteSpace(task.Id) ? Guid.NewGuid().ToString("N")[..10] : task.Id });

        var nextDatePlans = new List<StudyDatePlan>(plan.DatePlans ?? []);
        var idx = nextDatePlans.FindIndex(p => string.Equals(p.Date, dateKey, StringComparison.Ordinal));
        if (idx >= 0)
        {
            var existing = nextDatePlans[idx];
            var tasks = new List<StudyScheduleTask>(existing.Tasks) { normalizedTask };
            nextDatePlans[idx] = existing with { Tasks = tasks };
        }
        else
        {
            nextDatePlans.Add(new StudyDatePlan
            {
                Date = dateKey,
                Note = string.Empty,
                Tasks = [normalizedTask]
            });
        }

        return Normalize(plan with { Enabled = true, DatePlans = nextDatePlans }, todayLocal, now);
    }

    public static StudyPlanConfig RemoveDateTask(
        StudyPlanConfig plan,
        string dateStr,
        string taskId,
        DateOnly todayLocal,
        DateTimeOffset? now = null)
    {
        var parsedDate = ParseDateOrThrow(dateStr, nameof(dateStr));
        if (string.IsNullOrWhiteSpace(taskId))
            throw new ArgumentException("任务 ID 不能为空。", nameof(taskId));

        var dateKey = parsedDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        var tid = taskId.Trim();
        var nextDatePlans = new List<StudyDatePlan>();
        foreach (var dp in plan.DatePlans ?? [])
        {
            if (!string.Equals(dp.Date, dateKey, StringComparison.Ordinal))
            {
                nextDatePlans.Add(dp);
                continue;
            }
            var remaining = dp.Tasks.Where(t => !string.Equals(t.Id, tid, StringComparison.Ordinal)).ToList();
            if (remaining.Count > 0 || !string.IsNullOrWhiteSpace(dp.Note))
                nextDatePlans.Add(dp with { Tasks = remaining });
        }

        var nextCompleted = (plan.CompletedTaskKeys ?? [])
            .Where(k => !string.Equals(k, $"{dateKey}:{tid}", StringComparison.Ordinal))
            .ToList();

        return Normalize(plan with { DatePlans = nextDatePlans, CompletedTaskKeys = nextCompleted }, todayLocal, now);
    }

    public static (StudyPlanConfig Plan, int AddedCount) CarryOverUnfinishedTasks(
        StudyPlanConfig plan,
        string fromDateStr,
        string toDateStr,
        DateOnly todayLocal,
        DateTimeOffset? now = null)
    {
        var fromDate = ParseDateOrThrow(fromDateStr, nameof(fromDateStr));
        var toDate = ParseDateOrThrow(toDateStr, nameof(toDateStr));
        var fromKey = fromDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        var toKey = toDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

        var (_, fromTasks) = GetEffectiveTasksForDate(plan, fromDate);
        var completedSet = (plan.CompletedTaskKeys ?? []).ToHashSet(StringComparer.Ordinal);
        var unfinished = fromTasks
            .Where(x => !completedSet.Contains($"{fromKey}:{x.Task.Id}"))
            .Select(x => x.Task)
            .ToList();

        if (unfinished.Count == 0)
            return (Normalize(plan, todayLocal, now), 0);

        var (_, existingToTasks) = GetEffectiveTasksForDate(plan, toDate);
        var existingSignatures = existingToTasks
            .Select(x => $"{x.Task.Title.Trim().ToLowerInvariant()}|{(x.Task.DeckId ?? string.Empty).Trim().ToLowerInvariant()}|{x.Task.Mode.Trim().ToLowerInvariant()}")
            .ToHashSet(StringComparer.Ordinal);

        var current = plan;
        var added = 0;
        foreach (var task in unfinished)
        {
            var sig = $"{task.Title.Trim().ToLowerInvariant()}|{(task.DeckId ?? string.Empty).Trim().ToLowerInvariant()}|{task.Mode.Trim().ToLowerInvariant()}";
            if (!existingSignatures.Add(sig)) continue;

            var cloned = task with
            {
                Id = Guid.NewGuid().ToString("N")[..10],
                Note = string.IsNullOrWhiteSpace(task.Note) ? $"顺延自 {fromKey}" : task.Note
            };
            current = AddDateTask(current, toKey, cloned, todayLocal, now);
            added++;
        }

        return (current, added);
    }

    public static (bool IsRestDay, List<EffectivePlanTask> Tasks) GetEffectiveTasksForDate(
        StudyPlanConfig plan,
        DateOnly targetDate)
    {
        var isoDay = ToIsoDayOfWeek(targetDate.DayOfWeek);
        var dateKey = targetDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        var weeklyDay = plan.WeeklySchedule.FirstOrDefault(d => d.DayOfWeek == isoDay)
            ?? new StudyScheduleDay { DayOfWeek = isoDay };

        var result = new List<EffectivePlanTask>();
        if (!weeklyDay.IsRestDay)
        {
            foreach (var t in weeklyDay.Tasks ?? [])
                result.Add(new EffectivePlanTask(t, "weekly"));
        }

        var datePlan = (plan.DatePlans ?? [])
            .FirstOrDefault(dp => string.Equals(dp.Date, dateKey, StringComparison.Ordinal));
        if (datePlan is not null)
        {
            foreach (var t in datePlan.Tasks ?? [])
                result.Add(new EffectivePlanTask(t, "date"));
        }

        return (weeklyDay.IsRestDay, result);
    }

    public static TodayPlanSummary BuildTodaySummary(StudyPlanConfig plan, DateOnly todayLocal)
    {
        var isoDay = ToIsoDayOfWeek(todayLocal.DayOfWeek);
        var dateStr = todayLocal.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        var todayDay = plan.WeeklySchedule.FirstOrDefault(d => d.DayOfWeek == isoDay)
            ?? new StudyScheduleDay { DayOfWeek = isoDay };

        var (isRestDay, effectiveTasks) = GetEffectiveTasksForDate(plan, todayLocal);

        var effectiveTarget = isRestDay && effectiveTasks.Count == 0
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
        var totalTasks = effectiveTasks.Count;
        var completedTasks = effectiveTasks.Count(x => completedSet.Contains($"{dateStr}:{x.Task.Id}"));

        return new TodayPlanSummary(
            Date: dateStr,
            DayOfWeek: isoDay,
            IsRestDay: isRestDay,
            EffectiveTargetCount: effectiveTarget,
            CountdownDays: countdownDays,
            TotalTasksCount: totalTasks,
            CompletedTasksCount: completedTasks
        );
    }

    private static DateOnly ParseDateOrThrow(string? dateStr, string paramName)
    {
        if (string.IsNullOrWhiteSpace(dateStr) ||
            !DateOnly.TryParseExact(
                dateStr.Trim(),
                "yyyy-MM-dd",
                CultureInfo.InvariantCulture,
                DateTimeStyles.None,
                out var parsedDate))
        {
            throw new ArgumentException("日期格式必须为 yyyy-MM-dd。", paramName);
        }
        return parsedDate;
    }
}
