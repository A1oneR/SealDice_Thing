'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const engine = require('../renderer/fishingcard_engine');
const { createRulesRuntime } = require('../renderer/source_rules_runtime');
const players = [{ id: 'human', name: '玩家', isBot: false }, ...Array.from({ length: 3 }, (_, i) => ({ id: 'bot' + i, name: '牌友' + i, isBot: true }))];
function rng(seed = 5678) { return () => ((seed = Math.imul(seed, 1664525) + 1013904223 | 0) >>> 0) / 4294967296; }
function create(config = {}) { return engine.createFishingCardGame({ players, isSingle: true, random: rng(), ...config }); }
function countCards(g) { return [...g.drawPile, ...g.publicPool, ...g.players.flatMap(p => [...p.hand, ...p.scoreArea])]; }
test('56张牌守恒、20张摸牌堆、四人五张手牌、异色同字与组合积分', () => {
  const g = create(), all = countCards(g), api = createRulesRuntime().api;
  assert.equal(all.length, 56); assert.equal(new Set(all.map(c => c.id)).size, 56);
  assert.equal(g.drawPile.length, 20); assert.equal(g.publicPool.length, 16);
  assert.ok(g.players.every(p => p.hand.length === 5));
  const deck = api.fishCardCreateDeck();
  const a = deck.find(c => c.text === '红帅'), b = deck.find(c => c.text === '黑将');
  assert.equal(api.fishCardCanEat(a, b), true); assert.equal(api.fishCardCanEat(a, a), false);
  assert.equal(deck.find(c => c.rank === '卒').point, 8);
  const scoreArea = ['红帅', '黑将', '红仕', '黑士', '红相', '黑象'].map(text => deck.find(c => c.text === text));
  assert.equal(api.fishCardScorePlayer({ scoreArea }), 200);
});
test('出牌后必须手动摸牌；重复出牌、越权、非法编号均不修改状态', () => {
  const g = create(); assert.ok(engine.stepGame(g, 'human', 'discard', { cardIndex: 0 }).ok);
  assert.equal(g.phase, 'draw'); assert.equal(g.turn, 0);
  const snapshot = JSON.stringify(g);
  for (const [id, action, params] of [['human', 'discard', { cardIndex: 0 }], ['bot0', 'draw', {}], ['human', 'eat', { cardIndex: 999 }]]) {
    assert.equal(engine.stepGame(g, id, action, params).ok, false); assert.equal(JSON.stringify(g), snapshot);
  }
  assert.ok(engine.stepGame(g, 'human', 'draw', {}).ok); assert.equal(g.turn, 3);
  engine.stepBots(g); assert.equal(g.turn, 0); assert.equal(countCards(g).length, 56);
});
test('单局和3/6/12局都可完整结束；牌数和积分保持守恒', () => {
  for (const [mode, expectedRounds] of [['single', 1], ['short', 3], ['medium', 6], ['long', 12]]) {
    const g = create({ mode });
    for (let guard = 0; guard < 1000 && g.status !== 'finished'; guard++) {
      if (g.status === 'round_result') assert.ok(engine.stepGame(g, 'human', 'next_round').ok);
      else if (g.phase === 'action') assert.ok(engine.stepGame(g, 'human', 'discard', { cardIndex: 0 }).ok);
      else assert.ok(engine.stepGame(g, 'human', 'draw').ok);
      engine.stepBots(g);
      assert.equal(countCards(g).length, 56);
    }
    assert.equal(g.status, 'finished'); assert.equal(g.round, expectedRounds);
    const final = engine.settleGame(g);
    assert.equal(final.profileStats.human.plays, 1); assert.equal(final.profileStats.human.fishingCardRounds, expectedRounds);
  }
});
test('联机抽牌定庄、选堆排列校验、分牌者权限和私密牌堆脱敏', () => {
  const g = create({ isSingle: false, players: players.map(p => ({ ...p, isBot: false })) });
  assert.equal(g.status, 'dealing');
  for (const p of g.players) assert.ok(engine.stepGame(g, p.id, 'dealer_draw').ok);
  assert.equal(g.phase, 'choose_piles');
  const distributorId = g.players[g.deal.distributor].id;
  const invalid = engine.stepGame(g, distributorId, 'deal', { selected: [0, 0, 1, 2] });
  assert.equal(invalid.ok, false); assert.equal(g.status, 'dealing');
  const safe = engine.sanitizeForClient(g, distributorId);
  assert.ok(safe.deal.piles.every(p => p.cards === undefined)); assert.equal(safe.drawPile, undefined);
  assert.ok(engine.stepGame(g, distributorId, 'deal', { selected: [0, 2, 4, 6], order: [6, 5, 4, 3, 2, 1] }).ok);
  assert.equal(g.status, 'playing'); assert.equal(new Set(countCards(g).map(c => c.id)).size, 56);
  const observer = engine.sanitizeForClient(g, 'spectator');
  assert.equal(observer.isMyTurn, false); assert.ok(observer.players.every(p => p.hand.every(c => c === null)));
});
