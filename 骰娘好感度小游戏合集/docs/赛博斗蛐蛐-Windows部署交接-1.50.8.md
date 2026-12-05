# 赛博斗蛐蛐 1.50.8 Windows 更新

Gemini 更新增加小、中、大九座地图，以及飞行越障、主场 INT 加成和对应的网页与 GIF 适配。常规怪物池扩充到 91 种。10 位传奇 Boss 使用独立讨伐榜，可用 `.斗蛐蛐 boss` 或 `.斗蛐蛐 boss 152` 发起。默认随机单场和随机人数淘汰赛每轮有 3% 概率触发 Boss 突袭。

新回合使用 v3 规则，旧回合仍按保存的规则推进和生成回放。升级时必须同时上传两个旧规则兼容文件。

## 从 1.50.7 升级

1. 解压到临时目录，按 `manifest.json` 校验并备份旧程序文件。
2. 更新海豹实际加载的 `骰娘好感度小游戏合集2.js` 和 renderer 父目录中的同名规则 JS。
3. 覆盖 `renderer/cricket_*` 程序文件，包含新增的 `cricket_battle_legacy.js`、`cricket_roster_legacy.js`，并更新 `package.json` 和 `package-lock.json`。
4. 重启 renderer、重载海豹插件，再重新打开观战页。继续使用现有 AirSP 核心、配置和数据目录。

更早版本按 `manifest.json` 的 `overlay` 分组升级。先核对一场旧赛果回放，再用 `.斗蛐蛐 boss 152` 检查大地图与报名押注，赛后核对 GIF 和「趣味榜单」中的 Boss 讨伐录。切换回旧程序前，应先处理已开出的 v3 回合。
