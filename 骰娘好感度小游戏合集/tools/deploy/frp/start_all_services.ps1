<#
.SYNOPSIS
    海豹好感度 · 本地渲染后端与 FRP 穿透客户端一键联合启动脚本
.DESCRIPTION
    同时启动本地 Node.js 图片与桌游渲染后端 (Port 3891) 与 FRP 穿透客户端，
    保障本地 SealDice 插件内部调用与外网 Web 控制台访问链路畅通。
#>

$ErrorActionPreference = 'Continue'
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$projectRoot = Resolve-Path (Join-Path $scriptDir "..\..\..")
$rendererDir = Join-Path $projectRoot "renderer"
$frpcConfig = Join-Path $scriptDir "frpc.toml"
$frpcExe = Join-Path $scriptDir "frpc.exe"
. (Join-Path $scriptDir 'frpc_process.ps1')

Write-Host "==========================================================" -ForegroundColor Green
Write-Host "  海豹好感度全体系 · 本地后端 + FRP穿透 联合守护进程" -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Green

# 1. 启动或检查本地 Node.js 渲染后端 (Port 3891)
$backendPort = 3891
$backendConn = Get-NetTCPConnection -LocalPort $backendPort -State Listen -ErrorAction SilentlyContinue
if (-not $backendConn) {
    Write-Host "[*] 检测到本地渲染服务未启动，正在启动 renderer/server.js..." -ForegroundColor Yellow
    $nodeCmd = Get-Command "node" -ErrorAction SilentlyContinue
    if (-not $nodeCmd) {
        Write-Host "[!] 未找到 Node.js，请先安装 Node.js！" -ForegroundColor Red
    } else {
        Start-Process -FilePath "node" -ArgumentList "server.js" -WorkingDirectory $rendererDir -WindowStyle Hidden
        Start-Sleep -Seconds 2
        $backendConn = Get-NetTCPConnection -LocalPort $backendPort -State Listen -ErrorAction SilentlyContinue
        if ($backendConn) {
            Write-Host "[✓] 本地渲染服务 (Port 3891) 启动成功！" -ForegroundColor Green
        } else {
            Write-Host "[!] 本地渲染服务启动等待中，请确保依赖已通过 npm install 安装" -ForegroundColor Yellow
        }
    }
} else {
    Write-Host "[✓] 本地渲染服务已在运行 (Port 3891 正常监听)！" -ForegroundColor Green
}

# 2. 检查 frpc.exe
if (-not (Test-Path $frpcExe)) {
    $cmd = Get-Command "frpc" -ErrorAction SilentlyContinue
    if ($cmd) { $frpcExe = $cmd.Source }
}

if (-not (Test-Path $frpcExe)) {
    Write-Host "[!] 未找到 frpc.exe，请将 frpc.exe 放置在: $scriptDir" -ForegroundColor Red
    Read-Host "按回车退出..."
    exit 1
}

# 3. 守护 FRP
# 仅为 FRP 子进程清除 HTTP 代理变量，不影响当前控制台和其他后端。
# Clash 的 TUN 路由不受这些环境变量控制。
Write-Host "[*] 启动 FRP 客户端隧道连接 -> airspecial.de5.net:7000..." -ForegroundColor Cyan
while ($true) {
    try {
        $frpcExitCode = Invoke-AffectionFrpcDirect $frpcExe $frpcConfig
        Write-Host "[*] FRP 客户端退出码: $frpcExitCode" -ForegroundColor Gray
    } catch {
        Write-Host "[!] FRP 进程异常: $_" -ForegroundColor Red
    }
    Write-Host "[!] FRP 客户端已断开，5 秒后尝试自动重新连接..." -ForegroundColor Yellow
    Start-Sleep -Seconds 5
}
