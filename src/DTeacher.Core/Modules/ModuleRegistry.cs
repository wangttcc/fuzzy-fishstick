namespace DTeacher.Core.Modules;

public sealed class ModuleRegistry
{
    private readonly IReadOnlyDictionary<string, ILearningModule> _modules;

    public ModuleRegistry(IEnumerable<ILearningModule> modules)
    {
        _modules = modules.ToDictionary(m => m.ModuleType, StringComparer.OrdinalIgnoreCase);
    }

    public ILearningModule Get(string moduleType) =>
        _modules.TryGetValue(moduleType, out var module)
            ? module
            : throw new KeyNotFoundException($"未注册的学科模块: {moduleType}");

    public bool TryGet(string moduleType, out ILearningModule? module) =>
        _modules.TryGetValue(moduleType, out module);

    public IReadOnlyCollection<ILearningModule> All => _modules.Values.ToList();
}
