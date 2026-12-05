param(
    [string]$CoreDirectory,
    [string]$DatabasePath,
    [string]$Python='python',
    [ValidateRange(1,300)][int]$Seconds=60
)
$ErrorActionPreference='Stop'
if (-not $DatabasePath) {
    if (-not $CoreDirectory) { throw 'Specify -CoreDirectory or -DatabasePath.' }
    $root=(Resolve-Path -LiteralPath $CoreDirectory).Path
    $DatabasePath=Join-Path $root 'data\default\extensions\骰娘好感度（小游戏合集）\storage.db'
}
$database=(Get-Item -LiteralPath $DatabasePath).FullName
$analyzer=Join-Path $PSScriptRoot 'observe_storage_growth_readonly.py'
foreach ($name in @('observe_storage_growth_readonly.py','analyze_storage_readonly.py')) {
    if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot $name) -PathType Leaf)) { throw "Keep $name beside this script." }
}
Write-Host 'Read only: two streamed scans and an observation pause. No copies, compaction, deletion, asset changes or service restarts.'
Write-Host 'Leave ordinary service traffic running; do not run offline maintenance at the same time.'
$savedPreference=$ErrorActionPreference
try {
    $ErrorActionPreference='Continue'
    & $Python $analyzer $database --seconds $Seconds 2>&1 | ForEach-Object { Write-Host ([string]$_) }
    $code=$LASTEXITCODE
} finally { $ErrorActionPreference=$savedPreference }
if ($code -ne 0) { throw 'Observation incomplete; no database was changed. Copy the JSON output for diagnosis.' }
