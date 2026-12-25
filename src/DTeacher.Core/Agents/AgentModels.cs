namespace DTeacher.Core.Agents;

public sealed record AgentToolDefinition(
    string Name,
    string Description,
    string ParametersSchemaJson
);

public sealed record AgentToolCall(
    string Id,
    string Name,
    string ArgumentsJson
);

public sealed record AgentMessage(
    string Role,
    string? Content = null,
    IReadOnlyList<AgentToolCall>? ToolCalls = null,
    string? ToolCallId = null,
    string? Name = null
);

public sealed record AiToolTurnResult(
    bool Success,
    string? Content,
    IReadOnlyList<AgentToolCall> ToolCalls,
    string? ErrorMessage
);

public sealed record AgentClientAction(
    string Type,
    string Label,
    string TargetPath,
    string? Summary = null
);

public sealed record AgentToolExecutionResult(
    string OutputJson,
    AgentClientAction? Action = null
);

public sealed record AgentStreamEvent(
    string Type,
    string? Text = null,
    string? ToolName = null,
    string? ToolLabel = null,
    string? ArgumentsJson = null,
    string? ResultJson = null,
    AgentClientAction? Action = null,
    string? Error = null
);
