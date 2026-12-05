param([string]$BaseUrl = 'http://127.0.0.1:3891')
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Net.Http
$version = '20261010-market-board'
$base = $BaseUrl.TrimEnd('/')
if ($base.EndsWith('/estate')) { $base = $base.Substring(0, $base.Length - 7) }
$uri = [Uri]$base
if ($uri.Scheme -notin @('http','https')) { throw '请填写 renderer 网页服务的 HTTP(S) 地址。' }
$taskHandler = [System.Net.Http.HttpClientHandler]::new()
if ($uri.IsLoopback) { $taskHandler.UseProxy = $false }
$taskClient = [System.Net.Http.HttpClient]::new($taskHandler)
$taskClient.Timeout = [TimeSpan]::FromSeconds(15)
$taskClient.DefaultRequestHeaders.CacheControl = [System.Net.Http.Headers.CacheControlHeaderValue]::new()
$taskClient.DefaultRequestHeaders.CacheControl.NoCache = $true
function Read-Page([string]$path) {
  $response = $taskClient.GetAsync($base + $path).GetAwaiter().GetResult()
  try {
    $response.EnsureSuccessStatusCode() | Out-Null
    return $response.Content.ReadAsStringAsync().GetAwaiter().GetResult()
  } finally { $response.Dispose() }
}
try {
  $html = Read-Page '/estate/'
  $js = Read-Page ('/estate/estate_domain_client.js?v=' + $version)
  $css = Read-Page ('/estate/estate_visual.css?v=' + $version)
  $health = (Read-Page '/health') | ConvertFrom-Json
  $checks = [ordered]@{
    restartedBackend = $health.estateUi -eq $version
    htmlVersion = $html.Contains('estate_domain_client.js?v=' + $version) -and $html.Contains('estate_visual.css?v=' + $version)
    checkboxCategories = $html.Contains('type="checkbox" value="农产"') -and $html.Contains('type="checkbox" value="畜牧"') -and $html.Contains('type="checkbox" value="工业"')
    scriptVersion = $js.Contains("version:'" + $version + "'") -and $js.Contains('function renderMarketBoards')
    boardStyles = $css.Contains('.estate-market-boards') -and $css.Contains('.estate-board-table')
  }
  $allOk = -not ($checks.Values -contains $false)
  [ordered]@{url=$uri.GetLeftPart([UriPartial]::Path);expectedVersion=$version;checks=$checks;allOk=$allOk;next= $(if($allOk){'网页服务正在提供新版完整文件。浏览器 Ctrl+F5 后核对界面版本。'}else{'存在旧文件或资源混用。请检查实际运行的 renderer 目录，覆盖包内文件并重启对应 Node 服务；若本机通过而公网失败，请检查反代/FRP 指向。'})} | ConvertTo-Json -Depth 5
} finally { $taskClient.Dispose(); $taskHandler.Dispose() }
