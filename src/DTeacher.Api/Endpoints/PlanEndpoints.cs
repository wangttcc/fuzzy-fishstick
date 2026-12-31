using System.Text.Json;
using DTeacher.Core.Entities;
using DTeacher.Infrastructure.Persistence;

namespace DTeacher.Api.Endpoints;

public sealed record TogglePlanTaskRequest(
    string Date,
    string TaskId,
    bool Completed
);

public sealed record AddDateTaskRequest(
    string Date,
    StudyScheduleTask Task
);

public sealed record CarryOverTasksRequest(
    string FromDate,
    string ToDate
);

public static class PlanEndpoints
{
    public const string StudyPlanKey = "study_plan";

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true
    };

    public static void MapPlanEndpoints(this RouteGroupBuilder api)
    {
        api.MapGet("/plan", async (DTeacherDbContext db, CancellationToken ct) =>
        {
            var plan = await LoadPlanAsync(db, ct);
            return Results.Ok(plan);
        });

        api.MapPut("/plan", async (
            StudyPlanConfig req,
            DTeacherDbContext db,
            CancellationToken ct) =>
        {
            var now = DateTimeOffset.UtcNow;
            var todayLocal = DateOnly.FromDateTime(DateTimeOffset.Now.Date);
            var normalized = StudyPlanHelper.Normalize(req, todayLocal, now);
            await SavePlanAsync(db, normalized, now, ct);
            return Results.Ok(normalized);
        });

        api.MapPost("/plan/toggle-task", async (
            TogglePlanTaskRequest req,
            DTeacherDbContext db,
            CancellationToken ct) =>
        {
            var now = DateTimeOffset.UtcNow;
            var todayLocal = DateOnly.FromDateTime(DateTimeOffset.Now.Date);
            var current = await LoadPlanAsync(db, ct);

            StudyPlanConfig updated;
            try
            {
                updated = StudyPlanHelper.ToggleTaskCompletion(
                    current, req.Date, req.TaskId, req.Completed, todayLocal, now);
            }
            catch (ArgumentException ex)
            {
                return Results.BadRequest(new { error = ex.Message });
            }

            await SavePlanAsync(db, updated, now, ct);
            return Results.Ok(updated);
        });

        api.MapPost("/plan/date-tasks", async (
            AddDateTaskRequest req,
            DTeacherDbContext db,
            CancellationToken ct) =>
        {
            var now = DateTimeOffset.UtcNow;
            var todayLocal = DateOnly.FromDateTime(DateTimeOffset.Now.Date);
            var current = await LoadPlanAsync(db, ct);

            StudyPlanConfig updated;
            try
            {
                updated = StudyPlanHelper.AddDateTask(current, req.Date, req.Task, todayLocal, now);
            }
            catch (ArgumentException ex)
            {
                return Results.BadRequest(new { error = ex.Message });
            }

            await SavePlanAsync(db, updated, now, ct);
            return Results.Ok(updated);
        });

        api.MapDelete("/plan/date-tasks/{date}/{taskId}", async (
            string date,
            string taskId,
            DTeacherDbContext db,
            CancellationToken ct) =>
        {
            var now = DateTimeOffset.UtcNow;
            var todayLocal = DateOnly.FromDateTime(DateTimeOffset.Now.Date);
            var current = await LoadPlanAsync(db, ct);

            StudyPlanConfig updated;
            try
            {
                updated = StudyPlanHelper.RemoveDateTask(current, date, taskId, todayLocal, now);
            }
            catch (ArgumentException ex)
            {
                return Results.BadRequest(new { error = ex.Message });
            }

            await SavePlanAsync(db, updated, now, ct);
            return Results.Ok(updated);
        });

        api.MapPost("/plan/carry-over", async (
            CarryOverTasksRequest req,
            DTeacherDbContext db,
            CancellationToken ct) =>
        {
            var now = DateTimeOffset.UtcNow;
            var todayLocal = DateOnly.FromDateTime(DateTimeOffset.Now.Date);
            var current = await LoadPlanAsync(db, ct);

            StudyPlanConfig updated;
            int addedCount;
            try
            {
                (updated, addedCount) = StudyPlanHelper.CarryOverUnfinishedTasks(
                    current, req.FromDate, req.ToDate, todayLocal, now);
            }
            catch (ArgumentException ex)
            {
                return Results.BadRequest(new { error = ex.Message });
            }

            await SavePlanAsync(db, updated, now, ct);
            return Results.Ok(new { plan = updated, addedCount });
        });
    }

    internal static async Task<StudyPlanConfig> LoadPlanAsync(DTeacherDbContext db, CancellationToken ct)
    {
        var todayLocal = DateOnly.FromDateTime(DateTimeOffset.Now.Date);
        var entity = await db.AppSettings.FindAsync([StudyPlanKey], ct);
        if (entity is null || string.IsNullOrWhiteSpace(entity.ValueJson))
            return StudyPlanHelper.CreateDefault();

        try
        {
            var parsed = JsonSerializer.Deserialize<StudyPlanConfig>(entity.ValueJson, JsonOptions);
            return StudyPlanHelper.Normalize(parsed, todayLocal, parsed?.UpdatedAt ?? entity.UpdatedAt);
        }
        catch
        {
            return StudyPlanHelper.CreateDefault();
        }
    }

    private static async Task SavePlanAsync(
        DTeacherDbContext db,
        StudyPlanConfig plan,
        DateTimeOffset now,
        CancellationToken ct)
    {
        var json = JsonSerializer.Serialize(plan, JsonOptions);
        var entity = await db.AppSettings.FindAsync([StudyPlanKey], ct);
        if (entity is null)
        {
            db.AppSettings.Add(new AppSetting
            {
                Key = StudyPlanKey,
                ValueJson = json,
                UpdatedAt = now
            });
        }
        else
        {
            entity.ValueJson = json;
            entity.UpdatedAt = now;
        }
        await db.SaveChangesAsync(ct);
    }
}
