# 赛博斗蛐蛐 1.49.8 Windows 部署

本次更新网页版观战页的战场布局、实时战况提示，以及手机端的「实时战报」「参战单位」切换。

1. 在现有庄园部署上解包，按 `manifest.json` 核对 SHA-256。已经部署 1.49.7 的服务端只需替换 `renderer/cricket_watch.html`、`renderer/cricket_watch.js`、`renderer/package.json` 和 `renderer/package-lock.json`，并更新海豹实际加载的 `骰娘好感度小游戏合集2.js`。较早的版本按清单中的 `cricket-overlay` 项更新，旧版变更见其部署交接。
2. 沿用现有 AirSP 核心、依赖、庄园数据和启动配置。重启 renderer 并重载海豹插件，在群里用 `.ext` 确认版本为 1.49.8。
3. 从 QQ 群内打开「观战」。在手机上点击「参战单位」再切回「实时战报」。完成一轮后，打开该回合的网页链接，核对红蓝双方的下注明细、胜方筹码返还，以及返回实时观战按钮。

较早版本的部署和回退见包内 `docs` 目录。部署时保留原文件副本，回退时恢复本次替换的文件并重启 renderer、重载扩展。
