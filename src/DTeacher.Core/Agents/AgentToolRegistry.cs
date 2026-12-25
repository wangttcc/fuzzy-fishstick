namespace DTeacher.Core.Agents;

public sealed class AgentToolRegistry
{
    private readonly IReadOnlyDictionary<string, IAgentTool> _tools;

    public AgentToolRegistry(IEnumerable<IAgentTool> tools)
    {
        _tools = tools.ToDictionary(t => t.Name, StringComparer.OrdinalIgnoreCase);
    }

    public IReadOnlyCollection<IAgentTool> All => _tools.Values.ToList();

    public IReadOnlyList<AgentToolDefinition> Definitions =>
        _tools.Values
            .Select(t => new AgentToolDefinition(t.Name, t.Description, t.ParametersSchemaJson))
            .ToList();

    public bool TryGet(string name, out IAgentTool? tool) =>
        _tools.TryGetValue(name, out tool);
}
