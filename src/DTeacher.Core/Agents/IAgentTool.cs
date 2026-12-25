namespace DTeacher.Core.Agents;

public interface IAgentTool
{
    string Name { get; }
    string DisplayName { get; }
    string Description { get; }
    string ParametersSchemaJson { get; }

    Task<AgentToolExecutionResult> ExecuteAsync(
        string argumentsJson,
        CancellationToken ct = default);
}
