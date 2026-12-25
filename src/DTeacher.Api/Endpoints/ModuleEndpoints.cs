using System.Text.Json;
using DTeacher.Core.Modules;

namespace DTeacher.Api.Endpoints;

public static class ModuleEndpoints
{
    public static void MapModuleEndpoints(this RouteGroupBuilder api)
    {
        api.MapGet("/modules", (ModuleRegistry registry) =>
        {
            var result = registry.All.Select(m => new
            {
                moduleType = m.ModuleType,
                displayName = m.DisplayName,
                description = m.Description,
                defaultQuizType = m.DefaultQuizType.ToString(),
                supportedQuizTypes = m.SupportedQuizTypes.Select(q => q.ToString()).ToList(),
                payloadSchema = ParseJsonSafe(m.GetPayloadSchemaJson())
            });
            return Results.Ok(result);
        });
    }

    private static object ParseJsonSafe(string json)
    {
        try
        {
            return JsonSerializer.Deserialize<JsonElement>(json);
        }
        catch
        {
            return new { };
        }
    }
}
