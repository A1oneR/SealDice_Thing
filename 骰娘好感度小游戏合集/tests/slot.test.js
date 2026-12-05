'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// 1. 独立算法测试常量与函数
const SLOT_PAYLINES = [
  { id: 1, name: '中间横线', path: [1, 1, 1, 1, 1] },
  { id: 2, name: '顶部横线', path: [0, 0, 0, 0, 0] },
  { id: 3, name: '底部横线', path: [2, 2, 2, 2, 2] },
  { id: 4, name: 'V字大凹',  path: [0, 1, 2, 1, 0] },
  { id: 5, name: '倒V大凸', path: [2, 1, 0, 1, 2] },
  { id: 6, name: '阶梯向下', path: [0, 0, 1, 2, 2] },
  { id: 7, name: '阶梯向上', path: [2, 2, 1, 0, 0] },
  { id: 8, name: '顶部浅凹', path: [1, 0, 0, 0, 1] },
  { id: 9, name: '底部浅凸', path: [1, 2, 2, 2, 1] },
  { id: 10, name: 'W折线',   path: [0, 1, 0, 1, 0] },
  { id: 11, name: 'M折线',   path: [2, 1, 2, 1, 2] },
  { id: 12, name: '上波浪',  path: [1, 0, 1, 0, 1] },
  { id: 13, name: '下波浪',  path: [1, 2, 1, 2, 1] },
  { id: 14, name: '中凹凸上', path: [0, 0, 1, 0, 0] },
  { id: 15, name: '中凹凸下', path: [2, 2, 1, 2, 2] },
  { id: 16, name: '平顶浅槽', path: [0, 1, 1, 1, 0] },
  { id: 17, name: '平底浅台', path: [2, 1, 1, 1, 2] },
  { id: 18, name: '滑向平底', path: [0, 1, 2, 2, 2] },
  { id: 19, name: '滑向平顶', path: [2, 1, 0, 0, 0] },
  { id: 20, name: '大交错',   path: [0, 2, 0, 2, 0] }
];

const SLOT_PAYTABLE = {
  PARCHMENT: { 3: 5, 4: 15, 5: 50 },
  REVOLVER: { 3: 5, 4: 20, 5: 60 },
  POTION: { 3: 10, 4: 25, 5: 80 },
  ELDER_SIGN: { 3: 10, 4: 30, 5: 100 },
  EYE: { 3: 20, 4: 60, 5: 200 },
  NECRONOMICON: { 3: 30, 4: 100, 5: 400 },
  STATUE: { 3: 50, 4: 200, 5: 1000 }
};

const SLOT_SCATTER_REWARDS = {
  3: { spins: 5, instantMult: 2 },
  4: { spins: 8, instantMult: 5 },
  5: { spins: 12, instantMult: 20 }
};

function testEvaluateGrid(grid, lineBet, isFreeSpin = false) {
  const winLines = [];
  let linePayoutTotal = 0;
  for (let i = 0; i < SLOT_PAYLINES.length; i++) {
    const pl = SLOT_PAYLINES[i];
    let target = null;
    for (let c = 0; c < 5; c++) {
      const sym = grid[pl.path[c]][c];
      if (sym !== 'WILD') {
        target = sym;
        break;
      }
    }
    if (!target) target = 'STATUE';
    if (target === 'SCATTER') continue;

    let matchCount = 0;
    const positions = [];
    for (let c = 0; c < 5; c++) {
      const sym = grid[pl.path[c]][c];
      if (sym === target || sym === 'WILD') {
        matchCount++;
        positions.push([c, pl.path[c]]);
      } else {
        break;
      }
    }

    if (matchCount >= 3 && SLOT_PAYTABLE[target] && SLOT_PAYTABLE[target][matchCount]) {
      let mult = SLOT_PAYTABLE[target][matchCount];
      if (isFreeSpin) mult *= 2;
      const payout = mult * lineBet;
      linePayoutTotal += payout;
      winLines.push({
        lineIndex: pl.id,
        lineName: pl.name,
        symbol: target,
        count: matchCount,
        multiplier: mult,
        payout: payout,
        positions: positions
      });
    }
  }

  const scatters = [];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 5; c++) {
      if (grid[r][c] === 'SCATTER') {
        scatters.push([c, r]);
      }
    }
  }
  return { winLines, linePayoutTotal, scatters };
}

test('老虎机算法: 单线普通命中判定 (3连/4连/5连)', () => {
  // 中间横线 (row 1) 为 3 连羊皮纸
  const grid = [
    ['REVOLVER', 'POTION', 'ELDER_SIGN', 'EYE', 'NECRONOMICON'],
    ['PARCHMENT', 'PARCHMENT', 'PARCHMENT', 'REVOLVER', 'POTION'],
    ['STATUE', 'EYE', 'ELDER_SIGN', 'POTION', 'REVOLVER']
  ];
  const res = testEvaluateGrid(grid, 5, false);
  const midLine = res.winLines.find(l => l.lineIndex === 1);
  assert.ok(midLine, '中间横线应命中');
  assert.strictEqual(midLine.symbol, 'PARCHMENT');
  assert.strictEqual(midLine.count, 3);
  assert.strictEqual(midLine.multiplier, 5);
  assert.strictEqual(midLine.payout, 25); // 5x * 5 = 25
});

test('老虎机算法: WILD替牌机制与全WILD满线判定', () => {
  // Line 2 (row 0): WILD + STATUE + WILD + STATUE + WILD -> 5连 STATUE!
  const grid = [
    ['WILD', 'STATUE', 'WILD', 'STATUE', 'WILD'],
    ['PARCHMENT', 'REVOLVER', 'POTION', 'EYE', 'NECRONOMICON'],
    ['ELDER_SIGN', 'POTION', 'REVOLVER', 'PARCHMENT', 'EYE']
  ];
  const res = testEvaluateGrid(grid, 10, false);
  const topLine = res.winLines.find(l => l.lineIndex === 2);
  assert.ok(topLine, '顶部横线应命中');
  assert.strictEqual(topLine.symbol, 'STATUE');
  assert.strictEqual(topLine.count, 5);
  assert.strictEqual(topLine.multiplier, 1000);
  assert.strictEqual(topLine.payout, 10000); // 1000x * 10 = 10000

  // 全 WILD 线判定为 STATUE
  const allWildGrid = [
    ['WILD', 'WILD', 'WILD', 'WILD', 'WILD'],
    ['PARCHMENT', 'REVOLVER', 'POTION', 'EYE', 'NECRONOMICON'],
    ['ELDER_SIGN', 'POTION', 'REVOLVER', 'PARCHMENT', 'EYE']
  ];
  const resWild = testEvaluateGrid(allWildGrid, 2, false);
  const wildTop = resWild.winLines.find(l => l.lineIndex === 2);
  assert.strictEqual(wildTop.symbol, 'STATUE');
  assert.strictEqual(wildTop.count, 5);
  assert.strictEqual(wildTop.payout, 2000);
});

test('老虎机算法: Scatter 全盘分散统计与免费旋转 2倍翻倍', () => {
  const grid = [
    ['SCATTER', 'STATUE', 'STATUE', 'STATUE', 'PARCHMENT'],
    ['POTION', 'SCATTER', 'REVOLVER', 'EYE', 'NECRONOMICON'],
    ['PARCHMENT', 'POTION', 'SCATTER', 'ELDER_SIGN', 'REVOLVER']
  ];
  const res = testEvaluateGrid(grid, 5, true); // isFreeSpin = true
  assert.strictEqual(res.scatters.length, 3, '应检测到3个Scatter');
  // Line 2: STATUE 不连线因为 col 0 是 SCATTER 不是 STATUE
  // 检查免费旋转倍率翻倍：如果命中药剂3连，原倍率 10x 变为 20x
  const fsGrid = [
    ['POTION', 'POTION', 'POTION', 'REVOLVER', 'STATUE'],
    ['PARCHMENT', 'PARCHMENT', 'EYE', 'NECRONOMICON', 'ELDER_SIGN'],
    ['STATUE', 'STATUE', 'REVOLVER', 'ELDER_SIGN', 'POTION']
  ];
  const fsRes = testEvaluateGrid(fsGrid, 5, true);
  const line2 = fsRes.winLines.find(l => l.lineIndex === 2);
  assert.strictEqual(line2.multiplier, 20, '免费旋转期间倍率应翻倍为20x');
  assert.strictEqual(line2.payout, 100);
});

// 2. 插件整体环境与真实指令交互测试
function createTestHarness() {
  const pluginPath = path.join(__dirname, '..', '骰娘好感度小游戏合集2.js');
  const code = fs.readFileSync(pluginPath, 'utf8');
  const extensions = new Map();
  const storage = new Map();
  const replies = [];
  let keyboardData = null;
  const configs = new Map([
    ['启用官方Bot按钮', true],
    ['启用图片输出', false] // 回退为文本，便于断言
  ]);
  const registeredConfigs = new Map();

  const seal = {
    ext: {
      find: (n) => extensions.get(n) || null,
      new: (name, author, version) => {
        const ext = {
          name, author, version, cmdMap: {},
          storageGet: (k) => storage.get(k) || '',
          storageSet: (k, v) => storage.set(k, String(v))
        };
        extensions.set(name, ext);
        return ext;
      },
      register: (ext) => { extensions.set(ext.name, ext); },
      newCmdItemInfo: () => ({}),
      newCmdExecuteResult: (s) => ({ solved: s }),
      registerIntConfig: (e, k, v) => registeredConfigs.set(k, v),
      registerStringConfig: (e, k, v) => registeredConfigs.set(k, v),
      registerBoolConfig: (e, k, v) => registeredConfigs.set(k, v),
      registerOptionConfig: (e, k, v) => registeredConfigs.set(k, v),
      registerTemplateConfig: (e, k, v) => registeredConfigs.set(k, v),
      registerTask: () => {},
      getIntConfig: (e, k) => configs.has(k) ? configs.get(k) : registeredConfigs.has(k) ? registeredConfigs.get(k) : 100,
      getStringConfig: (e, k) => configs.has(k) ? configs.get(k) : registeredConfigs.has(k) ? registeredConfigs.get(k) : '',
      getBoolConfig: (e, k) => configs.has(k) ? configs.get(k) : registeredConfigs.has(k) ? registeredConfigs.get(k) : true,
      getOptionConfig: (e, k) => configs.has(k) ? configs.get(k) : registeredConfigs.has(k) ? registeredConfigs.get(k) : '',
      getTemplateConfig: (e, k) => configs.has(k) ? configs.get(k) : registeredConfigs.has(k) ? registeredConfigs.get(k) : ''
    },
    replyToSender: (ctx, msg, text) => replies.push({ mode: 'sender', text }),
    replyPerson: (ctx, msg, text) => replies.push({ mode: 'private', text }),
    replyToSenderWithKeyboard: (ctx, msg, text, kb) => { replies.push({ mode: 'sender', text }); keyboardData = kb; },
    replyPersonWithKeyboard: (ctx, msg, text, kb) => { replies.push({ mode: 'private', text }); keyboardData = kb; },
    base64ToImage: () => '[image]',
    format: (ctx, text) => text
  };

  const ctx = { seal, console, setTimeout, clearTimeout, Math, Date, fetch: async () => { throw new Error('no fetch'); } };
  vm.runInNewContext(code, ctx);
  const ext = extensions.get('骰娘好感度（小游戏合集）');

  async function run(cmd, args = []) {
    const mCtx = { player: { userId: 'QQ:1001', name: '调查员' }, group: { groupId: 'QQ-Group:2001' }, isPrivate: false };
    const msg = { sender: { userId: 'QQ:1001', nickname: '调查员' }, messageType: 'group', groupId: 'QQ-Group:2001' };
    const cmdArgs = { command: cmd, args, at: [], getArgN: (n) => args[n - 1] || '' };
    await ext.cmdMap[cmd].solve(mCtx, msg, cmdArgs);
  }

  return {
    run,
    storage,
    replies,
    configs,
    registeredConfigs,
    getKeyboard: () => keyboardData,
    ext
  };
}

test('老虎机插件: 指令注册与帮助/规则视图', async () => {
  const harness = createTestHarness();
  await harness.run('yan', ['注册', '调查员']);

  // 测试 .老虎机 规则 (默认第1页)
  await harness.run('老虎机', ['规则']);
  let lastReply = harness.replies[harness.replies.length - 1];
  assert.ok(lastReply.text.includes('拉莱耶之轮') && lastReply.text.includes('玩法与机制教程'), '第1页应包含玩法机制标题');
  assert.ok(lastReply.text.includes('古旧羊皮纸') && lastReply.text.includes('拉莱耶金雕像'), '应包含符号赔率');
  assert.ok(lastReply.text.includes('95.0%') || lastReply.text.includes('95%'), '应包含95%理论返奖率说明');

  // 测试官方Bot按钮 (第1页应包含去第2页赔率表的按钮)
  let kb = harness.getKeyboard();
  assert.ok(kb && kb.content && kb.content.rows, '应生成官方Bot按钮');
  let labels = kb.content.rows.flatMap(r => r.buttons.map(b => b.render_data.label));
  assert.ok(labels.includes('📜 赔率表'), '第1页应包含赔率表翻页按钮');
  assert.ok(labels.includes('🎰 旋转20') && labels.includes('🎰 旋转100') && labels.includes('🎰 旋转500'), '应包含快捷旋转按钮');

  // 测试 .老虎机 规则 2 / .老虎机 赔率
  await harness.run('老虎机', ['赔率']);
  lastReply = harness.replies[harness.replies.length - 1];
  assert.ok(lastReply.text.includes('完整赔率表'), '第2页应包含完整赔率表标题');
  kb = harness.getKeyboard();
  labels = kb.content.rows.flatMap(r => r.buttons.map(b => b.render_data.label));
  assert.ok(labels.includes('📖 玩法规则'), '第2页应包含返回玩法规则翻页按钮');
});

test('老虎机插件: 余额不足拦截与押注范围限制', async () => {
  const harness = createTestHarness();
  await harness.run('yan', ['注册', '贫穷调查员']);
  let prof = JSON.parse(harness.storage.get('aff.profile.v1:QQ%3A1001'));
  prof.coins = 10; // 余额不足 20
  harness.storage.set('aff.profile.v1:QQ%3A1001', JSON.stringify(prof));

  await harness.run('老虎机', ['20']);
  let lastReply = harness.replies[harness.replies.length - 1];
  assert.ok(lastReply.text.includes('余额不足') || lastReply.text.includes('需要 20 游戏币'), '余额不足应拦截');

  // 充值游戏币
  prof.coins = 5000;
  harness.storage.set('aff.profile.v1:QQ%3A1001', JSON.stringify(prof));

  // 测试超出上限 2000 会自动 clamp 至 1000
  await harness.run('老虎机', ['2000']);
  prof = JSON.parse(harness.storage.get('aff.profile.v1:QQ%3A1001'));
  const s = prof.stats.scratch;
  assert.strictEqual(s.slotBet, 1000, '超过1000的押注应限制为1000');
});

test('老虎机插件: 真实扣币、结算文案提示获胜获得游戏币与好感度增减', async () => {
  const harness = createTestHarness();
  await harness.run('yan', ['注册', '幸运调查员']);
  let prof = JSON.parse(harness.storage.get('aff.profile.v1:QQ%3A1001'));
  prof.coins = 2000;
  prof.affection = 100;
  harness.storage.set('aff.profile.v1:QQ%3A1001', JSON.stringify(prof));

  await harness.run('老虎机', ['100']);
  const lastReply = harness.replies[harness.replies.length - 1];
  assert.ok(lastReply.text.includes('【结算】'), '结算文案应包含结算标志');
  assert.ok(lastReply.text.includes('游戏币') && (lastReply.text.includes('好感度提升') || lastReply.text.includes('好感度下降') || lastReply.text.includes('好感度无变化')), '文案应明确提示玩家获得了多少游戏币以及增加或减少了多少好感度');

  // 验证档案统计数据更新
  prof = JSON.parse(harness.storage.get('aff.profile.v1:QQ%3A1001'));
  const s = prof.stats.scratch;
  assert.strictEqual(s.slotPlays, 1, '应记录1局老虎机');
  assert.strictEqual(s.slotBet, 100, '总押注应记录100');
  assert.ok(s.slotPrize >= 0, '总收益非负');
});

test('老虎机插件: .刮刮 老虎机 子命令入口支持', async () => {
  const harness = createTestHarness();
  await harness.run('yan', ['注册', '综合调查员']);
  let prof = JSON.parse(harness.storage.get('aff.profile.v1:QQ%3A1001'));
  prof.coins = 1000;
  harness.storage.set('aff.profile.v1:QQ%3A1001', JSON.stringify(prof));

  await harness.run('刮刮', ['老虎机', '50']);
  const lastReply = harness.replies[harness.replies.length - 1];
  assert.ok(lastReply.text.includes('拉莱耶之轮') || lastReply.text.includes('【结算】'), '.刮刮 老虎机 应正常触发旋转');
});

test('老虎机插件: 老虎机跳过免费轮转盘 配置项与自主摇奖模式', async () => {
  const harness = createTestHarness();
  await harness.run('yan', ['注册', '自由调查员']);

  // 1. 验证默认配置项开启
  const defaultConfig = harness.registeredConfigs.get('老虎机跳过免费轮转盘');
  assert.strictEqual(defaultConfig, true, '老虎机跳过免费轮转盘 应默认开启 (true)');

  // 2. 关闭跳过配置，测试玩家自主摇奖模式
  harness.configs.set('老虎机跳过免费轮转盘', false);

  let prof = JSON.parse(harness.storage.get('aff.profile.v1:QQ%3A1001'));
  prof.coins = 500;
  // 模拟刚刚触发了免费旋转狂欢，锁定注额100币，剩余2次
  prof.slotFreeSpin = {
    remaining: 2,
    totalSpins: 2,
    currentSpin: 0,
    lockedBet: 100,
    lineBet: 5,
    totalWon: 0
  };
  harness.storage.set('aff.profile.v1:QQ%3A1001', JSON.stringify(prof));

  // 玩家自主发送摇奖指令（即使传入 500，也应被强制锁定在 100 且不扣币）
  await harness.run('老虎机', ['500']);
  let reply = harness.replies[harness.replies.length - 1];
  assert.ok(reply.text.includes('免费旋转'), '应提示免费旋转进行中');
  assert.ok(reply.text.includes('100 币') || reply.text.includes('锁定注额 100'), '注额应被锁定在触发时的100币');

  prof = JSON.parse(harness.storage.get('aff.profile.v1:QQ%3A1001'));
  assert.ok(prof.coins >= 500, '免费旋转不应扣除玩家本金');
  assert.strictEqual(prof.slotFreeSpin.remaining, 1, '剩余免费次数应递减为1');

  // 验证官方Bot键盘显示剩余1次免费旋转
  let kb = harness.getKeyboard();
  let labels = kb.content.rows.flatMap(r => r.buttons.map(b => b.render_data.label));
  assert.ok(labels.includes('🎰 免费旋转 (剩1次)'), '按钮应变为免费旋转(剩1次)');

  // 执行最后一轮免费旋转
  await harness.run('老虎机', []);
  reply = harness.replies[harness.replies.length - 1];
  assert.ok(reply.text.includes('免费旋转'), '最后一轮应正常结算');

  prof = JSON.parse(harness.storage.get('aff.profile.v1:QQ%3A1001'));
  assert.strictEqual(prof.slotFreeSpin, undefined, '免费轮全部完成后会话应自动销毁清理');

  // 验证官方Bot键盘恢复为常规旋转按钮
  kb = harness.getKeyboard();
  labels = kb.content.rows.flatMap(r => r.buttons.map(b => b.render_data.label));
  assert.ok(labels.includes('🎰 旋转20') && labels.includes('🎰 旋转100'), '按钮应恢复为普通旋转');
});
