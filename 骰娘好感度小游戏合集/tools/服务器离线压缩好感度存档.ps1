param(
    [Parameter(Mandatory=$true)][string]$CoreDirectory,
    [string]$Python = 'python',
    [switch]$CoreStopped,
    [switch]$ReleaseOldFile,
    [string]$RestoreReport
)
$ErrorActionPreference = 'Stop'
if (-not $CoreStopped) { throw 'Stop the target SealDice core and related estate/LogAI business first, then specify -CoreStopped. This script never stops or starts services.' }
$root = (Resolve-Path -LiteralPath $CoreDirectory).Path
$database = Join-Path $root 'data\default\extensions\骰娘好感度（小游戏合集）\storage.db'
if (-not (Test-Path -LiteralPath $database -PathType Leaf)) { throw 'The affection storage.db was not found in this core directory.' }
$worker = Join-Path $PSScriptRoot 'compact_storage_offline.py'
$verifier = Join-Path $PSScriptRoot 'storage-verify.exe'
foreach ($file in @($worker, $verifier, (Join-Path $PSScriptRoot 'analyze_storage_readonly.py'))) {
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw 'Extract the whole package into one directory before running.' }
}
$arguments = @($worker, $database, '--apply', '--core-stopped', '--verifier', $verifier)
if ($ReleaseOldFile) { $arguments += '--release-old-file' }
if ($RestoreReport) {
    if ($ReleaseOldFile) { throw 'Do not combine RestoreReport with ReleaseOldFile.' }
    $arguments += @('--restore-report', (Resolve-Path -LiteralPath $RestoreReport).Path)
    Write-Host 'Rollback restores the maintenance-time snapshot. New progress will be preserved in before-rollback.db, not merged.'
}
Write-Host 'Offline maintenance: keep the target services stopped until completion.'
Write-Host 'The original is changed only after compressed backup and native BuntDB validation.'
$savedPreference = $ErrorActionPreference
try {
    $ErrorActionPreference = 'Continue'
    & $Python @arguments 2>&1 | ForEach-Object { Write-Host ([string]$_) }
    $resultCode = $LASTEXITCODE
} finally { $ErrorActionPreference = $savedPreference }
if ($resultCode -ne 0) { throw 'Maintenance did not complete. Retain ALL original/backup files and copy the displayed report. Do not restart if stage is replacing/installed or database paths are uncertain.' }
Write-Host 'Complete. Keep original.storage.db.gz and report.json. Start services manually and verify assets.'
