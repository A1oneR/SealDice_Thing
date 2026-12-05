param([Parameter(Mandatory=$true)][string]$CoreDirectory)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath $CoreDirectory).Path
$extensionPath = Join-Path $root 'data\default\extensions\骰娘好感度（小游戏合集）'
$processes = @(Get-CimInstance Win32_Process | Where-Object { $_.Name -like 'sealdice*.exe' } | ForEach-Object {
    [pscustomobject]@{name=$_.Name;pid=$_.ProcessId;executablePath=$_.ExecutablePath;parentPid=$_.ParentProcessId}
})
$files = @()
if (Test-Path -LiteralPath $extensionPath) {
    $files = @(Get-ChildItem -LiteralPath $extensionPath -File | Where-Object { $_.Name -like 'storage.db*' } | ForEach-Object {
        [pscustomobject]@{name=$_.Name;bytes=$_.Length;mb=[math]::Round($_.Length/1MB,2);modified=$_.LastWriteTime.ToString('yyyy-MM-dd HH:mm:ss')}
    })
}
[pscustomobject]@{
    time=(Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
    coreDirectory=$root
    processes=$processes
    databaseFiles=$files
    note='Read only. A .lock file existing does not mean it is locked. Executable paths do not prove working directories. To identify the actual storage.db holder use Process Explorer Find Handle or DLL; search storage.db. This script does not open, compact, delete or modify the database, stop services, or alter proxies.'
} | ConvertTo-Json -Depth 6
