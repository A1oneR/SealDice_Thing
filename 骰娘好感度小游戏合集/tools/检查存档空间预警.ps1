param(
    [Parameter(Mandatory=$true)][string]$CoreDirectory,
    [int]$WarnDatabaseMiB = 512,
    [int]$MinFreeGiB = 2,
    [string]$RendererBase = 'http://127.0.0.1:3891'
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath $CoreDirectory).Path
$database = Join-Path $root 'data\default\extensions\骰娘好感度（小游戏合集）\storage.db'
$file = Get-Item -LiteralPath $database
$drive = New-Object System.IO.DriveInfo([IO.Path]::GetPathRoot($file.FullName))
$alerts = @()
if ($file.Length -ge $WarnDatabaseMiB*1MB) { $alerts += '好感度数据库超过预警大小，请先分析有效数据与历史记录，再安排离线维护。' }
if ($drive.AvailableFreeSpace -lt $MinFreeGiB*1GB) { $alerts += '数据库所在磁盘剩余空间不足，请及时腾出空间。' }
$health = $null
try {
    $request = [Net.HttpWebRequest]::Create($RendererBase.TrimEnd('/')+'/health')
    $request.Proxy = $null
    $request.Timeout = 5000
    $request.ReadWriteTimeout = 5000
    $response = $request.GetResponse()
    try {
        $reader = New-Object IO.StreamReader($response.GetResponseStream())
        try { $data = $reader.ReadToEnd() | ConvertFrom-Json } finally { $reader.Dispose() }
        $health = @{ok=$data.ok;service=$data.service;economyProtocol=$data.estateEconomyTransactions}
        if ($data.estateEconomyTransactions -ne 'lean-v1') { $alerts += '后端未报告 lean-v1，请确认更新并重启了实际运行的 renderer。' }
    } finally { $response.Dispose() }
} catch { $health = @{ok=$false;error='health check unavailable'}; $alerts += '无法读取庄园健康检查，请核对地址与运行状态。' }
[pscustomobject]@{
    time=(Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
    databasePath=$file.FullName
    databaseBytes=$file.Length
    databaseMiB=[math]::Round($file.Length/1MB,2)
    diskFreeGiB=[math]::Round($drive.AvailableFreeSpace/1GB,2)
    warnDatabaseMiB=$WarnDatabaseMiB
    minFreeGiB=$MinFreeGiB
    renderer=$health
    alerts=$alerts
    note='Read only. Does not scan/open the database engine, alter files, schedule tasks or restart services. Thresholds are maintenance reminders, not proof of data corruption. Verify SealDice has loaded affection 1.48.12 and compact-defaults-v1 separately.'
} | ConvertTo-Json -Depth 6
