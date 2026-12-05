'use strict';
const crypto = require('node:crypto');
const { createRulesRuntime, sourceHash } = require('./source_rules_runtime');
const singleGames = new Map(), runtimes = new WeakMap();
const catalogue = createRulesRuntime().api;
const DEMON_MODES = JSON.parse(JSON.stringify(catalogue.DEMON_MODES));
const DEMON_ITEMS = JSON.parse(JSON.stringify(catalogue.DEMON_ITEMS));
const DEMON_RUNES = JSON.parse(JSON.stringify(catalogue.DEMON_RUNES));
const ALL_ITEMS = Object.keys(DEMON_ITEMS);
const aliases = { saw: '锯子', handcuffs: '手铐', magnifying_glass: '放大镜', cigarette: '香烟',
  beer: '红牛', chocolate: '巧克力', peanut: '花生', poker: '扑克', milk: '牛奶',
  roulette: '转盘', invitation: '邀请函', lipstick: '口红', goldcoin: '金币' };
const itemName = value => aliases[String(value)] || String(value || '');

function attachAliases(game) {
  Object.defineProperties(game, {
    state: { configurable: true, get() { return this.status; }, set(v) { this.status = v; } },
    turnIndex: { configurable: true, get() { return this.turn; }, set(v) { this.turn = v; } },
    entryFee: { configurable: true, get() { return this.entry; } },
    modeMultiplier: { configurable: true, get() { return this.config.multiplier; } },
    cylinder: { configurable: true, get() { return this.shells.map(s => s ? 'live' : 'blank'); },
      set(v) { this.shells = v.map(s => s === 'live' || s === 1 ? 1 : 0); } }
  });
  return game;
}
function createDemonGame(config = {}) {
  const mode = config.modeKey || (config.mode in DEMON_MODES ? config.mode : '经典');
  if (!DEMON_MODES[mode]) throw new Error('未知的恶魔轮盘子模式');
  let seats = config.players && config.players.length ? config.players.map(p => ({ ...p })) : [
    { id: config.p1Id || config.ownerId || 'p1', name: config.p1Name || config.ownerName || '挑战者', isBot: false },
    { id: 'demon_bot', name: config.p2Name || '恶魔骰娘', isBot: true }
  ];
  if (config.isSingle) seats = [seats.find(p => !p.isBot), seats.find(p => p.isBot)].filter(Boolean);
  if (seats.length < 2 || seats.length > 4 || new Set(seats.map(p => p.id)).size !== seats.length) throw new Error('恶魔轮盘需要 2～4 个不同玩家席位');
  const runtime = createRulesRuntime({ random: config.random, botIds: seats.filter(p => p.isBot).map(p => p.id), affection: config.affConfig });
  const game = new runtime.api.DemonGame(config.id || crypto.randomBytes(8).toString('hex'), mode, seats[0].id, seats[0].name, seats[0].paid !== false);
  for (const seat of seats.slice(1)) game.join(seat.id, seat.name, seat.paid !== false);
  game.start();
  Object.assign(game, { type: 'demon', isSingle: config.isSingle === true, ownerId: config.ownerId || seats[0].id,
    affConfig: config.affConfig || {}, sourceHash, profileSettled: false });
  for (const seat of seats) if (!seat.isBot) runtime.seedProfile(seat);
  runtimes.set(game, runtime);
  return attachAliases(game);
}
function resetToMode(game, mode) {
  if (!DEMON_MODES[mode]) throw new Error('未知的恶魔轮盘子模式');
  const replacement = createDemonGame({ id: game.id, modeKey: mode, isSingle: game.isSingle,
    ownerId: game.ownerId, players: game.players, affConfig: game.affConfig });
  const runtime = runtimes.get(replacement);
  for (const key of Object.keys(game)) delete game[key];
  Object.assign(game, replacement);
  runtimes.set(game, runtime);
  return attachAliases(game);
}
function finishIfNeeded(game) {
  if (game.checkOver()) {
    game.status = 'finished';
    const winner = game.players.find(p => p.hp > 0);
    game.winnerId = winner ? winner.id : null;
    game.winner = winner ? winner.name : '无人存活';
  }
}
function stepGame(game, playerId, action, params = {}) {
  const actor = game.players.find(p => p.id === playerId);
  if (!actor) return { ok: false, error: '你不在本局席位中' };
  if (['switch_mode', 'change_mode', 'restart'].includes(action)) {
    if (!game.isSingle && game.status !== 'finished') return { ok: false, error: '联机对局进行中，请先完成本局' };
    if (!game.isSingle && game.ownerId !== playerId) return { ok: false, error: '只有房主可以重开对局' };
    const mode = params.modeKey || params.mode || game.modeKey;
    if (!DEMON_MODES[mode]) return { ok: false, error: '未知的恶魔轮盘子模式' };
    resetToMode(game, mode);
    return { ok: true };
  }
  if (game.status !== 'playing') return { ok: false, error: '对决已结束，请重新开局' };
  if (!game.current() || game.current().id !== playerId) return { ok: false, error: '还没轮到你行动' };
  let target = params.target || 'opp';
  if (params.targetId) {
    const index = game.players.findIndex(p => p.id === params.targetId);
    if (index < 0) return { ok: false, error: '目标不存在' };
    target = String(index + 1);
  }
  let result;
  if (action === 'shoot' || action === 'shoot_self' || action === 'shoot_opp') result = game.shoot(action === 'shoot_self' ? 'self' : action === 'shoot_opp' ? 'opp' : target);
  else if (action === 'use_item' || action === 'buy_item') {
    const item = action === 'buy_item' ? '金币' : itemName(params.itemName || params.item);
    result = game.use(item, item === '金币' ? itemName(params.buyItem || params.desiredItem) : target);
  } else return { ok: false, error: `未知操作：${action}` };
  if (!result.ok) return { ok: false, error: result.msg };
  finishIfNeeded(game);
  return { ...result, winner: game.winner || null };
}
function stepBots(game) {
  if (game.status !== 'playing' || !game.current().isBot) return;
  runtimes.get(game).api.demonRunBots(game);
  finishIfNeeded(game);
}
function sanitizeForClient(game, observerId) {
  const me = game.players.find(p => p.id === observerId), current = game.current();
  const finished = game.status === 'finished';
  const safePlayer = p => ({ id: p.id, name: p.name, isBot: p.isBot, isSelf: p.id === observerId,
    hp: p.hp, maxHp: p.maxHp, amulets: p.amulets, runes: [...p.runes], frozen: p.frozen,
    items: p.id === observerId || finished ? [...p.items] : p.items.map(() => '道具'),
    damageDealt: p.damageDealt, kills: p.kills, guest: p.guest });
  const players = game.players.map(safePlayer);
  return { id: game.id, type: 'demon', status: game.status, isSingle: game.isSingle, sourceHash,
    modeKey: game.modeKey, modeName: game.modeKey, modeDesc: game.config.desc, modeMultiplier: game.config.multiplier,
    availableModes: Object.entries(DEMON_MODES).map(([key, cfg]) => ({ key, name: key, ...cfg })),
    itemDescriptions: DEMON_ITEMS, runeDescriptions: DEMON_RUNES,
    entryFee: game.isSingle ? 0 : game.entry, round: game.round, turnIndex: game.turn,
    currentPlayerId: current ? current.id : null, isMyTurn: !!me && me === current && !finished,
    currentTurn: current ? `${current.name}${current.id === observerId ? '（你的回合）' : '（等待行动）'}` : '',
    p1: me ? safePlayer(me) : { id: null, name: '观战', hp: 0, maxHp: 0, items: [] },
    p2: players.find(p => p.id !== observerId) || {}, players,
    shellsCount: game.shells.length, cylinderCount: game.shells.length, cylinder: null,
    displayLive: game.blind ? '?' : game.displayLive, displayBlank: game.blind ? '?' : game.displayBlank,
    sawBuff: game.sawed, damageMod: game.damageMod, cuffed: players.some(p => p.frozen),
    glassActive: game.glassActive && !!me && me === current,
    glassResult: game.glassActive && !!me && me === current ? game.glassResult : null,
    winnerId: game.winnerId || null, winner: game.winner || null,
    logs: game.logs.slice(-60).map(line => !me || !String(line).startsWith(me.name + ' ')
      ? String(line).replace(/使用【放大镜】：.*$/, '使用【放大镜】：已查看下一发子弹。') : String(line)) };
}
function settleGame(game) {
  if (game.status !== 'finished') return null;
  const runtime = runtimes.get(game);
  // Original function has no await: rewards are recorded synchronously, once.
  runtime.api.demonSettle(game, {}, {});
  const result = { coins: {}, affection: {}, stats: {}, profileStats: {} };
  for (const player of game.players.filter(p => !p.isBot && p.paid)) {
    const profile = runtime.profile(player.id);
    result.coins[player.id] = player.coinReward || 0;
    result.affection[player.id] = player.affectionDelta || 0;
    result.stats[player.id] = { demon: profile.demon };
    result.profileStats[player.id] = profile.stats.demon;
  }
  return result;
}
function getOrCreateSingleGame(playerId, playerName, botNames = [], affConfig = {}, modeKey) {
  if (singleGames.has(playerId)) return singleGames.get(playerId);
  const game = createDemonGame({ id: `demon_single_${playerId}`, ownerId: playerId, isSingle: true,
    modeKey: modeKey || '经典', affConfig, players: [
      { id: playerId, name: playerName || '玩家', isBot: false },
      { id: 'demon_bot', name: botNames[0] || '恶魔骰娘', isBot: true }
    ] });
  stepBots(game);
  singleGames.set(playerId, game);
  return game;
}
const stateTools=require('./tabletop_runtime_state');
function exportState(game){const runtime=runtimes.get(game);return stateTools.clone({game,runtime:stateTools.captureRuntime(runtime)});}
function restoreState(snapshot){const game=stateTools.clone(snapshot.game),runtime=stateTools.restoreRuntime(snapshot.runtime,game);Object.setPrototypeOf(game,runtime.api.DemonGame.prototype);runtime.api.DemonGame.linkDeadPlayers(game);runtimes.set(game,runtime);return attachAliases(game);}
function getRulesRuntime(game){return runtimes.get(game);}
module.exports={exportState,restoreState,getRulesRuntime, DEMON_MODES, DEMON_ITEMS, DEMON_RUNES, ALL_ITEMS, createDemonGame,
  resetToMode, stepGame, stepBots, sanitizeForClient, settleGame, getOrCreateSingleGame, singleGames };
