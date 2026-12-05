# 赛博斗蛐蛐 1.49.5 Windows 部署

本包是庄园 renderer 和主 JS。按照 `manifest.json` 的 `cricket-overlay` 项更新实际项目根目录，并把 `骰娘好感度小游戏合集2.js` 更新到实际运行的海豹脚本目录。按需补齐旧版 renderer 缺少的 `renderer-support` 项。保持现有数据、依赖、端口、代理和 FRP。按原方式重启 renderer 并重载插件，确认 renderer 与插件均为 1.49.5。

## 官方 QQ 群 GIF

1.49.4 的安装包带 AirSP 参考源码。用于新 QQ GIF 素材保留逻辑的 Windows x64 核心单独交付，基于本地 `1.6.2-OBDev+AirSP` 工作区构建。要用可保留腾讯素材的原生 Markdown，请升级实际官方 QQ 实例的核心。如果线上有独有改动，请在现用 AirSP 分支把包里 `airsp-reference` 相关实现合并后自行构建。同一服务器上的其他海豹实例可以沿用现有核心。

更换前备份正在使用的 EXE、启动参数和可恢复的数据副本。先用隔离实例，确认实际部署的是同一代 AirSP，避免把新版本数据交给未经验证的旧程序。源码参考以差异合并为主。

加载核心后，在目标实例的海豹 JS 调试框读取能力：

```javascript
console.log(JSON.stringify({
  policy: seal.officialQQCricketGIFPolicy,
  sender: typeof seal.replyOfficialQQCricketGIF
}));
```

预期 `policy` 为 `retain-v2`，`sender` 为 `function`。群里重新发送 `.斗蛐蛐 战报`，核对该条在接收后几分钟和重新打开群聊时都能看到动画。历史已失效的图片需要重新发送。若仍裂图，核对网页回放能否播放，并记录该条发送和素材上传的错误码。旧核心继续走 HTTPS Markdown 或普通 GIF 回退，取决于实际能力和公网配置。

## 随机配队验收

- 发送 `.斗蛐蛐 单场 随机` 或点「随机单场」。大厅应标记「随机人数」，每边 1–6 只。多开几场测试，用上一场结算或取消后的新赛事编号判断是否实际重新配队。默认不会在相邻赛事回合重复同一红蓝人数。
- 发送 `.斗蛐蛐 单场 1v6` 验证固定模式。已用固定人数创建的淘汰赛会保留该设置，新建时省略人数才会按回合重新抽签。
- 在测试群检查真实 QQ 内嵌、主动补发、随机队伍规模和网页回放。其余部署与回退流程见包内的旧版部署说明及开发交接。
