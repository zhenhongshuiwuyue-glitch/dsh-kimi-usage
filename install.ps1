# dsh-kimi-usage 一键安装（Windows / PowerShell）
#
# 用法：
#   git clone https://github.com/zhenhongshuiwuyue-glitch/dsh-kimi-usage.git
#   pwsh ./dsh-kimi-usage/install.ps1
#   pwsh ./dsh-kimi-usage/install.ps1 -DryRun   # 预览改动
#
# 脚本做的事：
#   1. 在 ~/.dsh/plugins/dsh-kimi-usage 建 junction 指向本仓库（规避 pnpm file: 中文路径问题）；
#   2. ~/.dsh/profiles/web/package.json 写入依赖 "dsh-kimi-usage": "link:../../plugins/dsh-kimi-usage"；
#   3. 把 "dsh-kimi-usage" 追加进 dsh.profile.bundles；
#   4. cd ~/.dsh/profiles/web && pnpm install；
#   5. 校验注册结果，提示重启 DSH。

[CmdletBinding()]
param(
  [switch]$DryRun,
  [string]$ProfileDir = (Join-Path $env:USERPROFILE '.dsh\profiles\web'),
  [string]$PluginSrc = $PSScriptRoot
)

$ErrorActionPreference = 'Stop'

function Write-Step($msg) { Write-Host "==> $msg" -ForegroundColor Cyan }

if (-not (Test-Path (Join-Path $ProfileDir 'package.json'))) {
  throw "未找到 DSH web profile：$ProfileDir。请先运行 dsh web 初始化。"
}
if (-not (Test-Path (Join-Path $PluginSrc 'cordis.patch.yml'))) {
  throw "PluginSrc 不是 dsh-kimi-usage 仓库目录：$PluginSrc"
}

$pluginsDir = Join-Path $env:USERPROFILE '.dsh\plugins'
$junction   = Join-Path $pluginsDir 'dsh-kimi-usage'
$pkgPath    = Join-Path $ProfileDir 'package.json'

# 1. junction
Write-Step "junction: $junction -> $PluginSrc"
if (-not $DryRun) {
  New-Item -ItemType Directory -Path $pluginsDir -Force | Out-Null
  if (Test-Path $junction) {
    $existing = (Get-Item $junction).Target
    if ($existing -and ($existing -replace '\\$','') -ne ($PluginSrc -replace '\\$','')) {
      Remove-Item $junction -Force -Recurse
      New-Item -ItemType Junction -Path $junction -Target $PluginSrc | Out-Null
    }
  } else {
    New-Item -ItemType Junction -Path $junction -Target $PluginSrc | Out-Null
  }
}

# 2+3. package.json
Write-Step "更新 $pkgPath"
$pkg = Get-Content $pkgPath -Raw | ConvertFrom-Json
$depSpec = 'link:../../plugins/dsh-kimi-usage'
if ($pkg.dependencies.'dsh-kimi-usage' -eq $depSpec -and $pkg.dsh.profile.bundles -contains 'dsh-kimi-usage') {
  Write-Host "    已是最新，跳过"
} else {
  if (-not $DryRun) {
    $pkg.dependencies | Add-Member -NotePropertyName 'dsh-kimi-usage' -NotePropertyValue $depSpec -Force
    if (-not ($pkg.dsh.profile.bundles -contains 'dsh-kimi-usage')) {
      $pkg.dsh.profile.bundles += 'dsh-kimi-usage'
    }
    $pkg | ConvertTo-Json -Depth 10 | Set-Content $pkgPath -Encoding UTF8
  }
}

# 4. pnpm install
Write-Step "pnpm install"
if (-not $DryRun) {
  Push-Location $ProfileDir
  try { pnpm install } finally { Pop-Location }
}

# 5. 校验
Write-Step "校验 bundles 注册"
if (-not $DryRun) {
  $check = dsh --profile web --dump-config 2>&1 | Select-String 'dsh-kimi-usage'
  if ($check) { Write-Host "    OK：插件已进入 composition" -ForegroundColor Green }
  else { Write-Warning "dump-config 中未看到 dsh-kimi-usage，请检查上方输出" }
}

Write-Host ""
Write-Host "安装完成。重启 DSH 并硬刷新页面后生效：" -ForegroundColor Green
Write-Host "  Ctrl+C 停掉当前 dsh web，再重新执行 dsh web"
