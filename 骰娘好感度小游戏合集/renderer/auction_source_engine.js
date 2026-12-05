'use strict';
const { createRulesRuntime } = require('./source_rules_runtime');
const contexts = new WeakMap(), singleGames = new Map();
const clone = value => JSON.parse(JSON.stringify(value));
const catalogue = createRulesRuntime().api;
const assistants = clone(catalogue.auctionAssistantList()), venues = clone(catalogue.auctionVenueList());

function createAuctionGame(cfg = {}) {
  const seats = cfg.players || [{ id: cfg.p1Id || cfg.ownerId || 'human', name: cfg.p1Name || cfg.ownerName || '玩家', isBot: false }];
  if (new Set(seats.map(p => p.id)).size !== seats.length || seats.filter(p => !p.isBot).length > 5 || seats.length > 8) throw new Error('竞拍最多五位真人、八个席位，需预留至少三位Bot');
  const owner = seats.find(p => p.id === (cfg.ownerId || cfg.p1Id)) || seats.find(p => !p.isBot);
  if (!owner) throw new Error('竞拍需要真人房主');
  const runtime = createRulesRuntime({ random: cfg.random, botIds: seats.filter(p => p.isBot).map(p => p.id), affection: cfg.affConfig });
  const api = runtime.api;
  const assistant = api.auctionNormalizeAssistant(cfg.assistant || owner.assistant || '加布里埃拉');
  const venue = api.auctionVenueName(cfg.venue || cfg.modeKey || cfg.mode) || '新手仓';
  if (!assistant) throw new Error('请选择有效的竞拍助手');
  const game = api.createAuctionRoom(owner.id, owner.name, owner.paid !== false, assistant, venue, cfg.isSingle ? 'solo' : 'multiplayer');
  game.players = seats.map((p, i) => api.auctionPlayer(p.id, p.name, !!p.isBot, p.paid !== false, p.assistant || assistant, i));
  for (const p of game.players.filter(p => !p.isBot)) runtime.seedProfile(p, { coins: Number(p.coins ?? 1000000) });
  game.id = cfg.id || cfg.roomId || 'auction_' + owner.id; game.isSingle = !!cfg.isSingle; game.entryFee = 0;
  game.modeKey = venue; game.sourceHash = runtime.sourceHash;
  Object.defineProperty(game, 'state', { get: () => game.status });
  contexts.set(game, { runtime, before: null });
  const error = api.auctionStart(game); if (error) throw new Error(error);
  return game;
}
function getOrCreateSingleGame(id, name, botNames, affConfig, venue) {
  if (!singleGames.has(id)) singleGames.set(id, createAuctionGame({ id: 'auction_single_' + id, p1Id: id, p1Name: name, isSingle: true, affConfig, venue }));
  return singleGames.get(id);
}
function stepGame(game, actorId, action, body = {}) {
  const ctx = contexts.get(game), p = game.players.find(p => p.id === actorId && !p.isBot);
  if (!ctx || !p) return { ok: false, error: '你不在有效竞拍席位中' };
  const api = ctx.runtime.api;
  if (['restart', 'switch_mode', 'change_mode', 'configure'].includes(action)) {
    if (!game.isSingle || actorId !== game.ownerId) return { ok: false, error: '仅单人练习可以随时重新选择助手和场地' };
    const assistant = body.assistant || p.assistant, venue = body.venue || body.modeKey || body.mode || game.venue;
    if (!api.auctionNormalizeAssistant(assistant) || !api.auctionVenueName(venue)) return { ok: false, error: '未知助手或场地' };
    const next = createAuctionGame({ id: game.id, ownerId: actorId, players: [{ id: actorId, name: p.name, isBot: false }], isSingle: true, assistant, venue });
    singleGames.set(actorId, next);
    // Keep the router's game reference and move its private context with it.
    for (const key of Object.keys(game)) delete game[key]; Object.assign(game, next); contexts.set(game, contexts.get(next)); singleGames.set(actorId, game);
    return { ok: true };
  }
  let error;
  switch (action) {
    case 'bid': error = api.auctionPlaceBid(game, actorId, body.amount); break;
    case 'confirm': error = api.auctionConfirmBid(game, actorId); break;
    case 'withdraw': error = api.auctionWithdrawBid(game, actorId); break;
    case 'pass': error = api.auctionPass(game, actorId); break;
    case 'explore': error = api.auctionExploreCell(game, actorId, body.cell || body.coordinate || body.target, body.row); break;
    case 'tool': case 'use_tool': error = api.auctionUseTool(game, actorId, body.tool || body.item, body.cell || body.target); break;
    case 'skill': case 'use_skill': error = api.auctionUseSkill(game, actorId); break;
    default: return { ok: false, error: '未知竞拍操作' };
  }
  return error ? { ok: false, error } : { ok: true };
}
function stepBots(game) {
  const api = contexts.get(game).runtime.api;
  if (game.status === 'playing') { api.auctionRunBots(game); api.auctionAdvance(game); }
}
function sanitizeForClient(game, viewerId) {
  const api = contexts.get(game).runtime.api, scene = clone(api.auctionRoomView(game, viewerId, '', true).auctionScene);
  const viewer = game.players.find(p => p.id === viewerId && !p.isBot);
  scene.players.forEach((p, i) => { p.id = game.players[i].id; });
  return { ...scene, id: game.id, status: game.status, state: game.status, isSingle: game.isSingle, modeKey: game.modeKey,
    sourceHash: game.sourceHash, auctionRate: game.auctionRate, entryFee: 0, ownerId: game.ownerId,
    ownHeldCoins: viewer ? viewer.heldCoins : 0, ownActive: !!viewer?.active,
    ownConfirmed: !!viewer && viewer.confirmedRound === game.round,
    assistants, venues, logs: game.logs.slice(-80), winner: game.result?.winnerName || '' };
}

// Rebase only this game's accounting fields before every synchronous operation.
// The native bid/adjust/pass/finish functions mutate the shadow profile. Their
// actual differences are committed exactly once, without guessing win rewards.
function syncExternalProfiles(game, profiles) {
  if (game.isSingle) return;
  const ctx = contexts.get(game); ctx.before = new Map();
  for (const p of game.players.filter(p => !p.isBot && p.paid)) {
    const live = profiles.get ? profiles.get(p.id) : profiles[p.id];
    if (!live) throw new Error('结算档案缺失，竞拍操作暂不可用');
    const shadow = ctx.runtime.api.loadProfile(p.id, p.name);
    shadow.coins = Number(live.coins) || 0; shadow.affection = Number(live.affection) || 0;
    shadow.stats.auction = Object.assign(ctx.runtime.api.emptyGameStats(), clone(live.stats?.auction || {}));
    ctx.runtime.api.saveProfile(shadow);
    ctx.before.set(p.id, { coins: shadow.coins, affection: shadow.affection, stats: clone(shadow.stats.auction) });
  }
}
function collectProfileEffects(game) {
  const ctx = contexts.get(game), effects = [];
  if (!ctx.before) return effects;
  for (const [id, before] of ctx.before) {
    const after = ctx.runtime.profile(id), p = game.players.find(p => p.id === id);
    const statsChanged = JSON.stringify(before.stats) !== JSON.stringify(after.stats.auction);
    effects.push({ id, coins: after.coins - before.coins, affection: after.affection - before.affection,
      stats: statsChanged ? clone(after.stats.auction) : null, heldCoins: p.heldCoins });
  }
  ctx.before = null;
  return effects;
}
function settleGame(game) { return { coins: {}, affection: {}, profileStats: {}, alreadyApplied: true }; }

const stateTools=require('./tabletop_runtime_state');
function exportState(game){const ctx=contexts.get(game);return stateTools.clone({game,runtime:stateTools.captureRuntime(ctx.runtime),before:ctx.before?[...ctx.before]:null});}
function restoreState(snapshot){const game=stateTools.clone(snapshot.game),runtime=stateTools.restoreRuntime(snapshot.runtime,game);contexts.set(game,{runtime,before:snapshot.before?new Map(snapshot.before):null});Object.defineProperty(game,'state',{get:()=>game.status});return game;}
function getRulesRuntime(game){return contexts.get(game)?.runtime;}
module.exports={exportState,restoreState,getRulesRuntime, createAuctionGame, getOrCreateSingleGame, stepGame, stepBots, sanitizeForClient,
  syncExternalProfiles, collectProfileEffects, settleGame, singleGames,
  AUCTION_RATE: catalogue.AUCTION_RATE, AUCTION_MAX_PLAYERS: catalogue.AUCTION_MAX_PLAYERS,
  AUCTION_ASSISTANTS: clone(catalogue.AUCTION_ASSISTANTS), AUCTION_TOOLS: clone(catalogue.AUCTION_TOOLS), assistants, venues };
