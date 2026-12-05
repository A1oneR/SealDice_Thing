<#
.SYNOPSIS
    大陆 Windows NAT 端 FRP 客户端自启与守护脚本
.DESCRIPTION
    自动检测本地 frpc 可执行文件，并在断线后自动重连，保障与香港服务器的稳定穿透隧道。
#>

$ErrorActionPreference = 'Continue'
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$frpcConfig = Join-Path $scriptDir "frpc.toml"
$frpcExe = Join-Path $scriptDir "frpc.exe"
. (Join-Path $scriptDir 'frpc_process.ps1')

# 1. 如果当前目录下不存在 frpc.exe，尝试从环境变量 PATH 中查找
if (-not (Test-Path $frpcExe)) {
    $cmd = Get-Command "frpc" -ErrorAction SilentlyContinue
    if ($cmd) {
        $frpcExe = $cmd.Source
    }
}

# 2. 二次确认是否仍未找到
if (-not (Test-Path $frpcExe)) {
    Write-Host "==========================================================" -ForegroundColor Red
    Write-Host "[!] 未找到 frpc.exe！" -ForegroundColor Yellow
    Write-Host "请前往 FRP 官方发布页下载 Windows 64位客户端版本并放置在:" -ForegroundColor White
    Write-Host "$scriptDir\frpc.exe" -ForegroundColor Cyan
    Write-Host "官方下载: https://github.com/fatedier/frp/releases" -ForegroundColor Gray
    Write-Host "==========================================================" -ForegroundColor Red
    Read-Host "按回车键退出..."
    exit 1
}

Write-Host "==========================================================" -ForegroundColor Green
Write-Host "  海豹好感度 · 大陆 Windows NAT 穿透守护进程" -ForegroundColor Cyan
Write-Host "  配置文件: $frpcConfig" -ForegroundColor Gray
Write-Host "==========================================================" -ForegroundColor Green

# 只覆盖 FRP 子进程的环境，不修改当前控制台的代理变量。
# 此设置不绕过 Clash 的 TUN 路由。
Write-Host "[✓] FRP 子进程禁用 HTTP 代理变量；保留其他进程的代理设置" -ForegroundColor Gray

# 3. 循环守护进程
while ($true) {
    Write-Host "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] 启动 FRP 穿透客户端..." -ForegroundColor Green
    try {
        $frpcExitCode = Invoke-AffectionFrpcDirect $frpcExe $frpcConfig
        Write-Host "[*] FRP 客户端退出码: $frpcExitCode" -ForegroundColor Gray
    } catch {
        Write-Host "[!] FRP 进程异常退出: $_" -ForegroundColor Red
    }
    Write-Host "[!] FRP 客户端已断开，5 秒后尝试自动重新连接..." -ForegroundColor Yellow
    Start-Sleep -Seconds 5
}
