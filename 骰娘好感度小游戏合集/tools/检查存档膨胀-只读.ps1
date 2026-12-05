param(
    [string]$CoreDirectory,
    [string]$DatabasePath,
    [string]$Python = 'python',
    [switch]$InventoryOnly
)
$ErrorActionPreference = 'Stop'
if (-not $CoreDirectory -and -not $DatabasePath) {
    throw 'Specify -CoreDirectory or the exact -DatabasePath.'
}
$root = $null
$files = @()
if ($CoreDirectory) {
    $root = (Resolve-Path -LiteralPath $CoreDirectory).Path
    $extensions = Join-Path $root 'data\default\extensions'
    if (Test-Path -LiteralPath $extensions) {
        $files = @(Get-ChildItem -LiteralPath $extensions -Directory | ForEach-Object {
            $candidate = Join-Path $_.FullName 'storage.db'
            if (Test-Path -LiteralPath $candidate -PathType Leaf) { Get-Item -LiteralPath $candidate }
        } | Sort-Object Length -Descending)
    }
    if (-not $DatabasePath) {
        $DatabasePath = Join-Path $extensions '骰娘好感度（小游戏合集）\storage.db'
    }
}
$database = Get-Item -LiteralPath $DatabasePath
if ($database.PSIsContainer) { throw 'DatabasePath must be a file.' }
$processes = @(Get-CimInstance Win32_Process | Where-Object { $_.Name -like 'sealdice*.exe' } | ForEach-Object {
    $version = $null
    if ($_.ExecutablePath -and (Test-Path -LiteralPath $_.ExecutablePath)) {
        $version = (Get-Item -LiteralPath $_.ExecutablePath).VersionInfo.ProductVersion
    }
    [pscustomobject]@{ name=$_.Name; pid=$_.ProcessId; executablePath=$_.ExecutablePath; productVersion=$version }
})
$report = [ordered]@{
    time=(Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
    coreDirectory=$root
    databasePath=$database.FullName
    databaseBytes=$database.Length
    databaseGiB=[math]::Round($database.Length/1GB,3)
    modified=$database.LastWriteTime.ToString('yyyy-MM-dd HH:mm:ss')
    processes=$processes
    extensionDatabases=@($files | Select-Object -First 20 | ForEach-Object {
        [pscustomobject]@{path=$_.FullName;bytes=$_.Length;gib=[math]::Round($_.Length/1GB,3)}
    })
    disks=@(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | ForEach-Object {
        [pscustomobject]@{drive=$_.DeviceID;freeBytes=$_.FreeSpace;sizeBytes=$_.Size}
    })
    analysis=$null
    note='Read only. Does not stop processes, open the database engine, compact, delete, change locks, send messages or modify assets. Process executable paths do not prove the database holder or working directory. ProductVersion may be empty; check the core startup version in logs.'
}
if (-not $InventoryOnly) {
    $analyzer = Join-Path $PSScriptRoot 'analyze_storage_readonly.py'
    if (-not (Test-Path -LiteralPath $analyzer)) { throw 'Keep analyze_storage_readonly.py beside this script.' }
    Write-Host 'Scanning database read-only; no data values will be printed. Please wait...'
    # Suppress Python progress so redirected output remains JSON in both PS 5.1 and 7.
    $savedPreference = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        $nativeOutput = @(& $Python $analyzer $database.FullName --quiet 2>&1)
        $nativeExit = $LASTEXITCODE
    } finally { $ErrorActionPreference = $savedPreference }
    $jsonLines = @($nativeOutput | Where-Object { $_ -is [string] })
    $progressLines = @($nativeOutput | Where-Object { $_ -isnot [string] })
    foreach ($line in $progressLines) { Write-Host ([string]$line) }
    try { $report.analysis = ($jsonLines -join "`n") | ConvertFrom-Json }
    catch { throw 'Analyzer produced no JSON. Check Python 3 is installed; use -Python with its full path, or -InventoryOnly.' }
    if ($nativeExit -ne 0) { $report.note += ' Analysis is incomplete; do not infer recoverable space from partial data.' }
}
$report | ConvertTo-Json -Depth 12
