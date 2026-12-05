'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { renderView } = require('../renderer/server.js');

function createHarness(options = {}) {
  const extensions = new Map();
  const replies = [];
  const configs = new Map();
  const templates = new Map();
  const configRegistrations = [];
  const clock = { now: options.now == null ? 1727800000000 : Number(options.now) };
  class HarnessDate extends Date {
    constructor(...args) { super(...(args.length ? args : [clock.now])); }
    static now() { return clock.now; }
  }

  function makeExt(name, author, version) {
    const storage = new Map();
    return {
      name, author, version, cmdMap: {}, storage,
      storageGet(key) { return storage.get(key) || ''; },
      storageSet(key, value) { storage.set(key, value == null ? '' : String(value)); }
    };
  }

  const seal = {
    ext: {
      find: (name) => extensions.get(name) || null,
      new: makeExt,
      register(ext) { extensions.set(ext.name, ext); },
      newCmdItemInfo: () => ({}),
      newCmdExecuteResult: (solved) => ({ solved, showHelp: false }),
      registerIntConfig(ext, key, value, description, group) { configRegistrations.push({ type: 'int', key, description, group }); if (!configs.has(key)) configs.set(key, value); },
      registerStringConfig(ext, key, value, description, group) { configRegistrations.push({ type: 'string', key, description, group }); if (!configs.has(key)) configs.set(key, value); },
      registerBoolConfig(ext, key, value, description, group) { configRegistrations.push({ type: 'bool', key, description, group }); if (!configs.has(key)) configs.set(key, value); },
      registerOptionConfig(ext, key, value, options, description, group) { configRegistrations.push({ type: 'option', key, description, group }); if (!configs.has(key)) configs.set(key, value); },
      registerTemplateConfig(ext, key, value, description, group) { configRegistrations.push({ type: 'template', key, description, group }); if (!templates.has(key)) templates.set(key, value); },
      registerTask() {},
      getIntConfig: (ext, key) => configs.get(key),
      getStringConfig: (ext, key) => configs.get(key),
      getBoolConfig: (ext, key) => configs.get(key),
      getOptionConfig: (ext, key) => configs.get(key),
      getTemplateConfig: (ext, key) => templates.get(key)
    },
    replyToSender(ctx, msg, text) { replies.push({ mode: 'sender', text }); },
    replyPerson(ctx, msg, text) { replies.push({ mode: 'private', text }); },
    replyGroup(ctx, msg, text) { replies.push({ mode: 'group', groupId: msg.groupId, text }); },
    getEndPoints() { return [{ userId: 'QQ:1000', platform: 'qq' }]; },
    newMessage() { return { sender: {}, messageType: 'group', groupId: '' }; },
    createTempCtx(ep, msg) {
      return {
        player: { userId: msg.sender.userId, name: msg.sender.nickname },
        group: { groupId: msg.groupId },
        isPrivate: msg.messageType !== 'group',
        endPoint: ep
      };
    },
    base64ToImage() { return '[native-image-placeholder]'; },
    format(ctx, text) {
      if (!ctx) throw new Error('seal.format requires a non-null ctx');
      return text;
    }
  };

  const pluginPath = path.join(__dirname, '..', '骰娘好感度小游戏合集2.js');
  let code = fs.readFileSync(pluginPath, 'utf8');

  // Expose internal functions for verification
  code = code.replace(
    /\}\)\(\);\s*$/,
    `globalThis.__testExchangeExp = {
      EXCHANGE_CURRENCIES, EXCHANGE_PAIRS, EXCHANGE_INITIAL_STOCKS, EXCHANGE_MACRO_EVENTS,
      getExchangeState, advanceExchangeTick, resolveCurrency, resolvePair, resolveStock,
      evaluatePositions, getKurumiSanity, handleExchange, emptyExchangeData, normalizeExchangeData,
      garnishDebtIfAny, loadProfile, saveProfile, officialKeyboard, affectionStatusText,
      getActiveTraders, addActiveTrader, removeActiveTrader, tickExchangeBackground,
      settleIpoIfListed, handleDelistedHoldings
    }; })();`
  );

  const fetchImpl = options.fetch || (async () => { throw new Error('fetch should be disabled in tests'); });
  const globals = { seal, console, setTimeout, clearTimeout, setInterval, clearInterval, fetch: fetchImpl, Math, Date: HarnessDate };
  globals.globalThis = globals;
  vm.runInNewContext(code, globals, { filename: pluginPath });
  configs.set('启用图片输出', false);
  configs.set('初始游戏币', 100000);
  const ext = extensions.get('骰娘好感度（小游戏合集）');

  async function dispatch(command, args = [], user = { id: 'QQ:1001', name: '测试员' }, group = 'QQ-Group:2001') {
    const ctx = {
      player: { userId: user.id, name: user.name },
      group: { groupId: group }, isPrivate: false,
      privilegeLevel: 0
    };
    const msg = { sender: { userId: user.id, nickname: user.name }, messageType: 'group', groupId: group };
    const cmdArgs = { command, args, at: [], getArgN(n) { return args[n - 1] || ''; } };
    const before = replies.length;
    await ext.cmdMap[command].solve(ctx, msg, cmdArgs);
    return replies.slice(before);
  }

  async function run(command, args = [], user = { id: 'QQ:1001', name: '测试员' }) {
    const pKey = `aff.profile.v1:${encodeURIComponent(user.id)}`;
    let profile = ext.storage.get(pKey);
    if (!profile) {
      await dispatch('yan', ['注册', user.name], user);
    }
    return dispatch(command, args, user);
  }

  return { ext, seal, replies, configs, templates, run, dispatch, exp: globals.__testExchangeExp, clock, storedJson: (k) => JSON.parse(ext.storage.get(k) || '{}') };
}

test('【体系定义】26大虚拟货币与货币对完整性验证', () => {
  const h = createHarness();
  const { EXCHANGE_CURRENCIES, EXCHANGE_PAIRS, EXCHANGE_INITIAL_STOCKS, resolveCurrency, resolvePair, resolveStock } = h.exp;

  const currencyCodes = Object.keys(EXCHANGE_CURRENCIES);
  assert.ok(currencyCodes.length >= 26, `货币总数必须不少于25种，当前: ${currencyCodes.length}`);

  // 验证每个货币详细背景
  currencyCodes.forEach((code) => {
    const c = EXCHANGE_CURRENCIES[code];
    assert.ok(c.code, `货币 ${code} 缺失代码`);
    assert.ok(c.name, `货币 ${code} 缺失名称`);
    assert.ok(c.enName, `货币 ${code} 缺失英文名称`);
    assert.ok(c.issuer, `货币 ${code} 缺失发行机构`);
    assert.ok(c.rating, `货币 ${code} 缺失信用评级`);
    assert.ok(typeof c.baseInterestRate === 'number', `货币 ${code} 缺失基准利率`);
    assert.ok(c.volatilityRating >= 1 && c.volatilityRating <= 5, `货币 ${code} 波动率评级必须在1-5星`);
    assert.ok(c.anchor, `货币 ${code} 缺失资产锚定说明`);
    assert.ok(c.desc && c.desc.length > 15, `货币 ${code} 背景设定必须详实深入`);
  });

  const pairKeys = Object.keys(EXCHANGE_PAIRS);
  assert.ok(pairKeys.length >= 26, `货币对总数必须不少于25对，当前: ${pairKeys.length}`);
  pairKeys.forEach((key) => {
    const p = EXCHANGE_PAIRS[key];
    assert.ok(p.code || key, `货币对 ${key} 缺失代码`);
    assert.ok(p.base, `货币对 ${key} 缺失Base币种`);
    assert.ok(p.quote, `货币对 ${key} 缺失Quote币种`);
    assert.ok((p.initialPrice || p.initPrice) > 0, `货币对 ${key} 初始价格必须为正`);
    assert.ok(p.digits >= 0, `货币对 ${key} 缺失小数位数`);
    assert.ok(p.spread > 0, `货币对 ${key} 点差必须为正`);
    assert.ok(typeof p.swap === 'number', `货币对 ${key} 隔夜利息必须为数字`);
  });

  // 测试货币解析器
  assert.equal(resolveCurrency('MUC').code, 'MUC');
  assert.equal(resolveCurrency('密大').code, 'MUC');
  assert.equal(resolveCurrency('阿卡姆').code, 'ARK');
  assert.equal(resolveCurrency('新东京').code, 'NEO');
  assert.equal(resolveCurrency('不存在的币种'), null);

  // 测试货币对解析器
  assert.equal(resolvePair('MUC/ARK'), 'MUC/ARK');
  assert.equal(resolvePair('muc/ark'), 'MUC/ARK');
  assert.equal(resolvePair('MUCARK'), 'MUC/ARK');

  // 测试股票池
  const stockCodes = Object.keys(EXCHANGE_INITIAL_STOCKS);
  assert.ok(stockCodes.length >= 30, `初始股票池应不少于30支，当前: ${stockCodes.length}`);
  assert.ok(resolveStock({ stocks: EXCHANGE_INITIAL_STOCKS }, '6001'), '应能通过代码解析股票');
  assert.ok(resolveStock({ stocks: EXCHANGE_INITIAL_STOCKS }, '赛博微电'), '应能通过名称解析股票');
});

test('【Tick高频引擎】30秒Tick推进、几何布朗运动与黑天鹅奇闻冲击', () => {
  const h = createHarness();
  const { getExchangeState, advanceExchangeTick } = h.exp;
  const now = h.clock.now;
  const state = getExchangeState(now);

  assert.ok(state.lastTick >= 0, '状态中应有 lastTick 计数器');
  assert.ok(state.pairs['MUC/ARK'], '货币对数据应正确初始化');
  assert.ok(state.stocks['6001'], '股票数据应正确初始化');

  const initialTick = state.lastTick;
  // 推进10个Tick（5分钟）
  for (let i = 1; i <= 10; i++) {
    advanceExchangeTick(state, initialTick + i, now + i * 30000);
  }

  assert.equal(state.lastTick, initialTick + 10, '推进10个Tick后 lastTick 应为 initialTick + 10');
  const pair = state.pairs['MUC/ARK'];
  assert.ok(pair.sparkline.length >= 10, '历史价格序列应正常积累数据点');

  // 验证宏观奇闻与黑天鹅冲击
  assert.ok(Array.isArray(state.recentNews), '应生成大盘奇闻与突发新闻列表');
});

test('【指令分发与别名】独立母指令与快捷别名全链路测试', async () => {
  const h = createHarness();

  // 1. 注册新用户
  const user = { id: 'QQ:2001', name: '久留美测试员' };
  let replies = await h.run('证券', [], user);
  assert.ok(replies.length > 0, '输入 .证券 应有响应');
  assert.match(replies[0].text, /大盘总览|证券交易所/);

  // 2. 查阅外汇翻页
  replies = await h.run('外汇', ['1'], user);
  assert.match(replies[0].text, /外汇市场/);

  replies = await h.run('外汇', ['2'], user);
  assert.match(replies[0].text, /第2\//);

  // 3. 查阅股票大盘
  replies = await h.run('股市', ['1'], user);
  assert.match(replies[0].text, /虚拟股市|行业精选/);

  // 4. 查阅单只股票研报
  replies = await h.run('股票', ['6001'], user);
  assert.match(replies[0].text, /个股研报|深潜重工/);

  // 5. 查阅货币图鉴档案
  replies = await h.run('证券', ['货币', 'MUC'], user);
  assert.match(replies[0].text, /货币档案|密大金衡币/);

  // 6. 查阅韭菜教程第1~4章
  for (let ch = 1; ch <= 4; ch++) {
    replies = await h.run('证券', ['教程', String(ch)], user);
    assert.match(replies[0].text, new RegExp(`第${ch}/4章`));
  }
});

test('【外汇杠杆交易】做多做空、点差扣除、保证金扣划与平仓结算', async () => {
  const h = createHarness();
  const user = { id: 'QQ:3001', name: '杠杆狂人' };

  // 1. 开仓做多 (10倍杠杆, 1000保证金)
  let replies = await h.run('证券', ['开仓', 'MUC/ARK', '做多', '10', '1000'], user);
  assert.match(replies[0].text, /开仓成功/);
  assert.match(replies[0].text, /做多/);

  const pKey = `aff.profile.v1:${encodeURIComponent(user.id)}`;
  let p = h.storedJson(pKey);
  assert.equal(p.exchange.positions.length, 1, '应有1笔外汇持仓');
  const pos = p.exchange.positions[0];
  assert.equal(pos.pair, 'MUC/ARK');
  assert.equal(pos.direction, 'long');
  assert.equal(pos.leverage, 10);
  assert.equal(pos.margin, 1000);

  // 2. 开仓做空 (20倍杠杆, 2000保证金)
  replies = await h.run('证券', ['开仓', 'TER/NEO', '做空', '20', '2000'], user);
  assert.match(replies[0].text, /开仓成功/);
  assert.match(replies[0].text, /做空/);

  p = h.storedJson(pKey);
  assert.equal(p.exchange.positions.length, 2, '应有2笔外汇持仓');

  // 3. 验证极限 10000 倍杠杆支持与溢出钳制
  replies = await h.run('证券', ['开仓', 'MUC/ARK', '做多', '10000', '1000'], user);
  assert.match(replies[0].text, /开仓成功/);
  p = h.storedJson(pKey);
  assert.equal(p.exchange.positions[2].leverage, 10000, '支持最高 10000 倍杠杆');

  // 超额指定 20000 倍将被钳制为 10000 倍
  replies = await h.run('证券', ['开仓', 'MUC/ARK', '做空', '20000', '1000'], user);
  assert.match(replies[0].text, /开仓成功/);
  p = h.storedJson(pKey);
  assert.equal(p.exchange.positions[3].leverage, 10000, '超过 10000 倍将被钳制为 10000 倍');

  // 4. 查看持仓看板
  replies = await h.run('证券', ['持仓'], user);
  assert.match(replies[0].text, /交易员驾驶舱|持仓/);
  assert.match(replies[0].text, /久留美状态/);

  // 5. 一键全平
  replies = await h.run('证券', ['平仓', '全部'], user);
  assert.match(replies[0].text, /平仓完成/);

  p = h.storedJson(pKey);
  assert.equal(p.exchange.positions.length, 0, '全平后持仓应清零');

  // 6. 验证 10000 倍杠杆超强盈亏放大效应 (0.16% 涨幅即获得 10 倍以上本金收益)
  await h.run('证券', ['开仓', 'MUC/ARK', '做多', '10000', '1000'], user);
  p = h.storedJson(pKey);
  assert.equal(p.exchange.positions[0].leverage, 10000);
  const state = h.exp.getExchangeState(h.clock.now);
  state.pairs['MUC/ARK'].currentPrice += 0.002;
  h.ext.storageSet('aff.exchange.global.v1', JSON.stringify(state));
  const evalRes = h.exp.evaluatePositions(p, state, h.clock.now);
  assert.equal(evalRes.active.length, 1);
  assert.ok(evalRes.active[0].pnl > 10000, `10000倍杠杆微涨0.16%浮盈应超过10000币 (实际: ${evalRes.active[0].pnl})`);
  replies = await h.run('证券', ['平仓', '全部'], user);
  assert.match(replies[0].text, /平仓完成/);
  assert.match(replies[0].text, /最终战果/);
  assert.match(replies[0].text, /净赚 \+/);
  assert.match(replies[0].text, /操盘评价/);
});

test('【维持保证金与绝情穿仓】强平线30%、真实负债、好感惩罚与信审冻结', async () => {
  const h = createHarness();
  const { evaluatePositions, getKurumiSanity } = h.exp;
  const user = { id: 'QQ:4001', name: '爆仓久留美' };
  await h.run('证券', [], user);

  const pKey = `aff.profile.v1:${encodeURIComponent(user.id)}`;
  let p = h.storedJson(pKey);
  p.coins = 2000;
  p.affection = 100;
  p.exchange.positions = [
    {
      id: 99,
      pair: 'MUC/ARK',
      direction: 'long',
      leverage: 50,
      margin: 1000,
      lotSize: 500,
      openPrice: 100.0,
      openTick: 0
    }
  ];

  // 模拟价格闪崩跳空到 70.0 (亏损 15,000，保证金仅 1,000，净值 -14,000 穿仓！)
  const mockState = {
    pairs: {
      'MUC/ARK': {
        code: 'MUC/ARK',
        currentPrice: 70.0,
        spread: 0.02,
        digits: 2,
        swap: 0
      }
    }
  };

  const res = evaluatePositions(p, mockState, h.clock.now);
  assert.equal(res.liquidated.length, 1, '应触发强平斩仓');
  assert.equal(res.active.length, 0, '原持仓应被清除');

  // 验证绝情穿仓赤字
  assert.ok(p.exchange.debt > 0, `穿仓后必须记录真实负债，当前负债: ${p.exchange.debt}`);
  assert.equal(p.exchange.deficitCount, 1, '穿仓次数应增加');
  assert.ok(p.affection < 100, `好感度应被严厉扣罚，当前好感: ${p.affection}`);

  // 久留美心率应瞬间爆表进入【穿仓绝望】
  const sanity = getKurumiSanity(p, [], 0, h.clock.now);
  assert.equal(sanity.status, '【穿仓绝望】');
  assert.equal(sanity.bpm, 195);

  // 保存数据
  h.exp.saveProfile(p);

  // 验证借款信审拒绝：有穿仓负债时冻结借款资格
  const loanReplies = await h.run('借款', ['申请'], user);
  assert.match(loanReplies[0].text, /信审拒绝|穿仓负债/);

  // 验证好感只读快照显示穿仓负债
  const affText = h.exp.affectionStatusText(p);
  assert.match(affText, /穿仓负债/);
});

test('【债务代扣冲销】庄园/市场经营流水强制代扣偿还穿仓债务', () => {
  const h = createHarness();
  const { garnishDebtIfAny } = h.exp;

  const p = {
    coins: 5000,
    exchange: { debt: 3000 }
  };

  // 扣划前
  assert.equal(p.exchange.debt, 3000);
  assert.equal(p.coins, 5000);

  // 触发代扣
  const repaid = garnishDebtIfAny(p);
  assert.equal(repaid, 3000, '应全额代扣清偿3000负债');
  assert.equal(p.exchange.debt, 0, '清偿后债务归零');
  assert.equal(p.coins, 2000, '扣划后剩余余额为2000');

  // 债务归零后再调用不应重复扣除
  const repaidAgain = garnishDebtIfAny(p);
  assert.equal(repaidAgain, 0);
  assert.equal(p.coins, 2000);
});

test('【虚拟股市与IPO打新】现货买卖、均价核算与新股申购冻结', async () => {
  const h = createHarness();
  const user = { id: 'QQ:5001', name: '股神巴菲特' };
  await h.run('证券', [], user);

  // 1. 买入 6001 股票 100 股
  let replies = await h.run('证券', ['买入', '6001', '100'], user);
  assert.match(replies[0].text, /股票买入成功/);
  assert.match(replies[0].text, /建仓评价/);
  assert.match(replies[0].text, /总耗资/);

  const pKey = `aff.profile.v1:${encodeURIComponent(user.id)}`;
  let p = h.storedJson(pKey);
  assert.ok(p.exchange.stocks['6001'], '应持有6001股票');
  assert.equal(p.exchange.stocks['6001'].shares, 100);

  // 2. 模拟股票价格上涨后卖出 50 股，验证盈利战果与评价
  const state0 = h.exp.getExchangeState(h.clock.now);
  state0.stocks['6001'].price += 15.0;
  replies = await h.run('证券', ['卖出', '6001', '50'], user);
  assert.match(replies[0].text, /股票卖出成功/);
  assert.match(replies[0].text, /最终战果/);
  assert.match(replies[0].text, /净赚 \+/);
  assert.match(replies[0].text, /操盘评价/);

  p = h.storedJson(pKey);
  assert.equal(p.exchange.stocks['6001'].shares, 50);

  // 3. 寻找IPO股票参与打新
  const state = h.exp.getExchangeState(h.clock.now);
  const ipoStock = Object.values(state.stocks).find((s) => s.sector === 'IPO');
  if (ipoStock) {
    replies = await h.run('证券', ['打新', ipoStock.code, '1000'], user);
    assert.match(replies[0].text, /打新申购成功/);

    p = h.storedJson(pKey);
    assert.equal(p.exchange.ipoSubs[ipoStock.code], 1000);
  }
});

test('【官方Bot按钮交互】场景专属键盘与草稿模板生成', () => {
  const h = createHarness();
  const { officialKeyboard } = h.exp;

  // 1. 大盘总览键盘
  const homeKb = officialKeyboard({ kind: 'exchange', exchangeScene: { mode: 'home' } });
  assert.ok(homeKb && homeKb.content && homeKb.content.rows.length > 0, '首页应生成有效按钮行');
  const allHomeButtons = homeKb.content.rows.flatMap((r) => r.buttons);
  const homeLabels = allHomeButtons.map((b) => b.render_data.label);
  assert.ok(homeLabels.includes('📊 大盘总览'));
  assert.ok(homeLabels.includes('💱 外汇市场'));
  assert.ok(homeLabels.includes('⚡ 快捷做多'));
  assert.ok(homeLabels.includes('🛒 股票买入'));

  // 验证快捷做多属于草稿输入模板 (autoSend = false)
  const longBtn = allHomeButtons.find((b) => b.render_data.label === '⚡ 快捷做多');
  assert.ok(longBtn, '必须存在快捷做多按钮');
  assert.equal(longBtn.action.enter, false, '快捷做多按钮必须为草稿模板 (enter: false)');

  // 2. 外汇市场键盘
  const fxKb = officialKeyboard({ kind: 'exchange', exchangeScene: { mode: 'fx_list' } });
  const allFxButtons = fxKb.content.rows.flatMap((r) => r.buttons);
  assert.ok(allFxButtons.some((b) => b.render_data.label === '🛑 一键全平'));

  // 3. 股票专属持仓与列表键盘
  const stockHoldingsKb = officialKeyboard({
    kind: 'exchange',
    exchangeScene: { mode: 'stock_holdings', holdings: [{ code: '6001', shares: 200 }] }
  });
  const allShButtons = stockHoldingsKb.content.rows.flatMap((r) => r.buttons);
  const shLabels = allShButtons.map((b) => b.render_data.label);
  assert.ok(shLabels.includes('💼 股票持仓'), '持仓看板必须存在股票持仓按钮');
  assert.ok(shLabels.includes('💰 卖出股票'), '持仓看板必须存在卖出股票按钮');
  assert.ok(shLabels.includes('🛒 买入股票'), '持仓看板必须存在买入股票按钮');
  assert.ok(shLabels.includes('🎯 参与打新'), '持仓看板必须存在参与打新按钮');
  assert.ok(shLabels.includes('📈 股票列表'), '持仓看板必须存在股票列表按钮');

  const sellBtn = allShButtons.find((b) => b.render_data.label === '💰 卖出股票');
  assert.ok(sellBtn, '必须存在卖出股票草稿按钮');
  assert.equal(sellBtn.action.enter, false, '卖出股票按钮应为草稿模板 (enter: false)');
  assert.equal(sellBtn.action.data, '.yan 股票 卖出 6001 200', '草稿应自动填入首个持股代码和股数');

  // 4. 外汇持仓 position_hud 键盘包含切换到股票持仓与卖出股票
  const posHudKb = officialKeyboard({ kind: 'exchange', exchangeScene: { mode: 'position_hud' } });
  const allPosHudButtons = posHudKb.content.rows.flatMap((r) => r.buttons);
  assert.ok(allPosHudButtons.some((b) => b.render_data.label === '💼 股票持仓'));
  assert.ok(allPosHudButtons.some((b) => b.render_data.label === '💰 卖出股票'));

  // 5. 教程键盘
  const tutKb = officialKeyboard({ kind: 'exchange', exchangeScene: { mode: 'tutorial' } });
  const allTutButtons = tutKb.content.rows.flatMap((r) => r.buttons);
  assert.ok(allTutButtons.some((b) => b.render_data.label === '📖 第1章·外汇'));
  assert.ok(allTutButtons.some((b) => b.render_data.label === '📖 第3章·穿仓'));
});

test('【Canvas 6大场景图像渲染】1200x900真实高颜值PNG图像生成无报错', async () => {
  const testScenes = [
    {
      mode: 'home',
      name: '测试员',
      coins: 50000,
      debt: 0,
      hotPicks: {
        monster: { name: '以太水晶', code: '6002', price: 888.8, changePercent: 18.5, reason: '地心以太开采突破' },
        institutional: { name: '深潜重工', code: '6001', price: 120.5, changePercent: 4.2, reason: '拉莱耶深潜订单' },
        upcomingIpo: { name: '极光制药', code: '6033', price: 50.0, changePercent: 0.0, reason: '申购倍率 380%' },
        cliffFlower: { name: '达贡渔业', code: '6004', price: 8.5, changePercent: -14.2, reason: '连续亏损面临退市' }
      },
      topGainers: [
        { code: 'MUC/ARK', currentPrice: 1.2534, changePercent: 2.45, spread: 0.0003 }
      ],
      topLosers: [
        { code: 'TER/NEO', currentPrice: 168.42, changePercent: -1.82, spread: 0.05 }
      ],
      recentNews: [
        { text: '【宏观快讯】全星系工业生产指数超预期上涨！' }
      ],
      sanity: { bpm: 65, status: '【心平气和】', emoji: '☕', desc: '双手离开键盘，正在细细品尝一杯温热的红茶。' }
    },
    {
      mode: 'fx_list',
      page: 1, totalPages: 4,
      pairs: [
        { code: 'MUC/ARK', name: '密大金衡币/阿卡姆先令', currentPrice: 1.2534, changePercent: 2.45, spread: 0.0003, history: [1.20, 1.22, 1.25, 1.24, 1.2534] },
        { code: 'TER/NEO', name: '泰拉星镑/新东京日元', currentPrice: 168.42, changePercent: -1.82, spread: 0.05, history: [172.0, 171.0, 169.5, 168.42] }
      ],
      name: '测试员', coins: 50000
    },
    {
      mode: 'stock_list',
      page: 1, totalPages: 4,
      stocks: [
        { code: '6001', name: '深潜重工', price: 120.5, changePercent: 4.2, sector: '深海航天', pe: 18.5, eps: 6.5, history: [115, 118, 120.5] }
      ],
      name: '测试员', coins: 50000
    },
    {
      mode: 'currency_card',
      currency: {
        code: 'MUC', name: '密大金衡币', enName: 'Miskatonic University Coin',
        issuer: '密斯卡托尼克大学理事会', rating: 'AAA', baseInterestRate: 0.015,
        volatilityRating: 2, anchor: '旧日星石典籍', tag: '学术奥秘本位',
        desc: '密大探险队在极地深渊遗迹挖掘的秘宝凝练而成。'
      },
      name: '测试员', coins: 50000
    },
    {
      mode: 'position_hud',
      name: '久留美',
      coins: 10000, debt: 0,
      positions: [
        { id: 1, pair: 'MUC/ARK', direction: 'long', leverage: 20, margin: 2000, openPrice: 1.2400, currentPrice: 1.2534, changePercent: 2.45, pnl: 432, marginLevel: 121.6, sparkline: [1.22, 1.23, 1.24, 1.25, 1.2534] }
      ],
      sanity: { bpm: 110, status: '【神经紧绷】', emoji: '👀', desc: '眼睛一秒都不敢离开K线屏幕。' }
    },
    {
      mode: 'stock_holdings',
      name: '测试股票交易员',
      coins: 80000,
      debt: 0,
      totalMarketValue: 36000,
      totalCost: 32000,
      totalPnL: 4000,
      totalPnLPercent: 12.5,
      holdings: [
        {
          code: '6001',
          name: '深潜重工',
          shares: 200,
          avgCost: 110.0,
          currentPrice: 125.0,
          marketVal: 25000,
          costVal: 22000,
          floatPnL: 3000,
          floatPnLPercent: 13.64,
          changePercent: 3.5,
          sector: '深海航天',
          isST: false,
          sparkline: [110, 112, 115, 118, 122, 125]
        },
        {
          code: '6002',
          name: '以太水晶',
          shares: 50,
          avgCost: 200.0,
          currentPrice: 220.0,
          marketVal: 11000,
          costVal: 10000,
          floatPnL: 1000,
          floatPnLPercent: 10.0,
          changePercent: -1.2,
          sector: '新能源',
          isST: false,
          sparkline: [210, 225, 230, 222, 220]
        }
      ],
      sanity: { bpm: 72, status: '【胜券在握】', emoji: '😎', desc: '看着满仓飘红的持股，优雅地啜饮红茶。' }
    },
    {
      mode: 'tutorial',
      chapter: 1,
      name: '新手交易员',
      coins: 50000, debt: 0
    },
    {
      mode: 'stock_card',
      stock: {
        code: '6001', name: '深潜重工', price: 120.5, changePercent: 4.2, sector: '深海航天',
        pe: 18.5, eps: 6.5, isST: false, desc: '深海与星际动力装备制造商，具备领先的工业制造壁垒。',
        sparkline: [110, 114, 118, 120.5]
      },
      holding: { shares: 100, avgCost: 110.0 },
      name: '测试员', coins: 50000
    },
    {
      mode: 'trade_result',
      tradeType: 'fx_close',
      evaluation: { badge: '🚀【神级暴利·巨鲸收割】', rating: 'SSS', comment: '绝杀离场！你在最疯狂的波峰果断提刀收割，整座交易所的做市商都在为你买单！' },
      totalMargin: 5000,
      totalReturned: 12500,
      totalRealized: 7500,
      roiPercent: 150.0,
      lines: [
        '🎯 平仓标的: #1 MUC/ARK 做多 (20x)',
        '💰 投入保证金: 5,000 币  |  结清返还: 12,500 币',
        '🏆 最终战果: 🟢 净赚 +7,500 游戏币 (盈亏率: +150.0%)'
      ],
      name: '交易员久留美', coins: 95000
    }
  ];

  for (const scene of testScenes) {
    const buffer = await renderView({
      kind: 'exchange',
      exchangeScene: scene
    });
    assert.ok(Buffer.isBuffer(buffer), `场景 ${scene.mode} 必须返回有效 Buffer`);
    assert.ok(buffer.length > 5000, `场景 ${scene.mode} PNG 图像必须大于 5KB (实际大小: ${buffer.length})`);
  }
});

test('【后台30秒自主Tick与活跃交易员追踪】验证无指令输入时后台自主推进Tick与交易员自动追踪', async () => {
  const h = createHarness();
  const { getExchangeState, tickExchangeBackground, getActiveTraders } = h.exp;

  // 1. 无指令输入时，Tick 推进验证
  const now0 = h.clock.now;
  const state0 = getExchangeState(now0);
  const t0 = state0.lastTick;

  // 时间推进 30 秒，模拟后台 setInterval 触发
  h.clock.now += 30000;
  const state1 = tickExchangeBackground(h.clock.now);
  assert.equal(state1.lastTick, t0 + 1, '无指令交互下，后台自主 Tick 必须能够推进 lastTick');

  // 再次推进 60 秒（2个Tick）
  h.clock.now += 60000;
  const state2 = tickExchangeBackground(h.clock.now);
  assert.equal(state2.lastTick, t0 + 3, '后台自主连续推进 2 个 Tick 成功');

  // 2. 交易员开仓后自动纳入活跃名单
  const user = { id: 'QQ:8881', name: '自主Tick交易员' };
  await h.run('证券', ['开仓', 'MUC/ARK', '做多', '10', '1000'], user);
  let activeTraders = getActiveTraders();
  assert.ok(activeTraders.some((t) => (typeof t === 'string' ? t === user.id : t.userId === user.id)), '开仓后用户必须自动进入 activeTraders 名单');

  // 3. 交易员手动平仓后自动移出活跃名单
  await h.run('证券', ['平仓', '全部'], user);
  activeTraders = getActiveTraders();
  assert.ok(!activeTraders.some((t) => (typeof t === 'string' ? t === user.id : t.userId === user.id)), '平仓后用户必须自动移出 activeTraders 名单');
});

test('【后台自主穿仓处决与群聊主动预警】后台30秒轮询实时斩仓并发送主动预警', async () => {
  const h = createHarness();
  const { getExchangeState, tickExchangeBackground, getActiveTraders } = h.exp;
  const user = { id: 'QQ:8882', name: '惨死久留美' };
  const targetGroup = 'QQ-Group:7777';

  // 1. 用户在群聊中开仓 50 倍高杠杆合约
  await h.dispatch('yan', ['注册', user.name], user, targetGroup);
  await h.dispatch('证券', ['开仓', 'MUC/ARK', '做多', '50', '2000'], user, targetGroup);

  const pKey = `aff.profile.v1:${encodeURIComponent(user.id)}`;
  let p = h.storedJson(pKey);
  assert.equal(p.exchange.positions.length, 1, '应有1笔持仓');
  assert.equal(p.exchange.debt, 0, '开仓时尚无债务');

  // 验证活跃交易员列表中记录了对应群号
  let activeTraders = getActiveTraders();
  const traderRecord = activeTraders.find((t) => (typeof t === 'object' && t.userId === user.id));
  assert.ok(traderRecord, '活跃交易员记录必须存在');
  assert.equal(traderRecord.groupId, targetGroup, '活跃交易员应绑定开仓所在群号以便主动预警');

  // 2. 模拟黑天鹅暴跌：直接修改交易所中 MUC/ARK 的价格闪崩 40%
  const state = getExchangeState(h.clock.now);
  state.pairs['MUC/ARK'].currentPrice = 0.50; // 严重闪崩
  h.ext.storageSet('aff.exchange.global.v1', JSON.stringify(state));

  // 3. 用户完全不发任何消息，后台 30 秒 Tick 到达并触发
  h.clock.now += 30000;
  h.replies.length = 0; // 清空历史回复
  tickExchangeBackground(h.clock.now);

  // 4. 验证用户持仓已被后台静默斩仓处决，真实负债已计入档案
  p = h.storedJson(pKey);
  assert.equal(p.exchange.positions.length, 0, '后台 30 秒 Tick 必须自动强平斩仓，不留持仓');
  assert.ok(p.exchange.debt > 0, `必须发生穿仓真实负债，当前负债: ${p.exchange.debt}`);
  assert.equal(p.exchange.deficitCount, 1, '穿仓次数必须记录');
  assert.ok(p.exchange.pendingLiquidationNotices.length > 0, '必须在档案中暂存 pendingLiquidationNotices');

  // 验证用户已被移出活跃交易员
  activeTraders = getActiveTraders();
  assert.ok(!activeTraders.some((t) => (typeof t === 'string' ? t === user.id : t.userId === user.id)), '强平完毕后应移出活跃交易员');

  // 5. 验证是否向开仓群聊主动发送了强平处决预警
  const groupAlert = h.replies.find((r) => r.mode === 'group' && r.groupId === targetGroup);
  assert.ok(groupAlert, '后台轮询穿仓时必须向活跃群主动发送强平警报');
  assert.match(groupAlert.text, /强平预警|强制斩仓/);
  assert.match(groupAlert.text, /穿仓跳空赤字/);

  // 6. 验证用户下次回到交易所发送 .证券 时，立即弹出处决看板
  const viewReplies = await h.dispatch('证券', ['持仓'], user, targetGroup);
  assert.ok(viewReplies.length > 0);
  assert.match(viewReplies[0].text, /灾难性穿仓处决/);

  // 再次进入应不再重复弹出处决通知
  p = h.storedJson(pKey);
  assert.equal(p.exchange.pendingLiquidationNotices.length, 0, '弹窗后未读处决通知应被消费清除');
});

test('【后台IPO自动上市摇号与股份到账】后台30秒轮次倒计时归零时新股登陆主板并自动分配股份', async () => {
  const h = createHarness();
  const { getExchangeState, tickExchangeBackground } = h.exp;
  const user = { id: 'QQ:8883', name: '打新股神' };

  // 1. 用户参与打新
  await h.run('证券', [], user);
  const state = getExchangeState(h.clock.now);
  const ipoStock = Object.values(state.stocks).find((s) => s.sector === 'IPO');
  assert.ok(ipoStock, '必须存在处于 IPO 阶段的股票');

  await h.run('证券', ['打新', ipoStock.code, '5000'], user);
  const pKey = `aff.profile.v1:${encodeURIComponent(user.id)}`;
  let p = h.storedJson(pKey);
  assert.equal(p.exchange.ipoSubs[ipoStock.code], 5000, '应成功冻结 5000 资金');

  // 2. 模拟后台自主 Tick 连续推进，直到 IPO 倒计时轮次结束
  const rounds = ipoStock.roundLeft;
  for (let r = 0; r <= rounds; r++) {
    h.clock.now += 30000;
    tickExchangeBackground(h.clock.now);
  }

  // 3. 验证股票已成功登陆主板
  const newState = getExchangeState(h.clock.now);
  const listedStock = newState.stocks[ipoStock.code];
  assert.ok(listedStock, '上市后股票应仍在股票列表中');
  assert.equal(listedStock.sector, '主板', '新股应已成功登陆主板');

  // 4. 触发用户持仓结算（模拟将该用户加入活跃交易员或查看持仓）
  h.exp.addActiveTrader(user.id);
  tickExchangeBackground(h.clock.now);

  p = h.storedJson(pKey);
  assert.ok(!p.exchange.ipoSubs[ipoStock.code], '上市结算后打新冻结记录应已清除');
  assert.ok(p.exchange.stocks[ipoStock.code], '用户应已自动获得该新股现货股份');
  assert.ok(p.exchange.stocks[ipoStock.code].shares > 0, '获得的股份数必须大于0');
});

test('【股票专属持仓与卖出指令及Bot快捷按钮】验证 .股票 持仓、.股票 卖出、折线图与官方按钮', async () => {
  const h = createHarness();
  const user = { id: 'QQ:9999', name: '全能操盘手' };
  const pKey = `aff.profile.v1:${encodeURIComponent(user.id)}`;

  // 1. 无持仓时查看 .股票 持仓
  let replies = await h.run('股票', ['持仓'], user);
  assert.ok(replies.length > 0);
  assert.match(replies[0].text, /股票持仓为空|尚未买入任何股票/);

  // 2. 使用 .股票 买入 建仓 200 股
  replies = await h.run('股票', ['买入', '6001', '200'], user);
  assert.match(replies[0].text, /股票买入成功/);
  assert.match(replies[0].text, /赛博微电/);
  let p = h.storedJson(pKey);
  assert.equal(p.exchange.stocks['6001'].shares, 200);

  // 3. 有持仓时查看 .股票 持仓，验证模式为 stock_holdings 且携带 sparkline 折线数据
  replies = await h.run('股票', ['持仓'], user);
  assert.ok(replies.length > 0);
  assert.match(replies[0].text, /股票持仓驾驶舱/);
  assert.match(replies[0].text, /赛博微电/);
  assert.match(replies[0].text, /总持股市值/);

  // 验证别名全链路：.股市 持仓、.股票 我的、.股票 资产、.股票持仓、.股市持仓
  let aliasReplies = await h.run('股市', ['持仓'], user);
  assert.match(aliasReplies[0].text, /股票持仓驾驶舱/);

  aliasReplies = await h.run('股票', ['我的'], user);
  assert.match(aliasReplies[0].text, /股票持仓驾驶舱/);

  aliasReplies = await h.run('股票', ['资产'], user);
  assert.match(aliasReplies[0].text, /股票持仓驾驶舱/);

  aliasReplies = await h.run('股票持仓', [], user);
  assert.match(aliasReplies[0].text, /股票持仓驾驶舱/);

  aliasReplies = await h.run('股市持仓', [], user);
  assert.match(aliasReplies[0].text, /股票持仓驾驶舱/);

  // 4. 股票卖出指令测试：
  // 4.1 空参数卖出：应提示当前持仓标的与正确格式
  replies = await h.run('股票', ['卖出'], user);
  assert.match(replies[0].text, /请指定股票代码与股数/);
  assert.match(replies[0].text, /6001/);

  // 4.2 卖出部分股数 (50股)
  replies = await h.run('股票', ['卖出', '6001', '50'], user);
  assert.match(replies[0].text, /股票卖出成功/);
  assert.match(replies[0].text, /剩余持股: 150 股/);
  p = h.storedJson(pKey);
  assert.equal(p.exchange.stocks['6001'].shares, 150);

  // 4.3 卖出全部 (使用'全部'参数)
  replies = await h.run('股票', ['卖出', '6001', '全部'], user);
  assert.match(replies[0].text, /股票卖出成功/);
  assert.match(replies[0].text, /剩余持股: 0 股/);
  p = h.storedJson(pKey);
  assert.equal(p.exchange.stocks['6001'], undefined);

  // 4.4 再次买入并通过直接复合指令 .股票卖出 卖出
  await h.run('股票', ['买入', '6001', '100'], user);
  replies = await h.run('股票卖出', ['6001', '100'], user);
  assert.match(replies[0].text, /股票卖出成功/);
  p = h.storedJson(pKey);
  assert.equal(p.exchange.stocks['6001'], undefined);

  // 5. 官方 Bot 键盘快捷按钮验证
  const { officialKeyboard } = h.exp;
  const holdingSceneView = {
    kind: 'exchange',
    exchangeScene: {
      mode: 'stock_holdings',
      holdings: [{ code: '6001', shares: 100, name: '深潜重工' }]
    }
  };
  const kb = officialKeyboard(holdingSceneView);
  assert.ok(kb && kb.content && kb.content.rows.length > 0);
  const btns = kb.content.rows.flatMap((r) => r.buttons);
  const labels = btns.map((b) => b.render_data.label);
  assert.ok(labels.includes('💼 股票持仓'));
  assert.ok(labels.includes('💰 卖出股票'));
  assert.ok(labels.includes('🛒 买入股票'));
  assert.ok(labels.includes('🎯 参与打新'));
  assert.ok(labels.includes('📈 股票列表'));

  const sellDraftBtn = btns.find((b) => b.render_data.label === '💰 卖出股票');
  assert.ok(sellDraftBtn);
  assert.equal(sellDraftBtn.action.enter, false);
  assert.equal(sellDraftBtn.action.data, '.yan 股票 卖出 6001 100');
});

test('【外汇穿仓强平结算画报】验证穿仓时触发与平仓相同的 trade_result 结算图片与赤字核算', async () => {
  const h = createHarness();
  const user = { id: 'QQ:9998', name: '绝望久留美' };
  const pKey = `aff.profile.v1:${encodeURIComponent(user.id)}`;

  // 1. 开设高杠杆外汇合约
  await h.run('证券', ['开仓', 'MUC/ARK', '做多', '50', '2000'], user);
  let p = h.storedJson(pKey);
  assert.equal(p.exchange.positions.length, 1);

  // 2. 模拟黑天鹅跳空闪崩，价格崩盘穿仓
  const state = h.exp.getExchangeState(h.clock.now);
  state.pairs['MUC/ARK'].currentPrice = 0.5000;
  h.ext.storageSet('aff.exchange.global.v1', JSON.stringify(state));

  // 3. 用户回到交易所发送 .证券，触发穿仓清算处决
  const replies = await h.run('证券', ['持仓'], user);
  assert.ok(replies.length > 0);
  assert.match(replies[0].text, /灾难性穿仓处决/);
  assert.match(replies[0].text, /穿仓跳空赤字/);
  assert.match(replies[0].text, /爆仓保证金/);
  assert.match(replies[0].text, /结清残值/);

  p = h.storedJson(pKey);
  assert.equal(p.exchange.positions.length, 0, '穿仓后原合约已全被清空');
  assert.ok(p.exchange.debt > 0, '必须产生真实穿仓负债');

  // 4. 验证官方 Bot 键盘弹出【💳 偿还赤字】与【📖 穿仓教程】专属引导按钮
  const { officialKeyboard } = h.exp;
  const deficitSceneView = {
    kind: 'exchange',
    exchangeScene: {
      mode: 'trade_result',
      tradeType: 'fx_liquidation',
      isDeficit: true,
      debt: p.exchange.debt,
      totalDeficit: p.exchange.debt
    }
  };
  const kb = officialKeyboard(deficitSceneView);
  assert.ok(kb && kb.content && kb.content.rows.length > 0);
  const btns = kb.content.rows.flatMap((r) => r.buttons);
  const labels = btns.map((b) => b.render_data.label);
  assert.ok(labels.includes('💳 偿还赤字'), '穿仓结算后必须展示偿还赤字快捷按钮');
  assert.ok(labels.includes('📖 穿仓教程'), '穿仓结算后必须展示第3章穿仓风控教程按钮');

  // 5. 验证 Canvas 生成真实 1200x900 穿仓结算 PNG 画报无报错
  const { renderView } = require('../renderer/server.js');
  const buffer = await renderView({
    kind: 'exchange',
    title: '🚨 灾难性穿仓处决 · 账户赤字与清算战报',
    subtitle: '💀【极渊穿仓·万劫不复】  久留美崩溃: 【穿仓绝望】 心率 195bpm',
    lines: [
      '🎯 处决标的: MUC/ARK 做多 (50x)  |  久留美心电图: 195 bpm 【穿仓绝望】',
      '💰 保证金清算: 爆仓保证金 2,000 币  |  结清残值返还: 0 币',
      '💀 穿仓跳空赤字: -14,000 游戏币 (赤字率: -800.00%)，已计入真实负债并扣好感！',
      '🚫【风控处决】借款资格已全面冻结！后续庄园/市场流水将强制代扣还债！输入「.证券 还款」还清解除。',
      '💼 账户现状: 当前钱包现金 50,000 币  |  当前交易所负债: 18,200 币'
    ],
    exchangeScene: {
      mode: 'trade_result',
      tradeType: 'fx_liquidation',
      name: '绝望久留美',
      coins: 50000,
      debt: 18200,
      targetSummary: 'MUC/ARK 做多 (50x)',
      totalMargin: 2000,
      totalReturned: 0,
      totalLoss: 16000,
      totalDeficit: 14000,
      isDeficit: true,
      roiPercent: 800.0,
      evaluation: {
        badge: '💀【极渊穿仓·万劫不复】',
        rating: '💀',
        comment: '遭遇极端毁灭性跳空！保证金全灭并倒欠交易所巨额负债，久留美抱头痛哭彻底绝望！'
      }
    }
  });
  assert.ok(buffer && buffer.length > 5000, '应成功生成大于5KB的真实PNG图片');
});


