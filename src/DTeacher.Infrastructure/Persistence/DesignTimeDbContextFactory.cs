using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace DTeacher.Infrastructure.Persistence;

public sealed class DesignTimeDbContextFactory : IDesignTimeDbContextFactory<DTeacherDbContext>
{
    public DTeacherDbContext CreateDbContext(string[] args)
    {
        var tempPath = Path.Combine(Path.GetTempPath(), "d_teacher_design.db");
        var options = new DbContextOptionsBuilder<DTeacherDbContext>()
            .UseSqlite($"Data Source={tempPath}")
            .Options;
        return new DTeacherDbContext(options);
    }
}
