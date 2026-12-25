using System.Text.Json;
using DTeacher.Core.Agents;
using DTeacher.Core.Services;

namespace DTeacher.Api.Endpoints;

public sealed record AgentChatRequest(
    List<ChatMessageDto>? History,
    string Message
);

public static class AgentEndpoints
{
    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase
    };

    public static void MapAgentEndpoints(this RouteGroupBuilder api)
    {
        api.MapGet("/agent/tools", (AgentToolRegistry registry) =>
        {
            var list = registry.All.Select(t => new
            {
                name = t.Name,
                displayName = t.DisplayName,
                description = t.Description
            });
            return Results.Ok(list);
        });

        api.MapPost("/agent/chat", async (
            AgentChatRequest req,
            HttpContext httpContext,
            AgentOrchestrator orchestrator,
            CancellationToken ct) =>
        {
            httpContext.Response.Headers.ContentType = "text/event-stream; charset=utf-8";
            httpContext.Response.Headers.CacheControl = "no-cache";
            httpContext.Response.Headers.Connection = "keep-alive";

            await foreach (var ev in orchestrator.RunAsync(req.History ?? [], req.Message ?? string.Empty, ct))
            {
                var json = JsonSerializer.Serialize(ev, JsonOpts);
                await httpContext.Response.WriteAsync($"data: {json}\n\n", ct);
                await httpContext.Response.Body.FlushAsync(ct);
            }

            await httpContext.Response.WriteAsync("data: [DONE]\n\n", ct);
            await httpContext.Response.Body.FlushAsync(ct);
        });
    }
}
