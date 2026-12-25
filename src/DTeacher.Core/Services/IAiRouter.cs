using DTeacher.Core.Agents;

namespace DTeacher.Core.Services;

public record ChatMessageDto(string Role, string Content);

public record AiJsonResult(bool Success, string? RawJson, string? ErrorMessage);

public record AiTextResult(bool Success, string Content, string? ErrorMessage);

public record AiConnectionTestResult(bool Connected, long LatencyMs, string Model, string Message);

public interface IAiRouter
{
    bool IsConfigured { get; }

    Task<AiJsonResult> CompleteJsonAsync(
        IReadOnlyList<ChatMessageDto> messages,
        bool useReasoner = false,
        CancellationToken ct = default,
        int? timeoutSeconds = null,
        string? modelOverride = null,
        string? scene = null);

    Task<AiTextResult> CompleteTextAsync(
        IReadOnlyList<ChatMessageDto> messages,
        bool useReasoner = false,
        CancellationToken ct = default,
        string? scene = null);

    IAsyncEnumerable<string> StreamChatAsync(
        IReadOnlyList<ChatMessageDto> messages,
        bool useReasoner = false,
        CancellationToken ct = default,
        string? scene = null);

    Task<AiConnectionTestResult> TestConnectionAsync(CancellationToken ct = default);

    Task<AiToolTurnResult> CompleteWithToolsAsync(
        IReadOnlyList<AgentMessage> messages,
        IReadOnlyList<AgentToolDefinition> tools,
        CancellationToken ct = default,
        string? scene = null)
        => Task.FromResult(new AiToolTurnResult(false, null, [], "当前 AI 路由未实现工具调用。"));
}
