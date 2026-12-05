'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fourknifeEngine = require('../renderer/fourknife_engine.js');

test('四只刀 Web 引擎: 基础牌型与比较判定', () => {
  const { makeCard, fourKnifeEvalTwo, fourKnifeCompareTwo, fourKnifeIsFoul } = fourknifeEngine;

  // 1. 对子 (Level 4)
  const pairA = fourKnifeEvalTwo(makeCard('S', 'A'), makeCard('H', 'A'));
  const pairK = fourKnifeEvalTwo(makeCard('S', 'K'), makeCard('D', 'K'));
  const pair2 = fourKnifeEvalTwo(makeCard('C', '2'), makeCard('D', '2'));

  assert.equal(pairA.level, 4);
  assert.equal(pairA.score, 114);
  assert.equal(fourKnifeCompareTwo(pairA, pairK), 1, '对A 大于 对K');
  assert.equal(fourKnifeCompareTwo(pairK, pair2), 1, '对K 大于 对2');

  // 2. 罗梭 (Level 3)
  const luo1 = fourKnifeEvalTwo(makeCard('S', 'J'), makeCard('H', 'Q'));
  const luo2 = fourKnifeEvalTwo(makeCard('D', 'K'), makeCard('C', 'J'));
  assert.equal(luo1.level, 3);
  assert.equal(luo2.level, 3);
  assert.equal(fourKnifeCompareTwo(luo1, luo2), 0, '所有罗梭等大互比平手');
  assert.equal(fourKnifeCompareTwo(pair2, luo1), 1, '对子 大于 罗梭');

  // 3. 点数牌 (Level 2)
  const pts9_5 = fourKnifeEvalTwo(makeCard('S', '9'), makeCard('H', 'K')); // 9 + 0.5 = 9.5
  const pts8_5 = fourKnifeEvalTwo(makeCard('S', '8'), makeCard('D', 'Q')); // 8 + 0.5 = 8.5
  const pts0 = fourKnifeEvalTwo(makeCard('S', '10'), makeCard('H', '10')); // 10+10 对子!
  assert.equal(pts0.level, 4, '两张10是对子而非0点');
  assert.equal(pts9_5.level, 2);
  assert.equal(pts9_5.score, 9.5);
  assert.equal(fourKnifeCompareTwo(luo1, pts9_5), 1, '罗梭 大于 9.5点');
  assert.equal(fourKnifeCompareTwo(pts9_5, pts8_5), 1, '9.5点 大于 8.5点');

  // 4. 相公判定
  assert.equal(fourKnifeIsFoul(pts9_5, pairA), false, '后墩对A，前墩9.5点 -> 合规');
  assert.equal(fourKnifeIsFoul(pairA, pts9_5), true, '后墩9.5点，前墩对A -> 相公违规');
});

test('四只刀 Web 引擎: 智能刁牌算法', () => {
  const { makeCard, fourKnifeBestSplit, fourKnifeIsFourOfAKind } = fourknifeEngine;

  // 手牌：♠A, ♥A, ♦K, ♣9 (对A + 9.5点)
  const cards = [makeCard('S', 'A'), makeCard('H', 'A'), makeCard('D', 'K'), makeCard('C', '9')];
  const best = fourKnifeBestSplit(cards);

  assert.equal(best.isFoul, false, '智能刁牌绝不能相公');
  assert.equal(best.back.level, 4, '后墩应为对A');
  assert.equal(best.front.score, 9.5, '前墩应为9.5点');

  // 四支刀起手检测
  const foakCards = [makeCard('S', '7'), makeCard('H', '7'), makeCard('D', '7'), makeCard('C', '7')];
  assert.equal(fourKnifeIsFourOfAKind(foakCards), true, '4张7为四支刀');
});

test('四只刀 Web 引擎: 单机人机对决完整流程 (发牌->刁牌->押注->比牌)', () => {
  const { createFourKnifeGame, arrangeHand, placeBet, sanitizeForClient } = fourknifeEngine;

  // 创建单机游戏：1真人 + 3AI
  const game = createFourKnifeGame({
    ownerId: 'player_air',
    ownerName: 'Air',
    mode: 'pve',
    entryFee: 100
  });

  assert.equal(game.players.length, 4, '应有4名玩家（1真人+3AI）');
  assert.equal(game.status, 'arranging', '初始应处于发牌刁牌阶段');
  assert.equal(game.pot, 400, '4人收取底注共400币');
  assert.equal(game.players[0].cards.length, 4, '真人应获得4张手牌');

  // AI 应该已经自动完成刁牌
  assert.equal(game.players[1].arranged, true, 'AI 1 应已完成刁牌');
  assert.equal(game.players[2].arranged, true, 'AI 2 应已完成刁牌');
  assert.equal(game.players[3].arranged, true, 'AI 3 应已完成刁牌');
  assert.equal(game.players[0].arranged, false, '真人等待自主刁牌');

  // 验证脱敏数据：未比牌时对手手牌必须对真人脱敏为 null
  const clientView1 = sanitizeForClient(game, 'player_air');
  assert.ok(clientView1.seats[0].cards[0] !== null, '真人应能看自己的手牌');
  assert.equal(clientView1.seats[1].cards[0], null, 'AI 1 手牌必须为 null');

  // 真人执行智能一键刁牌
  const arrRes = arrangeHand(game, 'player_air', '智能');
  assert.equal(arrRes.ok, true);
  assert.equal(game.players[0].arranged, true);
  assert.equal(game.status, 'betting', '全员刁牌后进入押注阶段');

  // 真人行动：过牌
  if (game.currentTurn === 0) {
    const betRes = placeBet(game, 'player_air', '过牌');
    assert.equal(betRes.ok, true);
  }

  // 验证对局最终结算或轮转
  assert.ok(['betting', 'showdown', 'finished'].includes(game.status));
});
