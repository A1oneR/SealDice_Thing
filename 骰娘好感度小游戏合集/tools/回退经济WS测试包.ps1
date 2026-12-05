param([Parameter(Mandatory=$true)][string]$BackupRoot)
$ErrorActionPreference='Stop'
$backup=(Resolve-Path -LiteralPath $BackupRoot).Path
$record=Get-Content -LiteralPath (Join-Path $backup 'rollback-manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$target=(Resolve-Path -LiteralPath $record.target).Path
foreach ($row in $record.files) {
  if ($row.path.Contains('..') -or $row.path.Contains('\') -or [IO.Path]::IsPathRooted($row.path) -or $row.path -match '(^|/)data(/|$)') { throw '回退清单包含不安全路径。' }
}
foreach ($row in $record.files) {
  if ($row.existed) { Copy-Item -LiteralPath (Join-Path $backup $row.path) -Destination (Join-Path $target $row.path) -Force }
}
Write-Output '旧文件已恢复，请重启对应服务并重新加载原JS插件。升级新增文件保留，不会删除存档；旧源码不引用这些新增文件。'
