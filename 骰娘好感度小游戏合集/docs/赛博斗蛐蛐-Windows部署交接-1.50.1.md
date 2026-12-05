# 赛博斗蛐蛐 1.50.1 Windows 更新

包含 Gemini 更新的网页统计筛选、分地图明细、单局 MVP 和合成战报，以及九类趣味榜和赛场霸主。修正全服统计和趣味榜 PNG 的页首文字重叠。继续使用 1.50.0 的累计战绩和历史补录数据。

1. 备份上一版本的程序文件。解压到临时目录，按 `manifest.json` 校验散列。已有 1.50.0 的服务端可按下方最小更新清单覆盖；更早版本按清单的 `overlay` 分组覆盖。`support` 仅用于补齐缺少的运行文件。
2. 替换海豹实际加载的 `骰娘好感度小游戏合集2.js`，重启 renderer，再重载海豹插件。沿用原来的 AirSP 核心、启动配置、凭据及庄园数据目录。
3. 用 `.ext` 确认版本为 1.50.1；用 `.斗蛐蛐 怪物统计`、`.斗蛐蛐 趣味榜` 和 `.斗蛐蛐 战报` 验收群聊图片和链接。打开网页，核对统计排序、已出场筛选、地图展开、趣味榜标签和已结算回合的 MVP。

## 从 1.50.0 升级的最小更新清单

- `骰娘好感度小游戏合集2.js`
- `renderer/cricket_combat_stats.js`
- `renderer/cricket_http.js`
- `renderer/cricket_match.js`
- `renderer/cricket_panel.js`
- `renderer/cricket_watch.html`
- `renderer/cricket_watch.js`
- `renderer/package.json`、`renderer/package-lock.json`

回退时恢复本次覆盖的程序文件，并重启 renderer、重载插件。已有战绩按原存档继续使用。
