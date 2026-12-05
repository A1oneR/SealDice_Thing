param(
    [Parameter(Mandatory=$true)][string]$CoreDirectory,
    [string]$Python='python',
    [ValidateRange(1,300)][int]$Seconds=60
)
$ErrorActionPreference='Stop'
function Read-Hash([string]$Path) {
    $stream=[IO.File]::OpenRead($Path)
    $hash=[Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($hash.ComputeHash($stream)).Replace('-','') }
    finally { $hash.Dispose();$stream.Dispose() }
}
$root=(Resolve-Path -LiteralPath $CoreDirectory).Path
$database=Join-Path $root 'data\default\extensions\骰娘好感度（小游戏合集）\storage.db'
if (-not (Test-Path -LiteralPath $database -PathType Leaf)) { throw 'The affection storage.db was not found.' }
foreach ($name in @('analyze_storage_readonly.py','observe_storage_growth_readonly.py')) {
    if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot $name) -PathType Leaf)) { throw "Keep $name beside this script." }
}
$scripts=@()
foreach ($folder in @((Join-Path $root 'data\scripts'),(Join-Path $root 'data\default\scripts'))) {
    if (-not (Test-Path -LiteralPath $folder -PathType Container)) { continue }
    foreach ($file in @(Get-ChildItem -LiteralPath $folder -File -Filter '*.js' -Recurse)) {
        if ($file.Length -gt 16MB) { continue }
        $text=[IO.File]::ReadAllText($file.FullName)
        if ($text -notmatch '(?m)^\s*//\s*@name\s+骰娘好感度（小游戏合集）\s*$') { continue }
        $version=$null
        if ($text -match '(?m)^\s*//\s*@version\s+(\S+)') { $version=$matches[1] }
        $scripts+=@{path=$file.FullName;versionOnDisk=$version;sha256=(Read-Hash $file.FullName);hasMaterializedWriter=$text.Contains("profileStorageWriter:'json-materialized-v2'")}
    }
}
$executables=@(Get-ChildItem -LiteralPath $root -File -Filter 'sealdice*.exe' | ForEach-Object {
    @{path=$_.FullName;sha256=(Read-Hash $_.FullName);productVersion=$_.VersionInfo.ProductVersion}
})
Write-Host 'Read only: scans the current log twice with an observation pause. No database copies, JS execution, asset changes, maintenance or service control.'
Write-Host 'Keep ordinary service traffic running. Do not compact, replace the database or restart during this observation.'
$savedPreference=$ErrorActionPreference
try {
    $ErrorActionPreference='Continue'
    $output=@(& $Python (Join-Path $PSScriptRoot 'observe_storage_growth_readonly.py') $database --seconds $Seconds --profile-composition --quiet 2>&1)
    $code=$LASTEXITCODE
} finally { $ErrorActionPreference=$savedPreference }
try { $analysis=($output -join "`n") | ConvertFrom-Json }
catch { throw 'No valid JSON from Python. Check Python 3, and retain the console error. No database was changed.' }
[ordered]@{
    readOnly=$true
    time=(Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
    onDiskScriptCandidates=$scripts
    onDiskCoreCandidates=$executables
    observation=$analysis
    note='On-disk script versions and EXE hashes do not by themselves prove the loaded VM version or the storage owner. Script packages outside the two standard script folders are not scanned. No values, user IDs, key contents, API credentials or process command lines are output.'
} | ConvertTo-Json -Depth 24
if ($code -ne 0) { throw 'Observation incomplete. Keep the JSON; the database was not changed.' }
