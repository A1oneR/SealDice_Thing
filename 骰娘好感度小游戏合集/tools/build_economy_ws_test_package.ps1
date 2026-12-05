param([string]$OutputDirectory='tmp/上传测试包-20261013',[string]$Version='1.48.2',[string]$BaselinePackage='tmp/骰娘好感度庄园-完整上传包-20261011-响应式牌桌.zip',[string]$ReleaseNotes='docs/经济WS测试包上传说明-20261013.md')
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$out=[IO.Path]::GetFullPath((Join-Path $root $OutputDirectory))
if (-not $out.StartsWith($root+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)) { throw '输出必须在项目目录内。' }
New-Item -ItemType Directory -Force -Path $out | Out-Null
$prefix='骰娘好感度小游戏合集/'
$files=@('骰娘好感度小游戏合集2.js','启动图片服务.ps1','NOTICE.md',$ReleaseNotes,'tools/检查庄园界面版本.ps1','tools/检查服务端后端连接.ps1','tools/安装经济WS测试包.ps1','tools/回退经济WS测试包.ps1')
$files+=@(Get-ChildItem -LiteralPath (Join-Path $root 'renderer') -File | Where-Object { ($_.Extension -in @('.js','.html','.css')) -and $_.Name -ne 'test_emoji.js' -or $_.Name -in @('package.json','package-lock.json') } | ForEach-Object { 'renderer/'+$_.Name })
foreach ($folder in @('renderer/assets','renderer/node_modules/ws','renderer/node_modules/@napi-rs/canvas','renderer/node_modules/@napi-rs/canvas-win32-x64-msvc')) {
  if (-not (Test-Path -LiteralPath (Join-Path $root $folder))) { throw "缺少运行资源：$folder" }
  $files+=@(Get-ChildItem -LiteralPath (Join-Path $root $folder) -Recurse -File | ForEach-Object { $_.FullName.Substring($root.Length+1).Replace('\','/') })
}
$files=@($files | Sort-Object -Unique)
foreach ($file in $files) { if ($file -match '(^|/)(data|\.git|logs?|tmp)(/|$)|frpc\.toml|\.key$|\.env' ) { throw "禁止发布私有文件：$file" } }
$baseline=Join-Path $root $BaselinePackage
if ((Get-Content -LiteralPath (Join-Path $root 'renderer/package.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version -ne $Version -or -not ((Get-Content -LiteralPath (Join-Path $root '骰娘好感度小游戏合集2.js') -TotalCount 6 -Encoding UTF8) -match ('@version\s+'+[regex]::Escape($Version)+'$'))) { throw '源码版本与待打包版本不一致。' }
$old=[IO.Compression.ZipFile]::OpenRead($baseline)
function Hash-Entry($entry) { $stream=$entry.Open();$sha=[Security.Cryptography.SHA256]::Create();try { [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-','') } finally { $sha.Dispose();$stream.Dispose() } }
try {
  $rows=@();$changed=@()
  foreach ($file in $files) { $source=Join-Path $root $file;$hash=(Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash;$rows+=@{path=$file;bytes=(Get-Item -LiteralPath $source).Length;sha256=$hash};$entry=$old.GetEntry($prefix+$file);if (-not $entry -or (Hash-Entry $entry) -ne $hash) { $changed+=$file } }
} finally { $old.Dispose() }
function Package([string]$name,[string]$kind,$selected) {
  $target=Join-Path $out $name
  if (Test-Path -LiteralPath $target) { throw "保留旧包，请换输出目录：$target" }
  $archive=[IO.Compression.ZipFile]::Open($target,[IO.Compression.ZipArchiveMode]::Create)
  try {
    foreach ($file in $selected) { [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,(Join-Path $root $file),($prefix+$file),[IO.Compression.CompressionLevel]::Optimal) | Out-Null }
    $manifest=@{version=$Version;date='2026-10-13';kind=$kind;phase='economy-ws-test';baseline=[IO.Path]::GetFileName($baseline);platform='Windows x64';offlineDependencies=$true;files=@($rows | Where-Object { $_.path -in $selected })}
    $entry=$archive.CreateEntry($prefix+'上传文件校验清单.json');$writer=[IO.StreamWriter]::new($entry.Open(),[Text.UTF8Encoding]::new($false));try { $writer.Write(($manifest | ConvertTo-Json -Depth 6)) } finally { $writer.Dispose() }
  } finally { $archive.Dispose() }
  $check=[IO.Compression.ZipFile]::OpenRead($target)
  try { foreach ($row in $manifest.files) { $entry=$check.GetEntry($prefix+$row.path);if (-not $entry -or $entry.Length -ne $row.bytes -or (Hash-Entry $entry) -ne $row.sha256) { throw "ZIP校验失败：$($row.path)" } } } finally { $check.Dispose() }
  @{file=$target;kind=$kind;files=$manifest.files.Count;sizeMB=[math]::Round((Get-Item -LiteralPath $target).Length/1MB,2);sha256=(Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash}
}
$changed=@($changed+@($ReleaseNotes,'tools/安装经济WS测试包.ps1','tools/回退经济WS测试包.ps1','tools/检查庄园界面版本.ps1') | Sort-Object -Unique)
$results=@(Package ('骰娘好感度-'+$Version+'-Windows完整测试包.zip') 'full' $files;Package ('骰娘好感度-'+$Version+'-Windows增量测试包.zip') 'patch' $changed)
$results | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $out '包校验结果.json') -Encoding UTF8
$results | ConvertTo-Json -Depth 4
