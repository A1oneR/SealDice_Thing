'use strict';

const {beginBotReplay}=require('./tabletop_bot_replay');
const demonEngine = require('./demon_engine');
const fishingCardEngine = require('./fishingcard_engine');
const auctionEngine = require('./auction_engine');
const dmdEngine = require('./dmd_engine');
const loveEngine = require('./love_engine');
const alchemyEngine = require('./alchemy_engine');
const tombEngine = require('./tomb_engine');
const bountyEngine = require('./bounty_engine');

const ENGINES = {
  demon: {
    engine: demonEngine,
    create: demonEngine.createDemonGame,
    single: demonEngine.getOrCreateSingleGame,
    stateKey: 'demonState',
    gameKey: 'demonGame',
    defaultBotNames: ['严茫熙', '亨德森', '小丑']
  },
  fishingCard: {
    engine: fishingCardEngine,
    create: fishingCardEngine.createFishingCardGame,
    single: fishingCardEngine.getOrCreateSingleGame,
    stateKey: 'fishingCardState',
    gameKey: 'fishingCardGame',
    defaultBotNames: ['牌九老九', '老棋师', '贪玩海豹']
  },
  auction: {
    engine: auctionEngine,
    create: auctionEngine.createAuctionGame,
    single: auctionEngine.getOrCreateSingleGame,
    stateKey: 'auctionState',
    gameKey: 'auctionGame',
    defaultBotNames: ['加布里埃拉', '索菲', '玛丽亚']
  },
  dmd: {
    engine: dmdEngine,
    create: dmdEngine.createDmdGame,
    single: dmdEngine.getOrCreateSingleGame,
    stateKey: 'dmdState',
    gameKey: 'dmdGame',
    defaultBotNames: ['黑胡子', '安妮女王', '海盗船长']
  },
  love: {
    engine: loveEngine,
    create: loveEngine.createLoveGame,
    single: loveEngine.getOrCreateSingleGame,
    stateKey: 'loveState',
    gameKey: 'loveGame',
    defaultBotNames: ['爱之神偷', '扑克情人']
  },
  alchemy: {
    engine: alchemyEngine,
    create: alchemyEngine.createAlchemyGame,
    single: alchemyEngine.getOrCreateSingleGame,
    stateKey: 'alchemyState',
    gameKey: 'alchemyGame',
    defaultBotNames: ['水之贤者', '火之领主', '风之使者']
  },
  tomb: {
    engine: tombEngine,
    create: tombEngine.createTombGame,
    single: tombEngine.getOrCreateSingleGame,
    stateKey: 'tombState',
    gameKey: 'tombGame',
    defaultBotNames: ['盗墓者甲', '探险家乙', '摸金校尉']
  },
  bounty: {
    engine: bountyEngine,
    create: bountyEngine.createBountyGame,
    single: bountyEngine.getOrCreateSingleGame,
    stateKey: 'bountyState',
    gameKey: 'bountyGame',
    defaultBotNames: ['荒野赏金客', '神枪手杰克']
  }
};

function isSupported(gameType) {
  return !!ENGINES[gameType];
}

function isGameFinished(game) {
  if (!game) return false;
  return game.finished === true || game.phase === 'finished' || game.state === 'finished' || game.status === 'finished';
}

function applyGameSettlement(gameType, game, estateProfiles, saveEstateDataToDisk, getAffectionConfig) {
  if (!game || game.isSingle || game.profileSettled || !isGameFinished(game)) return;
  if (['auction','bounty'].includes(gameType) && game.sourceHash) { game.profileSettled = true; return; }
  if (gameType !== 'demon' && game.sourceHash) {
    const settlement = ENGINES[gameType].engine.settleGame(game);
    let changed = false;
    for (const p of game.players.filter(p => !p.isBot && p.paid)) {
      const profile = estateProfiles.get ? estateProfiles.get(p.id) : estateProfiles[p.id];
      if (!profile) continue;
      profile.coins = (profile.coins || 0) + (settlement.coins[p.id] || 0);
      profile.affection = (profile.affection || 0) + (settlement.affection[p.id] || 0);
      profile.stats ||= {}; profile.stats[gameType] ||= {};
      const nativeStats = settlement.profileStats[p.id] || {};
      const oldHandRank = Number(profile.stats[gameType].loveBestHandRank) || 0;
      if (gameType === 'love' && nativeStats.loveBestHand && nativeStats.loveBestHandRank > oldHandRank) profile.stats[gameType].loveBestHand = nativeStats.loveBestHand;
      for (const [key, value] of Object.entries(nativeStats)) {
        if (typeof value !== 'number' || value === 0) continue;
        profile.stats[gameType][key] = /best|highest|top|most/i.test(key) ? Math.max(profile.stats[gameType][key] || 0, value) : (profile.stats[gameType][key] || 0) + value;
      }
      profile.syncVersion = (profile.syncVersion || 0) + 1;
      profile.updatedAt = Date.now(); profile._dirty = true; changed = true;
    }
    game.profileSettled = true;
    if (changed) saveEstateDataToDisk?.();
    return;
  }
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
  }

  const affRules = (game.affConfig && (game.affConfig.win != null || game.affConfig[gameType + 'Win'] != null || game.affConfig.demonWin != null)) ? game.affConfig : (getAffectionConfig ? getAffectionConfig() : { win: 5, loss: -10, second: 2 });
  const affWin = Number(affRules[gameType + 'Win'] ?? affRules.duelWinAffection ?? affRules.win ?? 5);
  const affLoss = Number(affRules[gameType + 'Loss'] ?? affRules.duelLossAffection ?? affRules.loss ?? -10);
  const affSecond = Number(affRules[gameType + 'Second'] ?? affRules.second ?? 2);

  let changed = false;

  const players = Array.isArray(game.players) ? game.players : [];
  for (const p of players) {
    if (!p || p.isBot) continue;

    const profile = estateProfiles.get ? estateProfiles.get(p.id) : estateProfiles[p.id];
    if (!profile) continue;

    const isWin = !!(p.winner || p.isWinner || (game.winnerId && p.id === game.winnerId) || p.rank === 1 || p.escaped);
    const isLoss = !!(p.loser || p.isLoser || (game.winnerId && p.id !== game.winnerId) || (p.rank && p.rank > 2));

    let coinDelta = 0;
    if (typeof p.coinDelta === 'number') coinDelta = p.coinDelta;
    else if (typeof p.profit === 'number') coinDelta = p.profit;
    else if (typeof p.reward === 'number') coinDelta = p.reward - (p.totalInvested || game.entryFee || 0);
    else if (isWin && typeof game.profit === 'number') coinDelta = game.profit;
    else if (isWin && game.entryFee) coinDelta = game.entryFee;
    else if (isLoss && game.entryFee) coinDelta = -game.entryFee;

    let affectionDelta = 0;
    if (typeof p.affectionDelta === 'number') affectionDelta = p.affectionDelta;
    else if (isWin) affectionDelta = affWin;
    else if (p.rank === 2) affectionDelta = affSecond;
    else if (p.rank === 3) affectionDelta = 0;
    else if (isLoss) affectionDelta = affLoss;

    profile.coins = Math.max(0, (profile.coins || 0) + coinDelta);
    profile.affection = Math.max(-99999, (profile.affection || 0) + affectionDelta);

    if (!profile.stats) profile.stats = {};
    if (!profile.stats[gameType]) profile.stats[gameType] = { plays: 0, wins: 0, losses: 0, profit: 0, affectionGained: 0, affectionLost: 0 };
    const st = profile.stats[gameType];

    st.plays = (st.plays || 0) + 1;
    st.profit = (st.profit || 0) + coinDelta;
    if (affectionDelta > 0) st.affectionGained = (st.affectionGained || 0) + affectionDelta;
    else if (affectionDelta < 0) st.affectionLost = (st.affectionLost || 0) + Math.abs(affectionDelta);

    if (isWin || (coinDelta > 0 && !p.loser)) st.wins = (st.wins || 0) + 1;
    else if (isLoss || (coinDelta < 0 && !isWin)) st.losses = (st.losses || 0) + 1;

    // Specific stats enrichment
    if (gameType === 'demon') {
      if (!profile.demon) profile.demon = { wins: 0, losses: 0, rating: 1000, damage: 0, kills: 0 };
      if (isWin) profile.demon.wins++;
      else if (isLoss) profile.demon.losses++;
      profile.demon.rating = (profile.demon.rating || 1000) + (p.ratingDelta || (isWin ? 25 : -20));
      profile.demon.damage = (profile.demon.damage || 0) + (p.damageDealt || (p.stats && p.stats.damage) || 0);
      profile.demon.kills = (profile.demon.kills || 0) + (p.kills || (p.stats && p.stats.kills) || 0);
      st.rating = profile.demon.rating;
      st.damage = profile.demon.damage;
      st.kills = profile.demon.kills;
    } else if (gameType === 'fishingCard') {
      st.fishingCardRounds = (st.fishingCardRounds || 0) + 1;
      st.fishingCardWins = st.wins;
      st.fishingCardScore = Math.max(st.fishingCardScore || 0, p.score || 0);
      st.fishingCardCardsEaten = (st.fishingCardCardsEaten || 0) + (p.cardsEaten || 0);
      st.fishingCardBestCombo = Math.max(st.fishingCardBestCombo || 0, p.bestCombo || 0);
      st.fishingCardHighestCard = Math.max(st.fishingCardHighestCard || 0, p.highestCard || 0);
    } else if (gameType === 'auction') {
      const winBid = p.winningBid || (isWin ? (game.winningBid || 0) : 0);
      const rev = p.saleValue || p.totalRevenue || (isWin ? (game.saleCoins || 0) : 0);
      st.highestBid = Math.max(st.highestBid || 0, p.highestBid || winBid);
      st.bestAuctionProfit = Math.max(st.bestAuctionProfit || 0, coinDelta);
      st.mostAuctionItems = Math.max(st.mostAuctionItems || 0, p.itemsWon || p.itemCount || (isWin && game.purchasedItems ? game.purchasedItems.length : 0));
      st.auctionSpend = (st.auctionSpend || 0) + winBid;
      st.auctionRevenue = (st.auctionRevenue || 0) + rev;
      st.auctionContainers = (st.auctionContainers || 0) + 1;
      st.auctionBidRounds = (st.auctionBidRounds || 0) + (p.bidsMade || game.bidRounds || 1);
    } else if (gameType === 'dmd') {
      st.score = Math.max(st.score || 0, p.score || 0);
      st.grandSlams = (st.grandSlams || 0) + (p.grandSlams || 0);
    } else if (gameType === 'love') {
      st.loveRoundsWon = (st.loveRoundsWon || 0) + (p.roundsWon || (isWin ? 1 : 0));
      st.loveWinsAll = (st.loveWinsAll || 0) + (p.winsAll || p.hasWinsAll || p.winsAllCount ? (p.winsAllCount || 1) : 0);
      st.loveCheatWins = (st.loveCheatWins || 0) + (p.cheatWins || 0);
      st.loveCheatLosses = (st.loveCheatLosses || 0) + (p.cheatLosses || 0);
      st.loveCheatPenalties = (st.loveCheatPenalties || 0) + (p.cheatPenalties || 0);
      st.loveBestChips = Math.max(st.loveBestChips || 0, p.chips || 0);
    } else if (gameType === 'alchemy') {
      st.alchemyRounds = (st.alchemyRounds || 0) + (game.rounds || 1);
      st.alchemyElementCards = (st.alchemyElementCards || 0) + (p.elementsPlayed || p.elementCardsUsed || 0);
      st.alchemyMagicUsed = (st.alchemyMagicUsed || 0) + (p.magicUsed || 0);
      st.alchemyConservationUsed = (st.alchemyConservationUsed || 0) + (p.conservationUsed || 0);
      st.alchemyBestScore = Math.max(st.alchemyBestScore || 0, p.score || 0);
    } else if (gameType === 'tomb') {
      const survived = p.escaped || p.isAlive || (p.isDead === false && !p.dead) || (isWin && !p.isDead);
      const escVal = p.escapedValue || p.totalValue || 0;
      st.tombSurvivals = (st.tombSurvivals || 0) + (survived ? 1 : 0);
      st.tombEscapedValue = (st.tombEscapedValue || 0) + escVal;
      st.tombBestEscape = Math.max(st.tombBestEscape || 0, escVal);
      st.tombTreasures = (st.tombTreasures || 0) + (Array.isArray(p.treasures) ? p.treasures.length : (p.treasures || p.treasuresCount || 0));
      st.tombWeightDeaths = (st.tombWeightDeaths || 0) + (p.deathReason === 'weight' ? 1 : 0);
      st.tombMagicDeaths = (st.tombMagicDeaths || 0) + (p.deathReason === 'magic' ? 1 : 0);
      st.tombScarabDeaths = (st.tombScarabDeaths || 0) + (p.deathReason === 'scarab' || p.deathReason === 'scarabs' ? 1 : 0);
    } else if (gameType === 'bounty') {
      if (!profile.bounty) profile.bounty = { plays: 0, wins: 0, losses: 0, escapes: 0, bounties: 0 };
      profile.bounty.plays = (profile.bounty.plays || 0) + 1;
      if (isWin) profile.bounty.wins = (profile.bounty.wins || 0) + 1;
      else if (isLoss) profile.bounty.losses = (profile.bounty.losses || 0) + 1;

      const isEsc = !!(p.extracted || p.escaped);
      const hasB = !!(p.hasBounty || p.bountiesCollected || p.bounty);
      if (isEsc) profile.bounty.escapes = (profile.bounty.escapes || 0) + 1;
      if (hasB) profile.bounty.bounties = (profile.bounty.bounties || 0) + 1;

      st.bountyEscapes = (st.bountyEscapes || 0) + (isEsc ? 1 : 0);
      st.bountyBounties = (st.bountyBounties || 0) + (hasB ? 1 : 0);
      st.bountyKills = (st.bountyKills || 0) + (p.kills || p.hunterKills || 0);
      st.bountyBossKills = (st.bountyBossKills || 0) + (p.bossKills || 0);
      st.bountyClues = (st.bountyClues || 0) + (p.cluesFound || 0);
      st.bountyRounds = (st.bountyRounds || 0) + (game.rounds || p.roundsSurvived || 1);
    }

    profile.syncVersion = (profile.syncVersion || 0) + 1;
    profile.updatedAt = Date.now();
    profile._dirty = true;
    changed = true;
  }

  game.profileSettled = true;
  if (changed && typeof saveEstateDataToDisk === 'function') {
    saveEstateDataToDisk();
  }
}

async function handleSingle(req, res, pathname, parsedUrl, readJson, getSessionFromRequest, getBotName, getAffectionConfig, sendJson, estateProfiles, saveEstateDataToDisk) {
  const parts = pathname.split('/').filter(Boolean);
  // Match: api / <gameType> / single / <endpoint>
  if (parts.length < 4 || parts[0] !== 'api' || parts[2] !== 'single') return false;

  const gameType = parts[1];
  const endpoint = parts[3]; // 'state' or 'action'

  const entry = ENGINES[gameType];
  if (!entry) return false;

  let body = {};
  if (req.method === 'POST') {
    try { body = await readJson(req); } catch (_) {}
  }

  const sess = getSessionFromRequest(req, body);
  const pId = (sess && sess.playerId) || (body && body.playerId) || parsedUrl.searchParams.get('playerId') || 'guest_single';
  const pName = (sess && sess.playerName) || (body && body.playerName) || parsedUrl.searchParams.get('playerName') || '探险家';

  const modeKey = (body && (body.modeKey || body.mode)) || parsedUrl.searchParams.get('modeKey') || parsedUrl.searchParams.get('mode');
  const botNames = [getBotName(), ...(entry.defaultBotNames || ['AI_1', 'AI_2'])];
  const bountyProfileValues = gameType==='bounty' ? {[pId]:require('./bounty_lobby').preparedProfile(pId,pName,sess?estateProfiles.get(pId):null,body.profileMode==='practice'||parsedUrl.searchParams.get('profileMode')==='practice'||!sess,!!sess)} : undefined;
  let game = entry.single(pId, pName, botNames, getAffectionConfig(), modeKey, bountyProfileValues);
  if (game.authenticatedOwnerId && (!sess || sess.playerId !== game.authenticatedOwnerId)) { sendJson(res,403,{ok:false,error:"请登录后继续自己的练习"}); return true; }
  if (sess) game.authenticatedOwnerId = sess.playerId;

  if (endpoint === 'state' && req.method === 'GET') {
    const clientState = entry.engine.sanitizeForClient(game, pId);
    sendJson(res, 200, { ok: true, state: clientState });
    return true;
  }

  if (endpoint === 'action' && req.method === 'POST') {
    const replay=beginBotReplay(entry.engine,game,pId);
    try {
      const action = String(body.action || '');

      if (action === 'switch_mode' || action === 'change_mode') {
        const targetMode = body.modeKey || body.mode || '经典';
        if (typeof entry.engine.stepGame === 'function') {
          const result = entry.engine.stepGame(game, pId, 'switch_mode', { modeKey: targetMode });
          if (!result || !result.ok) { sendJson(res, 400, { ok: false, error: result?.error || result?.msg || '切换失败' }); return true; }
          entry.engine.stepBots?.(game);
        }
      } else if (action === 'restart' && ['demon', 'auction'].includes(gameType)) {
        const result = entry.engine.stepGame(game, pId, 'restart', body);
        if (!result.ok) { sendJson(res, 400, result); return true; }
        entry.engine.stepBots(game);
      } else if (action === 'restart') {
        const targetMode = body.modeKey || body.mode || game.modeKey || '经典';
        const players = [
          { id: pId, name: pName, isBot: false },
          ...botNames.slice(0, ['demon', 'love', 'dmd'].includes(gameType) ? 1 : 3).map((name, i) => ({ id: `bot_${i + 1}`, name, isBot: true }))
        ];
        game = entry.create({
          id: `${gameType}_single_${pId}`,
          ownerId: pId,
          ownerName: pName,
          p1Id: pId,
          p1Name: pName,
          p2Name: botNames[0],
          isSingle: true,
          mode: targetMode,
          modeKey: targetMode,
          entryFee: 100,
          affConfig: getAffectionConfig(),
          profileValues: bountyProfileValues,
          players
        });
        if (entry.engine.singleGames) {
          entry.engine.singleGames.set(pId, game);
        }
      } else if (action === 'bot_step' || action === 'step_bots') {
        if (typeof entry.engine.stepBots === 'function') {
          entry.engine.stepBots(game, true);
        }
      } else {
        if (typeof entry.engine.stepGame === 'function') {
          const result = entry.engine.stepGame(game, pId, action, body);
          if (!result || !result.ok) { sendJson(res, 400, { ok: false, error: result?.error || result?.msg || '操作失败' }); return true; }
        }
        if (body.stepBots !== false && typeof entry.engine.stepBots === 'function') {
          entry.engine.stepBots(game);
        }
      }

      if (sess) game.authenticatedOwnerId = sess.playerId;
      if (isGameFinished(game)) {
        applyGameSettlement(gameType, game, estateProfiles, saveEstateDataToDisk, getAffectionConfig);
      }

      const clientState = entry.engine.sanitizeForClient(game, pId);
      sendJson(res, 200, { ok: true, state: clientState, logs: clientState.logs || [], botReplay:replay.frames });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    } finally { replay.finish(); }
    return true;
  }

  return false;
}


function commitSourceEffects(gameType, game, profiles, save) {
  if (game.isSingle) return;
  const effects = ENGINES[gameType].engine.collectProfileEffects?.(game) || [];
  let changed = false;
  for (const effect of effects) {
    const profile = profiles.get ? profiles.get(effect.id) : profiles[effect.id];
    if (!profile) continue;
    const oldHeld = Number(profile.webAuctionEscrow?.[game.id]) || 0;
    const heldChanged = effect.heldCoins !== undefined && oldHeld !== effect.heldCoins;
    if (!effect.coins && !effect.affection && !effect.stats && !effect.profileBounty && !heldChanged) continue;
    profile.coins = (Number(profile.coins) || 0) + effect.coins;
    profile.affection = (Number(profile.affection) || 0) + effect.affection;
    if (effect.stats) { profile.stats ||= {}; profile.stats[gameType] = effect.stats; }
    if (effect.profileBounty) profile.bounty = effect.profileBounty;
    if (effect.heldCoins !== undefined) {
      profile.webAuctionEscrow ||= {};
      if (effect.heldCoins) profile.webAuctionEscrow[game.id] = effect.heldCoins;
      else delete profile.webAuctionEscrow[game.id];
    }
    profile.syncVersion = (profile.syncVersion || 0) + 1; profile._dirty = true; profile.updatedAt = Date.now(); changed = true;
  }
  if (changed) save?.();
}

// Restore live rooms first; refund only holds belonging to missing rooms.
// Persist room state and cleared holds in the same unified transaction.
function recoverAuctionEscrow(profiles, save, liveRooms=new Set()) {
  let changed = false;
  for (const profile of profiles.values ? profiles.values() : Object.values(profiles)) {
    const orphaned=Object.entries(profile.webAuctionEscrow||{}).filter(([id])=>!liveRooms.has(id));
    const held = orphaned.reduce((sum, [,amount]) => sum + Math.max(0, Math.floor(Number(amount) || 0)), 0);
    if (!held) continue;
    profile.coins = (Number(profile.coins) || 0) + held;for(const [id] of orphaned)delete profile.webAuctionEscrow[id];
    profile.syncVersion = (profile.syncVersion || 0) + 1; profile._dirty = true; profile.updatedAt = Date.now(); changed = true;
  }
  if (changed) save?.();
  return changed;
}

function publicRoom(room) {
  const safe = { ...room };
  // Room summaries are shared. Private log variants stay only in the
  // authenticated viewer's sanitized game state, never in this common field.
  if(room.bjGame)safe.logs=require('./blackjack_engine').sanitizeForClient(room.bjGame,'').logs;
  if(room.fkGame)safe.logs=require('./fourknife_engine').sanitizeForClient(room.fkGame,'').logs;
  delete safe.password;
  delete safe.bjGame; delete safe.fkGame;
  for (const entry of Object.values(ENGINES)) delete safe[entry.gameKey];
  return safe;
}

function handleRoomAction(room, actorId, actorName, action, body, getBotName, getAffectionConfig, estateProfiles, saveEstateDataToDisk) {
  const entry=ENGINES[room.gameType],game=entry&&room[entry.gameKey];
  const replay=game?beginBotReplay(entry.engine,game,actorId,[...room.players,...(room.spectators||[])].filter(p=>!p.isBot).map(p=>p.id)):{frames:[],peerFrames:{},finish:()=>{}};
  try {const result=handleRoomActionNow(room,actorId,actorName,action,body,getBotName,getAffectionConfig,estateProfiles,saveEstateDataToDisk);if(result.ok){result.botReplay=replay.frames;Object.defineProperty(result,'realtimeReplay',{value:{actorId,gameType:room.gameType,byViewer:replay.peerFrames}});}return result;}finally{replay.finish();}
}
function handleRoomActionNow(room, actorId, actorName, action, body, getBotName, getAffectionConfig, estateProfiles, saveEstateDataToDisk) {
  const gameType = room.gameType, entry = ENGINES[gameType];
  if (!entry) return { ok: false, error: '不支持的游戏类型' };
  if (!room.players.some(p => p.id === actorId && !p.isBot)) return { ok: false, error: '请先加入房间，观战者不能行动' };
  if (gameType === 'auction' && action === 'select_assistant') {
    if (room.status !== 'waiting') return { ok:false, error:'开始后不能更换助手' };
    if (!auctionEngine.assistants.some(a => a.name === body.assistant)) return { ok:false, error:'未知助手' };
    room.players.find(p => p.id === actorId).assistant = body.assistant;
    if (actorId === room.hostId) room.auctionAssistant = body.assistant;
    return { ok:true, room:publicRoom(room) };
  }
  const hostAction = ['start', 'restart', 'add_bot', 'switch_mode', 'change_mode'].includes(action);
  if (hostAction && actorId !== room.hostId) return { ok: false, error: '只有房主可以操作' };
  let game = room[entry.gameKey];
  if (hostAction && game && !isGameFinished(game)) return { ok: false, error: '对局进行中，请先完成本局' };
  if (!game || hostAction) {
    if (!hostAction) return { ok: false, error: '请房主先开始对局' };
    const mode = body.modeKey || body.mode || room.gameMode || '经典';
    if (gameType === 'demon' && !demonEngine.DEMON_MODES[mode] && !['pvp', 'classic'].includes(mode)) return { ok: false, error: '未知的恶魔轮盘子模式' };
    const maxP = gameType === 'bounty' ? 6 : gameType === 'auction' ? 8 : gameType === 'dmd' ? Math.min(6, Math.max(2, Number(room.maxPlayers) || 2)) : ['fishingCard','alchemy','tomb'].includes(gameType) ? 4 : gameType === 'demon' ? Math.min(4, Math.max(2, Number(room.maxPlayers) || 2)) : gameType === 'love' ? 2 : Math.min(4, room.maxPlayers || 4);
    const seats = room.players.map(p => ({ ...p }));
    const names = [getBotName(), ...(entry.defaultBotNames || [])];
    const desired = gameType === 'auction' ? Math.min(8, Math.max(seats.length, action === 'add_bot' ? Number(room.maxPlayers) || 8 : seats.length)) : action === 'add_bot' || ['fishingCard','alchemy','tomb'].includes(gameType) ? maxP : ['demon','dmd','love'].includes(gameType) ? Math.max(2, seats.length) : seats.length;
    if (desired > maxP) return { ok: false, error: '房间席位超过上限' };
    while (seats.length < desired) {
      const index = seats.length;
      seats.push({ id: 'AFF-BOT:web:' + room.id + ':' + index, name: names[index - 1] || '骰娘', isBot: true, isReady: true });
    }
    const cfg = { id: room.id, roomId: room.id, ownerId: room.hostId, ownerName: room.hostName,
      isSingle: false, entryFee: room.entryFee || 100, mode: gameType === 'demon' ? (demonEngine.DEMON_MODES[mode] ? mode : '经典') : mode,
      players: seats, assistant: body.assistant || room.auctionAssistant, venue: body.venue || room.gameMode, affConfig: getAffectionConfig() };
    if (['demon','fishingCard','dmd','love','alchemy','tomb'].includes(gameType)) {
      const fee = gameType === 'demon' ? Math.round(100 * demonEngine.DEMON_MODES[cfg.mode].multiplier) : 100;
      for (const seat of seats.filter(p => !p.isBot)) {
        const profile = estateProfiles.get ? estateProfiles.get(seat.id) : estateProfiles[seat.id];
        seat.paid = seat.authenticated !== false && !!profile && Number(profile.coins) >= fee;
      }
    }
    if (gameType === 'bounty') {
      cfg.profileValues = {};
      for (const seat of seats.filter(p => !p.isBot)) {
        const profile = estateProfiles.get ? estateProfiles.get(seat.id) : estateProfiles[seat.id];
        seat.paid = seat.authenticated !== false && !!profile;
        if (seat.paid) cfg.profileValues[seat.id] = profile;
      }
    }
    if (gameType === 'auction') {
      if (seats.filter(p => !p.isBot).length > 5) return { ok: false, error: '最多五位真人，需保留至少三个Bot席位' };
      for (const seat of seats.filter(p => !p.isBot)) {
        const profile = estateProfiles.get ? estateProfiles.get(seat.id) : estateProfiles[seat.id];
        seat.paid = seat.authenticated !== false && !!profile; seat.coins = profile?.coins || 0;
      }
    }
    try { game = entry.create(cfg); } catch (e) { return { ok:false, error:e.message }; }
    room.players = ['auction','bounty'].includes(gameType) ? game.players.map(p => ({ id:p.id, name:p.name, isBot:p.isBot, isReady:true, authenticated:seats.find(s=>s.id===p.id)?.authenticated })) : seats;
    if (['auction','bounty'].includes(gameType)) room.maxPlayers = Math.max(room.maxPlayers || 4, room.players.length);
    room[entry.gameKey] = game;
    room.gameMode = game.modeKey || mode;
    if (game.sourceHash) room.entryFee = game.entryFee;
    if (game.sourceHash) {
      for (const seat of seats.filter(p => !p.isBot && p.paid)) {
        const profile = estateProfiles.get ? estateProfiles.get(seat.id) : estateProfiles[seat.id];
        profile.coins -= game.entryFee;
        profile.syncVersion = (profile.syncVersion || 0) + 1; profile._dirty = true; profile.updatedAt = Date.now();
      }
      saveEstateDataToDisk?.();
    }
    entry.engine.stepBots?.(game);
  } else if (action === 'bot_step' || action === 'step_bots') {
    entry.engine.syncExternalProfiles?.(game, estateProfiles);
    entry.engine.stepBots?.(game, true);
  } else {
    entry.engine.syncExternalProfiles?.(game, estateProfiles);
    const result = entry.engine.stepGame?.(game, actorId, action, body);
    if (!result || !result.ok) return { ok: false, error: result?.error || result?.msg || '操作失败' };
    if (body.stepBots !== false) entry.engine.stepBots?.(game);
  }
  commitSourceEffects(gameType, game, estateProfiles, saveEstateDataToDisk);
  if (isGameFinished(game)) applyGameSettlement(gameType, game, estateProfiles, saveEstateDataToDisk, getAffectionConfig);
  const clientState = entry.engine.sanitizeForClient(game, actorId);
  room.status = isGameFinished(game) ? 'finished' : 'playing';
  room.logs = clientState.logs || [];
  room.updatedAt = Date.now();
  return { ok: true, [entry.stateKey]: clientState, state: clientState, logs: clientState.logs || [], room: publicRoom(room) };
}

function sanitizeRoomGame(room, observerId) {
  if (!room || !room.gameType) return {};
  const entry = ENGINES[room.gameType];
  if (!entry || !room[entry.gameKey]) return {};
  return {
    [entry.stateKey]: entry.engine.sanitizeForClient(room[entry.gameKey], observerId)
  };
}

module.exports = {
  ENGINES,
  recoverAuctionEscrow,
  publicRoom,
  isSupported,
  applyGameSettlement,
  handleSingle,
  handleRoomAction,
  sanitizeRoomGame
};
