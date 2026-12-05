param([Parameter(Mandatory=$true)][string]$CoreDirectory)
$ErrorActionPreference='Stop'
$packageRoot=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$target=(Resolve-Path -LiteralPath $CoreDirectory).Path.TrimEnd('\','/')
$manifest=Get-Content -LiteralPath (Join-Path $packageRoot '上传文件校验清单.json') -Raw -Encoding UTF8 | ConvertFrom-Json
function Read-Hash([string]$file) {
    $stream=[IO.File]::OpenRead($file);$sha=[Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-','') }
    finally { $sha.Dispose();$stream.Dispose() }
}
if((Get-Item -LiteralPath $target).Attributes -band [IO.FileAttributes]::ReparsePoint){throw '目标是目录链接，请改用实际核心目录。'}
$relative=[string]$manifest.core.path
if($relative -notmatch '^core/[a-zA-Z0-9._-]+\.exe$'){throw '无效的核心包路径。'}
$source=Join-Path $packageRoot $relative
if((Get-Item -LiteralPath $source).Length -ne $manifest.core.bytes -or (Read-Hash $source) -ne $manifest.core.sha256){throw '新核心校验失败，尚未写入目标目录。'}
$oldName=[string]$manifest.core.baselineFile
if($oldName -notmatch '^[a-zA-Z0-9._-]+\.exe$'){throw '无效的旧核心文件名。'}
$old=Join-Path $target $oldName
if(-not (Test-Path -LiteralPath $old) -or (Read-Hash $old) -ne $manifest.core.baselineSha256){throw '该目录的原核心与已核对的1613构建不符，尚未写入。请核对目标目录和原EXE。'}
try {$cores=@(Get-CimInstance -Query "SELECT ProcessId,Name,ExecutablePath FROM Win32_Process WHERE Name LIKE 'sealdice%'")}
catch {throw '无法只读核对运行中的海豹进程，尚未写入。请在有权限的PowerShell中重试。'}
foreach($process in $cores){
    if(-not $process.ExecutablePath){throw '存在路径不可读取的海豹进程，无法确认目标已停止；尚未写入。'}
    if($process.ExecutablePath.StartsWith($target+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)){
        throw "请先正常退出此目录的海豹实例（PID $($process.ProcessId)）；本脚本不强制结束进程。"
    }
}
$destination=Join-Path $target ([IO.Path]::GetFileName($relative))
if(Test-Path -LiteralPath $destination){
    if((Read-Hash $destination) -ne $manifest.core.sha256){throw '同名新EXE已经存在且内容不同，保留原件；请核对。'}
}else{Copy-Item -LiteralPath $source -Destination $destination}
if((Read-Hash $destination) -ne $manifest.core.sha256){throw '核心复制后校验失败。原EXE与数据未修改。'}
Write-Output "新核心已就位：$destination"
Write-Output '原1613 EXE已保留，data和.env未修改。请使用新EXE启动，并沿用原工作目录与启动参数。'
Write-Output '版本标识：1.6.1-dev+AirSP.storagegc.20261025；运行日志将显示 [扩展存储回收]。'
