# 赛博斗蛐蛐 1.49.3 Windows 部署交接

本包用于更新已运行的骰娘好感度插件和庄园 renderer。包含 Gemini 更新后的观战页、怪物库、法术和场地，以及 1.49.2 的不等人数和 1.49.3 的默认随机人数、QQ 官方 Bot 按钮。

把 ZIP 解压到单独目录。部署清单 `manifest.json` 的 `cricket-overlay` 项是斗蛐蛐更新范围。其余 `renderer-support` 项是此次打包所用的完整 renderer 代码，可在旧服务器确实缺少模块时补齐。先比对运行实例和服务器已有改动，再决定是否采用相关支持文件。主插件 JS 在包根，renderer 的相对路径按清单保留。

包里的 `renderer/data/cthulhu_monsters.json` 是静态怪物字典。服务器其他 `renderer/data` 文件、海豹 `storage.db`、玩家余额、会话、密钥、`node_modules`、图片与字体资源、环境变量、FRP/Clash 配置、AirSP EXE 均留在原部署目录。

## 部署前核对

1. 用进程信息与实际监听端口找出正在服务庄园的 renderer，并确认其项目根目录、启动方式与 `AFF_ESTATE_DATA_DIR`。renderer 会从自己的上一级读取主插件 JS。海豹 JS 则从正在运行实例自己的脚本目录加载，两个位置都要核对。
2. 查询群内 `.ext` 确认实际加载版本。检查 renderer 所在目录能解析 `@napi-rs/canvas` 和 `ws`。继续用已有匹配的依赖和图片资源。若需要重装依赖，使用包内锁文件从 renderer 目录执行 `npm ci --omit=dev`，并确认 Node 满足包内 `engines`。
3. 在解包目录运行完整性检查。校验的是包内文件，实际路径以清单为准。

```powershell
$manifest = Get-Content -LiteralPath '.\manifest.json' -Raw -Encoding UTF8 | ConvertFrom-Json
foreach ($file in $manifest.files) {
    $path = Join-Path (Get-Location).Path $file.path
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "缺少文件 $($file.path)" }
    if ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ne $file.sha256) {
        throw "校验失败 $($file.path)"
    }
}
$manifest.version
```

## 更新步骤

1. 先让正在进行的斗蛐蛐对局自然结算。停止本次要更新的 renderer 写入者，再备份被替换的旧代码、真正加载的海豹 JS，以及实际庄园数据目录。备份放到独立目录，记录哪些文件原先不存在。
2. 按 `cricket-overlay` 项覆盖实际项目根目录，保留原有依赖、静态资产和玩家数据。若旧版缺依赖的 renderer 模块，在核对差异后补齐对应 `renderer-support` 项。仅将 `renderer/data/cthulhu_monsters.json` 复制到同名静态文件路径。
3. 把根目录的 `骰娘好感度小游戏合集2.js` 同步到海豹实际加载目录。用原来的启动方式重启 renderer，再从海豹后台按现有方式重载这份 JS。通过群内 `.ext` 和实际 renderer 目录的 `node -p "require('./package.json').version"` 确认都是 1.49.3。系统代理、FRP 和其他机器人沿用当前运行配置。
4. QQ 官方 Bot 按钮复用已上线的 `seal.replyToSenderWithKeyboard`。确认插件的「启用官方Bot按钮」开启。GIF Markdown 大图需要核心已有 `seal.replyOfficialQQCricketGIF`。缺这个桥接时战报仍能通过文字和 GIF 链接查看。可以在海豹 JS 调试框执行下面这条只读检查，按结果决定是否另行更新 AirSP。

```javascript
console.log(JSON.stringify({
  keyboard: typeof seal.replyToSenderWithKeyboard,
  cricketGIF: typeof seal.replyOfficialQQCricketGIF
}));
```

## 验收与回退

- 内网和公网分别验证 `GET /health`、`GET /estate/`、`GET /estate/cricket/`。再通过真实赛事链接确认公网 SSE 或轮询、结束后的 GIF。按钮用 QQ 群客户端实点验证。
- 在测试群用管理员发 `.斗蛐蛐`，检查随机单场按钮。用 `.斗蛐蛐 单场 1v6` 验证红 1 蓝 6。再用 `.斗蛐蛐 单场` 开一局检查随机人数。下注测试应使用测试账号，并检查扣款、变更与到账。
- 需要回退时，先处理未完成赛事和押注，再恢复本次备份的 renderer 代码与海豹 JS。已产生的新账务需保留，直接覆盖旧数据快照会丢失更新期间的交易。若必须回退数据，由服务端在停止所有写入后单独核账。

模块设计、事件格式、规则版本与迭代记录见包内 `docs/赛博斗蛐蛐-开发交接.md`。本包准备任务只在本机打包并验证。
