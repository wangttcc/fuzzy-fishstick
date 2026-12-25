using System.Text.Json;
using DTeacher.Core.Entities;
using DTeacher.Core.Services;
using DTeacher.Infrastructure.Persistence;

namespace DTeacher.Api.Endpoints;

public sealed record UpdateSettingsRequest(
    int? DailyNewLimit,
    double? TargetRetention,
    bool? UseReasonerForFollowup,
    bool? EnableTts
);

public static class SettingsEndpoints
{
    private const string SettingsKey = "user_preferences";

    public static void MapSettingsEndpoints(this RouteGroupBuilder api)
    {
        api.MapGet("/settings", async (
            DTeacherDbContext db,
            IDeepSeekConfigService deepSeekConfig,
            CancellationToken ct) =>
        {
            var entity = await db.AppSettings.FindAsync([SettingsKey], ct);
            var prefs = entity is not null
                ? ParsePreferences(entity.ValueJson)
                : new { dailyNewLimit = 20, targetRetention = 0.9, useReasonerForFollowup = false, enableTts = true };

            var ai = await deepSeekConfig.GetPublicConfigAsync(ct);
            // NEVER expose any ApiKey value
            return Results.Ok(new
            {
                preferences = prefs,
                ai
            });
        });

        api.MapPut("/settings/deepseek", async (
            DeepSeekConfigUpdateRequest req,
            IDeepSeekConfigService deepSeekConfig,
            CancellationToken ct) =>
        {
            var saved = await deepSeekConfig.SaveConfigAsync(req, ct);
            return Results.Ok(saved);
        });

        api.MapGet("/settings/deepseek/balance", async (
            IDeepSeekConfigService deepSeekConfig,
            CancellationToken ct) =>
        {
            var balance = await deepSeekConfig.GetBalanceAsync(ct);
            return Results.Ok(balance);
        });

        api.MapGet("/settings/deepseek/usage", async (
            IDeepSeekConfigService deepSeekConfig,
            CancellationToken ct) =>
        {
            var summary = await deepSeekConfig.GetUsageSummaryAsync(ct);
            return Results.Ok(summary);
        });

        api.MapDelete("/settings/deepseek/usage", async (
            IDeepSeekConfigService deepSeekConfig,
            CancellationToken ct) =>
        {
            await deepSeekConfig.ClearUsageLogsAsync(ct);
            return Results.NoContent();
        });

        api.MapPut("/settings", async (
            UpdateSettingsRequest req,
            DTeacherDbContext db,
            CancellationToken ct) =>
        {
            var existing = await db.AppSettings.FindAsync([SettingsKey], ct);
            var current = existing is not null
                ? JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(existing.ValueJson) ?? []
                : [];

            var merged = new
            {
                dailyNewLimit = req.DailyNewLimit ?? GetInt(current, "dailyNewLimit", 20),
                targetRetention = Math.Clamp(req.TargetRetention ?? GetDouble(current, "targetRetention", 0.9), 0.7, 0.99),
                useReasonerForFollowup = req.UseReasonerForFollowup ?? GetBool(current, "useReasonerForFollowup", false),
                enableTts = req.EnableTts ?? GetBool(current, "enableTts", true)
            };

            var json = JsonSerializer.Serialize(merged);
            if (existing is null)
            {
                db.AppSettings.Add(new AppSetting
                {
                    Key = SettingsKey,
                    ValueJson = json,
                    UpdatedAt = DateTimeOffset.UtcNow
                });
            }
            else
            {
                existing.ValueJson = json;
                existing.UpdatedAt = DateTimeOffset.UtcNow;
            }

            await db.SaveChangesAsync(ct);
            return Results.Ok(merged);
        });

        api.MapPost("/settings/test-ai", async (IAiRouter aiRouter, CancellationToken ct) =>
        {
            var result = await aiRouter.TestConnectionAsync(ct);
            return Results.Ok(result);
        });
    }

    private static object ParsePreferences(string json)
    {
        try
        {
            return JsonSerializer.Deserialize<JsonElement>(json);
        }
        catch
        {
            return new { dailyNewLimit = 20, targetRetention = 0.9, useReasonerForFollowup = false, enableTts = true };
        }
    }

    private static int GetInt(Dictionary<string, JsonElement> d, string k, int fallback) =>
        d.TryGetValue(k, out var v) && v.TryGetInt32(out var r) ? r : fallback;

    private static double GetDouble(Dictionary<string, JsonElement> d, string k, double fallback) =>
        d.TryGetValue(k, out var v) && v.TryGetDouble(out var r) ? r : fallback;

    private static bool GetBool(Dictionary<string, JsonElement> d, string k, bool fallback) =>
        d.TryGetValue(k, out var v) && (v.ValueKind == JsonValueKind.True || v.ValueKind == JsonValueKind.False)
            ? v.GetBoolean()
            : fallback;
}
