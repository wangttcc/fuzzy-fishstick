param(
    [switch]$SkipFrontendBuild,
    [switch]$WebOnly
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) {
    throw "未找到 dotnet SDK，请先安装 .NET 10 SDK。"
}

if (-not $SkipFrontendBuild) {
    if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
        throw "未找到 npm，请先安装 Node.js。"
    }
    Push-Location (Join-Path $Root "frontend")
    try {
        if (-not (Test-Path "node_modules")) {
            Write-Host "[1/2] 安装前端依赖..." -ForegroundColor Cyan
            npm install
            if ($LASTEXITCODE -ne 0) { throw "npm install 失败" }
        }
        Write-Host "[1/2] 构建前端到 src/DTeacher.Api/wwwroot ..." -ForegroundColor Cyan
        npm run build
        if ($LASTEXITCODE -ne 0) { throw "前端构建失败" }
    }
    finally {
        Pop-Location
    }
}

if ($WebOnly) {
    Write-Host "[2/2] 启动纯后端 API 服务（无浏览器窗口）..." -ForegroundColor Green
    dotnet run --project (Join-Path $Root "src/DTeacher.Api/DTeacher.Api.csproj") --no-launch-profile
}
else {
    Write-Host "[2/2] 启动 D老师学习助手 独立桌面窗口..." -ForegroundColor Green
    dotnet run --project (Join-Path $Root "src/DTeacher.Desktop/DTeacher.Desktop.csproj")
}
