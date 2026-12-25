namespace DTeacher.Core.Modules;

public sealed class CSharpQaModule : RubricQaModuleBase
{
    public override string ModuleType => "csharp_qa";
    public override string DisplayName => "C# / .NET 八股";
    public override string Description => "CLR/GC/async-await/LINQ/EF Core/DI 等 .NET 核心面试题，支持语义判分与架构追问";
    protected override string DomainRoleName => "C# / .NET 架构";
}
