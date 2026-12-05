# 斗蛐蛐战斗统计 1.50.0

本批接入战斗统计、结算持久化、公开查询和 QQ 合成战报。网页表格及 PNG 使用基础占位布局，供 Gemini 调整文案与视觉。

## 统计口径

| 指标 | 计算方式 |
| --- | --- |
| 出场次数与局数 | 每个参战实体算一次出场。同种怪物一局出现多只时，局数仍只加一。 |
| 击杀、死亡、助攻 | 敌方最后一次有效伤害造成击倒记为击杀。其他对该目标造成过有效伤害的同队单位各计一次助攻。地形及超时扣血造成死亡时计死亡，且无击杀和助攻归属。 |
| KDA | `(K + A) / max(D, 1)`。原始击杀、死亡、助攻独立返回。 |
| 伤害 | 经护甲等修正后实际扣除的敌方生命值，扣除过量伤害，计入反击、法术和持续伤害。均值和最大值按单次出场。 |
| 存活 | 从开场到单位死亡，存活单位计到结束。数据单位是毫秒。均值和最大值按单次出场。 |
| 最佳地图 | 按该种怪物在该地图的出场胜率选出。持平时优先出场更多的地图，再用地图 ID 决定顺序。返回样本量和所有地图。 |
| 残局 | 某个 Tick 开始时，己方只剩一只且面对至少两只敌方怪物，即产生一次残局机会。开局 1vN 也计入。同单位同局只记一次，保留所面对的最大敌人数。该单位存活且其队获胜算成功。成功率为成功次数除以机会次数。 |

Rating v1 按击杀 30%、助攻 15%、有效伤害 30%、存活时间 15%、胜负 10% 加权。每项先除以本局所有出场实体的该项平均值。某项全员为零时，该项按中性值 1 计算。单局的出场加权均值约为 1.00，全服怪物 Rating 是其所有出场的均值。

## 数据接口

- `GET /api/cricket/monster-stats` 返回 `{ok,stats}`。`stats` 含 `version`、`rounds`、`appearances`、`averageRating`、`legacyPending`、`legacySkipped` 和 `monsters[]`。
- `monsters[]` 每项含 `id`、`name`、`appearances`、`rounds`、`wins`、`kills`、`deaths`、`assists`、`kda`、`avgDamage`、`maxDamage`、`avgSurvivalMs`、`maxSurvivalMs`、`bestMap`、`maps[]`、`clutchAttempts`、`clutchWins`、`clutchRate`、`maxClutchOpponents` 和 `rating`。地图条目含 `id`、`name`、`appearances`、`wins` 和 `winRate`。
- `GET /api/cricket/round-stats?id=<matchId>&round=<roundId>` 返回已结算回合的 `{ok,report}`。省略 `round` 取最新已结算回合。`report` 含 `id`、`roundId`、`index`、`winner`、`arena`、`reason`、`combat`、`combatUnavailable`、`settlement`。
- `combat` 含 `version`、`arenaId`、`durationMs`、`winner` 和 `units[]`。单位含 `unitId`、`side`、`monsterId`、`name`、`kills`、`deaths`、`assists`、`kda`、`damage`、`survivalMs`、`won`、`clutchOpponents`、`clutchWon`、`rating`。已有的 `/api/cricket/state` 和观战 SSE 在结算后也会提供 `round.result.combat`，网页切换回放时可直接复用。
- `settlement` 沿用 `{unit,red,blue}` 分组。记录含 `name`、`stake`、`payout` 和可选 `revived`。公开接口使用原赛果公开的显示名。
- 各类概率为 0–1。无样本的均值、比例、地图和 Rating 用 `null` 表示。最高成功残局为 `0` 表示暂无成功记录。旧局 `combat` 为 `null` 时，用 `combatUnavailable` 区分待补录和无法核验。

## Gemini 可修改的呈现入口

- `renderer/cricket_watch.html` 使用 `#monsterStatsPanel` 和 `#roundCombatPanel`。`renderer/cricket_watch.js` 中的 `refreshMonsterStats`、`renderRoundCombat` 和 `replaceStatsTable` 是占位。筛选、排序、地图展开及文案可独立设计。
- `renderer/cricket_panel.js` 的 `drawRoundReport` 接收 `cricketPanel.page === 'round-report'` 和 `cricketPanel.report`，画出一张参战数据加红蓝押注明细的 PNG。图后仍播放现有 GIF。调整布局时保留 `renderView` 的 PNG 返回方式及图片失败的文字回退。
- QQ 的 `.斗蛐蛐 怪物统计` 指向全服统计占位。`cricketReport` 是自动播报和手动战报的共用入口。

## 持久化、历史和部署

`cricket_battle.js` 在实际扣血处收集事件，赔率模拟关闭采集。计算及汇总在 `cricket_combat_stats.js`。`cricket_match.js` 保存 `round.result.combat` 并累计到庄园世界的 `webGames.cricketCombatStats`，两者随原有事务、日志恢复和回滚一起处理。清理旧赛事后仍可查询累计数据。

历史回合分批补录，每两秒最多处理四场。只有固定种子重放所得胜方、结束 Tick、结束原因和最终单位血量与旧赛果一致时才入库。缺失或不符的旧回合记为不可用。已清掉的旧赛事没有补录来源。

部署时同步替换海豹主 JS 和 renderer 更新文件，再重启 renderer 并重载 JS。沿用原本的 AirSP 核心、庄园数据和配置。验收可先用测试群结算一场，再核对网页单局表、全服出场变化、QQ PNG 内的押注明细与单局数据，以及重启后的统计。
