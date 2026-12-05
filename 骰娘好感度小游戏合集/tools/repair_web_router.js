'use strict';
// One-time, bounded migration from the handoff router. Kept for reviewability.
const fs = require('node:fs');
const path = require('node:path');
const file = path.join(__dirname, '../renderer/web_games_router.js');
let source = fs.readFileSync(file, 'utf8');
function replace(oldText, newText) {
  if (!source.includes(oldText)) throw new Error('迁移基准不匹配：' + oldText.slice(0, 90));
  source = source.replace(oldText, newText);
}
replace('if (!game || game.profileSettled || !isGameFinished(game)) return;', `if (!game || game.isSingle || game.profileSettled || !isGameFinished(game)) return;
  if (gameType === 'demon' && game.sourceHash) {
    const settlement = demonEngine.settleGame(game);
    let changed = false;
    for (const p of game.players.filter(p => !p.isBot && p.paid)) {
      const profile = estateProfiles.get ? estateProfiles.get(p.id) : estateProfiles[p.id];
      if (!profile) continue;
      profile.coins = (profile.coins || 0) + (settlement.coins[p.id] || 0);
      profile.affection = (profile.affection || 0) + (settlement.affection[p.id] || 0);
      profile.stats ||= {};
      profile.stats.demon ||= {};
      for (const [key, value] of Object.entries(settlement.profileStats[p.id] || {})) {
        if (typeof value !== 'number' || value === 0) continue;
        profile.stats.demon[key] = key === 'best' ? Math.max(profile.stats.demon[key] || 0, value) : (profile.stats.demon[key] || 0) + value;
      }
      const stats = settlement.stats[p.id].demon;
      profile.demon ||= { rating: 1000 };
      for (const key of ['wins', 'losses', 'damage', 'kills']) profile.demon[key] = (profile.demon[key] || 0) + (stats[key] || 0);
      profile.demon.rating = Math.max(0, (profile.demon.rating ?? 1000) + stats.rating - 1000);
      profile.demon.modeStats ||= {};
      for (const [key, value] of Object.entries(stats.modeStats || {})) profile.demon.modeStats[key] = (profile.demon.modeStats[key] || 0) + value;
      profile.stats.demon.rating = profile.demon.rating;
      profile.syncVersion = (profile.syncVersion || 0) + 1;
      profile.updatedAt = Date.now(); profile._dirty = true; changed = true;
    }
    game.profileSettled = true;
    if (changed && typeof saveEstateDataToDisk === 'function') saveEstateDataToDisk();
    return;
  }`);
replace('const sess = getSessionFromRequest(req);', 'const sess = getSessionFromRequest(req, body);');
replace('(body && body.playerId) || (sess && sess.playerId)', '(sess && sess.playerId) || (body && body.playerId)');
replace('(body && body.playerName) || (sess && sess.playerName)', '(sess && sess.playerName) || (body && body.playerName)');
replace("entry.engine.stepGame(game, pId, 'switch_mode', { modeKey: targetMode });", `const result = entry.engine.stepGame(game, pId, 'switch_mode', { modeKey: targetMode });
          if (!result || !result.ok) { sendJson(res, 400, { ok: false, error: result?.error || result?.msg || '切换失败' }); return true; }
          entry.engine.stepBots?.(game);`);
replace("} else if (action === 'restart') {\n        const targetMode", `} else if (action === 'restart' && gameType === 'demon') {
        const result = entry.engine.stepGame(game, pId, 'restart', body);
        if (!result.ok) { sendJson(res, 400, result); return true; }
        entry.engine.stepBots(game);
      } else if (action === 'restart') {
        const targetMode`);
replace('entry.engine.stepGame(game, pId, action, body);', `const result = entry.engine.stepGame(game, pId, action, body);
          if (!result || !result.ok) { sendJson(res, 400, { ok: false, error: result?.error || result?.msg || '操作失败' }); return true; }`);
const start = source.indexOf('function handleRoomAction('), end = source.indexOf('\nfunction sanitizeRoomGame(', start);
if (start < 0 || end < 0) throw new Error('找不到联机路由');
source = source.slice(0, start) + `function publicRoom(room) {
  const safe = { ...room };
  delete safe.password;
  for (const entry of Object.values(ENGINES)) delete safe[entry.gameKey];
  return safe;
}

function handleRoomAction(room, actorId, actorName, action, body, getBotName, getAffectionConfig, estateProfiles, saveEstateDataToDisk) {
  const gameType = room.gameType, entry = ENGINES[gameType];
  if (!entry) return { ok: false, error: '不支持的游戏类型' };
  if (!room.players.some(p => p.id === actorId && !p.isBot)) return { ok: false, error: '请先加入房间，观战者不能行动' };
  const hostAction = ['start', 'restart', 'add_bot', 'switch_mode', 'change_mode'].includes(action);
  if (hostAction && actorId !== room.hostId) return { ok: false, error: '只有房主可以操作' };
  let game = room[entry.gameKey];
  if (hostAction && game && !isGameFinished(game)) return { ok: false, error: '对局进行中，请先完成本局' };
  if (!game || hostAction) {
    if (!hostAction) return { ok: false, error: '请房主先开始对局' };
    const mode = body.modeKey || body.mode || room.gameMode || '经典';
    if (gameType === 'demon' && !demonEngine.DEMON_MODES[mode] && !['pvp', 'classic'].includes(mode)) return { ok: false, error: '未知的恶魔轮盘子模式' };
    const maxP = gameType === 'demon' ? Math.min(4, Math.max(2, Number(room.maxPlayers) || 2)) : gameType === 'love' ? 2 : Math.min(4, room.maxPlayers || 4);
    const seats = room.players.map(p => ({ ...p }));
    const names = [getBotName(), ...(entry.defaultBotNames || [])];
    const desired = action === 'add_bot' ? maxP : gameType === 'demon' ? Math.max(2, seats.length) : seats.length;
    if (desired > maxP) return { ok: false, error: '房间席位超过上限' };
    while (seats.length < desired) {
      const index = seats.length;
      seats.push({ id: 'AFF-BOT:web:' + room.id + ':' + index, name: names[index - 1] || '骰娘', isBot: true, isReady: true });
    }
    const cfg = { id: room.id, roomId: room.id, ownerId: room.hostId, ownerName: room.hostName,
      isSingle: false, entryFee: room.entryFee || 100, mode: gameType === 'demon' ? (demonEngine.DEMON_MODES[mode] ? mode : '经典') : mode,
      players: seats, affConfig: getAffectionConfig() };
    if (gameType === 'demon') {
      const fee = Math.round(100 * demonEngine.DEMON_MODES[cfg.mode].multiplier);
      for (const seat of seats.filter(p => !p.isBot)) {
        const profile = estateProfiles.get ? estateProfiles.get(seat.id) : estateProfiles[seat.id];
        seat.paid = !!profile && Number(profile.coins) >= fee;
      }
    }
    game = entry.create(cfg);
    room.players = seats;
    room[entry.gameKey] = game;
    room.gameMode = game.modeKey || mode;
    if (gameType === 'demon') {
      for (const seat of seats.filter(p => !p.isBot && p.paid)) {
        const profile = estateProfiles.get ? estateProfiles.get(seat.id) : estateProfiles[seat.id];
        profile.coins -= game.entryFee;
        profile.syncVersion = (profile.syncVersion || 0) + 1; profile._dirty = true; profile.updatedAt = Date.now();
      }
      saveEstateDataToDisk?.();
    }
    entry.engine.stepBots?.(game);
  } else if (action === 'bot_step' || action === 'step_bots') {
    entry.engine.stepBots?.(game);
  } else {
    const result = entry.engine.stepGame?.(game, actorId, action, body);
    if (!result || !result.ok) return { ok: false, error: result?.error || result?.msg || '操作失败' };
    if (body.stepBots !== false) entry.engine.stepBots?.(game);
  }
  if (isGameFinished(game)) applyGameSettlement(gameType, game, estateProfiles, saveEstateDataToDisk, getAffectionConfig);
  const clientState = entry.engine.sanitizeForClient(game, actorId);
  room.status = isGameFinished(game) ? 'finished' : 'playing';
  room.logs = clientState.logs || [];
  room.updatedAt = Date.now();
  return { ok: true, [entry.stateKey]: clientState, state: clientState, logs: clientState.logs || [], room: publicRoom(room) };
}
` + source.slice(end);
fs.writeFileSync(file, source);
