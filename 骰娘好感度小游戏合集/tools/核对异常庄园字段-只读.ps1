param(
    [string]$CoreDirectory='C:\Users\Administrator\Desktop\sealdice-core-master',
    [string]$Python='python'
)
$ErrorActionPreference='Stop'
$root=(Resolve-Path -LiteralPath $CoreDirectory).Path
$database=Join-Path $root 'data\default\extensions\骰娘好感度（小游戏合集）\storage.db'
foreach ($name in @('analyze_storage_readonly.py','profile_focus_readonly.py')) {
    if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot $name))) { throw "Keep $name beside this script." }
}
Write-Host 'Read only. One current-file scan; no observation pause, no database changes or JS execution.'
$saved=$ErrorActionPreference
try {
    $ErrorActionPreference='Continue'
    & $Python (Join-Path $PSScriptRoot 'profile_focus_readonly.py') $database 2>&1 | ForEach-Object { Write-Host ([string]$_) }
    $code=$LASTEXITCODE
} finally { $ErrorActionPreference=$saved }
if ($code -ne 0) { throw 'Read-only check incomplete; retain the displayed JSON. No database was changed.' }
