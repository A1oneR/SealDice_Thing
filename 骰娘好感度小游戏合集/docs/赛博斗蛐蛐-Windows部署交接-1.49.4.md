# 赛博斗蛐蛐 1.49.4 Windows 部署

本包包含 1.49.3 的全部斗蛐蛐功能与本次图片大厅、图片帮助和群聊 GIF 升级。先核对 QQ 端实际加载的 JS，以及正在运行的 renderer 目录。按 `manifest.json` 的 `cricket-overlay` 项核对 SHA-256、备份旧文件并复制。该清单包含新画板 `renderer/cricket_panel.js` 和底图 `renderer/assets/cricket-arena.webp`。仅在旧目录确实缺模块时检查并补齐 `renderer-support`。沿用服务器自己的玩家数据、密钥、依赖、其余图片和端口。确认 renderer 的包版本及 QQ 群内 `.ext` 均为 1.49.4。

## QQ 官方 Bot 的 GIF 链路

- QQ 群实时 Markdown 首选现有 AirSP 专用接口 `seal.replyOfficialQQCricketGIF`。核心已经带 1.49.3 的接口时，可以直接显示普通被动窗口内的内嵌 GIF。
- 本批 AirSP 源码在 `airsp-reference` 供部署者按实际核心源分支合并构建。合并时检查 `dice/official_qq_slot_gif.go`、`dice/dice_jsvm.go` 中的同名 Goja 绑定以及 `sendOfficialQQPacket`。新版绑定增加末尾的 `rawKeyboard map[string]interface{}` 参数并传入 `replyQQGIF`；已加载旧插件的四参数调用仍可用。保留服务端现有 AirSP 功能。参考目录中的文件是源码合并材料。
- 若核心没有专用接口，但支持 `seal.replyToSenderMarkdown` 且「Web控制台公网地址」是 QQ 可访问的 HTTPS 地址，插件可用公网 GIF 链接直接嵌入 Markdown。HTTP-only 的旧实例会退回普通图片和战报链接。实际 QQ 的域名、素材配额及主动发权限需要官方群复验。

## 快速验收

1. 发送 `.斗蛐蛐`、`.斗蛐蛐 大厅` 和 `.斗蛐蛐 帮助`。三条指令均应返回图片。官方 Bot 的对应按钮应可用。
2. 开一场测试赛，等待自动战报，再手动发送 `.斗蛐蛐 战报`。检查 QQ 聊天中是否可直接看见 GIF。若定时战报失败但手动触发成功，对照当前核心是否编入主动补发分支。
3. 从网页观战链接确认 GIF 可打开。若未开启插件「启用图片输出」或 QQ 端权限不足，按现行配置验证文字回退。

完整操作流程与回退方法参见包内 `docs/赛博斗蛐蛐-Windows部署交接-1.49.3.md`。模块设计、插画生成提示词和之前的验证记录见 `docs/赛博斗蛐蛐-开发交接.md`。
