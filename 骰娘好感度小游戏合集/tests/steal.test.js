'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function createStealHarness(options = {}) {
  const extensions = new Map();
  const replies = [];
  const keyboardReplies = [];
  const configs = new Map();
  const templates = new Map();
  const configRegistrations = [];
  const registeredConfigKeys = new Set();
  const tasks = [];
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

  // Strict config getter simulating SealDice Go core
  function strictGetConfig(ext, key, expectedType) {
    if (!registeredConfigKeys.has(key)) {
      // Simulate Go runtime nil pointer panic when accessing nil.Type on missing config
      throw new Error(`panic: runtime error: invalid memory address or nil pointer dereference (accessing unregistered config "${key}")`);
    }
    return configs.get(key);
  }

  const seal = {
    ext: {
      find: (name) => extensions.get(name) || null,
      new: makeExt,
      register(ext) { extensions.set(ext.name, ext); },
      newCmdItemInfo: () => ({}),
      newCmdExecuteResult: (solved) => ({ solved, showHelp: false }),
      registerIntConfig(ext, key, value, description, group) {
        registeredConfigKeys.add(key);
        configRegistrations.push({ type: 'int', key, description, group });
        if (!configs.has(key)) configs.set(key, value);
      },
      registerStringConfig(ext, key, value, description, group) {
        registeredConfigKeys.add(key);
        configRegistrations.push({ type: 'string', key, description, group });
        if (!configs.has(key)) configs.set(key, value);
      },
      registerBoolConfig(ext, key, value, description, group) {
        registeredConfigKeys.add(key);
        configRegistrations.push({ type: 'bool', key, description, group });
        if (!configs.has(key)) configs.set(key, value);
      },
      registerOptionConfig(ext, key, value, opts, description, group) {
        registeredConfigKeys.add(key);
        configRegistrations.push({ type: 'option', key, description, group });
        if (!configs.has(key)) configs.set(key, value);
      },
      registerTemplateConfig(ext, key, value, description, group) {
        registeredConfigKeys.add(key);
        configRegistrations.push({ type: 'template', key, description, group });
        if (!templates.has(key)) templates.set(key, value);
      },
      registerTask(ext, type, schedule, callback, key, description) {
        tasks.push({ ext, type, schedule, callback, key, description });
      },
      getConfig(ext, key) {
        if (!registeredConfigKeys.has(key)) return null;
        return { type: 'string', value: configs.get(key) };
      },
      getIntConfig: (ext, key) => strictGetConfig(ext, key, 'int'),
      getStringConfig: (ext, key) => strictGetConfig(ext, key, 'string'),
      getBoolConfig: (ext, key) => strictGetConfig(ext, key, 'bool'),
      getOptionConfig: (ext, key) => strictGetConfig(ext, key, 'option'),
      getTemplateConfig: (ext, key) => {
        if (!registeredConfigKeys.has(key)) {
          throw new Error(`panic: runtime error: invalid memory address or nil pointer dereference (accessing unregistered template "${key}")`);
        }
        return templates.get(key);
      }
    },
    getEndPoints() {
      return [{ userId: 'QQ:2000', nickname: '骰娘' }];
    },
    replyToSender(ctx, msg, text) { replies.push({ mode: 'sender', text }); },
    replyPerson(ctx, msg, text) { replies.push({ mode: 'private', text }); },
    base64ToImage() { return '[native-image-placeholder]'; },
    format(ctx, text) {
      if (!ctx) throw new Error('seal.format requires a non-null ctx');
      return text;
    }
  };

  if (options.keyboard) {
    seal.replyToSenderWithKeyboard = (ctx, msg, text, keyboard) => keyboardReplies.push({ mode: 'sender', text, keyboard });
    seal.replyGroupWithKeyboard = seal.replyToSenderWithKeyboard;
    seal.replyPersonWithKeyboard = (ctx, msg, text, keyboard) => keyboardReplies.push({ mode: 'private', text, keyboard });
  }

  const pluginPath = path.join(__dirname, '..', '骰娘好感度小游戏合集2.js');
  const code = fs.readFileSync(pluginPath, 'utf8');
  const fetchImpl = options.fetch || (async () => { throw new Error('fetch should be disabled in tests'); });
  const math = Object.create(Math);
  if (typeof options.random === 'function') math.random = options.random;

  const globals = { seal, console, setTimeout, clearTimeout, fetch: fetchImpl, Math: math, Date: HarnessDate };
  vm.runInNewContext(code, globals, { filename: pluginPath });
  configs.set('启用图片输出', false);
  const ext = extensions.get('骰娘好感度（小游戏合集）');

  async function dispatch(command, args = [], user = { id: 'QQ:1001', name: '玩家A' }, group = 'QQ-Group:2001', atList = []) {
    const ctx = {
      player: { userId: user.id, name: user.name },
      group: { groupId: group },
      endPoint: { userId: 'QQ:2000', nickname: '骰娘' },
      isPrivate: false,
      privilegeLevel: user.privilegeLevel || 0
    };
    const msg = {
      sender: { userId: user.id, nickname: user.name },
      messageType: 'group',
      groupId: group,
      message: `.yan ${args.join(' ')}`
    };
    const cmdArgs = {
      command,
      args,
      at: atList,
      amIBeMentioned: options.amIBeMentioned === true,
      amIBeMentionedFirst: options.amIBeMentionedFirst === true,
      getArgN(n) { return args[n - 1] || ''; }
    };
    const beforeReplies = replies.length;
    const beforeKeyboard = keyboardReplies.length;
    await ext.cmdMap[command].solve(ctx, msg, cmdArgs);
    return {
      replies: replies.slice(beforeReplies),
      keyboardReplies: keyboardReplies.slice(beforeKeyboard)
    };
  }

  return { ext, seal, configs, clock, dispatch };
}

test('呼叫骰子的提及标记及残留CQ文本不会成为偷菜目标', async () => {
  for (const options of [{ amIBeMentionedFirst: true }, { amIBeMentioned: true }, {}]) {
    const h = createStealHarness(options);
    await h.dispatch('yan', ['注册', '测试员']);
    const at = [{ userId: 'QQ:9999', isRobot: !options.amIBeMentioned && !options.amIBeMentionedFirst }];
    const result = await h.dispatch('yan', ['偷菜', '[CQ:at,qq=9999]'], undefined, undefined, at);
    assert.match(result.replies[0].text, /庄园踩点雷达|全服庄园情报雷达/);
    await h.dispatch('yan', ['注册', '真实目标'], { id: 'QQ:1002', name: '真实目标' });
    const locked = await h.dispatch('yan', ['偷菜', '锁定', '真实目标', '[CQ:at,qq=9999]'], undefined, undefined, at);
    assert.match(locked.replies[0].text, /目标锁定成功.*真实目标/s);
  }
});

test('楼市实际函数使用1.5倍投入上限并略微提高上涨概率', () => {
  const code = fs.readFileSync(path.join(__dirname, '..', '骰娘好感度小游戏合集2.js'), 'utf8');
  const step = code.slice(code.indexOf('  function simulateEstateStep('), code.indexOf('  const MARKET_STATE_KEY'));
  const calcStart = code.indexOf('  function calcDemolitionCompensation(');
  const calcEnd = code.indexOf('\n  function ', calcStart + 10);
  const context = { clamp: (n, a, b) => Math.max(a, Math.min(b, n)), int: (n, fallback) => Number.isFinite(Number(n)) ? Math.trunc(Number(n)) : fallback };
  vm.runInNewContext(step + code.slice(calcStart, calcEnd), context);
  const result = context.calcDemolitionCompensation({ basePrice: 100, upgradeCost: 50 }, { stars: 0, buildCost: 100 }, 10);
  assert.equal(result.maxComp, 150);
  let rises = 0;
  for (let i = 0; i < 10000; i++) if (context.simulateEstateStep(1, () => (i + 0.5) / 10000) > 1) rises++;
  assert.ok(rises > 5300 && rises < 5500, '舍入后上涨比例应略低于55%');
});

test('庄园偷菜：在点击官方Bot按钮带有@骰娘与严格配置校验下，不报 nil pointer 异常并正确显示踩点雷达', async () => {
  const harness = createStealHarness({ keyboard: true });

  // 1. 注册玩家A
  const regRes = await harness.dispatch('yan', ['注册', '神偷小明'], { id: 'QQ:1001', name: '神偷小明' });
  assert.ok(regRes.replies.length > 0 || regRes.keyboardReplies.length > 0);

  // 2. 模拟点击按钮或在群聊中 @骰娘 .yan 偷菜
  // cmdArgs.at 带有骰娘自身账号，模拟海豹 @ 解析
  const atBot = [{ userId: 'QQ:2000', isRobot: true, name: '骰娘' }];
  const stealRes = await harness.dispatch('yan', ['偷菜'], { id: 'QQ:1001', name: '神偷小明' }, 'QQ-Group:2001', atBot);

  // 验证结果：必须成功回复（文字或带按钮键盘），不得崩溃或抛出 panic
  const allReplies = [...stealRes.replies, ...stealRes.keyboardReplies];
  assert.ok(allReplies.length > 0, '应该收到偷菜雷达的回复');

  const text = allReplies[0].text;
  assert.ok(text.includes('庄园踩点雷达') || text.includes('全服庄园情报雷达'), '回复内容应为踩点雷达');
  assert.ok(!text.includes('JS执行异常'), '绝对不能出现JS执行异常');
  assert.ok(!text.includes('runtime error'), '绝对不能出现runtime error');
  assert.ok(!text.includes('nil pointer dereference'), '绝对不能出现nil pointer dereference');

  // 验证官方Bot按钮数据结构
  if (stealRes.keyboardReplies.length > 0) {
    const kb = stealRes.keyboardReplies[0].keyboard;
    assert.ok(kb && kb.content && Array.isArray(kb.content.rows), '官方Bot键盘应该生成合法的 rows');
    const firstRowButtons = kb.content.rows[0].buttons;
    assert.ok(firstRowButtons.some(b => b.render_data.label.includes('刷新雷达')), '应包含刷新雷达按钮');
    assert.ok(firstRowButtons.some(b => b.render_data.label.includes('偷取目标')), '应包含偷取目标按钮');
  }
});

test('庄园偷菜：多玩家存在时雷达正常列出活跃庄园且可通过序号偷菜或锁定', async () => {
  const harness = createStealHarness({ keyboard: true });

  // 注册两名玩家并开启农场
  await harness.dispatch('yan', ['注册', '农场主老李'], { id: 'QQ:1002', name: '农场主老李' });
  await harness.dispatch('yan', ['注册', '摸金校尉小张'], { id: 'QQ:1003', name: '摸金校尉小张' });

  // 老李种植小麦（第1块地，小麦）
  await harness.dispatch('yan', ['农场', '播种', '1', '小麦'], { id: 'QQ:1002', name: '农场主老李' });

  // 时间快进 2 小时让小麦成熟
  harness.clock.now += 2 * 3600 * 1000;

  // 小张呼出踩点雷达
  const atBot = [{ userId: 'QQ:2000', isRobot: true, name: '骰娘' }];
  const radarRes = await harness.dispatch('yan', ['偷菜'], { id: 'QQ:1003', name: '摸金校尉小张' }, 'QQ-Group:2001', atBot);
  const radarText = (radarRes.replies[0] || radarRes.keyboardReplies[0]).text;
  assert.ok(radarText.includes('农场主老李'), '雷达应侦查到成熟的农场主老李庄园');

  // 小张锁定老李
  const lockRes = await harness.dispatch('yan', ['偷菜', '锁定', '农场主老李'], { id: 'QQ:1003', name: '摸金校尉小张' });
  const lockText = (lockRes.replies[0] || lockRes.keyboardReplies[0]).text;
  assert.ok(lockText.includes('目标锁定成功') && lockText.includes('农场主老李'), '应成功锁定老李');

  // 小张执行偷菜
  const doStealRes = await harness.dispatch('yan', ['偷菜', '目标'], { id: 'QQ:1003', name: '摸金校尉小张' });
  const doStealText = (doStealRes.replies[0] || doStealRes.keyboardReplies[0]).text;
  assert.ok(doStealText.includes('偷菜大获全胜') || doStealText.includes('偷得'), '应成功偷得作物');
});

test('庄园偷菜：自身与骰娘拦截保护', async () => {
  const harness = createStealHarness();
  await harness.dispatch('yan', ['注册', '测试玩家'], { id: 'QQ:1004', name: '测试玩家' });

  // 偷自己
  const selfRes = await harness.dispatch('yan', ['偷菜', '锁定', '测试玩家'], { id: 'QQ:1004', name: '测试玩家' });
  const selfText = (selfRes.replies[0] || selfRes.keyboardReplies[0]).text;
  assert.ok(selfText.includes('不能将自己设为偷窃目标'), '应提示不能将自己设为目标');

  // 偷骰娘
  const botRes = await harness.dispatch('yan', ['偷菜', '锁定', '骰娘'], { id: 'QQ:1004', name: '测试玩家' });
  const botText = (botRes.replies[0] || botRes.keyboardReplies[0]).text;
  assert.ok(botText.includes('不能将骰娘设为偷窃目标'), '应提示不能将骰娘设为目标');
});

test('庄园偷菜：安保防御抓获小偷并收取罚款', async () => {
  const harness = createStealHarness({ random: () => 0.1 });
  await harness.dispatch('yan', ['注册', '防盗大亨'], { id: 'QQ:1005', name: '防盗大亨' });
  await harness.dispatch('yan', ['注册', '毛贼甲'], { id: 'QQ:1006', name: '毛贼甲' });

  // 大亨播种并雇佣 Lv5 战术机甲（100% 抓捕率）
  await harness.dispatch('yan', ['农场', '播种', '1', '小麦'], { id: 'QQ:1005', name: '防盗大亨' });
  // 确保大亨有足够资金雇佣安保
  const profBig = JSON.parse(harness.ext.storageGet('aff.profile.v1:' + encodeURIComponent('QQ:1005')));
  profBig.coins = 50000;
  harness.ext.storageSet('aff.profile.v1:' + encodeURIComponent('QQ:1005'), JSON.stringify(profBig));
  await harness.dispatch('yan', ['安保', '雇佣', '5'], { id: 'QQ:1005', name: '防盗大亨' });

  // 时间快进 2 小时让小麦成熟
  harness.clock.now += 2 * 3600 * 1000;

  // 毛贼甲前往偷菜
  const stealRes = await harness.dispatch('yan', ['偷菜', '防盗大亨'], { id: 'QQ:1006', name: '毛贼甲' });
  const stealText = (stealRes.replies[0] || stealRes.keyboardReplies[0]).text;
  assert.ok(stealText.includes('警报拉响') || stealText.includes('被抓') || stealText.includes('生擒'), 'Lv5安保应生擒小偷');
});

test('庄园偷菜：直接使用DIRECT_SECTIONS别名触发', async () => {
  const harness = createStealHarness({ keyboard: true });
  await harness.dispatch('yan', ['注册', '直接指令玩家'], { id: 'QQ:1007', name: '直接指令玩家' });

  // 触发 .偷菜
  const directRes = await harness.dispatch('偷菜', [], { id: 'QQ:1007', name: '直接指令玩家' });
  const allReplies = [...directRes.replies, ...directRes.keyboardReplies];
  assert.ok(allReplies.length > 0);
  assert.ok(allReplies[0].text.includes('雷达') || allReplies[0].text.includes('情报'));
});
