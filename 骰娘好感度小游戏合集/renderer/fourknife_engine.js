/**
 * 台湾民间经典 四只刀 (Four-Knife Poker) - 核心对战引擎
 * 严格按照 SealDice 好感度小游戏合集源码规则设计
 * 
 * 规则体系：
 * 1. 标准52张扑克（不含王牌），每人分发4张手牌拆为前墩2张、后墩2张。
 * 2. 牌型层级：四支刀(通吃) > 对子(AA~22) > 罗梭(任意两张J/Q/K公牌互比平手) > 点数牌(0~9.5点)。
 * 3. 相公(倒水)铁律：后墩强度必须大于等于前墩强度，否则判相公全赔判负！
 * 4. 押注轮：过牌、跟注、加注(单次加注50)、全押、弃牌，单局下注上限 500 游戏币。
 * 5. 胜负与滚存：前后两墩均获胜方能独赢通吃彩池；若无人双赢则彩池滚存至下一局延长赛，拿墩领跑者下局免底注！
 */

'use strict';

const actionObserver=require('./legacy_game_observer').createGameObserver();

const FOUR_KNIFE_SUITS = ['S', 'H', 'D', 'C'];
const FOUR_KNIFE_RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const FOUR_KNIFE_PAIR_RANKS = {
  '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, '10': 10,
  'J': 11, 'Q': 12, 'K': 13, 'A': 14
};
const FOUR_KNIFE_POINTS = {
  'A': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, '10': 0,
  'J': 0.5, 'Q': 0.5, 'K': 0.5
};
const FOUR_KNIFE_SUIT_SYMBOLS = { S: '♠', H: '♥', D: '♦', C: '♣' };

const FOUR_KNIFE_MAX_BET = 500;
const FOUR_KNIFE_MIN_RAISE = 50;

function shuffle(arr) {
  const res = arr.slice();
  for (let i = res.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [res[i], res[j]] = [res[j], res[i]];
  }
  return res;
}

function makeCard(suit, rank) {
  return {
    suit,
    rank,
    text: `${FOUR_KNIFE_SUIT_SYMBOLS[suit] || suit}${rank}`,
    point: FOUR_KNIFE_POINTS[rank],
    pairRank: FOUR_KNIFE_PAIR_RANKS[rank]
  };
}

function fourKnifeDeck() {
  const deck = [];
  FOUR_KNIFE_SUITS.forEach((suit) => {
    FOUR_KNIFE_RANKS.forEach((rank) => {
      deck.push(makeCard(suit, rank));
    });
  });
  return shuffle(deck);
}

/**
 * 评定两张牌组成的墩型
 */
function fourKnifeEvalTwo(c1, c2) {
  if (!c1 || !c2) return { level: 0, text: '无', name: '无', score: 0, pairRank: 0, cards: [] };
  // 1. 对子 (Level 4)
  if (c1.rank === c2.rank) {
    const pr = c1.pairRank;
    return {
      level: 4,
      name: '对子',
      pairRank: pr,
      score: 100 + pr,
      text: `对子 ${c1.rank}-${c2.rank}`,
      cards: [c1, c2]
    };
  }
  // 2. 罗梭 (Level 3): 两张不同人头公牌 J, Q, K
  const isFace1 = ['J', 'Q', 'K'].indexOf(c1.rank) >= 0;
  const isFace2 = ['J', 'Q', 'K'].indexOf(c2.rank) >= 0;
  if (isFace1 && isFace2 && c1.rank !== c2.rank) {
    return {
      level: 3,
      name: '罗梭',
      pairRank: 0,
      score: 50,
      text: `罗梭 (${c1.rank}+${c2.rank})`,
      cards: [c1, c2]
    };
  }
  // 3. 点数牌 (Level 2): (c1 + c2) % 10
  let raw = (c1.point + c2.point) % 10;
  raw = Math.round(raw * 10) / 10;
  return {
    level: 2,
    name: `${raw}点`,
    pairRank: 0,
    score: raw,
    text: `${raw}点`,
    cards: [c1, c2]
  };
}

/**
 * 比较两墩牌大小
 * 返回 1: h1 > h2, -1: h1 < h2, 0: 平手
 */
function fourKnifeCompareTwo(h1, h2) {
  if (!h1 || !h2) return 0;
  if (h1.level !== h2.level) return h1.level > h2.level ? 1 : -1;
  if (h1.level === 4) {
    if (h1.pairRank !== h2.pairRank) return h1.pairRank > h2.pairRank ? 1 : -1;
    return 0;
  }
  if (h1.level === 3) return 0; // 罗梭相互等大
  if (h1.level === 2) {
    if (h1.score !== h2.score) return h1.score > h2.score ? 1 : -1;
    return 0;
  }
  return 0;
}

/**
 * 检查是否相公（倒水）：后墩强度必须大于等于前墩强度
 */
function fourKnifeIsFoul(frontHand, backHand) {
  return fourKnifeCompareTwo(backHand, frontHand) < 0;
}

const FOUR_KNIFE_SPLIT_INDEXES = [
  [[0, 1], [2, 3]],
  [[0, 2], [1, 3]],
  [[0, 3], [1, 2]],
  [[1, 2], [0, 3]],
  [[1, 3], [0, 2]],
  [[2, 3], [0, 1]]
];

/**
 * 寻找全部6种拆分方案并评分
 */
function fourKnifeFindSplits(cards) {
  if (!cards || cards.length < 4) return [];
  return FOUR_KNIFE_SPLIT_INDEXES.map((pair) => {
    const front = fourKnifeEvalTwo(cards[pair[0][0]], cards[pair[0][1]]);
    const back = fourKnifeEvalTwo(cards[pair[1][0]], cards[pair[1][1]]);
    const isFoul = fourKnifeIsFoul(front, back);
    const strength = (isFoul ? -9999 : 0) + (back.score * 1.5) + (front.score * 1.0);
    return {
      frontIndexes: pair[0],
      backIndexes: pair[1],
      front,
      back,
      isFoul,
      strength
    };
  });
}

/**
 * 智能刁牌：选出合规且强度最大的最优方案
 */
function fourKnifeBestSplit(cards) {
  const splits = fourKnifeFindSplits(cards);
  const valid = splits.filter((s) => !s.isFoul);
  if (!valid.length) return splits[0];
  valid.sort((a, b) => b.strength - a.strength);
  return valid[0];
}

/**
 * 判定起手四支刀（4张全同点数）
 */
function fourKnifeIsFourOfAKind(cards) {
  if (!cards || cards.length < 4) return false;
  return cards[0].rank === cards[1].rank &&
         cards[1].rank === cards[2].rank &&
         cards[2].rank === cards[3].rank;
}

function createFourKnifePlayer(id, name, isBot = false, isPaid = true) {
  return {
    id,
    name,
    isBot: !!isBot,
    paid: !!isPaid,
    chips: 0,
    currentBet: 0,
    totalInvested: 0,
    cards: [],
    front: [],
    back: [],
    frontHand: null,
    backHand: null,
    arranged: false,
    isFoul: false,
    folded: false,
    acted: false,
    isLeader: false,
    isFourOfAKind: false,
    isSweepWinner: false,
    isFrontWinner: false,
    isBackWinner: false,
    reward: 0,
    affectionDelta: 0
  };
}

/**
 * 创建四只刀对决游戏实例
 */
function createFourKnifeGame({
  id = 'fk_' + Date.now().toString(36),
  ownerId = 'p1',
  ownerName = '探险家',
  mode = 'pve', // 'pve' | 'pvp'
  entryFee = 100,
  maxBet = null,
  stepBots = false,
  players = null,
  botNames = ['海豹姬', '牌九老九', '贪玩海豹'],
  affConfig = null
} = {}) {
  let playerList = [];
  if (players && Array.isArray(players) && players.length) {
    playerList = players.map(p => createFourKnifePlayer(p.id, p.name, p.isBot, p.paid !== false));
  } else if (mode === 'pve') {
    // 1 真人 + 3 机器人
    playerList.push(createFourKnifePlayer(ownerId, ownerName, false, true));
    botNames.slice(0, 3).forEach((bName, idx) => {
      playerList.push(createFourKnifePlayer(`bot_${idx + 1}`, bName, true, true));
    });
  } else {
    playerList.push(createFourKnifePlayer(ownerId, ownerName, false, true));
  }

  const effectiveEntry = Math.max(10, Number(entryFee) || 100);
  const calculatedMaxBet = maxBet != null ? Number(maxBet) : (effectiveEntry * 1000);

  const game = {
    id,
    mode,
    ownerId,
    ownerName,
    status: 'waiting', // waiting | arranging | betting | showdown | finished
    phase: 'waiting',  // waiting | arrange | bet | showdown | finished
    entry: effectiveEntry,
    maxBet: calculatedMaxBet,
    stepBots: !!stepBots,
    affConfig: affConfig || { win: 5, loss: -10, second: 2 },
    pot: 0,
    carryPot: 0,
    round: 1,
    currentTurn: 0,
    highestBet: 0,
    minRaise: FOUR_KNIFE_MIN_RAISE,
    isRollover: false,
    players: playerList,
    deck: [],
    logs: ['四只刀牌桌已创建，等待发牌。'],
    lastAction: '',
    profileSettled: false,
    createdAt: Date.now(),
    updatedAt: Date.now()
  };

  // 如果开局已有2人以上，可直接发牌开局
  if (game.players.length >= 2) {
    startRound(game);
  }

  return game;
}

/**
 * 开启一轮新发牌（局）
 */
function startRound(game) {
  game.deck = fourKnifeDeck();
  game.status = 'arranging';
  game.phase = 'arrange';
  game.highestBet = 0;
  game.isRollover = false;
  game.pot = Math.max(0, game.pot || 0);
  game.carryPot = Math.max(0, game.carryPot || 0);
  game.logs.push(`第 ${game.round} 局开始！发牌并收取底注。`);

  game.players.forEach((p) => {
    p.cards = [game.deck.pop(), game.deck.pop(), game.deck.pop(), game.deck.pop()];
    p.front = [];
    p.back = [];
    p.frontHand = null;
    p.backHand = null;
    p.arranged = false;
    p.isFoul = false;
    p.folded = false;
    p.acted = false;
    p.currentBet = 0;
    p.isFourOfAKind = fourKnifeIsFourOfAKind(p.cards);
    p.isSweepWinner = false;
    p.isFrontWinner = false;
    p.isBackWinner = false;

    if (p.isLeader) {
      game.logs.push(`⭐ ${p.name} 为上一局平手领跑者，免收本局底注！`);
    } else {
      game.pot += game.entry;
      p.totalInvested = (p.totalInvested || 0) + game.entry;
    }
    p.isLeader = false;

    // AI 机器人秒级智能刁牌
    if (p.isBot) {
      const best = fourKnifeBestSplit(p.cards);
      p.front = [p.cards[best.frontIndexes[0]], p.cards[best.frontIndexes[1]]];
      p.back = [p.cards[best.backIndexes[0]], p.cards[best.backIndexes[1]]];
      p.frontHand = best.front;
      p.backHand = best.back;
      p.isFoul = best.isFoul;
      p.arranged = true;
    }
  });

  // 起手特殊牌型【四支刀】直接通吃决胜
  const instantFoak = game.players.find((p) => p.isFourOfAKind);
  if (instantFoak) {
    game.logs.push(`💥 ${instantFoak.name} 起手拿到神级特殊牌型【四支刀】（${instantFoak.cards[0].rank}×4），直接绝杀通吃彩池！`);
    instantWin(game, instantFoak);
  }
}

/**
 * 独赢通吃决胜处理
 */
function instantWin(game, winner) {
  game.status = 'finished';
  game.phase = 'finished';
  winner.isSweepWinner = true;
  const totalPrize = game.pot + game.carryPot;
  game.pot = 0;
  game.carryPot = 0;
  winner.reward = totalPrize;

  const affWin = (game.affConfig && game.affConfig.win != null) ? Number(game.affConfig.win) : 5;
  const affLoss = (game.affConfig && game.affConfig.loss != null) ? Number(game.affConfig.loss) : -10;

  game.players.forEach((p) => {
    if (p.isBot || !p.paid) return;
    const won = p.id === winner.id;
    const delta = won ? affWin : affLoss;
    const invested = p.totalInvested || game.entry;
    const profit = won ? totalPrize - invested : -invested;
    p.affectionDelta = delta;

    if (won) {
      game.logs.push(`🎉【结算】${p.name} 独占通吃！赢得全部彩池 ${totalPrize} 游戏币（净利润 +${profit}），好感度 +${delta}。`);
      game.lastAction = `【结算】${p.name} 独占通吃！赢得全部彩池 ${totalPrize} 游戏币，好感度 +${delta}。`;
    } else {
      game.logs.push(`💀【结算】${p.name} 淘汰出局！扣除总投入 ${invested} 游戏币，好感度 ${delta}。`);
    }
  });

  if (game.mode === 'pve') {
    const human = game.players.find((p) => !p.isBot);
    if (human && winner.id !== human.id) {
      game.logs.push(`💀 机器人 ${winner.name} 通吃，${human.name} 本局被淘汰出局。`);
    }
  }
}

/**
 * 玩家刁牌操作
 */
function arrangeHand(game, playerId, f1, f2) {
  const p = game.players.find((item) => item.id === playerId);
  if (!p) return { ok: false, msg: '你不在此牌桌上' };
  if (game.status !== 'arranging') return { ok: false, msg: '当前阶段不是刁牌阶段' };

  let split = null;
  if (f1 === '智能' || f1 === 'auto' || f1 == null) {
    split = fourKnifeBestSplit(p.cards);
  } else {
    const idx1 = Number(f1);
    const idx2 = Number(f2);
    if (isNaN(idx1) || isNaN(idx2) || idx1 < 0 || idx1 >= 4 || idx2 < 0 || idx2 >= 4 || idx1 === idx2) {
      return { ok: false, msg: '刁牌参数错误，请选择两张不同的前墩牌序号（0~3）' };
    }
    const allIdx = [0, 1, 2, 3];
    const backIdx = allIdx.filter((i) => i !== idx1 && i !== idx2);
    const front = fourKnifeEvalTwo(p.cards[idx1], p.cards[idx2]);
    const back = fourKnifeEvalTwo(p.cards[backIdx[0]], p.cards[backIdx[1]]);
    split = {
      frontIndexes: [idx1, idx2],
      backIndexes: backIdx,
      front,
      back,
      isFoul: fourKnifeIsFoul(front, back)
    };
  }

  p.front = [p.cards[split.frontIndexes[0]], p.cards[split.frontIndexes[1]]];
  p.back = [p.cards[split.backIndexes[0]], p.cards[split.backIndexes[1]]];
  p.cards = [p.front[0], p.front[1], p.back[0], p.back[1]];
  p.frontHand = split.front;
  p.backHand = split.back;
  p.isFoul = split.isFoul;
  p.arranged = true;

  game.logs.push(`${p.name} 已完成刁牌锁定（${p.isFoul ? '⚠️相公' : '✅合规'}）。`);

  // 检查是否全员刁牌就绪
  const allArranged = game.players.every((x) => x.arranged || x.folded);
  if (allArranged) {
    game.status = 'betting';
    game.phase = 'bet';
    game.currentTurn = 0;
    game.highestBet = 0;
    game.logs.push('所有玩家刁牌就绪，进入押注轮！');
    if (game.stepBots && game.players[game.currentTurn] && game.players[game.currentTurn].isBot) {
      // 保持当前回合，等待单步驱动
    } else {
      runBots(game);
    }
  }

  return { ok: true, isFoul: p.isFoul, frontHand: p.frontHand, backHand: p.backHand };
}

/**
 * 下注轮操作
 */
function placeBet(game, playerId, action, amount = 0) {
  if (game.status !== 'betting') return { ok: false, msg: '当前不是押注阶段' };
  const currentP = game.players[game.currentTurn];
  if (!currentP || currentP.id !== playerId) {
    return { ok: false, msg: `当前轮到 ${currentP ? currentP.name : '其他玩家'} 行动` };
  }

  const maxBetLimit = game.maxBet || (game.entry * 1000) || 100000;
  const op = String(action || '').toLowerCase();
  let msg = '';

  if (['弃牌', 'fold'].includes(op)) {
    currentP.folded = true;
    currentP.acted = true;
    msg = `${currentP.name} 选择了弃牌。`;

    if (game.mode === 'pve' && !currentP.isBot) {
      game.status = 'finished';
      game.phase = 'finished';
      game.isRollover = false;
      game.carryPot = 0;
      game.pot = 0;
      const affLoss = (game.affConfig && game.affConfig.loss != null) ? Number(game.affConfig.loss) : -10;
      const delta = affLoss;
      const invested = currentP.totalInvested || game.entry;
      currentP.affectionDelta = delta;
      msg = `💀【结算】${currentP.name} 弃牌认输（淘汰出局）！扣除投入 ${invested} 游戏币，好感度 ${delta}。`;
      game.lastAction = msg;
      game.logs.push(msg);
      return { ok: true, folded: true };
    }
  } else if (['过牌', 'check'].includes(op)) {
    if (currentP.currentBet < game.highestBet) {
      return { ok: false, msg: `当前最高注为 ${game.highestBet}，不能过牌，请跟注或弃牌` };
    }
    currentP.acted = true;
    msg = `${currentP.name} 过牌。`;
  } else if (['跟注', 'call'].includes(op)) {
    const targetBet = Math.min(maxBetLimit, game.highestBet);
    const diff = targetBet - currentP.currentBet;
    if (diff > 0) {
      game.pot += diff;
      currentP.currentBet = targetBet;
      currentP.totalInvested = (currentP.totalInvested || 0) + diff;
      msg = `${currentP.name} 跟注 ${diff}（当前总下注 ${currentP.currentBet}）。`;
    } else {
      msg = `${currentP.name} 过牌。`;
    }
    currentP.acted = true;
  } else if (['加注', 'raise'].includes(op)) {
    if (game.highestBet >= maxBetLimit) {
      return { ok: false, msg: `当前下注已达上限 ${maxBetLimit} 游戏币，无法继续加注` };
    }
    const addVal = Math.max(game.minRaise, Number(amount) || game.minRaise);
    let targetBet = game.highestBet + addVal;
    if (targetBet > maxBetLimit) targetBet = maxBetLimit;
    const diff = targetBet - currentP.currentBet;
    if (diff <= 0) {
      return { ok: false, msg: `加注金额过低或已达上限` };
    }
    game.pot += diff;
    currentP.currentBet = targetBet;
    currentP.totalInvested = (currentP.totalInvested || 0) + diff;
    game.highestBet = targetBet;
    currentP.acted = true;
    // 重置其他未弃牌玩家的 acted
    game.players.forEach((x) => {
      if (x.id !== currentP.id && !x.folded) x.acted = false;
    });
    msg = `${currentP.name} 加注到 ${targetBet}（追加投入 ${diff}）！`;
  } else if (['全押', 'allin', 'all-in'].includes(op)) {
    let targetBet = maxBetLimit;
    let diff = targetBet - currentP.currentBet;
    if (diff <= 0) {
      return { ok: false, msg: `当前下注已达上限 ${maxBetLimit} 游戏币` };
    }
    game.pot += diff;
    currentP.currentBet = targetBet;
    currentP.totalInvested = (currentP.totalInvested || 0) + diff;
    if (targetBet > game.highestBet) {
      game.highestBet = targetBet;
      game.players.forEach((x) => {
        if (x.id !== currentP.id && !x.folded) x.acted = false;
      });
    }
    currentP.acted = true;
    msg = `${currentP.name} 全押到 ${targetBet}（投入 ${diff}）！`;
  } else {
    return { ok: false, msg: '未知操作：支持 过牌、跟注、加注、全押、弃牌' };
  }

  game.lastAction = msg;
  game.logs.push(msg);

  // Capture this action before advanceTurn recursively executes the next bot.
  actionObserver.emit(game,currentP,op);
  advanceTurn(game);
  return { ok: true, msg };
}

/**
 * 推进押注轮次与比牌结算判定
 */
function advanceTurn(game) {
  const activePlayers = game.players.filter((p) => !p.folded);
  if (activePlayers.length <= 1) {
    const winner = activePlayers[0] || game.players[0];
    game.logs.push(`其余玩家全部弃牌，${winner.name} 独揽全场彩池！`);
    instantWin(game, winner);
    return;
  }

  let nextIdx = (game.currentTurn + 1) % game.players.length;
  let guard = 0;
  while (guard++ < game.players.length) {
    if (!game.players[nextIdx].folded) break;
    nextIdx = (nextIdx + 1) % game.players.length;
  }
  game.currentTurn = nextIdx;

  // 检查是否全员匹配注额且均已行动
  const roundComplete = game.players.every((p) => p.folded || (p.acted && p.currentBet === game.highestBet));
  if (roundComplete) {
    settleShowdown(game);
  } else {
    if (game.stepBots && game.players[game.currentTurn] && game.players[game.currentTurn].isBot) {
      // 保持当前轮，等待单步驱动
    } else {
      runBots(game);
    }
  }
}

/**
 * 驱动 AI 机器人自动下注（连环批量模式）
 */
function runBots(game) {
  let guard = 0;
  const maxBetLimit = game.maxBet || (game.entry * 1000) || 100000;
  while (game.status === 'betting' && guard++ < 15) {
    const p = game.players[game.currentTurn];
    if (!p || !p.isBot || p.folded) break;

    const frontScore = p.frontHand ? p.frontHand.score : 0;
    const backScore = p.backHand ? p.backHand.score : 0;
    const isStrong = (p.backHand && p.backHand.level >= 3) || (backScore >= 8 && frontScore >= 6);
    const isMedium = backScore >= 5;

    const diff = game.highestBet - p.currentBet;
    if (diff === 0) {
      if (isStrong && game.highestBet < maxBetLimit && Math.random() < 0.4) {
        placeBet(game, p.id, '加注', 50);
      } else {
        placeBet(game, p.id, '过牌');
      }
    } else {
      if (isStrong) {
        placeBet(game, p.id, '跟注');
      } else if (isMedium) {
        if (diff <= 100) placeBet(game, p.id, '跟注');
        else placeBet(game, p.id, '弃牌');
      } else {
        if (diff <= 50) placeBet(game, p.id, '跟注');
        else placeBet(game, p.id, '弃牌');
      }
    }
  }
}

/**
 * 驱动当前轮到的单个 AI 机器人进行一次下注决策（单步模式，支持界面 2-3s 平滑停顿）
 */
function stepOneBot(game) {
  if (game.status !== 'betting') return { ok: false, msg: '当前不是押注阶段' };
  const p = game.players[game.currentTurn];
  if (!p || !p.isBot || p.folded) {
    return { ok: false, msg: '当前轮到非机器人或已弃牌玩家' };
  }

  const frontScore = p.frontHand ? p.frontHand.score : 0;
  const backScore = p.backHand ? p.backHand.score : 0;
  const isStrong = (p.backHand && p.backHand.level >= 3) || (backScore >= 8 && frontScore >= 6);
  const isMedium = backScore >= 5;
  const maxBetLimit = game.maxBet || (game.entry * 1000) || 100000;

  const diff = game.highestBet - p.currentBet;
  let res = null;
  if (diff === 0) {
    if (isStrong && game.highestBet < maxBetLimit && Math.random() < 0.4) {
      res = placeBet(game, p.id, '加注', 50);
    } else {
      res = placeBet(game, p.id, '过牌');
    }
  } else {
    if (isStrong) {
      res = placeBet(game, p.id, '跟注');
    } else if (isMedium) {
      if (diff <= 100) res = placeBet(game, p.id, '跟注');
      else res = placeBet(game, p.id, '弃牌');
    } else {
      if (diff <= 50) res = placeBet(game, p.id, '跟注');
      else res = placeBet(game, p.id, '弃牌');
    }
  }
  return res || { ok: true };
}

/**
 * 摊牌结算 (Showdown)
 */
function settleShowdown(game) {
  game.status = 'showdown';
  game.phase = 'showdown';

  const validPlayers = game.players.filter((p) => !p.folded && !p.isFoul);
  if (!validPlayers.length) {
    if (game.mode === 'pve') {
      game.isRollover = false;
      game.carryPot = 0;
      game.pot = 0;
      game.status = 'finished';
      game.phase = 'finished';
      const human = game.players.find((p) => !p.isBot);
      if (human && human.paid) {
        const affLoss = (game.affConfig && game.affConfig.loss != null) ? Number(game.affConfig.loss) : -10;
        const delta = affLoss;
        const invested = human.totalInvested || game.entry;
        human.affectionDelta = delta;
        game.logs.push(`💀【结算】全场弃牌或相公违规，${human.name} 淘汰出局！扣除投入 ${invested} 游戏币，好感度 ${delta}。`);
      }
      return;
    }
    game.isRollover = true;
    game.carryPot += game.pot;
    game.pot = 0;
    game.logs.push('全部玩家弃牌或相公违规，本局无人胜出，彩池全额滚存至下一局！');
    return;
  }

  // 1. 决出前墩胜者
  let bestFront = validPlayers[0].frontHand;
  validPlayers.forEach((p) => {
    if (fourKnifeCompareTwo(p.frontHand, bestFront) > 0) bestFront = p.frontHand;
  });
  const W_front = validPlayers.filter((p) => fourKnifeCompareTwo(p.frontHand, bestFront) === 0);
  W_front.forEach((p) => { p.isFrontWinner = true; });

  // 2. 决出后墩胜者
  let bestBack = validPlayers[0].backHand;
  validPlayers.forEach((p) => {
    if (fourKnifeCompareTwo(p.backHand, bestBack) > 0) bestBack = p.backHand;
  });
  const W_back = validPlayers.filter((p) => fourKnifeCompareTwo(p.backHand, bestBack) === 0);
  W_back.forEach((p) => { p.isBackWinner = true; });

  // 3. 判定独赢通吃（前后双赢且唯一）
  const isSingleSweep = W_front.length === 1 && W_back.length === 1 && W_front[0].id === W_back[0].id;

  if (isSingleSweep) {
    const winner = W_front[0];
    winner.isSweepWinner = true;
    const totalPrize = game.pot + game.carryPot;
    game.pot = 0;
    game.carryPot = 0;
    game.isRollover = false;
    game.status = 'finished';
    game.phase = 'finished';
    winner.reward = totalPrize;

    game.logs.push(`🏆 独赢通吃！${winner.name} 前后双赢（前墩 ${winner.frontHand.text}，后墩 ${winner.backHand.text}），独揽彩池共 ${totalPrize} 游戏币！`);

    const affWin = (game.affConfig && game.affConfig.win != null) ? Number(game.affConfig.win) : 5;
    const affLoss = (game.affConfig && game.affConfig.loss != null) ? Number(game.affConfig.loss) : -10;

    game.players.forEach((p) => {
      if (p.isBot || !p.paid) return;
      const won = p.id === winner.id;
      const delta = won ? affWin : affLoss;
      const invested = p.totalInvested || game.entry;
      const profit = won ? totalPrize - invested : -invested;
      p.affectionDelta = delta;

      if (won) {
        game.logs.push(`🎉【结算】${p.name} 独赢通吃！获得 ${totalPrize} 游戏币（净利润 +${profit}），好感度 +${delta}。`);
        game.lastAction = `【结算】${p.name} 独赢通吃！获得 ${totalPrize} 游戏币，好感度 +${delta}。`;
      } else {
        game.logs.push(`💀【结算】${p.name} 淘汰出局！扣除投入 ${invested} 游戏币，好感度 ${delta}。`);
      }
    });

    if (game.mode === 'pve') {
      const human = game.players.find((p) => !p.isBot);
      if (human && winner.id !== human.id) {
        game.logs.push(`💀 ${winner.name} 独赢通吃！${human.name} 本局落败淘汰出局。`);
      }
    }
  } else {
    // 平手无人双赢
    const human = game.players.find((p) => !p.isBot);
    const isHumanTied = human && !human.folded && !human.isFoul && (human.isFrontWinner || human.isBackWinner);

    if (game.mode === 'pve' && !isHumanTied) {
      // 人机模式下，人类玩家未拿墩直接淘汰出局
      game.isRollover = false;
      game.carryPot = 0;
      game.pot = 0;
      game.status = 'finished';
      game.phase = 'finished';

      const frontLeaderNames = W_front.map((p) => p.name).join('、');
      const backLeaderNames = W_back.map((p) => p.name).join('、');
      game.logs.push(`⚖️ 本局前墩领先：${frontLeaderNames}（${bestFront.text}），后墩领先：${backLeaderNames}（${bestBack.text}）。`);

      if (human && human.paid) {
        const affLoss = (game.affConfig && game.affConfig.loss != null) ? Number(game.affConfig.loss) : -10;
        const delta = affLoss;
        const invested = human.totalInvested || game.entry;
        human.affectionDelta = delta;
        game.logs.push(`💀【结算】${human.name} 未能取得前后任意一墩（已被淘汰出局）！扣除投入 ${invested} 游戏币，好感度 ${delta}。`);
        game.lastAction = `【结算】${human.name} 淘汰出局！扣除投入 ${invested} 游戏币，好感度 ${delta}。`;
      }
    } else {
      // 平局滚存进入延长赛
      game.isRollover = true;
      game.carryPot += game.pot;
      game.pot = 0;
      const leaderIds = new Set(W_front.concat(W_back).map((p) => p.id));
      game.players.forEach((p) => {
        p.isLeader = leaderIds.has(p.id);
      });

      const frontLeaderNames = W_front.map((p) => p.name).join('、');
      const backLeaderNames = W_back.map((p) => p.name).join('、');
      game.logs.push(`⚖️ 本局无人双赢平手！前墩领先：${frontLeaderNames}（${bestFront.text}），后墩领先：${backLeaderNames}（${bestBack.text}）。`);
      game.logs.push(`🔥 彩池 ${game.carryPot} 游戏币全额滚存！领跑者下局免底注，点击【进入延长赛】继续争夺！`);
    }
  }
}

/**
 * 推进下一局（延长赛）
 */
function nextRound(game, playerId) {
  if (game.status !== 'showdown' && game.status !== 'finished') {
    return { ok: false, msg: '对局尚未结算完毕' };
  }
  if (!game.isRollover && game.status === 'finished') {
    return { ok: false, msg: '上一局已有玩家独赢结束，请重新开局' };
  }

  game.round += 1;
  startRound(game);
  return { ok: true };
}

/**
 * 重新开局对决
 */
function restartGame(game, playerId, playerName, botNames) {
  return createFourKnifeGame({
    id: game.id,
    ownerId: playerId,
    ownerName: playerName,
    mode: game.mode,
    entryFee: game.entry,
    botNames
  });
}

/**
 * 对外脱敏状态生成
 */
function sanitizeForClient(game, viewerId) {
  const isShowdown = game.status === 'showdown' || game.status === 'finished';
  const viewer = game.players.find((p) => p.id === viewerId);

  return {
    id: game.id,
    mode: game.mode,
    status: game.status,
    phase: game.phase,
    entry: game.entry,
    pot: game.pot,
    carryPot: game.carryPot,
    round: game.round,
    currentTurn: game.currentTurn,
    currentTurnPlayerId: game.players[game.currentTurn] ? game.players[game.currentTurn].id : '',
    highestBet: game.highestBet,
    minRaise: game.minRaise,
    maxBet: game.maxBet || (game.entry * 1000) || 100000,
    stepBots: !!game.stepBots,
    affConfig: game.affConfig || { win: 5, loss: -10, second: 2 },
    isRollover: game.isRollover,
    lastAction: game.lastAction || (game.logs.length ? game.logs[game.logs.length - 1] : ''),
    logs: game.logs.slice(-30),
    viewerArranged: viewer ? !!viewer.arranged : false,
    seats: game.players.map((p, idx) => {
      const isMe = p.id === viewerId;
      const reveal = isShowdown || isMe;
      return {
        id: p.id,
        name: p.name,
        isBot: p.isBot,
        isTurn: game.status === 'betting' && game.currentTurn === idx,
        isSelf: isMe,
        chips: p.chips,
        currentBet: p.currentBet,
        totalInvested: p.totalInvested,
        folded: p.folded,
        arranged: p.arranged,
        isFoul: reveal ? p.isFoul : false,
        isLeader: p.isLeader,
        isFourOfAKind: reveal ? p.isFourOfAKind : false,
        isSweepWinner: p.isSweepWinner,
        isFrontWinner: p.isFrontWinner,
        isBackWinner: p.isBackWinner,
        cards: reveal ? p.cards : (p.cards || []).map(() => null),
        front: reveal ? p.front : (p.front || []).map(() => null),
        back: reveal ? p.back : (p.back || []).map(() => null),
        frontHand: reveal ? p.frontHand : null,
        backHand: reveal ? p.backHand : null,
        affectionDelta: p.affectionDelta || 0,
        reward: p.reward || 0
      };
    })
  };
}

// 单机练习场内存存储池
const singleFourKnifeGames = new Map();

function getOrCreateSingleGame(playerId, playerName, botNames = ['海豹姬', '牌九老九', '贪玩海豹'], affConfig = null) {
  let game = singleFourKnifeGames.get(playerId);
  if (!game) {
    game = createFourKnifeGame({
      ownerId: playerId,
      ownerName: playerName,
      mode: 'pve',
      entryFee: 100,
      stepBots: true,
      botNames,
      affConfig
    });
    singleFourKnifeGames.set(playerId, game);
  }
  return game;
}

module.exports = {
  observeActions:actionObserver.observeActions,
  FOUR_KNIFE_MAX_BET,
  FOUR_KNIFE_MIN_RAISE,
  makeCard,
  fourKnifeDeck,
  fourKnifeEvalTwo,
  fourKnifeCompareTwo,
  fourKnifeIsFoul,
  fourKnifeFindSplits,
  fourKnifeBestSplit,
  fourKnifeIsFourOfAKind,
  createFourKnifePlayer,
  createFourKnifeGame,
  startRound,
  arrangeHand,
  placeBet,
  runBots,
  stepOneBot,
  advanceTurn,
  settleShowdown,
  nextRound,
  restartGame,
  sanitizeForClient,
  singleFourKnifeGames,
  getOrCreateSingleGame
};
