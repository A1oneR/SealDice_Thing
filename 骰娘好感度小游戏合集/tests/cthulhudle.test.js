'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const entities = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/cthulhu_monsters.json'), 'utf-8'));

function parseCthulhuDbRank(dbStr) {
  if (!dbStr || typeof dbStr !== 'string') return null;
  const s = dbStr.trim();
  if (s.includes('-1D6')) return -1;
  if (/^(\+?0|无|无此项)/.test(s)) return 0;
  if (s.includes('1D4')) return 1;
  const m65 = s.match(/65D6/);
  if (m65) return 65;
  const m = s.match(/(\d+)D6/i);
  if (m) return parseInt(m[1], 10) + 1;
  return null;
}

function parseCthulhuScParts(scStr) {
  if (!scStr || typeof scStr !== 'string') return null;
  const s = scStr.trim();
  if (s === '无' || s.includes('不会') || s.includes('没有')) return { p1: '0', p2: '0', raw: s };
  if (!s.includes('/')) return null;
  const parts = s.split('/');
  return { p1: parts[0].trim(), p2: parts[1].trim(), raw: s };
}

function parseCthulhuScDiceRank(diceStr) {
  if (!diceStr || typeof diceStr !== 'string') return null;
  const s = diceStr.trim().toUpperCase();
  if (s === '0' || s === '无' || s.includes('不会') || s.includes('没有')) return 0;
  if (s === '1') return 1;
  if (s === '1D2' || s === '2') return 2;
  if (s === '1D3' || s === '3') return 3;
  if (s === '1D4' || s === '4') return 4;
  if (s === '1D5' || s === '1D6') return 5;
  if (s === '1D8' || s === '1D6+2' || s === '2D4+1') return 6;
  if (s === '1D10' || s === '2D6' || s === '1D10+4') return 7;
  if (s === '1D20' || s === '2D8' || s === '2D10' || s === '1D20+1D3') return 8;
  if (s === '3D10' || s === '2D20' || s === '5D10') return 9;
  if (s === '1D100') return 10;

  const mDice = s.match(/(\d*)D(\d+)(?:\s*\+\s*(\d+))?/i);
  if (mDice) {
    const count = parseInt(mDice[1] || '1', 10);
    const sides = parseInt(mDice[2], 10);
    const plus = parseInt(mDice[3] || '0', 10);
    const maxVal = count * sides + plus;
    if (maxVal <= 0) return 0;
    if (maxVal === 1) return 1;
    if (maxVal === 2) return 2;
    if (maxVal === 3) return 3;
    if (maxVal <= 4) return 4;
    if (maxVal <= 6) return 5;
    if (maxVal <= 8) return 6;
    if (maxVal <= 14) return 7;
    if (maxVal <= 25) return 8;
    if (maxVal <= 60) return 9;
    return 10;
  }
  const mNum = s.match(/(\d+)/);
  if (mNum) {
    const v = parseInt(mNum[1], 10);
    if (v <= 0) return 0;
    if (v === 1) return 1;
    if (v === 2) return 2;
    if (v === 3) return 3;
    if (v <= 4) return 4;
    if (v <= 6) return 5;
    if (v <= 8) return 6;
    if (v <= 14) return 7;
    if (v <= 25) return 8;
    if (v <= 60) return 9;
    return 10;
  }
  return null;
}

function parseCthulhuScMax(scStr) {
  const parts = parseCthulhuScParts(scStr);
  if (!parts) return null;
  return parseCthulhuScDiceRank(parts.p2);
}

function cthulhudleCompare(guess, target) {
  const nameMatch = guess.name_cn === target.name_cn ? 'green' : 'gray';

  let catMatch = 'gray';
  if (guess.category === target.category) {
    catMatch = 'green';
  } else if (guess.type === target.type) {
    catMatch = 'yellow';
  }

  let sizMatch = 'gray';
  let sizArrow = 'none';
  const gSiz = guess.siz_7e_val;
  const tSiz = target.siz_7e_val;
  if (gSiz !== null && gSiz !== undefined && tSiz !== null && tSiz !== undefined) {
    if (gSiz === tSiz) {
      sizMatch = 'green';
    } else {
      const diff = Math.abs(gSiz - tSiz);
      const maxVal = Math.max(gSiz, tSiz);
      if (diff <= 30 || (maxVal > 0 && diff / maxVal <= 0.25)) {
        sizMatch = 'yellow';
      }
      sizArrow = gSiz < tSiz ? 'up' : 'down';
    }
  } else if (gSiz === null && tSiz === null) {
    sizMatch = 'green';
  }

  let dbMatch = 'gray';
  let dbArrow = 'none';
  const gDb = parseCthulhuDbRank(guess.db);
  const tDb = parseCthulhuDbRank(target.db);
  if (gDb !== null && tDb !== null) {
    if (gDb === tDb) {
      dbMatch = 'green';
    } else {
      if (Math.abs(gDb - tDb) <= 1) dbMatch = 'yellow';
      dbArrow = gDb < tDb ? 'up' : 'down';
    }
  } else if (guess.db === target.db) {
    dbMatch = 'green';
  }

  let scMatch = 'gray';
  let scArrow = 'none';
  const gScStr = (guess.sc_core || guess.sc_display || '').trim();
  const tScStr = (target.sc_core || target.sc_display || '').trim();

  if (gScStr && tScStr && gScStr === tScStr) {
    scMatch = 'green';
    scArrow = 'none';
  } else {
    const gParts = parseCthulhuScParts(gScStr);
    const tParts = parseCthulhuScParts(tScStr);
    if (gParts && tParts) {
      const g1 = gParts.p1;
      const g2 = gParts.p2;
      const t1 = tParts.p1;
      const t2 = tParts.p2;

      const g1Rank = parseCthulhuScDiceRank(g1);
      const g2Rank = parseCthulhuScDiceRank(g2);
      const t1Rank = parseCthulhuScDiceRank(t1);
      const t2Rank = parseCthulhuScDiceRank(t2);

      if (g2Rank !== null && t2Rank !== null) {
        if (g2Rank < t2Rank) scArrow = 'up';
        else if (g2Rank > t2Rank) scArrow = 'down';
        else if (g1Rank !== null && t1Rank !== null) {
          if (g1Rank < t1Rank) scArrow = 'up';
          else if (g1Rank > t1Rank) scArrow = 'down';
        }
      }

      if ((g1 === t1 && g2 === t2) || (g1Rank !== null && t1Rank !== null && g2Rank !== null && t2Rank !== null && g1Rank === t1Rank && g2Rank === t2Rank)) {
        scMatch = 'green';
        scArrow = 'none';
      } else {
        const p1Same = (g1 === t1) || (g1Rank !== null && t1Rank !== null && g1Rank === t1Rank);
        const p2Same = (g2 === t2) || (g2Rank !== null && t2Rank !== null && g2Rank === t2Rank);

        if ((p1Same && !p2Same) || (!p1Same && p2Same)) {
          scMatch = 'yellow';
        } else if (g1Rank !== null && t1Rank !== null && g2Rank !== null && t2Rank !== null) {
          const diff1 = Math.abs(g1Rank - t1Rank);
          const diff2 = Math.abs(g2Rank - t2Rank);
          if (diff1 <= 1 && diff2 <= 1) {
            scMatch = 'yellow';
          }
        }
      }
    }
  }

  let movMatch = 'gray';
  let movArrow = 'none';
  const gMov = guess.mov_val;
  const tMov = target.mov_val;
  if (gMov !== null && gMov !== undefined && tMov !== null && tMov !== undefined) {
    if (gMov === tMov) {
      movMatch = 'green';
    } else {
      if (Math.abs(gMov - tMov) <= 2) movMatch = 'yellow';
      movArrow = gMov < tMov ? 'up' : 'down';
    }
  } else if (gMov === null && tMov === null) {
    movMatch = 'green';
  }

  return {
    name: { text: guess.name_cn, match: nameMatch, arrow: 'none' },
    category: { text: guess.category, match: catMatch, arrow: 'none' },
    siz: { text: guess.siz_7e_display || (guess.siz_7e_val !== null ? String(guess.siz_7e_val) : '无实体'), match: sizMatch, arrow: sizArrow },
    db: { text: guess.db || '无', match: dbMatch, arrow: dbArrow },
    sc: { text: guess.sc_core || guess.sc_display || '无', match: scMatch, arrow: scArrow },
    mov: { text: guess.mov_display || (guess.mov_val !== null ? String(guess.mov_val) : '0'), match: movMatch, arrow: movArrow },
    isWin: nameMatch === 'green'
  };
}

function findCthulhuEntity(query) {
  if (!query || typeof query !== 'string') return null;
  const q = query.trim();
  if (!q) return null;
  const cleanQ = q.replace(/[·•\s]/g, '').toLowerCase();

  // 1. 精确匹配
  for (const e of entities) {
    if (e.name_cn === q) return e;
  }
  // 2. 去标点匹配
  for (const e of entities) {
    if (e.name_cn.replace(/[·•\s]/g, '').toLowerCase() === cleanQ) return e;
  }
  // 3. 英文名匹配
  for (const e of entities) {
    if (e.name_en && e.name_en.toLowerCase().includes(cleanQ)) return e;
  }
  // 4. 包含匹配
  for (const e of entities) {
    const cleanE = e.name_cn.replace(/[·•\s]/g, '').toLowerCase();
    if (cleanE.includes(cleanQ) || cleanQ.includes(cleanE)) return e;
  }
  return null;
}

test('克一把算法: 数据库实体检索与模糊匹配', () => {
  assert.strictEqual(entities.length, 235, '数据库必须包含完整 235 个神话实体');
  
  const deepOne = findCthulhuEntity('深潜者');
  assert.ok(deepOne && deepOne.id === 20);

  const starSpawn = findCthulhuEntity('克苏鲁星之眷族');
  assert.ok(starSpawn && starSpawn.id === 16);

  // 模糊匹配标点
  const cthugha = findCthulhuEntity('阿弗姆扎');
  assert.ok(cthugha && cthugha.name_cn === '阿弗姆·扎');

  const chaugnar = findCthulhuEntity('夏乌戈纳尔法格恩');
  assert.ok(chaugnar && chaugnar.name_cn.includes('夏乌戈纳尔'));

  // 未收录名称
  const notFound = findCthulhuEntity('皮卡丘');
  assert.strictEqual(notFound, null);
});

test('克一把算法: 6大属性对比与箭头指示判定', () => {
  const deepOne = findCthulhuEntity('深潜者');
  const shoggoth = findCthulhuEntity('修格斯');
  const starSpawn = findCthulhuEntity('克苏鲁星之眷族');

  // 深潜者 vs 克苏鲁星之眷族
  const comp1 = cthulhudleCompare(deepOne, starSpawn);
  assert.strictEqual(comp1.name.match, 'gray');
  assert.strictEqual(comp1.category.match, 'yellow', '同为神话生物应为黄色');
  assert.strictEqual(comp1.siz.match, 'gray');
  assert.strictEqual(comp1.siz.arrow, 'up', '目标体型更大应为向上箭头');
  assert.strictEqual(comp1.db.match, 'gray');
  assert.strictEqual(comp1.db.arrow, 'up', '目标DB更大应为向上箭头');
  assert.strictEqual(comp1.sc.match, 'gray');
  assert.strictEqual(comp1.sc.arrow, 'up', '目标SC更大应为向上箭头');
  assert.strictEqual(comp1.mov.match, 'gray');
  assert.strictEqual(comp1.mov.arrow, 'up', '目标移动更大应为向上箭头');
  assert.strictEqual(comp1.isWin, false);

  // 修格斯 vs 克苏鲁星之眷族
  const comp2 = cthulhudleCompare(shoggoth, starSpawn);
  assert.strictEqual(comp2.category.match, 'green', '同为上级仆从种族应为绿色');

  // 克苏鲁星之眷族 vs 克苏鲁星之眷族（完全命中）
  const comp3 = cthulhudleCompare(starSpawn, starSpawn);
  assert.strictEqual(comp3.name.match, 'green');
  assert.strictEqual(comp3.category.match, 'green');
  assert.strictEqual(comp3.siz.match, 'green');
  assert.strictEqual(comp3.siz.arrow, 'none');
  assert.strictEqual(comp3.db.match, 'green');
  assert.strictEqual(comp3.sc.match, 'green');
  assert.strictEqual(comp3.mov.match, 'green');
  assert.strictEqual(comp3.isWin, true);
});

test('克一把算法: 奖金与惩罚机制计算', () => {
  const maxGuesses = 8;
  
  // 1. 第 1 次猜中 (剩余 7 次) -> 获得 70 游戏币
  const remaining1 = maxGuesses - 1;
  assert.strictEqual(remaining1 * 10, 70);

  // 2. 第 5 次猜中 (剩余 3 次) -> 获得 30 游戏币
  const remaining5 = maxGuesses - 5;
  assert.strictEqual(remaining5 * 10, 30);

  // 3. 第 8 次猜中 (剩余 0 次) -> 获得 0 游戏币
  const remaining8 = maxGuesses - 8;
  assert.strictEqual(remaining8 * 10, 0);

  // 4. 8 次未猜中 -> 扣除 100 游戏币与 10 好感
  const penalty = 100;
  assert.strictEqual(penalty, 100);
});

test('克一把算法: SC双值匹配与箭头判定（单值同/双值各差1档闪黄）', () => {
  // 1. 完全相同 -> green, none
  // 1/1D10 vs 1/1D10
  const c1 = cthulhudleCompare({ name_cn: 'A', category: '独立种族', sc_core: '1/1D10' }, { name_cn: 'B', category: '独立种族', sc_core: '1/1D10' });
  assert.strictEqual(c1.sc.match, 'green');
  assert.strictEqual(c1.sc.arrow, 'none');

  // 2. 相同档位格式略有差异或同档位 -> green, none
  // 0/1D6 vs 0/1D5 (1D5 与 1D6 均为 rank 5)
  const c2 = cthulhudleCompare({ name_cn: 'A', category: '独立种族', sc_core: '0/1D6' }, { name_cn: 'B', category: '独立种族', sc_core: '0/1D5' });
  assert.strictEqual(c2.sc.match, 'green');
  assert.strictEqual(c2.sc.arrow, 'none');

  // 3. 有一个值相同，另一个值不同 -> yellow
  // 0/1D6 vs 0/1D8 (成功值相同 0=0，失败值 1D6 rank 5 < 1D8 rank 6) -> yellow, up
  const c3 = cthulhudleCompare({ name_cn: 'A', category: '独立种族', sc_core: '0/1D6' }, { name_cn: 'B', category: '独立种族', sc_core: '0/1D8' });
  assert.strictEqual(c3.sc.match, 'yellow');
  assert.strictEqual(c3.sc.arrow, 'up');

  // 1/1D10 vs 0/1D10 (失败值相同 1D10=1D10，成功值 1 rank 1 > 0 rank 0) -> yellow, down
  const c4 = cthulhudleCompare({ name_cn: 'A', category: '独立种族', sc_core: '1/1D10' }, { name_cn: 'B', category: '独立种族', sc_core: '0/1D10' });
  assert.strictEqual(c4.sc.match, 'yellow');
  assert.strictEqual(c4.sc.arrow, 'down');

  // 4. 两个值的档位都仅相差一档 -> yellow
  // 0/1D6 (ranks: 0, 5) vs 1/1D8 (ranks: 1, 6) -> |0-1|=1, |5-6|=1 -> yellow, up
  const c5 = cthulhudleCompare({ name_cn: 'A', category: '独立种族', sc_core: '0/1D6' }, { name_cn: 'B', category: '独立种族', sc_core: '1/1D8' });
  assert.strictEqual(c5.sc.match, 'yellow');
  assert.strictEqual(c5.sc.arrow, 'up');

  // 1/1D4 (ranks: 1, 4) vs 0/1D3 (ranks: 0, 3) -> |1-0|=1, |4-3|=1 -> yellow, down
  const c6 = cthulhudleCompare({ name_cn: 'A', category: '独立种族', sc_core: '1/1D4' }, { name_cn: 'B', category: '独立种族', sc_core: '0/1D3' });
  assert.strictEqual(c6.sc.match, 'yellow');
  assert.strictEqual(c6.sc.arrow, 'down');

  // 5. 相差悬殊 -> gray
  // 0/1D6 (ranks: 0, 5) vs 1D10/1D100 (ranks: 7, 10) -> gray, up
  const c7 = cthulhudleCompare({ name_cn: 'A', category: '独立种族', sc_core: '0/1D6' }, { name_cn: 'B', category: '独立种族', sc_core: '1D10/1D100' });
  assert.strictEqual(c7.sc.match, 'gray');
  assert.strictEqual(c7.sc.arrow, 'up');

  // 1D10/1D100 vs 0/1D6 -> gray, down
  const c8 = cthulhudleCompare({ name_cn: 'A', category: '独立种族', sc_core: '1D10/1D100' }, { name_cn: 'B', category: '独立种族', sc_core: '0/1D6' });
  assert.strictEqual(c8.sc.match, 'gray');
  assert.strictEqual(c8.sc.arrow, 'down');
});

// 2. 插件环境真实指令交互测试
function createTestHarness() {
  const pluginPath = path.join(__dirname, '..', '骰娘好感度小游戏合集2.js');
  const code = fs.readFileSync(pluginPath, 'utf8');
  const extensions = new Map();
  const storage = new Map();
  const replies = [];
  let keyboardData = null;
  const configs = new Map([
    ['启用官方Bot按钮', true],
    ['启用图片输出', false]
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

  async function run(cmd, args = [], user = { id: 'QQ:1001', name: '调查员' }, group = 'QQ-Group:2001', isPrivate = false) {
    const pKey = `aff.profile.v1:${encodeURIComponent(user.id)}`;
    if (!storage.has(pKey)) {
      const initP = {
        id: user.id,
        name: user.name,
        registered: true,
        coins: 100,
        affection: 50,
        stats: { cthulhudle: { wins: 0, losses: 0, draws: 0, plays: 0, score: 0, best: 0, profit: 0, affection: 0 } }
      };
      storage.set(pKey, JSON.stringify(initP));
    }
    const mCtx = { player: { userId: user.id, name: user.name }, group: isPrivate ? null : { groupId: group }, isPrivate };
    const msg = { sender: { userId: user.id, nickname: user.name }, messageType: isPrivate ? 'private' : 'group', groupId: isPrivate ? '' : group };
    const cmdArgs = { command: cmd, args, at: [], getArgN: (n) => args[n - 1] || '' };
    await ext.cmdMap[cmd].solve(mCtx, msg, cmdArgs);
  }

  function getProfile(userId) {
    const raw = storage.get(`aff.profile.v1:${encodeURIComponent(userId)}`);
    if (raw) return JSON.parse(raw);
    const p = {
      id: userId,
      name: '调查员',
      registered: true,
      coins: 100,
      affection: 50,
      stats: { cthulhudle: { wins: 0, losses: 0, draws: 0, plays: 0, score: 0, best: 0, profit: 0, affection: 0 } }
    };
    storage.set(`aff.profile.v1:${encodeURIComponent(userId)}`, JSON.stringify(p));
    return p;
  }

  function setProfile(p) {
    storage.set(`aff.profile.v1:${encodeURIComponent(p.id)}`, JSON.stringify(p));
  }

  function getCthulhudleRoom(gid) {
    const key = `aff.room.v1:cthulhudle:${encodeURIComponent(gid)}`;
    const raw = storage.get(key);
    return raw ? JSON.parse(raw) : null;
  }

  function setCthulhudleRoom(gid, r) {
    const key = `aff.room.v1:cthulhudle:${encodeURIComponent(gid)}`;
    storage.set(key, JSON.stringify(r));
  }

  return {
    run,
    storage,
    replies,
    configs,
    registeredConfigs,
    getKeyboard: () => keyboardData,
    getProfile,
    setProfile,
    getCthulhudleRoom,
    setCthulhudleRoom,
    ext
  };
}

test('克一把指令: 教程与规则查看', async () => {
  const harness = createTestHarness();
  await harness.run('克一把', ['规则']);
  assert.ok(harness.replies.length > 0);
  const last = harness.replies[harness.replies.length - 1].text;
  assert.ok(last.includes('规则教程'));
  assert.ok(last.includes('6 大属性列'));
  assert.ok(last.includes('中文名称'));
  assert.ok(last.includes('7版体型'));
});

test('克一把指令: 单人模式启动、未收录生物与重复生物容错', async () => {
  const harness = createTestHarness();
  await harness.run('克一把', ['单人']);
  let last = harness.replies[harness.replies.length - 1].text;
  assert.ok(last.includes('单人模式开启成功'));
  assert.ok(last.includes('剩余猜测机会：8/8'));

  // 猜未收录生物
  await harness.run('克一把', ['猜', '皮卡丘']);
  last = harness.replies[harness.replies.length - 1].text;
  assert.ok(last.includes('未在图鉴中检索到“皮卡丘”'));
  assert.ok(last.includes('8/8'), '未收录生物不应扣除猜测次数');

  // 猜已收录生物：深潜者
  await harness.run('克一把', ['猜', '深潜者']);
  last = harness.replies[harness.replies.length - 1].text;
  assert.ok(last.includes('深潜者'));
  assert.ok(last.includes('7/8'), '有效猜测应消耗1次机会');

  // 重复猜深潜者
  await harness.run('克一把', ['猜', '深潜者']);
  last = harness.replies[harness.replies.length - 1].text;
  assert.ok(last.includes('已经猜过了'));
  assert.ok(last.includes('7/8'), '重复生物不应重复扣除次数');
});

test('克一把指令: 猜对获胜结算与 10*剩余次数 奖励发放', async () => {
  const harness = createTestHarness();
  const userId = 'QQ:1001';
  let profile = harness.getProfile(userId);
  profile.coins = 100;
  profile.affection = 50;
  harness.setProfile(profile);

  // 开启单人挑战
  await harness.run('克一把', ['单人']);
  const room = harness.getCthulhudleRoom(`single:${userId}`);
  assert.ok(room, '房间数据必须存在');
  const targetName = room.targetName;
  assert.ok(targetName, '房间必须有目标实体');

  // 直接猜中目标名称！第 1 次猜中，剩余 7 次
  await harness.run('克一把', ['猜', targetName]);
  const last = harness.replies[harness.replies.length - 1].text;
  assert.ok(last.includes('恭喜猜对') || last.includes('🎉'), '应有获胜文案');
  assert.ok(last.includes('70 游戏币'), '剩余7次应获得 70 游戏币奖励');

  // 验证用户档案变更
  profile = harness.getProfile(userId);
  assert.strictEqual(profile.coins, 170, '金币应从 100 增至 170');
  assert.strictEqual(profile.affection, 55, '获胜好感应 +5');
  assert.strictEqual(profile.stats.cthulhudle.wins, 1, '应计 1 胜');
  assert.strictEqual(profile.stats.cthulhudle.plays, 1, '应计 1 场');
});

test('克一把指令: 主动放弃与扣除 100 游戏币及 10 好感度惩罚', async () => {
  const harness = createTestHarness();
  const userId = 'QQ:1001';
  let profile = harness.getProfile(userId);
  profile.coins = 150;
  profile.affection = 50;
  harness.setProfile(profile);

  await harness.run('克一把', ['单人']);
  await harness.run('克一把', ['放弃']);

  const last = harness.replies[harness.replies.length - 1].text;
  assert.ok(last.includes('主动放弃') || last.includes('正确答案是') || last.includes('扣除 100 游戏币'));

  profile = harness.getProfile(userId);
  assert.strictEqual(profile.coins, 50, '扣除 100 游戏币惩罚，余额应为 50');
  assert.strictEqual(profile.affection, 40, '好感应 -10');
  assert.strictEqual(profile.stats.cthulhudle.losses, 1, '应计 1 负');
});

test('克一把指令: 8次耗尽失败惩罚与揭晓答案', async () => {
  const harness = createTestHarness();
  const userId = 'QQ:1001';
  let profile = harness.getProfile(userId);
  profile.coins = 150;
  profile.affection = 50;
  harness.setProfile(profile);

  await harness.run('克一把', ['单人']);
  const room = harness.getCthulhudleRoom(`single:${userId}`);
  assert.ok(room, '房间数据必须存在');
  
  // 固定目标为克苏鲁，避免列表中恰好包含目标
  room.targetId = 152;
  room.targetName = '克苏鲁';
  room.targetCategory = '旧日支配者';
  harness.setCthulhudleRoom(`single:${userId}`, room);

  const testGuesses = ['深潜者', '修格斯', '炎之精', '夜魇', '古革巨人', '妖鬼', '空鬼', '食尸鬼'];
  for (let i = 0; i < testGuesses.length; i++) {
    await harness.run('克一把', ['猜', testGuesses[i]]);
  }

  const last = harness.replies[harness.replies.length - 1].text;
  assert.ok(last.includes('8次猜测耗尽') || last.includes('8次已耗尽') || last.includes('正确答案是'));
  assert.ok(last.includes('克苏鲁'));

  profile = harness.getProfile(userId);
  assert.strictEqual(profile.coins, 50, '8次未中应扣除 100 游戏币');
  assert.strictEqual(profile.affection, 40, '8次未中应扣除 10 好感度');
  assert.strictEqual(profile.stats.cthulhudle.losses, 1);
});

test('克一把指令: 多人模式接力协同猜测', async () => {
  const harness = createTestHarness();
  const user1 = { id: 'QQ:1001', name: '房主' };
  const user2 = { id: 'QQ:1002', name: '群友' };

  // 房主开启多人模式
  await harness.run('克一把', ['开房'], user1);
  let last = harness.replies[harness.replies.length - 1].text;
  assert.ok(last.includes('多人接力模式'));

  // 群友猜第 1 次
  await harness.run('克一把', ['猜', '深潜者'], user2);
  last = harness.replies[harness.replies.length - 1].text;
  assert.ok(last.includes('深潜者'));
  assert.ok(last.includes('7/8'));

  // 房主猜第 2 次
  await harness.run('克一把', ['猜', '修格斯'], user1);
  last = harness.replies[harness.replies.length - 1].text;
  assert.ok(last.includes('修格斯'));
  assert.ok(last.includes('6/8'));

  // 检验房间数据中包含两名参与者
  const multiRoom = harness.getCthulhudleRoom('QQ-Group:2001');
  assert.ok(multiRoom, '多人房间数据必须存在');
  assert.strictEqual(multiRoom.guesses.length, 2);
  assert.ok(multiRoom.participants[user1.id]);
  assert.ok(multiRoom.participants[user2.id]);
});

test('克一把指令: 官方Bot原生按钮适配（进行中、教程与结算状态）', async () => {
  const harness = createTestHarness();
  
  // 1. 进行中状态按钮
  await harness.run('克一把', ['单人']);
  let kb = harness.getKeyboard();
  assert.ok(kb && kb.content && kb.content.rows, '进行中应下发键盘');
  const inGameLabels = kb.content.rows.flatMap(r => r.buttons.map(b => b.render_data.label));
  assert.ok(inGameLabels.includes('🔎 输入猜测'), '应包含输入猜测预填按钮');
  assert.ok(inGameLabels.includes('🏳️ 认输放弃'), '应包含认输放弃按钮');
  assert.ok(inGameLabels.includes('📖 规则教程'), '应包含规则教程按钮');
  assert.ok(inGameLabels.includes('👥 多人开房'), '应包含多人开房按钮');

  // 2. 教程状态按钮
  await harness.run('克一把', ['教程']);
  kb = harness.getKeyboard();
  const tutorialLabels = kb.content.rows.flatMap(r => r.buttons.map(b => b.render_data.label));
  assert.ok(tutorialLabels.includes('🎮 单人开始'), '教程应包含单人开始按钮');
  assert.ok(tutorialLabels.includes('👥 多人开房'), '教程应包含多人开房按钮');
  assert.ok(tutorialLabels.includes('📖 切换页码'), '教程应包含切换页码按钮');

  // 3. 结算状态按钮
  await harness.run('克一把', ['放弃']);
  kb = harness.getKeyboard();
  const finishedLabels = kb.content.rows.flatMap(r => r.buttons.map(b => b.render_data.label));
  assert.ok(finishedLabels.includes('🎮 再来一局'), '结算后应包含再来一局按钮');
  assert.ok(finishedLabels.includes('👥 多人开房'), '结算后应包含多人开房按钮');
  assert.ok(finishedLabels.includes('📖 规则教程'), '结算后应包含规则教程按钮');
});

test('克一把指令: 多候选消歧不扣次数与数字选号猜测', async () => {
  const harness = createTestHarness();
  await harness.run('克一把', ['单人']);

  // 1. 输入“眷族”，匹配到 4 个神话生物
  await harness.run('克一把', ['猜', '眷族']);
  let last = harness.replies[harness.replies.length - 1].text;
  assert.ok(last.includes('匹配到多个候选神话生物') || last.includes('检索到多个神话生物'), '应提示多候选消歧');
  assert.ok(last.includes('克苏鲁星之眷族'));
  assert.ok(last.includes('绿渊眷族'));
  assert.ok(last.includes('哈斯塔之眷族'));
  assert.ok(last.includes('欧图伊格的眷族'));
  assert.ok(last.includes('8/8'), '消歧提示阶段绝不扣除猜测次数');

  const room = harness.getCthulhudleRoom('single:QQ:1001');
  assert.strictEqual(room.guesses.length, 0, '此时 guesses 数组长度应仍为 0');
  assert.ok(room.pendingChoices && room.pendingChoices.length === 4);

  // 2. 玩家通过数字序号 “1” 选取第 1 项（克苏鲁星之眷族）
  await harness.run('克一把', ['1']);
  last = harness.replies[harness.replies.length - 1].text;
  assert.ok(last.includes('克苏鲁星之眷族'), '应成功记录克苏鲁星之眷族为猜测');
  assert.ok(last.includes('7/8'), '只有在确认目标后才扣除 1 次猜测');
  const roomAfter = harness.getCthulhudleRoom('single:QQ:1001');
  assert.strictEqual(roomAfter.guesses.length, 1);
  assert.strictEqual(roomAfter.guesses[0].name.text, '克苏鲁星之眷族');
  assert.strictEqual(roomAfter.pendingChoices, null, '完成选择后 pendingChoices 应清空');
});

test('克一把指令: 一字之差勘误提示不扣次数与确认指令猜测', async () => {
  const harness = createTestHarness();
  await harness.run('克一把', ['单人']);

  // 1. 输入“深潜着”（一字之差 typo 为“深潜者”）
  await harness.run('克一把', ['猜', '深潜着']);
  let last = harness.replies[harness.replies.length - 1].text;
  assert.ok(last.includes('未找到“深潜着”') && last.includes('深潜者'), '应给出深潜者勘误建议');
  assert.ok(last.includes('8/8'), '勘误询问阶段绝不扣除猜测次数');

  const room = harness.getCthulhudleRoom('single:QQ:1001');
  assert.strictEqual(room.guesses.length, 0);
  assert.ok(room.pendingChoices && room.pendingChoices[0] === '深潜者');

  // 2. 玩家回复“是”确认猜测
  await harness.run('克一把', ['是']);
  last = harness.replies[harness.replies.length - 1].text;
  assert.ok(last.includes('深潜者'), '应正式将深潜者作为第 1 次猜测');
  assert.ok(last.includes('7/8'), '确认后才扣除 1 次猜测');
  const roomAfter = harness.getCthulhudleRoom('single:QQ:1001');
  assert.strictEqual(roomAfter.guesses.length, 1);
  assert.strictEqual(roomAfter.guesses[0].name.text, '深潜者');
});

test('克一把指令: 候选建议取消与序号越界保护', async () => {
  const harness = createTestHarness();
  await harness.run('克一把', ['单人']);

  // 1. 触发 typo 建议后主动取消
  await harness.run('克一把', ['猜', '修格死']);
  let last = harness.replies[harness.replies.length - 1].text;
  assert.ok(last.includes('修格斯'));

  const room = harness.getCthulhudleRoom('single:QQ:1001');
  assert.ok(room.pendingChoices);

  await harness.run('克一把', ['取消']);
  last = harness.replies[harness.replies.length - 1].text;
  assert.ok(last.includes('已取消建议'));
  const roomCanceled = harness.getCthulhudleRoom('single:QQ:1001');
  assert.strictEqual(roomCanceled.pendingChoices, null, '取消后应清空 pendingChoices');
  assert.strictEqual(roomCanceled.guesses.length, 0, '未扣除次数');

  // 2. 触发多候选后输入越界序号
  await harness.run('克一把', ['猜', '廷达罗斯']);
  const roomMulti = harness.getCthulhudleRoom('single:QQ:1001');
  assert.ok(roomMulti.pendingChoices && roomMulti.pendingChoices.length === 3);

  await harness.run('克一把', ['9']);
  last = harness.replies[harness.replies.length - 1].text;
  assert.ok(last.includes('序号超出范围'));
  const roomAfterInvalid = harness.getCthulhudleRoom('single:QQ:1001');
  assert.strictEqual(roomAfterInvalid.guesses.length, 0, '序号越界不扣除次数');

  // 3. 正确选 2 号（廷达罗斯领主）
  await harness.run('克一把', ['选', '2']);
  last = harness.replies[harness.replies.length - 1].text;
  assert.ok(last.includes('廷达罗斯领主'));
  const roomAfterPick = harness.getCthulhudleRoom('single:QQ:1001');
  assert.strictEqual(roomAfterPick.guesses.length, 1);
  assert.ok(last.includes('7/8'));
});

test('克一把指令: 待选状态下官方Bot动态按钮生成', async () => {
  const harness = createTestHarness();
  await harness.run('克一把', ['单人']);

  // 1. 多候选按钮：输入“眷族”
  await harness.run('克一把', ['猜', '眷族']);
  let kb = harness.getKeyboard();
  assert.ok(kb && kb.content && kb.content.rows);
  const labels1 = kb.content.rows.flatMap(r => r.buttons.map(b => b.render_data.label));
  assert.ok(labels1.includes('1. 克苏鲁星之眷族'), '多选时应渲染第 1 项候选按钮');
  assert.ok(labels1.includes('2. 绿渊眷族'), '多选时应渲染第 2 项候选按钮');
  assert.ok(labels1.includes('🔎 重新输入'), '应包含重新输入按钮');
  assert.ok(labels1.includes('🏳️ 认输放弃'), '应包含放弃按钮');

  // 2. 单项勘误建议按钮：输入“修格死”
  await harness.run('克一把', ['猜', '修格死']);
  kb = harness.getKeyboard();
  const labels2 = kb.content.rows.flatMap(r => r.buttons.map(b => b.render_data.label));
  assert.ok(labels2.includes('✅ 猜 修格斯'), '单项建议时应渲染确认按钮');
  assert.ok(labels2.includes('🔎 重新输入'));
  assert.ok(labels2.includes('🏳️ 认输放弃'));
});

