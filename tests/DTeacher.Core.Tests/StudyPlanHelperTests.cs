using DTeacher.Core.Entities;

namespace DTeacher.Core.Tests;

public sealed class StudyPlanHelperTests
{
    private readonly DateOnly _today = new(2026, 12, 31); // Thursday (ISO 4)

    [Fact]
    public void CreateDefault_ReturnsSevenDaysDisabled()
    {
        var plan = StudyPlanHelper.CreateDefault();

        Assert.False(plan.Enabled);
        Assert.Equal(7, plan.WeeklySchedule.Count);
        Assert.Equal([1, 2, 3, 4, 5, 6, 7], plan.WeeklySchedule.Select(d => d.DayOfWeek).ToList());
        Assert.Equal(20, plan.DailyTargetCount);
        Assert.Equal(30, plan.DailyMinutesTarget);
        Assert.Empty(plan.CompletedTaskKeys);
    }

    [Fact]
    public void Normalize_ClampsOutOfRangeValuesAndFillsMissingDays()
    {
        var raw = new StudyPlanConfig
        {
            Enabled = true,
            PlanName = "  ",
            TargetDate = "not-a-date",
            DailyTargetCount = 9999,
            DailyMinutesTarget = 1,
            WeeklySchedule =
            [
                new StudyScheduleDay
                {
                    DayOfWeek = 4,
                    DailyTargetCount = 888,
                    Tasks =
                    [
                        new StudyScheduleTask
                        {
                            Id = "",
                            Title = "  ",
                            DurationMinutes = 999,
                            Mode = "invalid_mode",
                            TargetCount = 500
                        }
                    ]
                }
            ],
            CompletedTaskKeys =
            [
                "2026-12-30:t1",
                "2026-12-30:t1", // duplicate
                "2026-09-01:old", // > 90 days ago
                "badkey"
            ]
        };

        var normalized = StudyPlanHelper.Normalize(raw, _today);

        Assert.True(normalized.Enabled);
        Assert.Equal("我的学习计划", normalized.PlanName);
        Assert.Null(normalized.TargetDate);
        Assert.Equal(500, normalized.DailyTargetCount);
        Assert.Equal(5, normalized.DailyMinutesTarget);
        Assert.Equal(7, normalized.WeeklySchedule.Count);

        var thu = normalized.WeeklySchedule.Single(d => d.DayOfWeek == 4);
        Assert.Equal(500, thu.DailyTargetCount);
        var task = Assert.Single(thu.Tasks);
        Assert.False(string.IsNullOrWhiteSpace(task.Id));
        Assert.Equal("学习任务", task.Title);
        Assert.Equal(240, task.DurationMinutes);
        Assert.Equal("Daily", task.Mode);
        Assert.Equal(200, task.TargetCount);

        Assert.Equal(["2026-12-30:t1"], normalized.CompletedTaskKeys);
    }

    [Fact]
    public void ToggleTaskCompletion_AddsAndRemovesTaskKey()
    {
        var plan = StudyPlanHelper.CreateDefault();

        var checkedPlan = StudyPlanHelper.ToggleTaskCompletion(plan, "2026-12-31", "taskA", true, _today);
        Assert.Contains("2026-12-31:taskA", checkedPlan.CompletedTaskKeys);

        var checkedAgain = StudyPlanHelper.ToggleTaskCompletion(checkedPlan, "2026-12-31", "taskA", true, _today);
        Assert.Single(checkedAgain.CompletedTaskKeys);

        var uncheckedPlan = StudyPlanHelper.ToggleTaskCompletion(checkedAgain, "2026-12-31", "taskA", false, _today);
        Assert.DoesNotContain("2026-12-31:taskA", uncheckedPlan.CompletedTaskKeys);
    }

    [Fact]
    public void ToggleTaskCompletion_ThrowsOnInvalidDate()
    {
        var plan = StudyPlanHelper.CreateDefault();
        Assert.Throws<ArgumentException>(() =>
            StudyPlanHelper.ToggleTaskCompletion(plan, "2026/12/31", "taskA", true, _today));
    }

    [Fact]
    public void BuildTodaySummary_HandlesOverrideRestDayAndCountdown()
    {
        var plan = StudyPlanHelper.Normalize(new StudyPlanConfig
        {
            Enabled = true,
            TargetDate = "2027-01-10",
            DailyTargetCount = 20,
            WeeklySchedule =
            [
                new StudyScheduleDay
                {
                    DayOfWeek = 4, // Thursday (_today)
                    IsRestDay = false,
                    DailyTargetCount = 35,
                    Tasks =
                    [
                        new StudyScheduleTask { Id = "t1", Title = "Java" },
                        new StudyScheduleTask { Id = "t2", Title = "Vocab" }
                    ]
                }
            ],
            CompletedTaskKeys = ["2026-12-31:t1"]
        }, _today);

        var summary = StudyPlanHelper.BuildTodaySummary(plan, _today);
        Assert.Equal(4, summary.DayOfWeek);
        Assert.False(summary.IsRestDay);
        Assert.Equal(35, summary.EffectiveTargetCount);
        Assert.Equal(10, summary.CountdownDays);
        Assert.Equal(2, summary.TotalTasksCount);
        Assert.Equal(1, summary.CompletedTasksCount);

        var restPlan = plan with
        {
            TargetDate = "2026-12-31",
            WeeklySchedule =
            [
                new StudyScheduleDay { DayOfWeek = 4, IsRestDay = true, DailyTargetCount = 35 }
            ]
        };
        var restSummary = StudyPlanHelper.BuildTodaySummary(
            StudyPlanHelper.Normalize(restPlan, _today),
            _today);
        Assert.True(restSummary.IsRestDay);
        Assert.Equal(0, restSummary.EffectiveTargetCount);
        Assert.Equal(0, restSummary.CountdownDays);

        var pastPlan = StudyPlanHelper.Normalize(plan with { TargetDate = "2026-12-28" }, _today);
        var pastSummary = StudyPlanHelper.BuildTodaySummary(pastPlan, _today);
        Assert.Equal(-3, pastSummary.CountdownDays);
    }
}
