# Windows PowerShell 5.1 compatible. Proxy overrides belong to the FRP child
# only. Does not change the caller, registry, Clash settings, or TUN routing.
function New-AffectionFrpcStartInfo([string]$FilePath, [string]$ConfigPath) {
    $taskFrpcInfo = New-Object System.Diagnostics.ProcessStartInfo
    $taskFrpcInfo.FileName = $FilePath
    $taskFrpcInfo.Arguments = '-c "' + $ConfigPath + '"'
    $taskFrpcInfo.WorkingDirectory = Split-Path -Parent $FilePath
    $taskFrpcInfo.UseShellExecute = $false
    $taskFrpcInfo.CreateNoWindow = $true
    foreach ($taskProxyName in @('HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY')) {
        $taskFrpcInfo.EnvironmentVariables.Remove($taskProxyName)
    }
    $taskFrpcInfo.EnvironmentVariables['NO_PROXY'] = '*'
    return $taskFrpcInfo
}

function Invoke-AffectionFrpcDirect([string]$FilePath, [string]$ConfigPath) {
    $taskFrpcProcess = New-Object System.Diagnostics.Process
    $taskFrpcProcess.StartInfo = New-AffectionFrpcStartInfo $FilePath $ConfigPath
    try {
        if (-not $taskFrpcProcess.Start()) { throw 'Could not start FRP child process.' }
        $taskFrpcProcess.WaitForExit()
        return $taskFrpcProcess.ExitCode
    } finally { $taskFrpcProcess.Dispose() }
}
