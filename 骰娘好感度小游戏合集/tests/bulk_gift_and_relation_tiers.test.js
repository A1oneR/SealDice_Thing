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
  const clock = { now: options.now == null ? Date.now() : Number(options.now) };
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
    'globalThis.__testFeedExp = { relation, estateSellFeeRate, FEED_ITEMS, FEED_ITEM_ALIASES, resolveFeedItemKey, parseFeedArgs, relationMeter, affectionStatusText, loadProfile, saveProfile }; })();'
  );

  const fetchImpl = options.fetch || (async () => { throw new Error('fetch should be disabled in tests'); });
  const globals = { seal, console, setTimeout, clearTimeout, fetch: fetchImpl, Math, Date: HarnessDate };
  globals.globalThis = globals;
  vm.runInNewContext(code, globals, { filename: pluginPath });
  configs.set('启用图片输出', false);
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

  return { ext, seal, configs, templates, run, dispatch, exp: globals.__testFeedExp, storedJson: (k) => JSON.parse(ext.storage.get(k) || '{}') };
}

test('好感度新增三大高阶档位（誓约、知己、永恒）与数值边界验证', () => {
  const h = createHarness();
  const { relation } = h.exp;

  // 现有档位保持不变
  assert.equal(relation(-200).name, '厌恶');
  assert.equal(relation(-50).name, '疏离');
  assert.equal(relation(0).name, '初见');
  assert.equal(relation(99).name, '初见');
  assert.equal(relation(100).name, '熟悉');
  assert.equal(relation(299).name, '熟悉');
  assert.equal(relation(300).name, '亲近');
  assert.equal(relation(699).name, '亲近');
  assert.equal(relation(700).name, '信赖');
  assert.equal(relation(1499).name, '信赖');
  assert.equal(relation(1500).name, '心动');
  assert.equal(relation(2999).name, '心动');

  // 原最高档位「钟情」过渡到 25000
  const relZhongqing = relation(3000);
  assert.equal(relZhongqing.name, '钟情');
  assert.equal(relZhongqing.min, 3000);
  assert.equal(relZhongqing.next, 25000);
  assert.equal(relation(24999).name, '钟情');

  // 新增档位 1: 誓约 (25,000 ~ 100,000)
  const relShiyue = relation(25000);
  assert.equal(relShiyue.name, '誓约');
  assert.equal(relShiyue.min, 25000);
  assert.equal(relShiyue.next, 100000);
  assert.equal(relation(99999).name, '誓约');

  // 新增档位 2: 知己 (100,000 ~ 300,000)
  const relZhiji = relation(100000);
  assert.equal(relZhiji.name, '知己');
  assert.equal(relZhiji.min, 100000);
  assert.equal(relZhiji.next, 300000);
  assert.equal(relation(299999).name, '知己');

  // 新增档位 3: 永恒 (300,000 ~ 500,000+)
  const relYongheng = relation(300000);
  assert.equal(relYongheng.name, '永恒');
  assert.equal(relYongheng.min, 300000);
  assert.equal(relYongheng.next, null);
  assert.equal(relYongheng.cap, 500000);
  assert.equal(relation(520000).name, '永恒');
});

test('庄园挂单出售手续费阶梯调优：现存档位费率绝对不变，新增三档最低降至1%', () => {
  const h = createHarness();
  const { estateSellFeeRate } = h.exp;

  // 现有 8 个档位手续费完全不变
  assert.equal(estateSellFeeRate(-200), 0.15, '厌恶 15%');
  assert.equal(estateSellFeeRate(-50), 0.13, '疏离 13%');
  assert.equal(estateSellFeeRate(50), 0.11, '初见 11%');
  assert.equal(estateSellFeeRate(200), 0.09, '熟悉 9%');
  assert.equal(estateSellFeeRate(500), 0.07, '亲近 7%');
  assert.equal(estateSellFeeRate(1000), 0.05, '信赖 5%');
  assert.equal(estateSellFeeRate(2000), 0.04, '心动 4%');
  assert.equal(estateSellFeeRate(5000), 0.03, '钟情 3%');

  // 新增 3 个档位平滑下阶
  assert.equal(estateSellFeeRate(30000), 0.02, '誓约 2.0%');
  assert.equal(estateSellFeeRate(150000), 0.015, '知己 1.5%');
  assert.equal(estateSellFeeRate(350000), 0.01, '永恒 1.0%');
  assert.equal(estateSellFeeRate(500000), 0.01, '永恒满阶 1.0%');
});

test('好感度进度条与文本状态针对永恒50万上限提供精准指示', () => {
  const h = createHarness();
  const { relationMeter, affectionStatusText } = h.exp;

  // 在 300,000 ~ 500,000 区间，显示目标500,000
  const meterMid = relationMeter({ affection: 400000 });
  assert.equal(meterMid.label, '关系 · 永恒');
  assert.equal(meterMid.min, 300000);
  assert.equal(meterMid.max, 500000);
  assert.equal(meterMid.value, 400000);
  assert.match(meterMid.text, /400000好感 · 目标500000（最高阶段）/);

  const statusTextMid = affectionStatusText({ name: '测试员', affection: 400000, coins: 10000 });
  assert.match(statusTextMid, /已达最高阶段（距离上限500000还差 100000 点）/);

  // 达到 500,000 终极上限
  const meterMax = relationMeter({ affection: 500000 });
  assert.equal(meterMax.value, 1);
  assert.equal(meterMax.min, 0);
  assert.equal(meterMax.max, 1);
  assert.match(meterMax.text, /500000好感 · 最高阶段/);

  const statusTextMax = affectionStatusText({ name: '测试员', affection: 520000, coins: 10000 });
  assert.match(statusTextMax, /已达到最高阶段/);
});

test('高档位礼物定义与别名解析完整性（几万到五十万级）', () => {
  const h = createHarness();
  const { FEED_ITEMS, resolveFeedItemKey } = h.exp;

  // 验证总数从24扩展到32
  assert.equal(Object.keys(FEED_ITEMS).length, 32);

  const asJson = (obj) => JSON.parse(JSON.stringify(obj));

  // 验证 4 种万级珠宝典藏
  assert.deepEqual(asJson(FEED_ITEMS['复古机械表']), { cost: 15000, affection: 1350, category: '奢侈典藏' });
  assert.deepEqual(asJson(FEED_ITEMS['恒星钻戒']), { cost: 30000, affection: 2800, category: '奢侈典藏' });
  assert.deepEqual(asJson(FEED_ITEMS['高级定制礼服']), { cost: 80000, affection: 7500, category: '奢侈典藏' });
  assert.deepEqual(asJson(FEED_ITEMS['纯金骰娘像']), { cost: 180000, affection: 16800, category: '奢侈典藏' });

  // 验证 4 种十万至五十万级宇宙奇迹与终极契约
  assert.deepEqual(asJson(FEED_ITEMS['全息星空仪']), { cost: 50000, affection: 4600, category: '奇迹科技' });
  assert.deepEqual(asJson(FEED_ITEMS['反重力飞艇']), { cost: 120000, affection: 11000, category: '奇迹科技' });
  assert.deepEqual(asJson(FEED_ITEMS['量子戴森环']), { cost: 260000, affection: 24500, category: '奇迹科技' });
  assert.deepEqual(asJson(FEED_ITEMS['星际命名契']), { cost: 520000, affection: 50000, category: '奇迹科技' });

  // 验证高容错别名解析
  assert.equal(resolveFeedItemKey('纯金骰娘雕像'), '纯金骰娘像');
  assert.equal(resolveFeedItemKey('星际行星命名契'), '星际命名契');
  assert.equal(resolveFeedItemKey('高级定制晚礼服'), '高级定制礼服');
  assert.equal(resolveFeedItemKey('钻戒'), '恒星钻戒');
  assert.equal(resolveFeedItemKey('飞艇'), '反重力飞艇');
  assert.equal(resolveFeedItemKey('戴森环'), '量子戴森环');
  assert.equal(resolveFeedItemKey('星空仪'), '全息星空仪');
});

test('批量赠送参数解析器 parseFeedArgs 兼顾所有常见输入习惯', () => {
  const h = createHarness();
  const { parseFeedArgs } = h.exp;
  const asJson = (obj) => JSON.parse(JSON.stringify(obj));

  // 1. 标准格式：礼物 数量
  assert.deepEqual(asJson(parseFeedArgs(['蛋糕', '10'])), { rawName: '蛋糕', count: 10 });
  assert.deepEqual(asJson(parseFeedArgs(['恒星钻戒', '2'])), { rawName: '恒星钻戒', count: 2 });
  assert.deepEqual(asJson(parseFeedArgs(['蛋糕', '10个'])), { rawName: '蛋糕', count: 10 });

  // 2. 倒置格式：数量 礼物
  assert.deepEqual(asJson(parseFeedArgs(['10', '蛋糕'])), { rawName: '蛋糕', count: 10 });
  assert.deepEqual(asJson(parseFeedArgs(['5个', '全息星空仪'])), { rawName: '全息星空仪', count: 5 });

  // 3. 乘号与x语法：礼物*数量、礼物x数量
  assert.deepEqual(asJson(parseFeedArgs(['蛋糕*10'])), { rawName: '蛋糕', count: 10 });
  assert.deepEqual(asJson(parseFeedArgs(['蛋糕', '*', '10'])), { rawName: '蛋糕', count: 10 });
  assert.deepEqual(asJson(parseFeedArgs(['星际命名契x2'])), { rawName: '星际命名契', count: 2 });
  assert.deepEqual(asJson(parseFeedArgs(['星际命名契×3'])), { rawName: '星际命名契', count: 3 });

  // 4. 单件默认数量为 1
  assert.deepEqual(asJson(parseFeedArgs(['蛋糕'])), { rawName: '蛋糕', count: 1 });

  // 5. 空参数或菜单指令
  assert.deepEqual(asJson(parseFeedArgs([])), { rawName: '', count: 1 });
  assert.equal(parseFeedArgs(['菜单']).isMenu, true);
  assert.equal(parseFeedArgs(['列表']).isMenu, true);
});

test('批量赠送全流程：按倍数扣费、加好感、入账与不足拦截全链路验证', async () => {
  const views = [];
  const h = createHarness({
    fetch: async (url, options) => {
      views.push(JSON.parse(options.body));
      return { ok: true, json: async () => ({ url: `/api/image/${String(views.length).padStart(24, '0')}` }) };
    }
  });

  const user = { id: 'QQ:bulk-tester-01', name: '工厂毕业富豪' };
  await h.run('注册', [user.name], user);
  const pKey = `aff.profile.v1:${encodeURIComponent(user.id)}`;

  // 1. 批量赠送基础礼物：.投喂 蛋糕 10（需1200币，当前初始500币 -> 拦截）
  h.configs.set('启用图片输出', true);
  let res = await h.run('投喂', ['蛋糕', '10'], user);
  assert.equal(views[views.length - 1].giftScene.mode, 'insufficient');
  assert.equal(views[views.length - 1].giftScene.cost, 1200);
  assert.equal(views[views.length - 1].giftScene.count, 10);
  let p = h.storedJson(pKey);
  assert.equal(p.coins, 500, '余额未动');
  assert.equal(p.affection, 0, '好感未动');

  // 2. 充值充足游戏币后赠送
  p.coins = 2000000; // 200万工业资金
  h.ext.storage.set(pKey, JSON.stringify(p));

  // 批量赠送 10 个蛋糕：扣 1200 币，+100 好感
  await h.run('投喂', ['蛋糕', '10'], user);
  let latestView = views[views.length - 1];
  assert.equal(latestView.giftScene.mode, 'result');
  assert.equal(latestView.giftScene.item, '蛋糕');
  assert.equal(latestView.giftScene.count, 10);
  assert.equal(latestView.giftScene.cost, 1200);
  assert.equal(latestView.giftScene.affectionGain, 100);
  p = h.storedJson(pKey);
  assert.equal(p.coins, 2000000 - 1200);
  assert.equal(p.affection, 100);

  // 3. 跨指令别名：.送礼 恒星钻戒 2（单价30000，扣60000，+5600好感）
  await h.run('送礼', ['恒星钻戒', '2'], user);
  latestView = views[views.length - 1];
  assert.equal(latestView.giftScene.mode, 'result');
  assert.equal(latestView.giftScene.item, '恒星钻戒');
  assert.equal(latestView.giftScene.count, 2);
  assert.equal(latestView.giftScene.cost, 60000);
  assert.equal(latestView.giftScene.affectionGain, 5600);
  p = h.storedJson(pKey);
  assert.equal(p.coins, 2000000 - 1200 - 60000);
  assert.equal(p.affection, 100 + 5600);

  // 4. 赠送终极礼物：.送礼 星际行星命名契 1（单价520000，扣520000，+50000好感）
  await h.run('送礼', ['星际行星命名契', '1'], user);
  latestView = views[views.length - 1];
  assert.equal(latestView.giftScene.mode, 'result');
  assert.equal(latestView.giftScene.item, '星际命名契');
  assert.equal(latestView.giftScene.cost, 520000);
  assert.equal(latestView.giftScene.affectionGain, 50000);
  p = h.storedJson(pKey);
  assert.equal(p.affection, 100 + 5600 + 50000); // 55,700 好感，直接晋升「誓约」
  assert.equal(h.exp.relation(p.affection).name, '誓约');

  // 5. 再次批量赠送 6 个高级定制礼服（单价80000，6个480000，+45000好感）
  await h.run('投喂', ['高级定制礼服*6'], user);
  p = h.storedJson(pKey);
  assert.equal(p.affection, 55700 + 45000); // 100,700 好感，直接跨入「知己」
  assert.equal(h.exp.relation(p.affection).name, '知己');
});

test('礼物菜单与批量赠礼结果画布渲染 1200x900 真实图像验证', async () => {
  const h = createHarness();
  const { FEED_ITEMS } = h.exp;

  const gifts = Object.keys(FEED_ITEMS).map((name) => ({
    name, category: FEED_ITEMS[name].category, cost: FEED_ITEMS[name].cost, affection: FEED_ITEMS[name].affection
  }));

  // 1. 渲染全量8大分类礼物菜单（4x2网格自适应）
  const menuView = {
    kind: 'gift', title: '骰娘的礼物架', subtitle: '发送 .投喂 <礼物名> [数量] 赠送礼物',
    quote: '不同分类与关系阶段可以分别配置骰娘的回应。支持批量赠送，如 .投喂 蛋糕 10。',
    giftScene: {
      mode: 'menu', name: '大亨玩家', coins: 1580000, affection: 185000,
      relation: '知己', relationProgress: 0.425, gifts
    }
  };
  const menuBuffer = await renderView(menuView);
  assert.ok(menuBuffer.length > 50_000, '礼物菜单图片渲染成功且体积正常');
  fs.writeFileSync(path.join(__dirname, '..', 'docs', 'test-bulk-gift-menu.png'), menuBuffer);

  // 2. 渲染批量赠送成功画报（恒星钻戒 ×5）
  const resultView = {
    kind: 'gift', title: '赠礼 · 恒星钻戒 ×5', subtitle: '奢侈典藏 · 已送达',
    quote: '骰娘轻轻抚摩着恒星钻戒，抬眸轻笑：“这么贵重的心意，我会视若至宝。”',
    giftScene: {
      mode: 'result', name: '大亨玩家', item: '恒星钻戒', count: 5,
      category: '奢侈典藏', cost: 150000, singleCost: 30000,
      affectionGain: 14000, singleAffection: 2800,
      coins: 1430000, affection: 199000, relation: '知己',
      relationProgress: 0.495, gifts: []
    }
  };
  const resultBuffer = await renderView(resultView);
  assert.ok(resultBuffer.length > 50_000, '批量赠礼成功画报渲染成功');
  fs.writeFileSync(path.join(__dirname, '..', 'docs', 'test-bulk-gift-result.png'), resultBuffer);

  // 3. 渲染批量赠礼余额不足画报（星际命名契 ×2，需104万）
  const insufficientView = {
    kind: 'gift', title: '赠礼 · 游戏币不足', subtitle: '奇迹科技 · 星际命名契 ×2',
    quote: '骰娘轻轻敲了敲空空的钱袋：“游戏币不够哦。”',
    giftScene: {
      mode: 'insufficient', name: '穷困玩家', item: '星际命名契', count: 2,
      category: '奇迹科技', cost: 1040000, singleCost: 520000,
      affectionGain: 100000, singleAffection: 50000,
      coins: 500, affection: 320, relation: '亲近',
      relationProgress: 0.05, gifts: []
    }
  };
  const insufficientBuffer = await renderView(insufficientView);
  assert.ok(insufficientBuffer.length > 50_000, '批量赠礼不足画报渲染成功');
  fs.writeFileSync(path.join(__dirname, '..', 'docs', 'test-bulk-gift-insufficient.png'), insufficientBuffer);
});

test('SealDice Goja 引擎兼容性验证：严格防止 toLocaleString 传入字符串参数导致的崩溃', async () => {
  // 模拟 Goja 引擎中 Number.prototype.toLocaleString 直接代理给 toString(radix) 的底层行为
  const origToLocaleString = Number.prototype.toLocaleString;
  try {
    Number.prototype.toLocaleString = function(radix) {
      return this.toString(radix);
    };

    const h = createHarness();
    // 1. 测试唤起礼物架菜单（原先在 lines 中使用了 toLocaleString('en-US') 会立即抛出 RangeError）
    const menuReplies = await h.run('投喂', []);
    assert.ok(menuReplies.length > 0, '礼物架正常弹出');
    assert.match(menuReplies[0].text, /骰娘的礼物架/, '包含礼物架标题');
    assert.match(menuReplies[0].text, /520,000币/, '高阶礼物价格正常格式化为千分位');

    // 2. 测试正常赠送礼物（扣费与加好感反馈文本，蛋糕单价120，2个为240）
    const giveReplies = await h.run('投喂', ['蛋糕', '2']);
    assert.ok(giveReplies.length > 0, '成功赠送蛋糕');
    assert.match(giveReplies[0].text, /游戏币 -240/, '包含扣费信息');
    assert.match(giveReplies[0].text, /好感 \+20/, '包含好感信息');

    // 3. 测试余额不足时的拦截提示（原先在不足提示 lines 中使用了 toLocaleString('en-US')）
    const poorUser = { id: 'QQ:9999', name: '穷光蛋' };
    const failReplies = await h.run('投喂', ['星际命名契', '1'], poorUser);
    assert.ok(failReplies.length > 0, '余额不足拦截正常');
    assert.match(failReplies[0].text, /需要 520,000 游戏币/, '包含需要金额');
    assert.match(failReplies[0].text, /还差 519,500 币/, '包含差额千分位信息');
  } finally {
    Number.prototype.toLocaleString = origToLocaleString;
  }
});

