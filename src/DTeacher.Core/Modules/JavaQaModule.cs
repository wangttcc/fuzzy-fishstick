namespace DTeacher.Core.Modules;

public sealed class JavaQaModule : RubricQaModuleBase
{
    public override string ModuleType => "java_qa";
    public override string DisplayName => "Java 八股";
    public override string Description => "Java 集合/并发/JVM/Spring 等面试八股，支持 Rubric 语义判分与连环追问";
    protected override string DomainRoleName => "Java 后端架构";
}
