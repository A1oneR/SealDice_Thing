/**
 * 生化危机7 赌命21点 - 核心对战引擎 (支持纯单机人机对决与联机房间对战)
 * 严格按照 SealDice 好感度小游戏合集源码规则设计
 */

const actionObserver=require('./legacy_game_observer').createGameObserver();
const TRUMPS = {
  '退回': ['instant', '将自己上一张面朝上的牌退回牌组'],
  '撤除': ['instant', '将对手上一张面朝上的牌退回牌组'],
  '交换': ['instant', '交换双方上一张面朝上的牌'],
  '护盾': ['continuous', '自己的赌注减少1（最低伤害为0，可完全免伤）'],
  '护盾+': ['continuous', '自己的赌注减少2（最低伤害为0，可完全免伤）'],
  '破坏': ['instant', '撤除对手上一张场上王牌'],
  '破坏+': ['instant', '撤除对手所有场上王牌'],
  '破坏++': ['continuous', '清除对手场上王牌并禁止对手使用王牌'],
  '欲望': ['continuous', '对手手中一半王牌加入其赌注'],
  '欲望+': ['continuous', '对手全部手牌王牌加入其赌注'],
  '幸福': ['instant', '双方各抽一张王牌'],
  '诅咒': ['instant', '随机放弃一张王牌并迫使对手抽最大数字牌'],
  '魔抽': ['continuous', '抽三张王牌，自己的赌注增加1'],
  '死寂': ['continuous', '对手无法以任何方式抽数字牌'],
  '收割': ['continuous', '每次使用王牌后抽一张新王牌'],
  '增加一': ['continuous', '抽一张王牌，对手赌注增加1'],
  '增加二': ['continuous', '抽一张王牌，对手赌注增加2'],
  '增加二+': ['continuous', '退回对手上一张牌，对手赌注增加2'],
  '护盾攻击': ['continuous', '消耗己方三张护盾，对手赌注增加3'],
  '护盾攻击+': ['continuous', '消耗己方两张护盾，对手赌注增加5'],
  '死亡破坏': ['continuous', '弃一半王牌并完美抽牌，对手赌注增加10'],
  '强迫消耗': ['continuous', '回合结束时对手失去一半王牌'],
  '王牌变换': ['instant', '随机放弃两张王牌，再抽三张'],
  '王牌变换+': ['instant', '随机放弃一张王牌，再抽四张'],
  '完美抽牌': ['instant', '从牌组抽出最有利的牌'],
  '终极抽牌': ['instant', '完美抽牌并抽两张王牌'],
  '挑战17点': ['rule', '本回合以最接近17点者胜'],
  '挑战24点': ['rule', '本回合以最接近24点者胜'],
  '挑战27点': ['rule', '本回合以最接近27点者胜'],
  '增加二十一': ['continuous', '自己恰好达到21点时，对手赌注增加21'],
  '爱你的敌人': ['instant', '让对手抽出最有利的牌']
};

for (let n = 1; n <= 11; n++) {
  TRUMPS[`数字${n}`] = ['instant', `抽出数字${n}`];
  TRUMPS[`数字${n}+`] = ['instant', `抽出数字${n}并抽一张王牌`];
}

const TRUMP_COMMON = [];
for (let n = 1; n <= 11; n++) TRUMP_COMMON.push(`数字${n}`, `数字${n}+`);
TRUMP_COMMON.push('退回', '撤除', '交换', '护盾', '增加一', '幸福');
const TRUMP_RARE = ['护盾+', '破坏', '欲望', '诅咒', '增加二', '增加二+', '王牌变换', '挑战24点', '挑战27点'];
const TRUMP_EPIC = ['破坏+', '欲望+', '魔抽', '收割', '护盾攻击', '强迫消耗', '王牌变换+', '完美抽牌', '终极抽牌', '挑战17点'];
const TRUMP_LEGEND = ['破坏++', '死寂', '护盾攻击+', '死亡破坏', '完美抽牌+', '增加二十一', '爱你的敌人'];

function getRandomTrump(isBot = false) {
  const roll = Math.random();
  let pool;
  if (roll < 0.60) pool = TRUMP_COMMON;
  else if (roll < 0.86) pool = TRUMP_RARE;
  else if (roll < 0.97) pool = TRUMP_EPIC;
  else pool = TRUMP_LEGEND;
  return pool[Math.floor(Math.random() * pool.length)];
}

function shuffle(arr) {
  const res = arr.slice();
  for (let i = res.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [res[i], res[j]] = [res[j], res[i]];
  }
  return res;
}

function calcHandSum(hand) {
  return (hand || []).reduce((acc, c) => acc + (typeof c === 'number' ? c : (c.val || 0)), 0);
}

function createPlayer(id, name, isBot = false) {
  return {
    id,
    name,
    isBot: !!isBot,
    hp: 5,
    maxHp: 5,
    hand: [], // Array of numbers: hand[0] is hidden, hand[1...] are public
    trumps: [getRandomTrump(isBot), getRandomTrump(isBot)],
    stand: false,
    busted: false,
    lastDrawn: null,
    trumpsUsed: 0
  };
}

function initRound(game) {
  game.round = (game.round || 0) + 1;
  game.deck = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  game.target = 21;
  game.stake = 1;
  game.phase = 'playing'; // playing | settled | finished
  game.roundResult = null;
  game.buffs = []; // { id, ownerId }

  const p1 = game.p1;
  const p2 = game.p2;

  p1.hand = [];
  p1.stand = false;
  p1.busted = false;
  p1.lastDrawn = null;

  p2.hand = [];
  p2.stand = false;
  p2.busted = false;
  p2.lastDrawn = null;

  // 双方各抽两张初始牌：第1张暗牌，第2张明牌
  p1.hand.push(game.deck.shift());
  p1.hand.push(game.deck.shift());
  p1.lastDrawn = p1.hand[1];

  p2.hand.push(game.deck.shift());
  p2.hand.push(game.deck.shift());
  p2.lastDrawn = p2.hand[1];

  // 每轮赠送一张王牌
  p1.trumps.push(getRandomTrump(p1.isBot));
  p2.trumps.push(getRandomTrump(p2.isBot));

  game.currentTurn = game.round % 2 === 1 ? p1.id : p2.id;
  game.logs.push(`── 第 ${game.round} 回合开始 ── 双方初始发牌完成，目标点数：${game.target}`);
}

function createBlackjackGame({ p1Id, p1Name, p2Id, p2Name, isSingle = false, entryFee = 100, affConfig = null }) {
  const finalFee = entryFee != null && entryFee > 0 ? entryFee : 100;
  const game = {
    id: 'bj_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
    isSingle,
    entryFee: finalFee,
    affConfig: affConfig || { win: 10, loss: -11, second: 2 },
    createdAt: Date.now(),
    p1: createPlayer(p1Id, p1Name, false),
    p2: createPlayer(p2Id || 'bot_dice_girl', p2Name || '骰娘 🎲', isSingle || !p2Id),
    round: 0,
    deck: [],
    target: 21,
    stake: 1,
    buffs: [],
    phase: 'playing',
    winner: null,
    logs: []
  };

  initRound(game);
  return game;
}

function hasBuff(game, ownerId, buffName) {
  return (game.buffs || []).some(b => b.ownerId === ownerId && b.id === buffName);
}

function getBestCardForActor(game, actor) {
  const cur = calcHandSum(actor.hand);
  let best = null;
  let bestDiff = 999;
  game.deck.forEach(v => {
    const diff = game.target - (cur + v);
    if (diff >= 0 && diff < bestDiff) {
      best = v;
      bestDiff = diff;
    }
  });
  if (best === null && game.deck.length) {
    best = game.deck.slice().sort((a, b) => a - b)[0];
  }
  return best;
}

function drawCard(game, actor, mode = 'normal', specificVal = null) {
  if (game.phase !== 'playing') return { ok: false, msg: '当前回合已结束，请开启下一回合。' };
  const opp = actor.id === game.p1.id ? game.p2 : game.p1;
  if (hasBuff(game, opp.id, '死寂') || hasBuff(game, opp.id, '生死一搏')) {
    return { ok: false, msg: '对方场上的【死寂】封锁了抽牌！' };
  }
  if (mode === 'normal' && actor.stand) {
    return { ok: false, msg: '已经停牌，不可普通抽牌。' };
  }
  if (mode === 'normal' && actor.busted) {
    return { ok: false, msg: '已经爆牌，不能继续普通摸牌；可使用王牌或停牌。' };
  }

  let card = null;
  if (mode === 'specific' && specificVal !== null) {
    const idx = game.deck.indexOf(specificVal);
    if (idx >= 0) card = game.deck.splice(idx, 1)[0];
  } else if (mode === 'best') {
    const best = getBestCardForActor(game, actor);
    const idx = game.deck.indexOf(best);
    if (idx >= 0) card = game.deck.splice(idx, 1)[0];
  } else {
    card = game.deck.shift();
  }

  if (card === null || card === undefined) {
    return { ok: false, msg: '牌库中已没有符合条件的数字牌。' };
  }

  actor.hand.push(card);
  // Original QQ rules: a successful draw reopens both stop declarations.
  game.p1.stand = false;
  game.p2.stand = false;
  actor.lastDrawn = card;
  const sum = calcHandSum(actor.hand);
  if (sum > game.target) {
    actor.busted = true;
  }

  // 摸牌有 25% 几率额外获得王牌
  let gainedTrump = null;
  if (mode === 'normal' && Math.random() < 0.25) {
    gainedTrump = getRandomTrump(actor.isBot);
    actor.trumps.push(gainedTrump);
  }

  const selfTrumpNotice = gainedTrump ? ` (并获得王牌【${gainedTrump}】)` : '';
  const publicTrumpNotice = gainedTrump ? ` (并获得了一张王牌)` : '';
  const selfBustNotice = actor.busted ? ' ⚠️ 已经爆牌！' : '';
  const selfLog = `${actor.name} 抽到了 [${card}]${selfBustNotice}${selfTrumpNotice}`;
  const publicLog = `${actor.name} 抽到了 [${card}]${publicTrumpNotice}`;
  game.logs.push({
    actorId: actor.id,
    selfText: selfLog,
    publicText: publicLog,
    text: publicLog
  });

  return { ok: true, card, log: selfLog };
}

function returnLastCard(game, actor) {
  if (actor.lastDrawn === null) return false;
  const idx = actor.hand.lastIndexOf(actor.lastDrawn);
  if (idx < 0) return false;
  game.deck.push(actor.hand.splice(idx, 1)[0]);
  actor.lastDrawn = actor.hand.length > 1 ? actor.hand[actor.hand.length - 1] : null;
  actor.busted = calcHandSum(actor.hand) > game.target;
  game.deck = shuffle(game.deck);
  return true;
}

function playTrump(game, actor, trumpName) {
  const opp = actor.id === game.p1.id ? game.p2 : game.p1;
  const tIdx = actor.trumps.indexOf(trumpName);
  if (tIdx < 0) return { ok: false, msg: `手中没有王牌【${trumpName}】` };
  if (game.phase !== 'playing') return { ok: false, msg: '当前回合已结束，不能使用王牌。' };
  if (hasBuff(game, opp.id, '破坏++')) return { ok: false, msg: '对手场上的【破坏++】封印了你的王牌！' };

  actor.trumps.splice(tIdx, 1);
  actor.trumpsUsed++;
  game.p1.stand = false;
  game.p2.stand = false;
  let desc = `${actor.name} 打出了王牌【${trumpName}】！`;

  const numMatch = /^数字(\d+)(\+)?$/.exec(trumpName);
  if (numMatch) {
    const v = parseInt(numMatch[1], 10);
    const dRes = drawCard(game, actor, 'specific', v);
    desc += dRes.ok ? ` 抽出数字 [${v}]` : ` 牌库无数字 [${v}]`;
    if (numMatch[2]) {
      const nt = getRandomTrump(actor.isBot);
      actor.trumps.push(nt);
      desc += `，并获赠【${nt}】`;
    }
  } else if (trumpName === '退回') {
    desc += returnLastCard(game, actor) ? ' 成功将自己上一张明牌退回牌库！' : ' 没有可退回的牌。';
  } else if (trumpName === '撤除') {
    desc += returnLastCard(game, opp) ? ' 成功退回对手上一张明牌！' : ' 对手没有可退回的牌。';
  } else if (trumpName === '交换') {
    if (actor.lastDrawn !== null && opp.lastDrawn !== null) {
      const ai = actor.hand.lastIndexOf(actor.lastDrawn);
      const oi = opp.hand.lastIndexOf(opp.lastDrawn);
      const temp = actor.hand[ai];
      actor.hand[ai] = opp.hand[oi];
      opp.hand[oi] = temp;
      actor.lastDrawn = actor.hand[ai];
      opp.lastDrawn = opp.hand[oi];
      actor.busted = calcHandSum(actor.hand) > game.target;
      opp.busted = calcHandSum(opp.hand) > game.target;
      desc += ' 双方上一张明牌发生置换！';
    } else {
      desc += ' 双方明牌不足，无法交换。';
    }
  } else if (trumpName === '护盾' || trumpName === '护盾+') {
    game.buffs.push({ id: trumpName, ownerId: actor.id });
    desc += ' 展开防御护盾，己方受到电击伤害降低！';
  } else if (trumpName === '增加一') {
    game.buffs.push({ id: trumpName, ownerId: actor.id });
    actor.trumps.push(getRandomTrump(actor.isBot));
    desc += ' 对手赌注 +1，己方抽一张新王牌！';
  } else if (trumpName === '增加二') {
    game.buffs.push({ id: trumpName, ownerId: actor.id });
    actor.trumps.push(getRandomTrump(actor.isBot));
    desc += ' 对手赌注 +2，己方抽一张新王牌！';
  } else if (trumpName === '增加二+') {
    returnLastCard(game, opp);
    game.buffs.push({ id: trumpName, ownerId: actor.id });
    desc += ' 退回对手上一张牌，且对手赌注 +2！';
  } else if (trumpName === '护盾攻击' || trumpName === '护盾攻击+') {
    const needed = trumpName === '护盾攻击' ? 3 : 2;
    const shields = game.buffs.filter(b => b.ownerId === actor.id && (b.id === '护盾' || b.id === '护盾+'));
    if (shields.length < needed) {
      return { ok: false, msg: `至少需要 ${needed} 张己方护盾生效。` };
    }
    let removed = 0;
    game.buffs = game.buffs.filter(b => {
      if (removed < needed && b.ownerId === actor.id && (b.id === '护盾' || b.id === '护盾+')) {
        removed++;
        return false;
      }
      return true;
    });
    game.buffs.push({ id: trumpName, ownerId: actor.id });
    desc += ` 消耗了 ${removed} 张护盾牌，对手赌注增加 ${trumpName === '护盾攻击' ? 3 : 5}！`;
  } else if (trumpName === '死亡破坏') {
    const discardCount = Math.floor(actor.trumps.length / 2);
    actor.trumps.splice(0, discardCount);
    const dRes = drawCard(game, actor, 'best');
    game.buffs.push({ id: trumpName, ownerId: actor.id });
    desc += ` 弃置 ${discardCount} 张王牌并完美抽牌 [${dRes.card}]，对手赌注增加 10！`;
  } else if (trumpName === '破坏') {
    const oppBuffIdx = game.buffs.map((b, i) => ({ b, i })).filter(x => x.b.ownerId === opp.id);
    if (oppBuffIdx.length) {
      const removed = game.buffs.splice(oppBuffIdx[oppBuffIdx.length - 1].i, 1)[0];
      desc += ` 击碎了对手场上的【${removed.id}】！`;
    } else {
      desc += ' 对手场上没有王牌生效。';
    }
  } else if (trumpName === '破坏+' || trumpName === '破坏++') {
    game.buffs = game.buffs.filter(b => b.ownerId !== opp.id);
    if (trumpName === '破坏++') game.buffs.push({ id: '破坏++', ownerId: actor.id });
    desc += ' 全面扫除对手场上所有王牌！';
  } else if (trumpName === '幸福') {
    actor.trumps.push(getRandomTrump(actor.isBot));
    opp.trumps.push(getRandomTrump(opp.isBot));
    desc += ' 双方各获赠一张王牌！';
  } else if (trumpName === '诅咒') {
    const maxVal = game.deck.length ? Math.max(...game.deck) : null;
    if (maxVal !== null) {
      drawCard(game, opp, 'specific', maxVal);
      desc += ` 迫使对手强抽了牌库最大牌 [${maxVal}]！`;
    }
  } else if (trumpName === '完美抽牌' || trumpName === '完美抽牌+') {
    const dRes = drawCard(game, actor, 'best');
    desc += ` 完美抽中 [${dRes.card}]！`;
    if (trumpName === '完美抽牌+') game.buffs.push({ id: '增加五', ownerId: actor.id });
  } else if (trumpName === '终极抽牌') {
    const dRes = drawCard(game, actor, 'best');
    actor.trumps.push(getRandomTrump(actor.isBot));
    actor.trumps.push(getRandomTrump(actor.isBot));
    desc += ` 终极抽中 [${dRes.card}] 并补充两张王牌！`;
  } else if (trumpName === '王牌变换' || trumpName === '王牌变换+') {
    const discardCount = trumpName === '王牌变换' ? 2 : 1;
    const gainCount = trumpName === '王牌变换' ? 3 : 4;
    actor.trumps.splice(0, Math.min(discardCount, actor.trumps.length));
    for (let i = 0; i < gainCount; i++) actor.trumps.push(getRandomTrump(actor.isBot));
    desc += ` 变换卡牌：弃 ${discardCount} 张，重新抽取 ${gainCount} 张王牌！`;
  } else if (trumpName === '魔抽') {
    for (let i = 0; i < 3; i++) actor.trumps.push(getRandomTrump(actor.isBot));
    game.buffs.push({ id: trumpName, ownerId: actor.id });
    desc += ' 抽取 3 张王牌，但己方受到电击赌注增加 1！';
  } else if (trumpName === '逃脱') {
    game.buffs.push({ id: trumpName, ownerId: actor.id });
    desc += ' 施展逃脱，本回合即使败北也将免除所有电击伤害！';
  } else if (trumpName === '欲望' || trumpName === '欲望+') {
    game.buffs.push({ id: trumpName, ownerId: actor.id });
    desc += ` 开启【${trumpName}】，对手手牌中的王牌将转化为对手的承受赌注！`;
  } else if (trumpName === '挑战17点' || trumpName === '挑战24点' || trumpName === '挑战27点') {
    const newTarget = parseInt(trumpName.replace(/\D/g, ''), 10);
    game.target = newTarget;
    game.buffs.push({ id: trumpName, ownerId: actor.id });
    actor.busted = calcHandSum(actor.hand) > newTarget;
    opp.busted = calcHandSum(opp.hand) > newTarget;
    desc += ` 颠覆法则！目标点数变更为：${newTarget}！`;
  } else {
    game.buffs.push({ id: trumpName, ownerId: actor.id });
  }

  // 收割被动：每次使用王牌额外抽一张
  if (hasBuff(game, actor.id, '收割')) {
    const harvestTrump = getRandomTrump(actor.isBot);
    actor.trumps.push(harvestTrump);
    desc += ` (收割触发: 抽取【${harvestTrump}】)`;
  }

  const publicDesc=desc.replace(/，并获赠【[^】]+】/g,'，并获赠一张王牌')
    .replace(/\(收割触发: 抽取【[^】]+】\)/g,'(收割触发: 抽取一张王牌)');
  game.logs.push(publicDesc===desc?desc:{actorId:actor.id,selfText:desc,publicText:publicDesc,text:publicDesc});
  return { ok: true, msg: desc };
}

function checkBotDecision(game) {
  const before=game.logs.length;
  decideBot(game);
  if(game.logs.length!==before)actionObserver.emit(game,game.p2,'decision');
}

function decideBot(game) {
  const bot = game.p2;
  const player = game.p1;
  if (!bot.isBot || game.phase !== 'playing') return;
  if (bot.stand) return;

  const bSum = calcHandSum(bot.hand);
  const pSum = calcHandSum(player.hand);

  // 1. AI 使用王牌判断
  if (bot.trumps.length > 0 && !hasBuff(game, player.id, '破坏++')) {
    if (bot.busted && bot.trumps.includes('退回')) {
      playTrump(game, bot, '退回');
      return;
    }
    // 点数差正好有对应数字牌
    const diff = game.target - bSum;
    const directTrump = `数字${diff}`;
    const directTrumpPlus = `数字${diff}+`;
    if (diff > 0 && bot.trumps.includes(directTrumpPlus) && game.deck.includes(diff)) {
      playTrump(game, bot, directTrumpPlus);
      return;
    } else if (diff > 0 && bot.trumps.includes(directTrump) && game.deck.includes(diff)) {
      playTrump(game, bot, directTrump);
      return;
    } else if (diff > 0 && diff <= 4 && bot.trumps.includes('完美抽牌')) {
      playTrump(game, bot, '完美抽牌');
      return;
    } else if (bot.trumps.includes('护盾') && !hasBuff(game, bot.id, '护盾')) {
      playTrump(game, bot, '护盾');
      return;
    }
  }

  // 2. 如果 AI 已经停牌，则无需操作
  if (bot.stand) return;

  // 3. 如果 AI 已经爆牌且无法使用【退回】自救，宣告停牌
  if (bot.busted) {
    bot.stand = true;
    game.logs.push(`${bot.name} 点数已超，宣告停牌`);
    return;
  }

  const currentDiff = game.target - bSum;
  if (currentDiff <= 0) {
    bot.stand = true;
    game.logs.push(`${bot.name} 选择停牌 (点数: ${bSum})`);
    return;
  }

  // 计算安全抽牌概率
  const safeCards = game.deck.filter(v => bSum + v <= game.target);
  const safeChance = game.deck.length ? safeCards.length / game.deck.length : 0;

  if (player.stand) {
    // 玩家已经宣告停牌：AI 根据已知局势决定追赶或稳健停牌
    if (bSum >= 17 || bSum > pSum) {
      bot.stand = true;
      game.logs.push(`${bot.name} 点数占优，果断停牌`);
    } else {
      const result = drawCard(game, bot, 'normal');
      if (!result.ok) { bot.stand = true; game.logs.push(`${bot.name} 无法继续摸牌，选择停牌。`); }
    }
  } else {
    // 双方还在摸牌对决中
    if (safeChance >= 0.50 || bSum <= 14) {
      const result = drawCard(game, bot, 'normal');
      if (!result.ok) { bot.stand = true; game.logs.push(`${bot.name} 无法继续摸牌，选择停牌。`); }
    } else {
      bot.stand = true;
      game.logs.push(`${bot.name} 见好就收，选择停牌 (点数: ${bSum})`);
    }
  }
}

function settleRound(game) {
  game.phase = 'settled';
  const p1 = game.p1;
  const p2 = game.p2;

  const p1Sum = calcHandSum(p1.hand);
  const p2Sum = calcHandSum(p2.hand);
  const target = game.target;

  const p1Bust = p1Sum > target;
  const p2Bust = p2Sum > target;

  let winner = null;
  let loser = null;
  let isTie = false;

  if (p1Bust && p2Bust) {
    isTie = true;
  } else if (p1Bust) {
    winner = p2;
    loser = p1;
  } else if (p2Bust) {
    winner = p1;
    loser = p2;
  } else {
    const d1 = target - p1Sum;
    const d2 = target - p2Sum;
    if (d1 < d2) {
      winner = p1;
      loser = p2;
    } else if (d2 < d1) {
      winner = p2;
      loser = p1;
    } else {
      isTie = true;
    }
  }

  // 计算伤害与护盾减免
  let damage = 1;
  if (!isTie && winner && loser) {
    // 败者护盾减免
    game.buffs.forEach(b => {
      if (b.ownerId === loser.id) {
        if (b.id === '护盾') damage -= 1;
        else if (b.id === '护盾+') damage -= 2;
        else if (b.id === '魔抽') damage += 1;
      }
    });

    // 胜者增加赌注 Buff
    game.buffs.forEach(b => {
      if (b.ownerId === winner.id) {
        if (b.id === '增加一') damage += 1;
        else if (b.id === '增加二' || b.id === '增加二+') damage += 2;
        else if (b.id === '增加五') damage += 5;
        else if (b.id === '护盾攻击') damage += 3;
        else if (b.id === '护盾攻击+' || b.id === '完美抽牌+') damage += 5;
        else if (b.id === '死亡破坏') damage += 10;
        else if (b.id === '欲望') damage += Math.floor(loser.trumps.length / 2);
        else if (b.id === '欲望+') damage += loser.trumps.length;
        else if (b.id === '增加二十一' && calcHandSum(winner.hand) === 21) damage += 21;
        else if (b.id === '生死一搏') damage += 100;
      }
    });

    if (hasBuff(game, loser.id, '逃脱')) damage = 0;
    damage = Math.max(0, damage);

    loser.hp = Math.max(0, loser.hp - damage);
  }

  const shieldNote = (damage === 0 && !isTie) ? ' (🛡️ 防御护盾/逃脱生效，电击伤害已被完全抵消！)' : '';
  const resultDesc = isTie
    ? `🤝 本回合平局！双方点数 (${p1.name}: ${p1Sum} vs ${p2.name}: ${p2Sum})，无伤害产生`
    : `⚡ ${winner.name} 获胜！(${winner.name}: ${calcHandSum(winner.hand)} vs ${loser.name}: ${calcHandSum(loser.hand)})，${loser.name} 承受 ${damage} 点电击伤害${shieldNote} (剩余HP: ${loser.hp})`;

  game.logs.push(resultDesc);
  game.roundResult = {
    p1Sum,
    p2Sum,
    winnerId: winner ? winner.id : null,
    winnerName: winner ? winner.name : '平局',
    damage: isTie ? 0 : damage,
    isTie
  };

  if (p1.hp <= 0 || p2.hp <= 0) {
    game.phase = 'finished';
    game.winner = p1.hp > 0 ? p1 : p2;
    const entryFee = game.entryFee || 100;
    const prizePool = entryFee * 2;
    const affWin = (game.affConfig && game.affConfig.win != null) ? Number(game.affConfig.win) : 10;
    const affLoss = (game.affConfig && game.affConfig.loss != null) ? Number(game.affConfig.loss) : -11;
    const isP1Won = game.winner.id === p1.id;
    game.settlement = {
      winnerId: game.winner.id,
      winnerName: game.winner.name,
      entryFee,
      prizePool,
      p1Reward: isP1Won ? prizePool : 0,
      p1Profit: isP1Won ? prizePool - entryFee : -entryFee,
      p1AffectionDelta: isP1Won ? affWin : affLoss,
      p2Reward: !isP1Won ? prizePool : 0,
      p2Profit: !isP1Won ? prizePool - entryFee : -entryFee,
      p2AffectionDelta: !isP1Won ? affWin : affLoss
    };
    const p1AffStr = game.settlement.p1AffectionDelta >= 0 ? `+${game.settlement.p1AffectionDelta}` : `${game.settlement.p1AffectionDelta}`;
    game.logs.push(`🏆 对决彻底结束！【${game.winner.name}】赢得整场对决！获得 ${prizePool} 游戏币（两倍入场费回报），${p1.name} 骰娘好感度 ${p1AffStr}！`);
  }
}

function stepGame(game) {
  if (game.phase !== 'playing') return;
  const p1 = game.p1;
  const p2 = game.p2;

  // 核心规则：只有双方都主动选择停牌，比点结算才触发！
  // 爆牌不等于停牌，爆牌方仍有出王牌（退回等）或战术自救的机会
  if (p1.stand && p2.stand) {
    settleRound(game);
  }
}

function sanitizeForClient(game, observerId) {
  // 暗牌隐私处理：对手在未结算时第1张牌显示为 null (暗牌)
  const isSettled = game.phase === 'settled' || game.phase === 'finished';

  const maskHand = (actor, isSelf) => {
    return actor.hand.map((v, idx) => {
      if (idx === 0 && !isSelf && !isSettled) return null; // 对手的暗牌掩盖
      return v;
    });
  };

  const isP1 = observerId === game.p1.id;
  const isP2 = observerId === game.p2.id;
  // Count only cards visible to this observer, never the complement of the real deck.
  const visibleNumbers = new Set([...maskHand(game.p1, isP1), ...maskHand(game.p2, isP2)].filter(v => typeof v === 'number'));

  return {
    id: game.id,
    isSingle: game.isSingle,
    round: game.round,
    target: game.target,
    phase: game.phase,
    entryFee: game.entryFee || 100,
    prizePool: (game.entryFee || 100) * 2,
    affConfig: game.affConfig || { win: 5, loss: -10, second: 2 },
    settlement: game.settlement || null,
    deckRemaining: game.deck.length,
    deckUsed: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].filter(n => visibleNumbers.has(n)),
    buffs: game.buffs.map(b => ({
      id: b.id,
      name: b.id,
      side: b.ownerId === game.p1.id ? 'p1' : 'p2',
      desc: TRUMPS[b.id] ? TRUMPS[b.id][1] : ''
    })),
    roundResult: game.roundResult,
    winner: game.winner ? { id: game.winner.id, name: game.winner.name } : null,
    p1: {
      id: game.p1.id,
      name: game.p1.name,
      hp: game.p1.hp,
      maxHp: game.p1.maxHp,
      stand: game.p1.stand,
      busted: isP1 || isSettled ? game.p1.busted : false,
      hand: maskHand(game.p1, isP1),
      handSum: isP1 || isSettled ? calcHandSum(game.p1.hand) : (game.p1.hand.length > 1 ? game.p1.hand.slice(1).reduce((a, b) => a + b, 0) : 0),
      trumps: isP1 ? game.p1.trumps.map(t => ({ name: t, desc: TRUMPS[t] ? TRUMPS[t][1] : '' })) : game.p1.trumps.length,
      isSelf: isP1
    },
    p2: {
      id: game.p2.id,
      name: game.p2.name,
      hp: game.p2.hp,
      maxHp: game.p2.maxHp,
      stand: game.p2.stand,
      busted: isP2 || isSettled ? game.p2.busted : false,
      hand: maskHand(game.p2, isP2),
      handSum: isP2 || isSettled ? calcHandSum(game.p2.hand) : (game.p2.hand.length > 1 ? game.p2.hand.slice(1).reduce((a, b) => a + b, 0) : 0),
      trumps: isP2 ? game.p2.trumps.map(t => ({ name: t, desc: TRUMPS[t] ? TRUMPS[t][1] : '' })) : game.p2.trumps.length,
      isSelf: isP2,
      isBot: game.p2.isBot
    },
    logs: (game.logs || []).slice(-30).map(entry => {
      if (typeof entry === 'object' && entry !== null) {
        if (observerId === entry.actorId || isSettled) {
          return entry.selfText || entry.text;
        }
        return entry.publicText || entry.text;
      }
      const text=String(entry);
      // Older persisted stop logs were strings containing the private total.
      // Keep the action visible while withholding the hidden first card.
      if(!isSettled)
        return text.replace(/\s*\(点数:\s*\d+\)/g,'');
      return text;
    })
  };
}

// 内存存储：单机模式映射表 (playerId -> game)
const singlePlayerGames = new Map();

function getOrCreateSingleGame(playerId, playerName, botName = '骰娘 🎲', affConfig = null) {
  let g = singlePlayerGames.get(playerId);
  if (!g || g.phase === 'finished') {
    g = createBlackjackGame({ p1Id: playerId, p1Name: playerName, p2Name: botName, isSingle: true, affConfig });
    singlePlayerGames.set(playerId, g);
  }
  return g;
}

module.exports = {
  observeActions:actionObserver.observeActions,
  TRUMPS,
  createBlackjackGame,
  initRound,
  drawCard,
  playTrump,
  checkBotDecision,
  stepGame,
  sanitizeForClient,
  singlePlayerGames,
  getOrCreateSingleGame
};
