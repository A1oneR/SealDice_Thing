# 赛博斗蛐蛐 1.50.4 Windows 更新

默认随机人数模式继续独立抽取红蓝各 1–6 只怪物。同队可混编多种怪物，也可重复使用同种怪物。随机候选与兜底阵容都禁止同种怪物同时登场于两队，并沿用 0.60–1.40 的战力比。固定人数和手动指定阵容沿用原规则。

KDA 按 `(击杀 + 0.5 × 助攻) ÷ max(1, 死亡)` 计算。全服榜按累计原始次数换算，旧单局战报在读取时重算。Rating 与已保存的战绩、资产和赛果照旧。

## 从 1.50.3 升级

解压到临时目录，按 `manifest.json` 核对文件并备份即将覆盖的程序文件。覆盖海豹实际加载的 `骰娘好感度小游戏合集2.js` 和以下文件，然后重启 renderer、重载海豹插件，重新打开观战页。

- `renderer/cricket_match.js`、`renderer/cricket_combat_stats.js`
- `renderer/cricket_watch.html`、`renderer/cricket_watch.js`、`renderer/cricket_panel.js`
- `renderer/package.json`、`renderer/package-lock.json`

已有 AirSP 核心和数据目录可直接沿用。更早版本按清单的 `overlay` 分组升级。

验收时新开一次 `.斗蛐蛐 单场 随机`，核对双方怪物名单；再打开有过助攻的赛后统计和怪物排行榜，核对 KDA。回退时恢复上述程序文件并重启 renderer、重载插件。
