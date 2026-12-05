param([switch]$Visual,[switch]$Trade,[switch]$MarketBoard,[switch]$Equipment,[switch]$Header,[switch]$Economy,[switch]$Arcade,[switch]$Media,[switch]$Leisure,[switch]$Cards,[switch]$Responsive)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$prefix = '骰娘好感度小游戏合集/'
$files = @('骰娘好感度小游戏合集2.js','renderer/server.js','renderer/source_rules_runtime.js','renderer/estate_console.html','renderer/estate_source_engine.js','renderer/estate_domain_client.js')
$doc = Join-Path $projectRoot 'docs/庄园联动阶段交接-20261009.md'
$original = Join-Path $projectRoot 'tmp/骰娘好感度桌游-Windows上传包-20261009-暗牌修复.zip'
$patch = Join-Path $projectRoot 'tmp/骰娘好感度庄园-增量上传包-20261009.zip'
$full = Join-Path $projectRoot 'tmp/骰娘好感度庄园-完整上传包-20261009.zip'
$phase = 'estate-source-v1'
$releaseDate = '2026-10-09'
$pluginVersion = '1.44.1'
if ($Visual -or $Trade -or $MarketBoard -or $Equipment -or $Header) {
  $files += @('renderer/estate_visual.css','renderer/assets/estate-icons.png','renderer/assets/auction-yard.png','renderer/assets/casino-table.png')
  $doc = Join-Path $projectRoot 'docs/庄园界面优化与上传-20261009.md'
  $original = $full
  $patch = Join-Path $projectRoot 'tmp/骰娘好感度庄园-增量上传包-20261009-界面优化.zip'
  $full = Join-Path $projectRoot 'tmp/骰娘好感度庄园-完整上传包-20261009-界面优化.zip'
  $phase = 'estate-source-v1-visual'
}
if ($Trade -or $MarketBoard -or $Equipment -or $Header) {
  $files = @('renderer/estate_console.html','renderer/estate_domain_client.js','renderer/estate_visual.css','renderer/estate_source_engine.js','renderer/source_rules_runtime.js')
  $doc = Join-Path $projectRoot 'docs/市场仓库改版与上传-20261009.md'
  $original = $full
  $patch = Join-Path $projectRoot 'tmp/骰娘好感度庄园-增量上传包-20261009-市场仓库.zip'
  $full = Join-Path $projectRoot 'tmp/骰娘好感度庄园-完整上传包-20261009-市场仓库.zip'
  $phase = 'estate-source-v1-trade'
}
if ($MarketBoard -or $Equipment -or $Header) {
  $files += @('renderer/server.js','tools/检查市场界面版本.ps1')
  $doc = Join-Path $projectRoot 'docs/市场双栏看板与分类修复-20261010.md'
  $original = $full
  $patch = Join-Path $projectRoot 'tmp/骰娘好感度庄园-增量上传包-20261010-市场看板.zip'
  $full = Join-Path $projectRoot 'tmp/骰娘好感度庄园-完整上传包-20261010-市场看板.zip'
  $phase = 'estate-market-board-20261010'
  $releaseDate = '2026-10-10'
}
if ($Equipment -or $Header) {
  $files = @($files | Where-Object { $_ -ne 'tools/检查市场界面版本.ps1' }) + @('tools/检查庄园界面版本.ps1')
  $doc = Join-Path $projectRoot 'docs/设备租赁前端与上传-20261010.md'
  $original = $full
  $patch = Join-Path $projectRoot 'tmp/骰娘好感度庄园-增量上传包-20261010-设备租赁.zip'
  $full = Join-Path $projectRoot 'tmp/骰娘好感度庄园-完整上传包-20261010-设备租赁.zip'
  $phase = 'estate-equipment-20261010'
}
if ($Header) {
  $doc = Join-Path $projectRoot 'docs/统一导航头栏与上传-20261010.md'
  $original = $full
  $patch = Join-Path $projectRoot 'tmp/骰娘好感度庄园-增量上传包-20261010-统一导航.zip'
  $full = Join-Path $projectRoot 'tmp/骰娘好感度庄园-完整上传包-20261010-统一导航.zip'
  $phase = 'estate-header-20261010'
}
if ($Economy) {
  $files = @('骰娘好感度小游戏合集2.js','renderer/server.js','renderer/source_rules_runtime.js','renderer/estate_source_engine.js','renderer/estate_domain_client.js','renderer/estate_console.html','renderer/estate_visual.css','tools/检查庄园界面版本.ps1','docs/SealDiceSDK-2.0.md','docs/工业多人经济与个人档案交接-20261010.md')
  $doc = Join-Path $projectRoot 'docs/工业多人经济与个人档案交接-20261010.md'
  $original = Join-Path $projectRoot 'tmp/骰娘好感度庄园-完整上传包-20261010-统一导航.zip'
  $patch = Join-Path $projectRoot 'tmp/骰娘好感度庄园-增量上传包-20261010-经济联动.zip'
  $full = Join-Path $projectRoot 'tmp/骰娘好感度庄园-完整上传包-20261010-经济联动.zip'
  $phase = 'estate-economy-20261010'
  $pluginVersion = '1.45.0'
  $releaseDate = '2026-10-10'
}
if ($Arcade) {
  $files = @('骰娘好感度小游戏合集2.js','renderer/server.js','renderer/source_rules_runtime.js','renderer/estate_source_engine.js','renderer/estate_domain_client.js','renderer/arcade_domain_client.js','renderer/estate_console.html','renderer/estate_visual.css','tools/检查庄园界面版本.ps1','docs/刮刮乐全模块网页化与上传-20261010.md')
  $doc = Join-Path $projectRoot 'docs/刮刮乐全模块网页化与上传-20261010.md'
  $original = Join-Path $projectRoot 'tmp/骰娘好感度庄园-完整上传包-20261010-经济联动.zip'
  $patch = Join-Path $projectRoot 'tmp/骰娘好感度庄园-增量上传包-20261010-刮刮乐合集.zip'
  $full = Join-Path $projectRoot 'tmp/骰娘好感度庄园-完整上传包-20261010-刮刮乐合集.zip'
  $phase = 'estate-arcade-20261010'
  $pluginVersion = '1.46.0'
  $releaseDate = '2026-10-10'
}
if ($Media) {
  $files = @('renderer/server.js','renderer/gif-encoder.js','renderer/web_render_delivery.js','renderer/arcade_domain_client.js','renderer/estate_domain_client.js','renderer/estate_console.html','tools/检查庄园界面版本.ps1','docs/老虎机动图与图片传输优化-20261010.md')
  $doc = Join-Path $projectRoot 'docs/老虎机动图与图片传输优化-20261010.md'
  $original = Join-Path $projectRoot 'tmp/骰娘好感度庄园-完整上传包-20261010-刮刮乐合集.zip'
  $patch = Join-Path $projectRoot 'tmp/骰娘好感度庄园-增量上传包-20261010-动图加速.zip'
  $full = Join-Path $projectRoot 'tmp/骰娘好感度庄园-完整上传包-20261010-动图加速.zip'
  $phase = 'estate-arcade-media-20261010'
  $pluginVersion = '1.46.0'
  $releaseDate = '2026-10-10'
}
if ($Leisure) {
  $files = @('骰娘好感度小游戏合集2.js','renderer/server.js','renderer/source_rules_runtime.js','renderer/estate_source_engine.js','renderer/estate_domain_client.js','renderer/arcade_domain_client.js','renderer/leisure_source_rules.js','renderer/leisure_domain_client.js','renderer/estate_console.html','renderer/estate_visual.css','tools/检查庄园界面版本.ps1','docs/钓鱼益智快艇克一把与日常经济-20261010.md')
  $doc = Join-Path $projectRoot 'docs/钓鱼益智快艇克一把与日常经济-20261010.md'
  $original = Join-Path $projectRoot 'tmp/骰娘好感度庄园-完整上传包-20261010-动图加速.zip'
  $patch = Join-Path $projectRoot 'tmp/骰娘好感度庄园-增量上传包-20261010-休闲与日常.zip'
  $full = Join-Path $projectRoot 'tmp/骰娘好感度庄园-完整上传包-20261010-休闲与日常.zip'
  $phase = 'estate-leisure-economy-20261010'
  $pluginVersion = '1.47.0'
  $releaseDate = '2026-10-10'
}
if ($Cards) {
  $files = @('骰娘好感度小游戏合集2.js','renderer/server.js','renderer/source_rules_runtime.js','renderer/estate_source_engine.js','renderer/estate_domain_client.js','renderer/arcade_domain_client.js','renderer/leisure_source_rules.js','renderer/leisure_domain_client.js','renderer/cards_source_rules.js','renderer/cards_domain_client.js','renderer/browser_canvas.js','renderer/estate_console.html','renderer/estate_visual.css','tools/build_browser_canvas.py','tools/检查庄园界面版本.ps1','docs/德州斗地主与浏览器本地绘制-20261010.md')
  $doc = Join-Path $projectRoot 'docs/德州斗地主与浏览器本地绘制-20261010.md'
  $original = Join-Path $projectRoot 'tmp/骰娘好感度庄园-完整上传包-20261010-休闲与日常.zip'
  $patch = Join-Path $projectRoot 'tmp/骰娘好感度庄园-增量上传包-20261010-德州斗地主与本地绘制.zip'
  $full = Join-Path $projectRoot 'tmp/骰娘好感度庄园-完整上传包-20261010-德州斗地主与本地绘制.zip'
  $phase = 'estate-cards-local-canvas-20261010'
  $pluginVersion = '1.48.0'
  $releaseDate = '2026-10-10'
}
if ($Responsive) {
  $files = @('骰娘好感度小游戏合集2.js','renderer/server.js','renderer/estate_domain_client.js','renderer/arcade_domain_client.js','renderer/leisure_domain_client.js','renderer/cards_domain_client.js','renderer/browser_canvas.js','renderer/estate_console.html','renderer/estate_visual.css','tools/build_browser_canvas.py','tools/检查庄园界面版本.ps1','docs/响应式牌桌与票面布局-20261011.md')
  $doc = Join-Path $projectRoot 'docs/响应式牌桌与票面布局-20261011.md'
  $original = Join-Path $projectRoot 'tmp/骰娘好感度庄园-完整上传包-20261010-德州斗地主与本地绘制.zip'
  $patch = Join-Path $projectRoot 'tmp/骰娘好感度庄园-增量上传包-20261011-响应式牌桌.zip'
  $full = Join-Path $projectRoot 'tmp/骰娘好感度庄园-完整上传包-20261011-响应式牌桌.zip'
  $phase = 'estate-responsive-layout-20261011'
  $pluginVersion = '1.48.1'
  $releaseDate = '2026-10-11'
}
foreach ($target in @($patch,$full)) { if (Test-Path -LiteralPath $target) { throw "交付文件已经存在，请保留并使用另一个发布文件名：$target" } }
function Add-FileEntry($archive, [string]$entryName, [string]$sourcePath) {
  $old = $archive.GetEntry($entryName)
  if ($old) { $old.Delete() }
  [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$sourcePath,$entryName,[IO.Compression.CompressionLevel]::Optimal) | Out-Null
}
function Write-Manifest($archive) {
  $name = $prefix + '上传文件校验清单.json'
  $old = $archive.GetEntry($name)
  if ($old) { $old.Delete() }
  $records = foreach ($entry in $archive.Entries) {
    if ($entry.FullName.EndsWith('/')) { continue }
    $stream = $entry.Open(); $hasher = [Security.Cryptography.SHA256]::Create(); $buffer = [IO.MemoryStream]::new()
    try { $stream.CopyTo($buffer); $actualBytes=$buffer.Length; $buffer.Position=0; $hash = [BitConverter]::ToString($hasher.ComputeHash($buffer)).Replace('-','') } finally { $buffer.Dispose(); $hasher.Dispose(); $stream.Dispose() }
    [pscustomobject]@{path=$entry.FullName.Substring($prefix.Length);bytes=$actualBytes;sha256=$hash}
  }
  $entry = $archive.CreateEntry($name)
  $writer = [IO.StreamWriter]::new($entry.Open(),[Text.UTF8Encoding]::new($false))
  try { $writer.Write((@{version=$pluginVersion;phase=$phase;date=$releaseDate;files=@($records)} | ConvertTo-Json -Depth 6)) } finally { $writer.Dispose() }
}
function Update-Package($target, $isFull) {
  if ($isFull) { Copy-Item -LiteralPath $original -Destination $target }
  $mode = [IO.Compression.ZipArchiveMode]::Update
  $archive = [IO.Compression.ZipFile]::Open($target,$mode)
  try {
    foreach ($file in $files) { Add-FileEntry $archive ($prefix+$file) (Join-Path $projectRoot $file) }
    Add-FileEntry $archive ($prefix+'Windows上传与进度说明.md') $doc
    Write-Manifest $archive
  } finally { $archive.Dispose() }
  $check=[IO.Compression.ZipFile]::OpenRead($target)
  try {
    $reader=[IO.StreamReader]::new($check.GetEntry($prefix+'上传文件校验清单.json').Open())
    try {$manifest=$reader.ReadToEnd() | ConvertFrom-Json}finally{$reader.Dispose()}
    foreach($record in $manifest.files) {
      $entry=$check.GetEntry($prefix+$record.path);$stream=$entry.Open();$sha=[Security.Cryptography.SHA256]::Create()
      try {$actual=[BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-','')}finally{$sha.Dispose();$stream.Dispose()}
      if($actual -ne $record.sha256 -or $entry.Length -ne $record.bytes) {throw "压缩包校验失败：$($record.path)"}
    }
    [pscustomobject]@{file=$target;verifiedFiles=$manifest.files.Count;entries=$check.Entries.Count;sizeMB=[math]::Round((Get-Item -LiteralPath $target).Length/1MB,2);sha256=(Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash}
  }finally{$check.Dispose()}
}
Update-Package $patch $false
Update-Package $full $true
