# D老师学习助手 — 系统架构设计文档（C# / .NET 版）

> **文档定位**：本文档面向本地单人开箱即用版的「D老师学习助手」项目，以 **C# (.NET 8/9)** 为后端核心栈，提供可直接用于新会话窗口脚手架搭建与编码实现的完整架构设计、接口契约、数据库设计与实战学习路线。
> **安全约定**：真实 API Key 仅存放在本地私有文件 `.env` 中（已加入 `.gitignore`），严禁写入本文档、代码、`appsettings.json` 或版本控制仓库。

---

## 1. 项目概述与设计目标

### 1.1 项目简介与双重目标
**D老师学习助手** 是一款面向个人开发者的**本地化智能记忆与主动抽查助手**，同时也是系统练习现代 **C# / .NET 工程能力**的实战项目：
1. **实用学习工具**：通过 **FSRS 遗忘曲线调度** 与 **DeepSeek 大模型语义判分/连环追问**，统一管理并抽查 **英语单词、Java 八股、算法、C#/.NET 知识点** 以及任意自定义学科。
2. **以战养练 C#**：项目结构严格践行 .NET Clean Architecture 分层、原生依赖注入（DI）、多实现插件模式、EF Core + LINQ、异步流式 `IAsyncEnumerable<string>` 与 `xUnit` 单元测试。

### 1.2 核心设计原则
1. **记忆调度与学科业务彻底解耦**：`FsrsScheduler` 只维护“知识点 ID 与记忆状态”，不感知具体学科。
2. **插件化学科模块（Open-Closed Principle）**：通过 `ILearningModule` + 原生 DI 多实现注入，新增学科只需新增实现类并注册一行 DI 代码，零侵入核心调度与数据底座。
3. **单人本地开箱即用**：零外部中间件依赖（无 Redis、无 PostgreSQL、无 Docker 强制要求），SQLite 单文件存储，生产态由 ASP.NET Core 单端口托管前端静态文件，后续可打包为单文件 `.exe`。
4. **分层判分与低成本 AI 路由**：确定性题型（如拼写、复杂度匹配）纯 C# 规则毫秒级判分（零 Token 成本）；开放式回答交由 DeepSeek 进行结构化 Rubric 判分，断网或异常时自动降级为“自评模式”。
5. **领域核心零 UI 依赖**：`DTeacher.Core` 不依赖 Web 或桌面框架，未来可直接复用到 WPF / Avalonia 桌面托盘定时弹窗抽查端。

---

## 2. 总体技术架构

```mermaid
flowchart TD
    subgraph Client["客户端层 (Vite + React + TS + Tailwind)"]
        Dashboard["首页仪表盘 (今日队列 / 热力图)"]
        StudyUI["抽查工作台 (主动回忆 / Hint / 追问)"]
        ModViews["前端模块视图注册表 (vocab / java_qa / algorithm / csharp_qa / generic)"]
        Voice["可选语音能力 (Web Speech API)"]
    end

    subgraph ApiHost["DTeacher.Api (ASP.NET Core Minimal API :8000)"]
        Static["静态托管 (wwwroot / MapFallbackToFile)"]
        Endpoints["REST + SSE 流式端点"]
        DiRoot["Composition Root (DI 装配与 .env 加载)"]
    end

    subgraph Infra["DTeacher.Infrastructure (基础设施层)"]
        EfCore["EF Core + SQLite (WAL 模式)"]
        AiClient["DeepSeekClient (OpenAI .NET SDK / 双模型路由)"]
        MemCache["进程内会话/配置缓存"]
    end

    subgraph Core["DTeacher.Core (纯领域层 — 零 Web/UI 依赖)"]
        SRS["FsrsScheduler (纯 C# FSRS v5 调度器)"]
        Registry["ModuleRegistry (IEnumerable<ILearningModule>)"]
        Modules["学科模块 (Vocab / JavaQa / Algorithm / CSharpQa / CustomGeneric)"]
        SessionSvc["SessionOrchestrator (抽查状态机)"]
    end

    subgraph External["外部模型服务"]
        DSChat["DeepSeek Chat (deepseek-chat)"]
        DSReasoner["DeepSeek Reasoner (deepseek-reasoner)"]
    end

    subgraph Storage["本地存储"]
        SQLite["SQLite 单文件 (data/d_teacher.db)"]
    end

    Client --> Endpoints
    Client -.生产态单端口访问.-> Static
    Endpoints --> SessionSvc
    DiRoot --> Registry
    SessionSvc --> SRS
    SessionSvc --> Registry
    SessionSvc --> EfCore
    Registry --> Modules
    Modules --> AiClient
    AiClient --> DSChat
    AiClient --> DSReasoner
    EfCore --> SQLite
    SessionSvc --> MemCache
```

### 2.1 技术栈选型

| 层级 | 技术选型 | 选型理由 |
| :--- | :--- | :--- |
| **后端运行时** | **C# / .NET 8 (LTS) 或 .NET 9** | 性能优异、强类型安全、原生支持单文件发布 `.exe` |
| **Web API 与托管** | ASP.NET Core Minimal API | 轻量简洁、零冗余样板代码，支持 SSE 流式输出与前端 `wwwroot` 静态托管 |
| **ORM 与数据库** | EF Core + `Microsoft.EntityFrameworkCore.Sqlite` | .NET 生态标准 ORM，Code-First 迁移 + LINQ 强类型查询 |
| **配置与环境** | `DotNetEnv` + `IOptions<DeepSeekOptions>` | 启动时加载 `.env` 到强类型 Options，避免明文密钥进入 `appsettings.json` |
| **AI 接入** | 官方 `OpenAI` .NET SDK（兼容 `Microsoft.Extensions.AI`） | 通过自定义 `Endpoint` 对接 DeepSeek OpenAI 兼容协议 |
| **序列化** | `System.Text.Json` | 原生高性能 JSON 序列化，处理多学科 `PayloadJson` 与结构化判分 |
| **单元测试** | `xUnit` | 重点覆盖纯 C# `FsrsScheduler` 与各模块本地规则判分逻辑 |
| **前端** | Vite + React 18 + TypeScript + Tailwind CSS | 构建快、交互现代，生产构建输出到 `src/DTeacher.Api/wwwroot` 实现单端口即用 |

### 2.2 解决方案分层（`DTeacher.sln`）

| 项目 | 职责 | 依赖关系 |
| :--- | :--- | :--- |
| `DTeacher.Core` | 领域实体、枚举、`record` DTO、`FsrsScheduler`、`ILearningModule` 接口与各学科实现、`SessionOrchestrator` | **零外部基础设施依赖** |
| `DTeacher.Infrastructure` | `DTeacherDbContext`（EF Core SQLite）、迁移脚本、`DeepSeekClient`（AI 路由与容错降级） | 依赖 `DTeacher.Core` |
| `DTeacher.Api` | Minimal API 路由、SSE 流式响应、DI 容器装配、`.env` 加载、托管 `wwwroot` 前端 | 依赖 `Core` + `Infrastructure` |
| `DTeacher.Core.Tests` | `xUnit` 单元测试（FSRS 数学校验、规则判分、队列优先级） | 依赖 `DTeacher.Core` |

> **未来桌面端扩展**：只需在同一 `DTeacher.sln` 中新增 `DTeacher.Desktop`（WPF 或 Avalonia），直接引用 `DTeacher.Core` 与 `DTeacher.Infrastructure`，即可实现 Windows 系统托盘常驻与定时弹窗抽查。

---

## 3. 核心领域引擎设计

### 3.1 插件化学科模块架构（`ILearningModule` + 原生 DI 多实现注册）

充分利用 ASP.NET Core 内置依赖注入支持同一接口注册多个实现类的特性，实现优雅的零侵入插件架构：

#### 核心接口与不可变模型（`DTeacher.Core/Modules/ILearningModule.cs`）

```csharp
namespace DTeacher.Core.Modules;

public enum QuizType
{
    Flashcard,
    Spell,
    OpenQa,
    Complexity,
    CodeRecall,
    Feynman
}

public record RubricPoint(string Key, string Description, double Weight = 1.0);

public record EvaluationResult(
    double Score,                          // 0.0 ~ 1.0 归一化得分
    string Verdict,                        // "correct" | "partial" | "incorrect"
    IReadOnlyList<string> MatchedPoints,   // 命中的得分点
    IReadOnlyList<string> MissedPoints,    // 遗漏或错误的得分点
    string Feedback,                       // 简明点评与纠正
    string? Mnemonic,                      // 可选助记提示
    int SuggestedRating,                   // 1:Again, 2:Hard, 3:Good, 4:Easy
    bool UsedLlm = false,                  // 是否调用了大模型
    bool IsSelfEvalFallback = false        // 断网/异常降级标记
);

public interface ILearningModule
{
    string ModuleType { get; }             // 如 "vocab", "java_qa", "csharp_qa"
    string DisplayName { get; }            // 中文显示名
    string Description { get; }
    IReadOnlyList<QuizType> SupportedQuizTypes { get; }
    QuizType DefaultQuizType { get; }

    /// <summary>生成 JSON Schema 或字段描述，供前端动态表单与 /api/modules 使用</summary>
    string GetPayloadSchemaJson();

    /// <summary>构建抽查题面（严禁包含标准答案，防止前端泄题）</summary>
    object GenerateQuiz(string title, string payloadJson, QuizType quizType);

    /// <summary>执行判分：优先本地规则判分，开放式题型调用 DeepSeek 结构化判分</summary>
    Task<EvaluationResult> EvaluateAsync(
        string title,
        string payloadJson,
        QuizType quizType,
        string userAnswer,
        int hintUsedCount,
        IAiRouter aiRouter,
        CancellationToken ct = default);

    /// <summary>分级提示（level 1: 方向提示 / 2: 关键线索 / 3: 半答案脚手架）</summary>
    Task<string> BuildHintAsync(
        string title,
        string payloadJson,
        int level,
        IAiRouter aiRouter,
        CancellationToken ct = default);

    /// <summary>构建模拟面试/费曼追问消息上下文（按需覆写）</summary>
    IReadOnlyList<ChatMessageDto> BuildFollowupMessages(
        string title,
        string payloadJson,
        string userAnswer,
        EvaluationResult evaluation,
        IReadOnlyList<ChatMessageDto> history) => [];

    /// <summary>校验并规范化导入的原始 JSON payload</summary>
    string NormalizeImportPayload(string rawJson);
}
```

#### 原生 DI 自动汇总注册（`ModuleRegistry`）

```csharp
// Program.cs 中注册
builder.Services.AddSingleton<ILearningModule, VocabModule>();
builder.Services.AddSingleton<ILearningModule, JavaQaModule>();
builder.Services.AddSingleton<ILearningModule, AlgorithmModule>();
builder.Services.AddSingleton<ILearningModule, CSharpQaModule>();
builder.Services.AddSingleton<ILearningModule, CustomGenericModule>();
builder.Services.AddSingleton<ModuleRegistry>();

// ModuleRegistry.cs
public sealed class ModuleRegistry
{
    private readonly IReadOnlyDictionary<string, ILearningModule> _modules;

    public ModuleRegistry(IEnumerable<ILearningModule> modules)
        => _modules = modules.ToDictionary(m => m.ModuleType, StringComparer.OrdinalIgnoreCase);

    public ILearningModule Get(string moduleType)
        => _modules.TryGetValue(moduleType, out var m)
            ? m
            : throw new KeyNotFoundException($"未注册的学科模块: {moduleType}");

    public IReadOnlyCollection<ILearningModule> All => _modules.Values.ToList();
}
```

#### 内置学科模块与预留扩展契约

| `ModuleType` | 名称 | 核心 `PayloadJson` 字段 | 支持题型 | 判分策略 |
| :--- | :--- | :--- | :--- | :--- |
| `vocab` | 英语单词 | `word`, `phonetic`, `pos`, `meaningZh`, `rootsAffixes`, `examples[]`, `synonyms[]`, `mnemonic` | `Spell`、`Flashcard`、`OpenQa`（造句） | **纯 C# 规则判分**（拼写/大小写/词形归一化，零 Token）；造句按需走 LLM |
| `java_qa` | Java 八股 | `question`, `answerSummary`, `rubricPoints[]`, `pitfalls[]`, `followUps[]`, `codeSnippet` | `OpenQa`、`Flashcard`、`Feynman` | **DeepSeek JSON Rubric 语义判分** + 模拟面试连环追问 |
| `algorithm` | 算法题 | `name`, `pattern`, `difficulty`, `coreIdea`, `timeComplexity`, `spaceComplexity`, `edgeCases[]`, `templateCode`, `language` | `OpenQa`、`Complexity`、`CodeRecall` | 复杂度走**规则判分**；思路与代码走 **DeepSeek 语义与边界检查** |
| `csharp_qa` | C# / .NET 八股 | `question`, `answerSummary`, `rubricPoints[]`, `pitfalls[]`, `followUps[]`, `codeSnippet`（如 CLR/GC/`async-await`/LINQ/EF Core/DI） | `OpenQa`、`Flashcard`、`Feynman` | **DeepSeek JSON Rubric 语义判分** + .NET 架构面试追问 |
| `custom_generic` | 通用自定义 | `prompt`, `answer`, `keyPoints[]`, `notes`, `extra` | `Flashcard`、`OpenQa` | 有 `keyPoints` 时走 LLM，否则一键自评 |

#### 新增一个学科模块的 3 步流程
1. 在 `src/DTeacher.Core/Modules/` 下新增实现类（继承 `ILearningModule`）。
2. 在 `Program.cs` 添加一行 `builder.Services.AddSingleton<ILearningModule, XxxModule>();`。
3. 前端 `modules/registry.ts` 若未注册专属组件，自动回退使用通用 `GenericView`，**前端零代码即可使用**。

---

### 3.2 纯 C# 记忆调度引擎（`FsrsScheduler`）

在 `DTeacher.Core/Srs/FsrsScheduler.cs` 中用纯 C# 实现精简标准的 **FSRS v5** 间隔重复算法（约 150 行纯函数计算），既避免依赖冷门社区 NuGet 包，也是极佳的 C# 算法与单元测试练手模块。

#### 核心不可变模型
```csharp
public enum MemoryStage { New, Learning, Review, Relearning }

public record MemorySnapshot(
    MemoryStage State,
    double Stability,
    double Difficulty,
    int ElapsedDays,
    int ScheduledDays,
    int Reps,
    int Lapses,
    DateTimeOffset? LastReviewAt,
    DateTimeOffset DueAt
);
```

#### 每日抽查队列生成优先级
1. **已到期复习项**（`DueAt <= now`）：按超期时长与历史遗忘次数 `Lapses` 降序排列。
2. **近期遗忘强化项**（`State == Relearning` 或最近一次 `FinalRating == 1`）：优先巩固高风险知识点。
3. **每日新知**（`State == New`）：受所属卡组 `DailyNewLimit`（默认 20）限制。

支持的抽查模式：`Daily`（每日计划）、`Cram`（定向突击，可选择不写回 FSRS）、`Interview`（模拟面试连环追问）、`Feynman`（费曼讲解）。

#### 得分 → FSRS 评级（1~4）建议映射规则

| 综合表现条件 | `SuggestedRating` | 含义 |
| :--- | :---: | :--- |
| 得分 `< 0.45` 或使用 3 级提示 | `1` (`Again` / 忘了) | 重置短期间隔，进入 `Relearning` |
| 得分 `0.45 ~ 0.74` 或使用 1~2 级提示 | `2` (`Hard` / 困难) | 间隔适度缩短或微增 |
| 得分 `0.75 ~ 0.94` 且未使用提示 | `3` (`Good` / 良好) | 按正常记忆稳定性推进 |
| 得分 `>= 0.95` 且未使用提示且耗时较短 | `4` (`Easy` / 简单) | 拉长下次复习间隔 |

> 用户看到 AI 判分和建议评级后可点击 `1` `2` `3` `4` 确认或微调，确认后才落库 `ReviewLogs` 并更新 `MemoryStates`。

---

### 3.3 DeepSeek AI 路由与容错降级引擎（`IAiRouter` / `DeepSeekClient`）

- **强类型配置**：启动时由 `DotNetEnv.Env.Load()` 读取根目录 `.env`，绑定到 `IOptions<DeepSeekOptions>`（包含 `ApiKey`, `BaseUrl`, `ChatModel`, `ReasonerModel`）。
- **双模型路由策略**：

| 场景 | 默认模型 | 输出形式 | 说明 |
| :--- | :--- | :--- | :--- |
| 单词拼写 / 复杂度快答 | **不调用 LLM** | 纯 C# 规则判分 | 零成本、毫秒级 |
| 八股 / 算法思路常规判分 | `deepseek-chat` | JSON Object | 严格锚定 `rubricPoints` 防止幻觉 |
| 分级 Hint / 助记词生成 | `deepseek-chat` | 文本 / 短 JSON | 低延迟 |
| 长文/笔记 AI 拆解制卡 | `deepseek-chat` | JSON Array | 预览确认后批量入库 |
| 深度面试追问 / 复杂代码评审 | `deepseek-reasoner`（或 `chat`） | **`IAsyncEnumerable<string>` → SSE** | 支持前端开关与 `CancellationToken` 中断 |

- **容错与离线降级**：
  - 单次请求超时 20s，瞬时网络或 `429` 错误自动重试 1 次。
  - LLM 返回 JSON 经 `System.Text.Json` 严格反序列化校验；失败时自动触发一次修复重试。
  - 若断网、Key 无效或配额不足，返回 `IsSelfEvalFallback = true`，前端无缝切换为“展示标准答案 + 要点自评清单”模式，**确保核心背诵永不中断**。

---

## 4. 数据库设计（EF Core + SQLite）

```mermaid
erDiagram
    DECKS ||--o{ KNOWLEDGE_ITEMS : contains
    KNOWLEDGE_ITEMS ||--|| MEMORY_STATES : tracks
    KNOWLEDGE_ITEMS ||--o{ REVIEW_LOGS : logs
    STUDY_SESSIONS ||--o{ REVIEW_LOGS : includes

    DECKS {
        string Id PK
        string Name
        string Description
        string ModuleType "vocab | java_qa | algorithm | csharp_qa | custom_generic"
        int DailyNewLimit
        double TargetRetention
        datetime CreatedAt
        datetime UpdatedAt
    }

    KNOWLEDGE_ITEMS {
        string Id PK
        string DeckId FK
        string ModuleType
        string Title
        string TagsJson "JSON array"
        string PayloadJson "Module-specific JSON"
        int DifficultyHint "1-5"
        string SourceRef
        datetime CreatedAt
        datetime UpdatedAt
    }

    MEMORY_STATES {
        string ItemId PK "FK -> KnowledgeItems.Id"
        string State "New | Learning | Review | Relearning"
        double Stability
        double Difficulty
        int ElapsedDays
        int ScheduledDays
        int Reps
        int Lapses
        datetime LastReviewAt
        datetime DueAt
    }

    STUDY_SESSIONS {
        string Id PK
        string Mode "Daily | Cram | Interview | Feynman"
        string DeckId "nullable"
        string FilterJson
        string QueueJson "ordered item IDs"
        int TotalCount
        int CompletedCount
        datetime StartedAt
        datetime FinishedAt
    }

    REVIEW_LOGS {
        string Id PK
        string SessionId FK
        string ItemId FK
        string QuizType
        string PromptSnapshot
        string UserAnswer
        int HintUsedCount
        string EvaluationJson
        string FollowupHistoryJson
        int SuggestedRating
        int FinalRating
        int DurationMs
        datetime ReviewedAt
    }

    APP_SETTINGS {
        string Key PK
        string ValueJson
        datetime UpdatedAt
    }
```

### 关键索引与 SQLite 启动配置
- `IX_KnowledgeItems_DeckId_ModuleType`: `(DeckId, ModuleType)`
- `IX_MemoryStates_DueAt_State`: `(DueAt, State)`
- `IX_ReviewLogs_ItemId_ReviewedAt`: `(ItemId, ReviewedAt)`
- `IX_ReviewLogs_SessionId`: `(SessionId)`
- **启动时执行**：确保 `data/` 目录存在，执行 `PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;`，并自动执行 `Database.MigrateAsync()`（开箱即用自动建表）。

---

## 5. 后端 API 契约设计（ASP.NET Core Minimal API）

统一路由前缀：`/api`（流式追问端点使用 `text/event-stream`）。

### 5.1 系统与模块
| 方法 | 路径 | 说明 |
| :--- | :--- | :--- |
| `GET` | `/api/health` | 健康检查（含 SQLite 连通性） |
| `GET` | `/api/modules` | 返回所有通过 DI 注册的 `ILearningModule` 元信息与 Schema |
| `GET` / `PUT` | `/api/settings` | 读取/更新本地单人配置 |
| `POST` | `/api/settings/test-ai` | 测试 DeepSeek API 连通性与延迟（绝不返回明文 Key） |

### 5.2 卡组、知识点与导入
| 方法 | 路径 | 说明 |
| :--- | :--- | :--- |
| `GET` / `POST` | `/api/decks` | 查询卡组列表（含待复习数/新卡数/总数）与新建卡组 |
| `PUT` / `DELETE` | `/api/decks/{id}` | 修改或删除卡组（级联清理知识点与记忆状态） |
| `GET` / `POST` | `/api/items` | 条件分页查询（卡组/学科/标签/关键词）与新增知识点 |
| `GET` / `PUT` / `DELETE` | `/api/items/{id}` | 知识点详情、更新、删除 |
| `POST` | `/api/import/preview` | 解析 JSON / CSV / Markdown（可选 AI 自动拆解为原子卡）并返回预览 |
| `POST` | `/api/import/commit` | 确认批量入库并初始化 `MemoryStates` |

### 5.3 抽查会话核心流
| 方法 | 路径 | 说明 |
| :--- | :--- | :--- |
| `POST` | `/api/sessions` | 创建抽查会话（`mode`、`deckId`、`tags`、`limit`） |
| `GET` | `/api/sessions/{id}/next` | 获取当前题目（不含标准答案）与进度 |
| `POST` | `/api/sessions/{id}/hint` | 请求指定等级提示（`level: 1|2|3`）并累加提示次数 |
| `POST` | `/api/sessions/{id}/answer` | 提交作答，执行规则或 DeepSeek 判分，返回 `EvaluationResult` |
| `POST` | `/api/sessions/{id}/followup` | **SSE 流式**追问（基于 `IAsyncEnumerable<string>` 逐段输出） |
| `POST` | `/api/sessions/{id}/confirm-rating` | 确认评级（1~4），写 `ReviewLogs` 并推进 FSRS 状态 |

### 5.4 学情统计与备份
| 方法 | 路径 | 说明 |
| :--- | :--- | :--- |
| `GET` | `/api/stats/overview` | 今日待复习、已完成、连续打卡、近 90 天热力图、薄弱标签排行 |
| `GET` | `/api/stats/mistakes` | 高遗忘与低得分知识点列表（支持一键开启错题强化会话） |
| `GET` | `/api/export/backup` | 导出完整 JSON 或 Markdown 备份 |

---

## 6. 前端信息架构与模块视图扩展机制

使用 **Vite + React 18 + TypeScript + Tailwind CSS** 构建现代轻量界面，核心页面包括：
1. **首页仪表盘（`/`）**：今日任务概览、各学科卡组入口、90 天学习热力图、一键发起抽查/错题强化。
2. **抽查工作台（`/study/:sessionId`）**：进度条、动态学科题面、分级 Hint 折叠栏、答题区（文本/拼写/代码/语音输入）、AI 判分要点高亮卡片、流式追问对话流、底部 `1`/`2`/`3`/`4` 评级确认栏（支持键盘快捷键）。
3. **知识库与导入（`/decks`）**：卡组与知识点 CRUD、标签筛选、JSON/CSV/Markdown 批量导入与 AI 拆卡预览向导。
4. **错题强化本（`/mistakes`）**：按遗忘次数与近期得分排序，支持一键突击复习。
5. **系统设置（`/settings`）**：DeepSeek 模型开关与连通性测试、每日新卡上限、TTS 朗读设置、备份导出。

前端 `frontend/src/modules/registry.ts` 按 `moduleType` 映射专用组件（`vocab` / `java_qa` / `algorithm` / `csharp_qa`），未注册模块自动回退至通用 `GenericView`。

---

## 7. 工程目录结构与一键启动方案

```text
D老师学习助手/
├── ARCHITECTURE.md                     # 本架构设计文档（C# / .NET 主方案）
├── DTeacher.sln                        # .NET 解决方案文件
├── .env                                # 本地私有配置（已忽略，含 DeepSeek Key）
├── .env.example                        # 配置模板
├── .gitignore
├── data/                               # 本地 SQLite 数据目录（自动创建）
│   └── d_teacher.db
├── src/
│   ├── DTeacher.Core/                  # 纯领域层（零 Web/UI 依赖）
│   │   ├── Entities/                   # Deck, KnowledgeItem, MemoryState, StudySession, ReviewLog, AppSetting
│   │   ├── Srs/                        # FsrsScheduler.cs (纯 C# FSRS v5 实现)
│   │   ├── Modules/                    # ILearningModule, ModuleRegistry, Vocab, JavaQa, Algorithm, CSharpQa, CustomGeneric
│   │   └── Services/                   # IAiRouter, SessionOrchestrator
│   ├── DTeacher.Infrastructure/        # 基础设施层
│   │   ├── Persistence/                # DTeacherDbContext, Migrations, SqliteInitializer
│   │   ├── Ai/                         # DeepSeekOptions, DeepSeekClient (双模型路由与降级)
│   │   └── Seeds/                      # 首次启动可选导入的示例种子数据（英语/Java/C#）
│   └── DTeacher.Api/                   # ASP.NET Core Minimal API 宿主
│       ├── Endpoints/                  # Health, Modules, Settings, Decks, Items, Import, Sessions, Stats, Export
│       ├── wwwroot/                    # 前端 production 构建产物（由 scripts/start.ps1 生成）
│       ├── Program.cs                  # 加载 .env、DI 注册、自动迁移、静态托管
│       └── appsettings.json            # 非敏感基础配置（日志级别等）
├── tests/
│   └── DTeacher.Core.Tests/            # xUnit 单元测试（FSRS、规则判分、队列排序）
├── frontend/                           # Vite + React + TS + Tailwind
│   ├── package.json
│   ├── vite.config.ts                  # 开发态代理 /api -> http://127.0.0.1:8000
│   └── src/
│       ├── api/
│       ├── pages/
│       ├── components/
│       └── modules/
└── scripts/
    └── start.ps1                       # 一键构建前端到 wwwroot 并启动 DTeacher.Api（自动打开浏览器）
```

### 运行与分发方式
- **开发调试**：分别运行 `dotnet watch run --project src/DTeacher.Api` 与 `cd frontend && npm run dev`。
- **单人开箱即用**：执行 `./scripts/start.ps1` 自动构建前端并启动单端口 `http://127.0.0.1:8000`。
- **后续单文件发布**：支持 `dotnet publish src/DTeacher.Api -c Release -r win-x64 --self-contained -p:PublishSingleFile=true`。

---

## 8. 分阶段实施路线与 C# 实战知识点地图

### Phase 1 — MVP 闭环（优先完成）
1. 创建 `DTeacher.sln` 与 4 个工程（`Core` / `Infrastructure` / `Api` / `Core.Tests`）。
2. 完成 `DTeacherDbContext`（EF Core + SQLite WAL + 自动迁移）与 `.env` → `IOptions<DeepSeekOptions>` 配置绑定。
3. 实现纯 C# **`FsrsScheduler`** 并编写 `xUnit` 单元测试。
4. 实现 **`ILearningModule` + `ModuleRegistry`（DI 多实现注入）**，落地首批 3 个模块：`VocabModule`（规则判分）、`JavaQaModule`（DeepSeek Rubric 判分）和 **`CSharpQaModule`**，并内置少量种子数据。
5. 完成 **`DeepSeekClient`**（含超时重试与自评降级）与核心 Minimal API 端点。
6. 搭建 React 前端仪表盘、抽查工作台、知识库/手工录入页与设置页（含连通性测试），编写 `scripts/start.ps1` 跑通单端口闭环。

### Phase 2 — 深化功能
1. 接入 `AlgorithmModule`（思路 + 复杂度规则校验 + 代码默写框）。
2. 实现 **SSE 流式连环追问**（`IAsyncEnumerable<string>`）与费曼模式。
3. 增加分级 Hint、Web Speech API 朗读/口述、90 天热力图、错题本与键盘快捷键。

### Phase 3 — AI 提效与桌面端扩展
1. 长文/Markdown AI 自动拆解制卡（预览确认入库）。
2. `CustomGenericModule` 自定义学科配置向导。
3. JSON/Markdown 一键备份与恢复，及可选 **WPF / Avalonia 托盘定时弹窗端**。

### C# / .NET 核心知识点实战地图

| 本项目模块 | 直接练到的 C# / .NET 能力 |
| :--- | :--- |
| `EvaluationResult` / `MemorySnapshot` | `record` 不可变类型、解构、模式匹配、`switch` 表达式 |
| `ILearningModule` + `ModuleRegistry` | 面向接口编程、依赖注入生命周期、多实现注入 `IEnumerable<T>` |
| `FsrsScheduler` | 纯函数领域建模、`DateTimeOffset` 时间处理、`xUnit` 断言与边界测试 |
| `DeepSeekClient` + `/followup` SSE | `async/await`、`CancellationToken`、`IAsyncEnumerable<string>`、`HttpClientFactory` |
| `DTeacherDbContext` + 统计查询 | EF Core 关系映射、导航属性、Code-First Migration、LINQ 聚合与投影 |
| `.env` 配置加载 | `IOptions<T>` 强类型配置模式、敏感信息隔离 |

### 新会话窗口启动指令建议
打开 `D:\AI-development\D老师学习助手` 后，直接发送：
> 「请先阅读 `ARCHITECTURE.md`，按 Phase 1 计划从零搭建 C# (.NET) 版 D老师学习助手（`DTeacher.sln` + EF Core SQLite + 纯 C# `FsrsScheduler` + `VocabModule`/`JavaQaModule`/`CSharpQaModule` + DeepSeek 判分 + React 前端），注意从 `.env` 读取密钥但不要打印它。」

---

## 9. 附录：环境变量说明（见 `.env.example`）

| 变量名 | 说明 | 默认值/示例 |
| :--- | :--- | :--- |
| `DEEPSEEK_API_KEY` | DeepSeek API 密钥（仅填在本地 `.env`） | `sk-your-deepseek-api-key-here` |
| `DEEPSEEK_BASE_URL` | DeepSeek OpenAI 兼容接口地址 | `https://api.deepseek.com` |
| `DEEPSEEK_CHAT_MODEL` | 常规判分、助记、提示与制卡模型 | `deepseek-chat` |
| `DEEPSEEK_REASONER_MODEL` | 深度面试追问与复杂算法评审模型 | `deepseek-reasoner` |
| `DATABASE_PATH` | SQLite 单文件路径（供 EF Core 拼接 `Data Source=...`） | `./data/d_teacher.db` |
| `APP_HOST` / `APP_PORT` | 本地监听地址与端口 | `127.0.0.1` / `8000` |
