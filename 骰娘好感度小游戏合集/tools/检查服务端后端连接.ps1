# Read-only connectivity diagnosis. Does not restart services, change proxies,
# submit LogAI jobs, or send QQ messages. Compatible with Windows PowerShell 5.1.
param([string]$OneBotBase = 'http://127.0.0.1:34567', [string]$RendererBase = 'http://127.0.0.1:3891', [string]$LogAIBase = 'http://127.0.0.1:8000')
$ErrorActionPreference = 'Continue'
Add-Type -AssemblyName System.Net.Http

function Hide-Secret([string]$Value) {
    if (-not $Value) { return $Value }
    return ($Value -replace '://[^/@\s]+@', '://[redacted]@' -replace '(?i)([?&](?:token|key|password|secret|access_token)=)[^&\s]+', '$1[redacted]' -replace '(?i)((?:--token|--password|--secret)\s+)\S+', '$1[redacted]')
}

function Test-BackendHttp([string]$Label, [string]$Url, [bool]$UseProxy) {
    $taskHandler = New-Object System.Net.Http.HttpClientHandler
    $taskHandler.UseProxy = $UseProxy
    $taskClient = New-Object System.Net.Http.HttpClient($taskHandler)
    $taskClient.Timeout = [TimeSpan]::FromSeconds(5)
    $taskClock = [Diagnostics.Stopwatch]::StartNew()
    try {
        $taskResponse = $taskClient.GetAsync($Url).GetAwaiter().GetResult()
        $taskBody = $taskResponse.Content.ReadAsStringAsync().GetAwaiter().GetResult()
        $taskResult = [ordered]@{label=$Label;url=$Url;proxyMode=$(if($UseProxy){'default settings'}else{'direct, proxy disabled for this request only'});status=[int]$taskResponse.StatusCode;ms=$taskClock.ElapsedMilliseconds}
        try {
            $taskJson = $taskBody | ConvertFrom-Json
            foreach($taskField in @('status','ok','message','service','retcode','error')) {
                if ($null -ne $taskJson.$taskField) { $taskResult['response_'+$taskField] = Hide-Secret ([string]$taskJson.$taskField) }
            }
            if ($taskJson.data -and $Label -eq 'OneBot version') {
                $taskResult.app_name=$taskJson.data.app_name
                $taskResult.app_version=$taskJson.data.app_version
            }
        } catch { $taskResult.contentType = [string]$taskResponse.Content.Headers.ContentType }
        [pscustomobject]$taskResult
    } catch {
        [pscustomobject]@{label=$Label;url=$Url;proxyMode=$(if($UseProxy){'default settings'}else{'direct, proxy disabled for this request only'});ms=$taskClock.ElapsedMilliseconds;error=(Hide-Secret $_.Exception.GetBaseException().Message)}
    } finally { $taskClock.Stop(); $taskClient.Dispose(); $taskHandler.Dispose() }
}

$taskProcesses = @(Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(sealdice.*|python.*|node|frpc|.*mihomo.*|clash.*|verge.*)\.exe$' } | ForEach-Object {
    [pscustomobject]@{name=$_.Name;pid=$_.ProcessId;commandLine=(Hide-Secret $_.CommandLine)}
})
$taskPortNumbers = @(3891,8000,34567,3211,32111,7890,7897,([uri]$OneBotBase).Port,([uri]$RendererBase).Port,([uri]$LogAIBase).Port)
$taskPorts = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -in $taskPortNumbers } | ForEach-Object {
    $taskOwner = Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue
    [pscustomobject]@{address=$_.LocalAddress;port=$_.LocalPort;pid=$_.OwningProcess;process=$taskOwner.ProcessName}
})
$taskProxy = Get-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings' -ErrorAction SilentlyContinue
$taskProxyReport = [ordered]@{ProxyEnable=$taskProxy.ProxyEnable;ProxyServer=(Hide-Secret $taskProxy.ProxyServer);ProxyOverride=$taskProxy.ProxyOverride}
$taskEnv = @()
foreach($taskScope in @('Process','User','Machine')) {
    foreach($taskName in @('HTTP_PROXY','HTTPS_PROXY','ALL_PROXY','NO_PROXY')) {
        $taskValue = [Environment]::GetEnvironmentVariable($taskName,$taskScope)
        if($taskValue) { $taskEnv += [pscustomobject]@{scope=$taskScope;name=$taskName;value=(Hide-Secret $taskValue)} }
    }
}
$taskUrls = @(
    @('Renderer health', ($RendererBase.TrimEnd('/')+'/health')),
    @('LogAI route (missing task is expected)', ($LogAIBase.TrimEnd('/')+'/api/status?id=codex_connectivity_probe_missing')),
    @('OneBot version', ($OneBotBase.TrimEnd('/')+'/get_version_info'))
)
$taskRequests = @()
foreach($taskMode in @($false,$true)) {
    foreach($taskPair in $taskUrls) { $taskRequests += Test-BackendHttp $taskPair[0] $taskPair[1] $taskMode }
}
$taskReport = [ordered]@{
    time=(Get-Date -Format 'yyyy-MM-dd HH:mm:ss');
    note='Run on the Windows server hosting SealDice. Environment values belong to this shell/User/Machine, not necessarily the already-running SealDice process. Proxy settings are read only; no LogAI task or QQ message is submitted.';
    processes=$taskProcesses;listeners=$taskPorts;windowsProxy=$taskProxyReport;proxyEnvironment=$taskEnv;requests=$taskRequests
}
$taskOutput = Join-Path $env:TEMP ('sealdice-backend-check-'+(Get-Date -Format 'yyyyMMdd-HHmmss')+'.json')
$taskJsonReport = $taskReport | ConvertTo-Json -Depth 6
$taskJsonReport | Set-Content -LiteralPath $taskOutput -Encoding UTF8
Write-Output $taskJsonReport
Write-Output ('Report file: '+$taskOutput)
