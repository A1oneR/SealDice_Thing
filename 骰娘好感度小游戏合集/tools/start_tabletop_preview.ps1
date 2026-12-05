param([int]$Port = 3892)
$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot
$taskData = Join-Path $taskRoot 'tmp\web-tabletop-preview-20261009\data'
New-Item -ItemType Directory -Path $taskData -Force | Out-Null
$env:AFF_ESTATE_DATA_DIR = $taskData
$env:AFFECTION_RENDER_HOST = '127.0.0.1'
$env:AFFECTION_RENDER_PORT = [string]$Port
Write-Host "本机试玩：http://127.0.0.1:$Port/estate/"
Write-Host "隔离测试数据：$taskData"
& node (Join-Path $taskRoot 'renderer\server.js')
exit $LASTEXITCODE
