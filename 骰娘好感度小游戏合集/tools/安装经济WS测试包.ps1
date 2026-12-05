param([Parameter(Mandatory=$true)][string]$TargetRoot)
$ErrorActionPreference='Stop'
$packageRoot=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$target=(Resolve-Path -LiteralPath $TargetRoot).Path.TrimEnd('\','/')
if ($packageRoot -eq $target) { throw '请先将包解压到独立目录，再指定实际服务目录。' }
if (-not (Test-Path -LiteralPath (Join-Path $target 'renderer/server.js'))) { throw '目标必须是现有插件项目目录，其中应包含 renderer/server.js。' }
$manifest=Get-Content -LiteralPath (Join-Path $packageRoot '上传文件校验清单.json') -Raw -Encoding UTF8 | ConvertFrom-Json
function Read-Hash([string]$file) {
  $stream=[IO.File]::OpenRead($file);$sha=[Security.Cryptography.SHA256]::Create()
  try { return [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-','') } finally { $sha.Dispose();$stream.Dispose() }
}
function Safe-Path([string]$base,[string]$relative) {
  if ($relative -match '(^|/)data(/|$)|(^|/)\.git(/|$)' -or $relative.Contains('\') -or [IO.Path]::IsPathRooted($relative)) { throw "禁止的包内路径：$relative" }
  $full=[IO.Path]::GetFullPath((Join-Path $base $relative))
  if (-not $full.StartsWith($base.TrimEnd('\','/')+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)) { throw "路径越界：$relative" }
  return $full
}
foreach ($row in $manifest.files) {
  $source=Safe-Path $packageRoot $row.path
  if ((Get-Item -LiteralPath $source).Length -ne $row.bytes -or (Read-Hash $source) -ne $row.sha256) { throw "包文件校验失败：$($row.path)" }
  $destination=Safe-Path $target $row.path
  # Refuse redirected folders, including a symlinked node_modules directory.
  $cursor=Split-Path -Parent $destination
  while ($cursor.Length -ge $target.Length) {
    if ((Test-Path -LiteralPath $cursor) -and ((Get-Item -LiteralPath $cursor).Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw "目标包含目录链接，请手动核对：$cursor" }
    if ($cursor -eq $target) { break }; $cursor=Split-Path -Parent $cursor
  }
}
$backup=Join-Path $target ('backup-economy-ws-'+(Get-Date -Format 'yyyyMMdd-HHmmss'))
if (Test-Path -LiteralPath $backup) { throw '备份目录已存在，请稍后重试。' }
New-Item -ItemType Directory -Path $backup | Out-Null
$records=@()
# Finish all backups before replacing any runtime file.
foreach ($row in $manifest.files) {
  $destination=Safe-Path $target $row.path; $exists=Test-Path -LiteralPath $destination
  $records+=@{path=$row.path;existed=$exists}
  if ($exists) { $saved=Safe-Path $backup $row.path; New-Item -ItemType Directory -Force -Path (Split-Path -Parent $saved) | Out-Null; Copy-Item -LiteralPath $destination -Destination $saved }
}
@{target=$target;version=$manifest.version;files=$records} | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $backup 'rollback-manifest.json') -Encoding UTF8
foreach ($row in $manifest.files) {
  $destination=Safe-Path $target $row.path
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $destination) | Out-Null
  Copy-Item -LiteralPath (Safe-Path $packageRoot $row.path) -Destination $destination -Force
  if ((Read-Hash $destination) -ne $row.sha256) { throw "上传后校验失败：$($row.path)，备份位于 $backup" }
}
Write-Output "安装完成：$($manifest.version)，文件数 $($manifest.files.Count)"
Write-Output "备份目录：$backup"
Write-Output '请重启对应 renderer 服务、更新海豹实际加载的JS插件，再运行 tools/检查庄园界面版本.ps1。本脚本不停止服务、不修改存档或代理。'
