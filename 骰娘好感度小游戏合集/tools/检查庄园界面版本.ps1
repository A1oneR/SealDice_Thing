param([string]$BaseUrl = 'http://127.0.0.1:3891')
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Net.Http
$version = '20261013-fx-intent-heart'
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
  $arcade = Read-Page ('/estate/arcade_domain_client.js?v=' + $version)
  $leisure = Read-Page ('/estate/leisure_domain_client.js?v=' + $version)
  $cards = Read-Page ('/estate/cards_domain_client.js?v=' + $version)
  $canvas = Read-Page ('/estate/browser_canvas.js?v=' + $version)
  $health = (Read-Page '/health') | ConvertFrom-Json
  $checks = [ordered]@{
    restartedBackend = $health.estateUi -eq $version
    htmlVersion = $html.Contains('estate_domain_client.js?v=' + $version) -and $html.Contains('estate_visual.css?v=' + $version)
    checkboxCategories = $html.Contains('type="checkbox" value="农产"') -and $html.Contains('type="checkbox" value="畜牧"') -and $html.Contains('type="checkbox" value="工业"')
    scriptVersion = $js.Contains("version:'" + $version + "'") -and $js.Contains('function renderMarketBoards')
    equipmentHtml = $html.Contains('id="view-equipment"') -and $html.Contains('id="estate-equipment-inventory"')
    equipmentScript = $js.Contains('function renderEquipment()') -and $js.Contains('function drawRentalDevice(')
    equipmentStyles = $css.Contains('.estate-rental-card') -and $css.Contains('#view-equipment')
    headerToggle = $html.Contains('id="console-nav-toggle"') -and $html.Contains('function initHeaderNavigation()')
    headerStyles = $css.Contains('#console-header[data-nav-layout=collapsed]') -and $css.Contains('#console-main-nav')
    boardStyles = $css.Contains('.estate-market-boards') -and $css.Contains('.estate-board-table')
    industrySource = $health.estateIndustry -eq 'source-v1'
    multiplayerSource = $health.estateMultiplayer -eq 'source-v1'
    financeSource = $health.estateFinance -eq 'source-v1' -and $html.Contains('id="estate-finance-cards"')
    scratchSource = $health.estateScratch -eq 'source-v1' -and $html.Contains('id="estate-scratch-panel"')
    arcadeSource = $health.estateArcade -eq 'source-v1' -and $html.Contains('arcade_domain_client.js?v=' + $version)
    optimizedImages = $health.estateCanvas -eq 'browser-v1' -and $arcade.Contains('estateCanvas.mount') -and $leisure.Contains('estateCanvas.mount') -and (-not $arcade.Contains("fetch('/api/render/web'")) -and (-not $leisure.Contains("fetch('/api/render/web'"))
    cardsSource = $health.estateCards -eq 'source-v1' -and $html.Contains('cards_domain_client.js?v=' + $version) -and $cards.Contains('12副牌锦标赛') -and $cards.Contains('德州扑克淘汰赛')
    localCanvas = $html.Contains('browser_canvas.js?v=' + $version) -and $canvas.Contains("version:'" + $version + "'") -and $canvas.Contains('drawPokerTable') -and $canvas.Contains('drawLandlordTable') -and $canvas.Contains('requestAnimationFrame')
    responsiveLayouts = $html.Contains('--console-content-height') -and $cards.Contains('cards-overview') -and $cards.Contains('function compact(') -and $css.Contains('.cards-workspace') -and $css.Contains('.cards-hand[data-dense=true]') -and $leisure.Contains('leisure-native-art')
    arcadeModules = $arcade.Contains("version:'" + $version + "'") -and $arcade.Contains('机选一组并倍投') -and $arcade.Contains('继续免费旋转') -and $arcade.Contains('主动还款')
    leisureSource = $health.estateLeisure -eq 'source-v1' -and $html.Contains('leisure_domain_client.js?v=' + $version)
    leisureModules = $leisure.Contains("version:'" + $version + "'") -and $leisure.Contains('专家数独') -and $leisure.Contains('收杆止盈') -and $leisure.Contains('保留所选计分骰') -and $leisure.Contains('提交猜测') -and $leisure.Contains('领取今日签到补给') -and $leisure.Contains('额外提示词')
    personalProfile = $html.Contains('id="estate-personal-panel"') -and $js.Contains('function renderPersonal()')
    sdkTransactions = $js.Contains("version:'2.0.0'") -and $js.Contains('sdkTransaction')
  }
  $allOk = -not ($checks.Values -contains $false)
  [ordered]@{url=$uri.GetLeftPart([UriPartial]::Path);expectedVersion=$version;checks=$checks;allOk=$allOk;next= $(if($allOk){'网页服务正在提供新版完整文件。浏览器 Ctrl+F5 后核对界面版本。'}else{'存在旧文件或资源混用。请检查实际运行的 renderer 目录，覆盖包内文件并重启对应 Node 服务；若本机通过而公网失败，请检查反代/FRP 指向。'})} | ConvertTo-Json -Depth 5
} finally { $taskClient.Dispose(); $taskHandler.Dispose() }
