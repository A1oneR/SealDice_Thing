# SealDiceSDK 2.0

网页登录后使用，交易身份只取当前服务端会话。金额为正整数，支付/转账单次不超过100000000币；原账户上限20亿。

```js
const profile = await SealDiceSDK.user.getCurrentProfile();
const requestId = window.newEstateRequestId();
const payment = await SealDiceSDK.economy.pay({amount: 100, reason: '模块入场', requestId});
// 网络结果不明时，保留原requestId，以完全相同参数重试。
// ok为false不能视为已支付；uncertain为true时不得改凭据再发一次。
const refund = await SealDiceSDK.economy.refund({paymentId: requestId});
const transfer = await SealDiceSDK.economy.transfer({recipientId: '原插件用户ID', amount: 100});
const consumed = await SealDiceSDK.inventory.consumeItem('铁板', 2, {requestId: window.newEstateRequestId()});
const result = await SealDiceSDK.estate.command('farm', ['播种', '1', 'wheat']);
await SealDiceSDK.estate.refresh();
```

交易结果含 `ok`、`requestId`、`balance`、`message`；重试返回 `duplicate:true`。退款只能引用当前用户原支付，不接受自报退款金额；转账不可退款。库存消耗使用原仓库来源批次扣除，负数量、余额/库存不足或超出收款上限均拒绝。原自动还贷仍可能影响交易后可用余额。

`economy.getBalance()` 与 `affection.get()` 返回当前缓存，判断可支付必须以服务端实际支付结果为准。`user.getCurrentProfile()` 刷新后返回快照，直接修改该对象不会写入资产。后台新增模块应调用服务端同一事务接口，不能通过前端传来的价格、余额、产量或奖励自行入账。本SDK尚未代替未迁移的旧QQ/外部插件经济写入。
