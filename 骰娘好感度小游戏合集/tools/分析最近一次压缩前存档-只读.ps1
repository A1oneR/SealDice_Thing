param(
    [Parameter(Mandatory=$true)][string]$CoreDirectory,
    [string]$MaintenanceReport,
    [string]$Python='python'
)
$ErrorActionPreference='Stop'
$root=(Resolve-Path -LiteralPath $CoreDirectory).Path
$databaseFolder=Join-Path $root 'data\default\extensions\骰娘好感度（小游戏合集）'
if (-not $MaintenanceReport) {
    $candidates=@(Get-ChildItem -LiteralPath $databaseFolder -Directory -Filter 'storage-maintenance-*' | ForEach-Object {
        $file=Join-Path $_.FullName 'report.json'
        if (Test-Path -LiteralPath $file -PathType Leaf) { Get-Item -LiteralPath $file }
    } | Sort-Object LastWriteTime -Descending)
    foreach ($candidate in $candidates) {
        try {
            $record=Get-Content -LiteralPath $candidate.FullName -Raw -Encoding UTF8 | ConvertFrom-Json
            if ($record.ok -eq $true -and $record.stage -eq 'complete' -and (Test-Path -LiteralPath (Join-Path $candidate.DirectoryName 'original.storage.db.gz') -PathType Leaf)) {
                $MaintenanceReport=$candidate.FullName
                break
            }
        } catch { }
    }
}
if (-not $MaintenanceReport) { throw 'No completed maintenance backup found. Specify -MaintenanceReport with its report.json path; do not extract or modify the backup.' }
$reportPath=(Resolve-Path -LiteralPath $MaintenanceReport).Path
$record=Get-Content -LiteralPath $reportPath -Raw -Encoding UTF8 | ConvertFrom-Json
Write-Host ('Backup report: '+$reportPath)
Write-Host ('Original size GiB: '+[math]::Round($record.originalBytes/1GB,3))
Write-Host 'Read only: reads the compressed original log without extracting it or changing any database.'
$analyzer=Join-Path $PSScriptRoot 'analyze_storage_readonly.py'
if (-not (Test-Path -LiteralPath $analyzer -PathType Leaf)) { throw 'Keep analyze_storage_readonly.py beside this script.' }
$savedPreference=$ErrorActionPreference
try {
    $ErrorActionPreference='Continue'
    & $Python $analyzer --maintenance-report $reportPath --profile-fields 2>&1 | ForEach-Object { Write-Host ([string]$_) }
    $code=$LASTEXITCODE
} finally { $ErrorActionPreference=$savedPreference }
if ($code -ne 0) { throw 'Analysis incomplete. Copy the output; no database or backup was modified.' }
