param(
    [string]$CoreDirectory='C:\Users\Administrator\Desktop\sealdice-core-master',
    [string]$Python='python',
    [ValidateRange(1,300)][int]$Seconds=60
)
$ErrorActionPreference='Stop'
$root=(Resolve-Path -LiteralPath $CoreDirectory).Path
$database=Join-Path $root 'data\default\extensions\骰娘好感度（小游戏合集）\storage.db'
if (-not (Test-Path -LiteralPath $database -PathType Leaf)) { throw 'The affection storage.db was not found.' }
foreach($name in @('analyze_storage_readonly.py','observe_storage_tail_readonly.py')) {
    if(-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot $name))) { throw "Keep $name beside this script." }
}
function Read-Hash([string]$Path) {
    $stream=[IO.File]::OpenRead($Path);$sha=[Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-','') }
    finally { $sha.Dispose();$stream.Dispose() }
}
$processes=@();$processQuery='ok'
try {
    foreach($process in @(Get-CimInstance -Query "SELECT ProcessId,Name,ExecutablePath FROM Win32_Process WHERE Name LIKE 'sealdice%'")) {
        $hash=$null;$status='path-unavailable'
        if($process.ExecutablePath) {
            try { $hash=Read-Hash $process.ExecutablePath;$status='ok' }
            catch { $status='hash-unavailable' }
        }
        $processes+=@{pid=$process.ProcessId;name=$process.Name;path=$process.ExecutablePath;sha256=$hash;status=$status}
    }
} catch { $processQuery='unavailable' }
$scripts=@()
foreach($folder in @((Join-Path $root 'data\scripts'),(Join-Path $root 'data\default\scripts'))) {
    if(-not (Test-Path -LiteralPath $folder -PathType Container)) { continue }
    foreach($file in @(Get-ChildItem -LiteralPath $folder -File -Filter '*.js' -Recurse)) {
        if($file.Length -gt 16MB) { continue }
        $text=[IO.File]::ReadAllText($file.FullName)
        if($text -notmatch '(?m)^\s*//\s*@name\s+骰娘好感度（小游戏合集）\s*$') { continue }
        $version=$null
        if($text -match '(?m)^\s*//\s*@version\s+(\S+)') { $version=$matches[1] }
        $scripts+=@{path=$file.FullName;versionOnDisk=$version;sha256=(Read-Hash $file.FullName);
            hasMaterializedWriter=$text.Contains("profileStorageWriter:'json-materialized-v2'");
            hasWarehouseBatchPolicy=($text.Contains("warehouseBatchPolicy:'industrial-self-zero-v1'") -or $text.Contains("warehouseBatchPolicy:'industrial-self-zero-at-write-v2'"))}
    }
}
Write-Host 'Read only. Observe new appends for the requested seconds; old database history is NOT scanned or copied.'
Write-Host 'No service restart, maintenance, file replacement, JS execution, asset changes or network requests.'
$savedPreference=$ErrorActionPreference
try {
    $ErrorActionPreference='Continue'
    $output=@(& $Python (Join-Path $PSScriptRoot 'observe_storage_tail_readonly.py') $database --seconds $Seconds 2>&1)
    $code=$LASTEXITCODE
} finally { $ErrorActionPreference=$savedPreference }
try { $analysis=($output -join "`n") | ConvertFrom-Json }
catch { throw 'No valid JSON from Python. Check Python 3; the database was not changed.' }
[ordered]@{
    readOnly=$true
    time=(Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
    activeCoreProcessQuery=$processQuery
    activeCoreProcesses=$processes
    onDiskScriptCandidates=$scripts
    observation=$analysis
    note='EXE paths/hashes identify running candidates, not proof of which process owns this database. Disk JS versions do not prove the loaded VM or backend rules. No process arguments, keys or profile values are output.'
} | ConvertTo-Json -Depth 24
if($code -ne 0) { Write-Host 'Window incomplete. Keep the JSON. This is not a corruption diagnosis; retry a quiet boundary if needed.' }
