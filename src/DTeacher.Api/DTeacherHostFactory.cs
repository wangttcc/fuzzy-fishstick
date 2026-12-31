using System.Text.Json;
using System.Text.Json.Serialization;
using DotNetEnv;
using DTeacher.Api.Agents.Tools;
using DTeacher.Api.Endpoints;
using DTeacher.Api.Services;
using DTeacher.Core.Agents;
using DTeacher.Core.Modules;
using DTeacher.Core.Services;
using DTeacher.Core.Srs;
using DTeacher.Infrastructure.Ai;
using DTeacher.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace DTeacher.Api;

public static class DTeacherHostFactory
{
    public static async Task<WebApplication> BuildAndInitializeAsync(
        string[] args,
        string? overrideUrl = null,
        string? explicitWebRoot = null,
        CancellationToken ct = default)
    {
        var solutionRoot = LocateSolutionRoot();
        var envPath = Path.Combine(solutionRoot, ".env");
        if (File.Exists(envPath))
        {
            Env.Load(envPath, new LoadOptions(clobberExistingVars: false));
        }

        var webRoot = ResolveWebRoot(explicitWebRoot, solutionRoot);
        var builder = WebApplication.CreateBuilder(new WebApplicationOptions
        {
            Args = args,
            ContentRootPath = solutionRoot,
            WebRootPath = webRoot
        });

        var rawDbPath = Environment.GetEnvironmentVariable("DATABASE_PATH");
        if (string.IsNullOrWhiteSpace(rawDbPath))
            rawDbPath = "./data/d_teacher.db";

        var dbPath = Path.IsPathRooted(rawDbPath)
            ? rawDbPath
            : Path.GetFullPath(Path.Combine(solutionRoot, rawDbPath));

        var dbDir = Path.GetDirectoryName(dbPath);
        if (!string.IsNullOrEmpty(dbDir))
            Directory.CreateDirectory(dbDir);

        builder.Services.Configure<DeepSeekOptions>(opts =>
        {
            opts.ApiKey = Environment.GetEnvironmentVariable("DEEPSEEK_API_KEY") ?? string.Empty;
            opts.BaseUrl = Environment.GetEnvironmentVariable("DEEPSEEK_BASE_URL") ?? "https://api.deepseek.com";
            opts.ChatModel = Environment.GetEnvironmentVariable("DEEPSEEK_CHAT_MODEL") ?? "deepseek-chat";
            opts.ReasonerModel = Environment.GetEnvironmentVariable("DEEPSEEK_REASONER_MODEL") ?? "deepseek-reasoner";
            opts.TimeoutSeconds = 20;
        });

        builder.Services.AddHttpClient("DeepSeek");
        builder.Services.AddSingleton<DeepSeekClient>();
        builder.Services.AddSingleton<IAiRouter>(sp => sp.GetRequiredService<DeepSeekClient>());
        builder.Services.AddSingleton<IDeepSeekConfigService>(sp => sp.GetRequiredService<DeepSeekClient>());
        builder.Services.AddMemoryCache();

        builder.Services.AddDbContext<DTeacherDbContext>(options =>
            options.UseSqlite($"Data Source={dbPath}"));

        // Core domain services
        builder.Services.AddSingleton<FsrsScheduler>();
        builder.Services.AddSingleton<SessionOrchestrator>();

        // Plugin learning modules (DI multi-implementation registration)
        builder.Services.AddSingleton<ILearningModule, VocabModule>();
        builder.Services.AddSingleton<ILearningModule, JavaQaModule>();
        builder.Services.AddSingleton<ILearningModule, AlgorithmModule>();
        builder.Services.AddSingleton<ILearningModule, CSharpQaModule>();
        builder.Services.AddSingleton<ILearningModule, CustomGenericModule>();
        builder.Services.AddSingleton<ModuleRegistry>();
        builder.Services.AddSingleton<ImportJobService>();

        // Native lightweight learning Agent (ReAct + Tool Calling)
        builder.Services.AddScoped<IAgentTool, GetStudyOverviewTool>();
        builder.Services.AddScoped<IAgentTool, GetMistakesTool>();
        builder.Services.AddScoped<IAgentTool, SearchItemsTool>();
        builder.Services.AddScoped<IAgentTool, StartStudyOrReviewTool>();
        builder.Services.AddScoped<AgentToolRegistry>();
        builder.Services.AddScoped<AgentOrchestrator>();

        builder.Services.ConfigureHttpJsonOptions(opts =>
        {
            opts.SerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.CamelCase;
            opts.SerializerOptions.PropertyNameCaseInsensitive = true;
            opts.SerializerOptions.Converters.Add(new JsonStringEnumConverter());
        });

        builder.Services.AddCors(opts =>
        {
            opts.AddPolicy("MobileAndDev", policy =>
                policy.SetIsOriginAllowed(origin =>
                {
                    if (string.IsNullOrWhiteSpace(origin)) return false;
                    if (origin is "capacitor://localhost" or "ionic://localhost" or "http://localhost" or "https://localhost" or "http://127.0.0.1")
                        return true;
                    if (Uri.TryCreate(origin, UriKind.Absolute, out var uri))
                    {
                        var isHttp = uri.Scheme is "http" or "https";
                        var isLocalHost = uri.Host.Equals("localhost", StringComparison.OrdinalIgnoreCase)
                            || uri.Host == "127.0.0.1";
                        return isHttp && isLocalHost;
                    }
                    return false;
                })
                .AllowAnyHeader()
                .AllowAnyMethod());
        });

        if (!string.IsNullOrWhiteSpace(overrideUrl))
        {
            builder.WebHost.UseUrls(overrideUrl);
        }
        else if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("ASPNETCORE_URLS")))
        {
            var host = Environment.GetEnvironmentVariable("APP_HOST");
            if (string.IsNullOrWhiteSpace(host))
            {
                var lanRaw = Environment.GetEnvironmentVariable("ENABLE_LAN_ACCESS");
                var lanEnabled = string.Equals(lanRaw, "true", StringComparison.OrdinalIgnoreCase) || lanRaw == "1";
                host = lanEnabled ? "0.0.0.0" : "127.0.0.1";
            }
            var port = Environment.GetEnvironmentVariable("APP_PORT");
            if (string.IsNullOrWhiteSpace(port)) port = "8000";
            builder.WebHost.UseUrls($"http://{host}:{port}");
        }

        var app = builder.Build();

        await SqliteInitializer.InitializeAsync(app.Services, ct);

        app.UseCors("MobileAndDev");

        var api = app.MapGroup("/api");
        api.MapHealthEndpoints();
        api.MapModuleEndpoints();
        api.MapSettingsEndpoints();
        api.MapDeckEndpoints();
        api.MapItemEndpoints();
        api.MapImportEndpoints();
        api.MapSessionEndpoints();
        api.MapStatsEndpoints();
        api.MapPlanEndpoints();
        api.MapExportEndpoints();
        api.MapAgentEndpoints();

        // Serve built React frontend from resolved wwwroot
        app.UseDefaultFiles();
        app.UseStaticFiles();

        app.MapFallback(async context =>
        {
            if (context.Request.Path.StartsWithSegments("/api"))
            {
                context.Response.StatusCode = StatusCodes.Status404NotFound;
                await context.Response.WriteAsJsonAsync(new { error = "API endpoint not found." });
                return;
            }

            var indexPath = Path.Combine(
                app.Environment.WebRootPath ?? Path.Combine(app.Environment.ContentRootPath, "wwwroot"),
                "index.html");
            if (File.Exists(indexPath))
            {
                context.Response.ContentType = "text/html; charset=utf-8";
                await context.Response.SendFileAsync(indexPath);
            }
            else
            {
                context.Response.ContentType = "text/plain; charset=utf-8";
                await context.Response.WriteAsync("DTeacher API is running. Build frontend into wwwroot.");
            }
        });

        return app;
    }

    public static string LocateSolutionRoot()
    {
        foreach (var start in new[] { Directory.GetCurrentDirectory(), AppContext.BaseDirectory })
        {
            var dir = new DirectoryInfo(start);
            while (dir is not null)
            {
                if (File.Exists(Path.Combine(dir.FullName, "DTeacher.sln")) ||
                    File.Exists(Path.Combine(dir.FullName, ".env")))
                {
                    return dir.FullName;
                }
                dir = dir.Parent;
            }
        }
        return Directory.GetCurrentDirectory();
    }

    private static string ResolveWebRoot(string? explicitWebRoot, string solutionRoot)
    {
        if (!string.IsNullOrWhiteSpace(explicitWebRoot) && Directory.Exists(explicitWebRoot))
            return explicitWebRoot;

        var baseWebRoot = Path.Combine(AppContext.BaseDirectory, "wwwroot");
        if (File.Exists(Path.Combine(baseWebRoot, "index.html")))
            return baseWebRoot;

        var apiWebRoot = Path.Combine(solutionRoot, "src", "DTeacher.Api", "wwwroot");
        if (Directory.Exists(apiWebRoot))
            return apiWebRoot;

        return baseWebRoot;
    }
}
