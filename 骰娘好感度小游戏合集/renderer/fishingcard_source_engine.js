'use strict';
const crypto = require('node:crypto');
const { createRulesRuntime, sourceHash } = require('./source_rules_runtime');
const singleGames = new Map(), runtimes = new WeakMap();
const rounds = { single: 1, short: 3, medium: 6, long: 12, '单局': 1, '短时': 3, '中时': 6, '长时': 12 };
function createFishingCardGame(config = {}) {
  const players = config.players || [];
  if (players.length !== 4 || new Set(players.map(p => p.id)).size !== 4) throw new Error('福建钓鱼牌需要4个不同席位');
  const runtime = createRulesRuntime({ random: config.random, botIds: players.filter(p => p.isBot).map(p => p.id), affection: config.affConfig });
  const room = runtime.api.fishCardCreateRoom(players[0].id, players[0].name, players[0].paid !== false, config.isSingle ? 'pve' : 'pvp');
  room.players = players.map(p => runtime.api.fishCardPlayer(p.id, p.name, p.isBot, p.paid !== false));
  room.maxRounds = rounds[config.modeKey || config.mode] || 1;
  Object.assign(room, { id: config.id || crypto.randomBytes(8).toString('hex'), isSingle: !!config.isSingle,
    sourceHash, ownerId: config.ownerId || players[0].id, affConfig: config.affConfig || {}, profileSettled: false });
  Object.defineProperties(room, { state: { get() { return this.status; } }, entryFee: { get() { return this.entry; } } });
  for (const p of players.filter(p => !p.isBot)) runtime.seedProfile(p);
  runtimes.set(room, runtime);
  runtime.api.fishCardStartRound(room);
  stepBots(room);
  return room;
}
function result(error) { return error ? { ok: false, error } : { ok: true }; }
function stepGame(room, playerId, action, params = {}) {
  const api = runtimes.get(room).api;
  const actor = room.players.find(p => p.id === playerId);
  if (!actor) return result('你不在本局席位中');
  if (action === 'next_round') {
    if (room.status !== 'round_result') return result('当前不在局间结算阶段');
    if (playerId !== room.ownerId) return result('请房主开始下一局');
    api.fishCardStartRound(room); return result('');
  }
  if (room.status === 'dealing') {
    if (action === 'dealer_draw') return result(api.fishCardDealerDraw(room, playerId));
    if (action !== 'deal' || room.phase !== 'choose_piles') return result('请先完成抽牌与分牌');
    if (room.players[room.deal.distributor].id !== playerId) return result('请等待分牌玩家选择牌堆');
    const selected = Array.isArray(params.selected) ? params.selected : [];
    const order = Array.isArray(params.order) ? params.order : [1, 2, 3, 4, 5, 6];
    if (selected.some(x => !Number.isInteger(x)) || order.some(x => !Number.isInteger(x))) return result('牌堆编号必须是整数');
    return result(api.fishCardFinishDeal(room, room.deal.distributor, selected, order, 3, [0, 1, 2, 3], '左→右'));
  }
  if (room.status !== 'playing') return result('本局已经结束或尚未开始');
  if (room.players[room.turn].id !== playerId) return result('还没轮到你行动');
  if (action === 'draw') return result(api.fishCardDraw(room, playerId));
  if (!['eat', 'play', 'discard'].includes(action)) return result('未知操作：' + action);
  if (room.phase !== 'action') return result('已经出牌，请先手动摸牌');
  if (!Number.isInteger(params.cardIndex)) return result('请选择有效手牌');
  return result(api.fishCardPlay(room, playerId, params.cardIndex, action !== 'eat'));
}
function stepBots(room) {
  const api = runtimes.get(room).api;
  for (let guard = 0; guard < 8 && room.status === 'dealing'; guard++) {
    const p = room.phase === 'dealer_draw'
      ? room.players[room.round === 0 ? room.deal.dealerDraws.length : room.loserIndex ?? 0]
      : room.players[room.deal.distributor];
    if (!p || !p.isBot) break;
    const error = room.phase === 'dealer_draw' ? api.fishCardDealerDraw(room, p.id)
      : api.fishCardFinishDeal(room, room.deal.distributor, [0, 1, 2, 3], [1, 2, 3, 4, 5, 6], 3, [0, 1, 2, 3], '左→右');
    if (error) throw new Error(error);
  }
  if (room.status === 'playing' && room.players[room.turn].isBot) api.fishCardRunBots(room);
}
function sanitizeForClient(room, observerId) {
  const own = room.players.find(p => p.id === observerId), deal = room.deal || {};
  const dealer = room.status === 'dealing' ? (room.phase === 'dealer_draw'
    ? room.players[room.round === 0 ? deal.dealerDraws.length : room.loserIndex ?? 0]
    : room.players[deal.distributor]) : null;
  const current = dealer || room.players[room.turn];
  return { id: room.id, gameType: 'fishingCard', status: room.status, phase: room.phase, isSingle: room.isSingle,
    sourceHash, entryFee: room.isSingle ? 0 : room.entry, round: room.round, totalRounds: room.maxRounds,
    currentTurn: current?.name || '', currentPlayerId: current?.id || null,
    isMyTurn: !!own && current === own && ['playing', 'dealing'].includes(room.status),
    publicPool: room.publicPool, deckCount: room.drawPile.length, scent: room.scent,
    deal: { distributorId: room.players[deal.distributor]?.id || null, dealerDraws: deal.dealerDraws || [],
      piles: (deal.piles || []).map((p, i) => ({ index: i, count: p.length })),
      selected: deal.selected || [], order: deal.order || [], revealed: deal.revealed || [], logs: deal.logs || [] },
    players: room.players.map(p => ({ id: p.id, name: p.name, isBot: p.isBot, isSelf: p.id === observerId, guest: !p.paid,
      hand: p.id === observerId || room.status === 'finished' ? p.hand : p.hand.map(() => null),
      eaten: p.scoreArea, score: p.totalScore, roundScore: p.roundScore, cardsEaten: p.cardsEaten, rank: p.rank || 0 })),
    winner: room.status === 'finished' ? room.players.slice().sort((a, b) => b.totalScore - a.totalScore)[0].name : null,
    logs: [...(deal.logs || []), ...room.logs].slice(-60) };
}
function settleGame(room) {
  if (room.status !== 'finished') return null;
  const runtime = runtimes.get(room), out = { coins: {}, affection: {}, profileStats: {} };
  for (const p of room.players.filter(p => !p.isBot && p.paid)) {
    out.coins[p.id] = p.reward || 0; out.affection[p.id] = p.affectionDelta || 0;
    out.profileStats[p.id] = runtime.profile(p.id).stats.fishingCard;
  }
  return out;
}
function getOrCreateSingleGame(playerId, playerName, botNames = [], affConfig = {}) {
  if (!singleGames.has(playerId)) singleGames.set(playerId, createFishingCardGame({ id: 'fishingCard_single_' + playerId,
    isSingle: true, affConfig, players: [{ id: playerId, name: playerName, isBot: false },
      ...Array.from({ length: 3 }, (_, i) => ({ id: 'fish_bot_' + i, name: botNames[i] || '牌友' + (i + 1), isBot: true }))] }));
  return singleGames.get(playerId);
}
const stateTools=require('./tabletop_runtime_state');
function exportState(game){const runtime=runtimes.get(game);return stateTools.clone({game,runtime:stateTools.captureRuntime(runtime)});}
function restoreState(snapshot){const game=stateTools.clone(snapshot.game),runtime=stateTools.restoreRuntime(snapshot.runtime,game);runtimes.set(game,runtime);return stateTools.attachRoomAliases(game);}
function getRulesRuntime(game){return runtimes.get(game);}
module.exports={exportState,restoreState,getRulesRuntime, createFishingCardGame, stepGame, stepBots, sanitizeForClient, settleGame, getOrCreateSingleGame, singleGames };
