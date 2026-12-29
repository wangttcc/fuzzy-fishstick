# D老师学习助手

> **本地优先的个人智能记忆与主动抽查助手**（by LaoWu · v1.1）  
> 打通「自由复习 → 主动抽查 → 错题巩固」完整学习闭环，同时支持 **Windows 桌面独立窗口**、**Web 单端口托管** 与 **Android 客户端（离线独立运行 / 局域网实时同步 PC）**。

---

## 核心功能

- **FSRS v5 遗忘曲线调度**  
  PC 端（纯 C#）与安卓离线端（TypeScript）双端实现 FSRS v5 间隔重复算法，支持今日待复习队列、新卡上限、90 天学习热力图与薄弱标签统计。
- **插件化 5 大学科模块**  
  基于 `ILearningModule` + 原生 DI 多实现注册，内置：
  - `vocab`（英语单词）：纯规则零 Token 拼写判分、闪卡释义与造句语义评分
  - `java_qa`（Java 八股）：Rubric 得分点语义判分、易错点与面试连环追问
  - `csharp_qa`（C# / .NET）：覆盖 CLR、GC、`async/await`、DI、EF Core 等高频考点
  - `algorithm`（算法题）：时间/空间复杂度规则判分、思路与模板代码默写
  - `custom_generic`（通用自定义）：支持任意自定义学科卡片
- **自由复习 + Markdown 挖空背诵 + AI 记忆优化**  
  支持翻卡与速览清单双模式；正文 `**关键词**` 支持一键点击遮罩挖空背诵；支持调用 AI 一键改写为「总-分结构」易背版并生成 `mnemonic` 记忆口诀/骨架。
- **主动抽查与 DeepSeek 语义判分**  
  确定性题型走本地规则毫秒级判分；开放式问答交由 DeepSeek 按 Rubric 得分点语义判分，支持 1~3 级分级提示（1 级优先展示记忆骨架）、SSE 流式追问与费曼讲解；断网或未配 Key 时自动降级为自评模式。
- **D老师助教 Agent**  
  原生 ReAct + Tool Calling 学习助教，可自主查询学情总览、错题本、检索知识卡片，并一键发起定向复习或抽查会话。
- **智能文档拆卡导入**  
  支持 `.md` / `.markdown` / `.txt` / `.csv` / `.json` 异步分片解析、自动识别学科与卡组、预览确认后批量入库。
- **多端双模式与个性化体验**
  - **安卓端双模式**：支持「手机独立离线运行（IndexedDB + 本地 FSRS + 直连 DeepSeek）」与「连接电脑局域网同步（实时读写 PC SQLite）」无缝切换。
  - **视觉与专注**：内置 5 套主题（日式漫画笔墨风、国风新水墨潮风、治愈系水彩绘本风、复古像素游戏风、深海极客暗黑风）、4 套字体、伴学角色与番茄全屏专注模式。
  - **数据备份**：支持导出 JSON 备份与 Markdown 笔记。

---

## 技术栈

| 层级 | 技术选型 |
| :--- | :--- |
| **后端与桌面端** | `.NET 10`（ASP.NET Core Minimal API、EF Core SQLite、WPF + WebView2、`xUnit`） |
| **前端与移动端** | `React 18`、`TypeScript 5.8`、`Vite 6`、`Tailwind CSS v4`、`Capacitor 7`（Android） |
| **AI 服务接入** | DeepSeek API（`deepseek-chat` / `deepseek-reasoner`），支持应用内自助配置与本地 `.env` 隔离 |

---

## 项目结构

```text
D老师学习助手/
├── DTeacher.sln                      # .NET 解决方案
├── ARCHITECTURE.md                   # 系统架构设计文档
├── .env.example                      # 环境变量配置模板（复制为 .env 使用）
├── 启动D老师学习助手.bat              # Windows 一键启动脚本
├── scripts/
│   └── start.ps1                     # 构建前端并启动桌面窗口 / 纯 API 服务
├── dist-apk/
│   └── DTeacher-android-debug.apk    # 预构建的安卓 Debug 安装包
├── src/
│   ├── DTeacher.Core/                # 纯领域层（FSRS v5、学科模块、Agent 编排）
│   ├── DTeacher.Infrastructure/      # 基础设施层（EF Core SQLite、DeepSeek 客户端）
│   ├── DTeacher.Api/                 # Minimal API 宿主与静态资源托管
│   └── DTeacher.Desktop/             # Windows 独立桌面壳（WPF + WebView2）
├── tests/
│   └── DTeacher.Core.Tests/          # xUnit 单元测试
└── frontend/                         # React + TS + Tailwind 前端工程
    ├── src/
    │   ├── api/                      # 运行模式配置与 API 客户端
    │   ├── local/                    # 安卓离线单机引擎（IndexedDB / FSRS / 直连 AI）
    │   ├── modules/                  # 学科模块专属视图
    │   ├── pages/                    # 仪表盘 / 复习 / 抽查 / 助教 / 知识库 / 导入 / 错题 / 设置
    │   └── components/               # Markdown 挖空渲染、伴学面板、主题等通用组件
    └── android/                      # Capacitor Android 原生工程
```

---

## 快速开始（PC 端）

### 1. 环境要求
- [.NET 10 SDK](https://dotnet.microsoft.com/download)
- [Node.js 20+](https://nodejs.org/)（仅首次或修改前端重新构建时需要）
- 可选：JDK 21 + Android SDK（仅自行编译 Android APK 时需要）

### 2. 配置密钥（可选）
将 `.env.example` 复制为 `.env`，填入你的 `DEEPSEEK_API_KEY`；也可以跳过此步，启动软件后直接在「设置」页中填写保存（密钥仅存本地）。

### 3. 一键启动
- **Windows 桌面独立窗口**：双击根目录 `启动D老师学习助手.bat`，或执行：
  ```powershell
  .\scripts\start.ps1
  ```
- **仅启动 Web / API 服务**（不弹桌面窗口，默认监听 `http://127.0.0.1:8000`）：
  ```powershell
  .\scripts\start.ps1 -WebOnly
  ```

### 4. 开发调试与测试
```powershell
# 后端 API 热重载
dotnet watch run --project src/DTeacher.Api/DTeacher.Api.csproj

# 前端开发服务器（另开终端）
cd frontend
npm install
npm run dev

# 运行领域核心单元测试
dotnet test tests/DTeacher.Core.Tests/DTeacher.Core.Tests.csproj
```

---

## Android 端使用与构建

### 直接安装
仓库已提供最新构建的 Debug 安装包，直接传到手机安装即可：

- `dist-apk/DTeacher-android-debug.apk`

### 运行模式
1. **手机独立运行（默认）**：数据存储在手机本地 IndexedDB，内置 FSRS v5 调度与示例卡片；在设置页填写 DeepSeek API Key 后即可使用 AI 判分、记忆优化与智能拆卡。
2. **连接电脑局域网同步**：在 PC 端 `.env` 中取消注释并设置 `ENABLE_LAN_ACCESS=true` 后重启 PC 服务；在手机端「设置 → 运行与数据模式」切换为「连接电脑局域网同步」，填入 PC 局域网地址（例如 `http://192.168.1.100:8000`）即可实时读写 PC 端 SQLite 题库与进度。

### 从源码同步与打包 APK
```powershell
# 1. 构建移动端前端并同步到 Android 工程
cd frontend
npm run cap:sync

# 2. 使用 JDK 21 构建 Debug APK
cd android
$env:JAVA_HOME = "<你的 JDK 21 路径>"
$env:PATH = "$env:JAVA_HOME\bin;$env:PATH"
.\gradlew.bat assembleDebug
```
产物位于 `frontend/android/app/build/outputs/apk/debug/app-debug.apk`。

---

## 文档与安全说明

- 详细系统设计与接口契约请参见 [ARCHITECTURE.md](./ARCHITECTURE.md)。
- 本地密钥文件 `.env` 与 SQLite 数据库及备份（`data/*.db*`）均已通过 `.gitignore` 忽略，请勿将包含个人密钥或私有数据的文件提交至公共仓库。
