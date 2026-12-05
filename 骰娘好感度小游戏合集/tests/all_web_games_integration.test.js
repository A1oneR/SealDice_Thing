'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const { server, estateProfiles, estateSessions, saveEstateDataToDisk } = require('../renderer/server.js');
const webGamesRouter = require('../renderer/web_games_router.js');

// 导入 8 款小游戏独立引擎
const demonEngine = require('../renderer/demon_engine.js');
const fishingCardEngine = require('../renderer/fishingcard_engine.js');
const auctionEngine = require('../renderer/auction_engine.js');
const dmdEngine = require('../renderer/dmd_engine.js');
const loveEngine = require('../renderer/love_engine.js');
const alchemyEngine = require('../renderer/alchemy_engine.js');
const tombEngine = require('../renderer/tomb_engine.js');
const bountyEngine = require('../renderer/bounty_engine.js');

function httpRequest(serverInstance, options, postData) {
  return new Promise((resolve, reject) => {
    const addr = serverInstance.address();
    const opt = Object.assign({
      host: '127.0.0.1',
      port: addr.port,
      headers: {
        'Connection': 'close'
      }
    }, options);

    require('./helpers/web_game_session').authenticateFixture(opt,postData,require('../renderer/server'));

    if (postData) {
      if (typeof postData === 'object') {
        postData = JSON.stringify(postData);
        opt.headers['Content-Type'] = 'application/json';
      }
      opt.headers['Content-Length'] = Buffer.byteLength(postData);
    }

    const req = http.request(opt, (res) => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(body); } catch (_) {}
        resolve({ status: res.statusCode, headers: res.headers, body, json });
      });
    });
    req.on('error', reject);
    if (postData) req.write(postData);
    req.end();
  });
}

test('8 款扩展小游戏完整引擎与结算测试', async (t) => {
  const affConfig = {
    demonWin: 10,
    demonLoss: 5,
    fishingCardWin: 12,
    fishingCardLoss: 6,
    auctionWin: 15,
    auctionLoss: 8,
    dmdWin: 10,
    dmdLoss: 5,
    loveWin: 10,
    loveLoss: 5,
    alchemyWin: 10,
    alchemyLoss: 5,
    tombWin: 10,
    tombLoss: 5,
    duelWinAffection: 10,
    duelLossAffection: 5
  };

  await t.test('1. 恶魔轮盘赌 (demon) 引擎与单人游戏流程', () => {
    const game = demonEngine.createDemonGame({
      players: [
        { id: 'p1', name: '玩家A', isBot: false },
        { id: 'p2', name: '恶魔骰娘', isBot: true }
      ],
      entryFee: 100,
      affConfig,
      isSingle: true
    });
    assert.equal(game.players.length, 2);
    assert.ok(game.cylinder.length > 0);
    assert.equal(game.status, 'playing');

    // 原版随机首手；此用例显式选择玩家回合，避免依赖先手运气。
    game.turnIndex = game.players.findIndex(p => p.id === 'p1');
    // 测试道具使用或射击
    const actRes = demonEngine.stepGame(game, 'p1', 'shoot_opp');
    assert.ok(actRes.ok);

    // 测试脱敏
    const sanitized = demonEngine.sanitizeForClient(game, 'p1');
    assert.equal(sanitized.cylinder, null); // 弹夹脱敏

    // 测试子模式切换与11种模式覆盖
    const switchRes = demonEngine.stepGame(game, 'p1', 'switch_mode', { mode: '道具' });
    assert.ok(switchRes.ok);
    assert.equal(game.modeKey, '道具');
    assert.ok(game.players.every(p => p.maxHp === 5 && p.hp === 5));
    assert.equal(game.modeMultiplier, 1.25);

    // 测试模式列表完整性 (11种模式)
    const modes = demonEngine.DEMON_MODES;
    assert.ok(modes);
    assert.equal(Object.keys(modes).length, 11);
    ['经典', '道具', '勇者', '金币', '简易', '秒杀', '薛定谔', '量子', '欧皇', '赌徒', '随机'].forEach(k => {
      assert.ok(modes[k], `Mode ${k} should exist`);
      demonEngine.resetToMode(game, k);
      assert.equal(game.modeKey, k);
    });

    const sanitizedMode = demonEngine.sanitizeForClient(game, 'p1');
    assert.ok(Array.isArray(sanitizedMode.availableModes));
    assert.equal(sanitizedMode.availableModes.length, 11);

    // 测试单人管理
    const single = demonEngine.getOrCreateSingleGame('p_demon_solo', '独行侠');
    assert.ok(single);
    assert.equal(single.isSingle, true);
  });

  await t.test('2. 钓鱼牌 (fishingCard) 引擎与出牌流程', () => {
    const game = fishingCardEngine.createFishingCardGame({
      players: [
        { id: 'p1', name: '玩家A', isBot: false },
        { id: 'bot1', name: 'AI 1', isBot: true },
        { id: 'bot2', name: 'AI 2', isBot: true },
        { id: 'bot3', name: 'AI 3', isBot: true }
      ],
      entryFee: 50,
      affConfig,
      isSingle: true
    });
    assert.equal(game.players.length, 4);
    assert.equal(game.status, 'playing');
    assert.ok(game.drawPile.length > 0);
    assert.equal(game.players[0].hand.length, 5);

    // 摸牌/出牌
    const p1Card = game.players[0].hand[0];
    const discardRes = fishingCardEngine.stepGame(game, 'p1', 'discard', { cardIndex: 0 });
    assert.ok(discardRes.ok);

    // 机器人出牌
    fishingCardEngine.stepBots(game);

    // 客户端脱敏
    const sanitized = fishingCardEngine.sanitizeForClient(game, 'p1');
    assert.equal(sanitized.players[1].hand[0], null); // 对手手牌脱敏
  });

  await t.test('3. 竞拍之王 (auction) 引擎与出价结算', () => {
    const game = auctionEngine.createAuctionGame({
      players: [
        { id: 'p1', name: '买家A', isBot: false },
        { id: 'bot1', name: '竞拍AI', isBot: true }
      ],
      entryFee: 100,
      affConfig,
      isSingle: true
    });
    const initial = auctionEngine.sanitizeForClient(game, 'p1');
    assert.equal(initial.cells.length, 120);
    assert.equal(game.status, 'playing');
    assert.equal(game.players.filter(p => p.isBot).length, 3);
    const cell = initial.cells.find(c => !c.revealed).label;
    assert.ok(auctionEngine.stepGame(game, 'p1', 'explore', { cell }).ok);
    assert.ok(auctionEngine.stepGame(game, 'p1', 'bid', { amount: 150000 }).ok);
    const sanitized = auctionEngine.sanitizeForClient(game, 'p1');
    assert.equal(sanitized.ownBid, 150000);
    assert.equal(sanitized.cells.length, 120);
    assert.equal(sanitized.container.saleValue, undefined);
  });

  await t.test('4. 亡命神抽 (dmd) 引擎与抽牌/收集', () => {
    const game = dmdEngine.createDmdGame({
      players: [
        { id: 'p1', name: '神抽狗', isBot: false },
        { id: 'bot1', name: 'AI牌友', isBot: true }
      ],
      entryFee: 50,
      affConfig,
      isSingle: true
    });
    assert.equal(game.status, 'playing');
    assert.ok(game.deck.length > 0);

    // 抽一张牌
    const drawRes = dmdEngine.stepGame(game, 'p1', 'draw');
    assert.ok(drawRes.ok);

    // 停牌收集
    if (game.status === 'playing' && game.turnIndex === 0) {
      const bankRes = dmdEngine.stepGame(game, 'p1', 'bank');
      assert.ok(bankRes.ok);
    }

    const sanitized = dmdEngine.sanitizeForClient(game, 'p1');
    assert.ok(sanitized);
    assert.equal(sanitized.deckCount, game.deck.length);
  });

  await t.test('5. 爱赢一切 (love) 引擎与下注/决斗', () => {
    const game = loveEngine.createLoveGame({
      players: [
        { id: 'p1', name: '纯爱战神', isBot: false },
        { id: 'bot1', name: '牛头人AI', isBot: true }
      ],
      entryFee: 100,
      affConfig,
      isSingle: true
    });
    assert.equal(game.players.length, 2);
    assert.equal(game.status, 'playing');
    assert.equal(game.players.reduce((sum,p)=>sum+p.chips,0)+game.pot+game.carryPot, 40);

    // 下注/跟注
    const betRes = loveEngine.stepGame(game, 'p1', game.phase === 'round_result' ? 'next_round' : 'call');
    assert.ok(betRes.ok);

    const sanitized = loveEngine.sanitizeForClient(game, 'p1');
    assert.ok(sanitized);
    if (!['round_result','finished'].includes(game.phase)) assert.ok(sanitized.players[1].cards.filter(c => c.hidden).length >= 2); // 只公开允许的牌
  });

  await t.test('6. 魔幻牌炼金术师 (alchemy) 引擎与元素出牌', () => {
    const game = alchemyEngine.createAlchemyGame({
      players: [
        { id: 'p1', name: '爱德华', isBot: false },
        { id: 'bot1', name: '阿尔冯斯', isBot: true },
        { id: 'bot2', name: '罗伊', isBot: true },
        { id: 'bot3', name: '莉莎', isBot: true }
      ],
      entryFee: 50,
      affConfig,
      isSingle: true
    });
    assert.equal(game.players.length, 4);
    assert.equal(game.status, 'playing');
    assert.equal(game.players[0].hand.length, 7);

    // 出牌
    const index = game.players[0].hand.findIndex(c => c.type === 'ELEMENT' && c.attr !== 'CONSERVATION');
    const playRes = alchemyEngine.stepGame(game, 'p1', index >= 0 ? 'play' : 'end_turn', { indexes: [index + 1] });
    assert.ok(playRes.ok);

    const sanitized = alchemyEngine.sanitizeForClient(game, 'p1');
    assert.ok(sanitized);
    assert.equal(sanitized.players[1].hand.length, 0); // 对手手牌脱敏
  });

  await t.test('7. 古墓夺宝 (tomb) 引擎与轮抽', () => {
    const game = tombEngine.createTombGame({
      players: [
        { id: 'p1', name: '印第安纳', isBot: false },
        { id: 'bot1', name: '劳拉', isBot: true },
        { id: 'bot2', name: '内森', isBot: true },
        { id: 'bot3', name: '胡八一', isBot: true }
      ],
      entryFee: 50,
      affConfig,
      isSingle: true
    });
    assert.equal(game.players.length, 4);
    assert.equal(game.status, 'playing');
    assert.equal(game.treasures.length, 5);

    // 轮抽选宝藏
    const draftRes = tombEngine.stepGame(game, 'p1', 'pick', { slot: 1 });
    assert.ok(draftRes.ok);

    // 机器人选宝藏
    tombEngine.stepBots(game);

    const sanitized = tombEngine.sanitizeForClient(game, 'p1');
    assert.ok(sanitized);
  });

  await t.test('8. 赏金对决 (bounty) 引擎与战术移动', () => {
    const game = bountyEngine.createBountyGame({
      players: [
        { id: 'p1', name: '赏金猎人A', isBot: false },
        { id: 'bot1', name: '流浪枪手', isBot: true }
      ],
      entryFee: 0,
      affConfig,
      isSingle: true
    });
    assert.equal(game.players.length, 6);
    assert.equal(bountyEngine.sanitizeForClient(game,'p1').cells.length,169);
    assert.equal(game.status, 'playing');

    // 移动/行动
    const moveRes = bountyEngine.stepGame(game, 'p1', 'submit', { commands: '侦查；等待' });
    assert.ok(moveRes.ok);

    const sanitized = bountyEngine.sanitizeForClient(game, 'p1');
    assert.ok(sanitized);
    assert.equal(sanitized.cells.length,169);
  });
});

test('Web Games Router 双向结算逻辑与数据持久化校验', async (t) => {
  const affConfig = {
    demonWin: 10,
    demonLoss: 5,
    fishingCardWin: 12,
    fishingCardLoss: 6,
    auctionWin: 15,
    auctionLoss: 8,
    dmdWin: 10,
    dmdLoss: 5,
    loveWin: 10,
    loveLoss: 5,
    alchemyWin: 10,
    alchemyLoss: 5,
    tombWin: 10,
    tombLoss: 5
  };

  const testUserId = 'test_settle_user_' + Date.now();
  const profile = {
    userId: testUserId,
    name: '测试大亨',
    coins: 1000,
    affection: 100,
    syncVersion: 1,
    stats: {}
  };
  estateProfiles.set(testUserId, profile);

  // 1. 恶魔轮盘赌结算应用
  const mockDemonGame = {
    status: 'finished',
    winnerId: testUserId,
    entryFee: 100,
    players: [
      { id: testUserId, name: '测试大亨', isBot: false, damageDealt: 4, kills: 1 },
      { id: 'bot_demon', name: '恶魔', isBot: true, damageDealt: 1, kills: 0 }
    ],
    mode: 'classic'
  };

  webGamesRouter.applyGameSettlement(
    'demon',
    mockDemonGame,
    estateProfiles,
    () => {},
    () => affConfig
  );

  assert.equal(mockDemonGame.profileSettled, true);
  assert.ok(profile.coins > 1000, '获胜后金币增加');
  assert.ok(profile.affection > 100, '获胜后好感度增加');
  assert.ok(profile.stats.demon, 'stats.demon 必须存在');
  assert.equal(profile.stats.demon.wins, 1);
  assert.ok(profile.demon, 'p.demon 汇总必须存在');
  assert.equal(profile.demon.wins, 1);
  assert.equal(profile._dirty, true);
  assert.ok(profile.syncVersion >= 2);

  // 2. 钓鱼牌结算应用
  const mockFishingGame = {
    status: 'finished',
    winnerId: testUserId,
    entryFee: 50,
    players: [
      { id: testUserId, name: '测试大亨', isBot: false, score: 320, cardsEaten: 12, bestCombo: '大三元', highestCard: '帅' },
      { id: 'b1', name: 'B1', isBot: true, score: 100, cardsEaten: 4 },
      { id: 'b2', name: 'B2', isBot: true, score: 60, cardsEaten: 2 },
      { id: 'b3', name: 'B3', isBot: true, score: 20, cardsEaten: 1 }
    ]
  };

  webGamesRouter.applyGameSettlement(
    'fishingCard',
    mockFishingGame,
    estateProfiles,
    () => {},
    () => affConfig
  );
  assert.ok(profile.stats.fishingCard);
  assert.equal(profile.stats.fishingCard.fishingCardWins, 1);
  assert.equal(profile.stats.fishingCard.fishingCardScore, 320);

  // 3. 竞拍之王结算应用
  const mockAuctionGame = {
    status: 'finished',
    winnerId: testUserId,
    entryFee: 100,
    winningBid: 120,
    saleCoins: 350,
    profit: 230,
    purchasedItems: [{ name: '明代瓷器' }, { name: '黄金罗盘' }],
    players: [
      { id: testUserId, name: '测试大亨', isBot: false },
      { id: 'bot_auc', name: 'AI买家', isBot: true }
    ],
    bidRounds: 4
  };

  webGamesRouter.applyGameSettlement(
    'auction',
    mockAuctionGame,
    estateProfiles,
    () => {},
    () => affConfig
  );
  assert.ok(profile.stats.auction);
  assert.equal(profile.stats.auction.bestAuctionProfit, 230);
  assert.equal(profile.stats.auction.auctionSpend, 120);
  assert.equal(profile.stats.auction.auctionRevenue, 350);

  // 4. 亡命神抽结算应用
  const mockDmdGame = {
    status: 'finished',
    winnerId: testUserId,
    entryFee: 50,
    players: [
      { id: testUserId, name: '测试大亨', isBot: false, score: 45, grandSlams: 1 },
      { id: 'bot_dmd', name: 'AI牌友', isBot: true, score: 20, grandSlams: 0 }
    ]
  };

  webGamesRouter.applyGameSettlement(
    'dmd',
    mockDmdGame,
    estateProfiles,
    () => {},
    () => affConfig
  );
  assert.ok(profile.stats.dmd);
  assert.equal(profile.stats.dmd.wins, 1);
  assert.equal(profile.stats.dmd.grandSlams, 1);

  // 5. 爱赢一切结算应用
  const mockLoveGame = {
    status: 'finished',
    winnerId: testUserId,
    entryFee: 100,
    players: [
      { id: testUserId, name: '测试大亨', isBot: false, chips: 40, roundsWon: 3, winsAllCount: 1, cheatWins: 1, cheatLosses: 0, cheatPenalties: 0 },
      { id: 'bot_love', name: 'AI情敌', isBot: true, chips: 0, roundsWon: 0 }
    ]
  };

  webGamesRouter.applyGameSettlement(
    'love',
    mockLoveGame,
    estateProfiles,
    () => {},
    () => affConfig
  );
  assert.ok(profile.stats.love);
  assert.equal(profile.stats.love.wins, 1);
  assert.equal(profile.stats.love.loveWinsAll, 1);

  // 6. 魔幻牌结算应用
  const mockAlchemyGame = {
    status: 'finished',
    winnerId: testUserId,
    entryFee: 50,
    players: [
      { id: testUserId, name: '测试大亨', isBot: false, score: 88, roundsPlayed: 12, elementCardsPlayed: 15, magicCardsPlayed: 2, conservationUsed: 1 },
      { id: 'b1', name: 'B1', isBot: true, score: 40 },
      { id: 'b2', name: 'B2', isBot: true, score: 30 },
      { id: 'b3', name: 'B3', isBot: true, score: 10 }
    ]
  };

  webGamesRouter.applyGameSettlement(
    'alchemy',
    mockAlchemyGame,
    estateProfiles,
    () => {},
    () => affConfig
  );
  assert.ok(profile.stats.alchemy);
  assert.equal(profile.stats.alchemy.wins, 1);
  assert.equal(profile.stats.alchemy.alchemyBestScore, 88);

  // 7. 古墓夺宝结算应用
  const mockTombGame = {
    status: 'finished',
    winnerId: testUserId,
    entryFee: 50,
    players: [
      { id: testUserId, name: '测试大亨', isBot: false, isDead: false, totalValue: 240, treasures: [{}, {}, {}] },
      { id: 'b1', name: 'B1', isBot: true, isDead: true, deathReason: 'weight', totalValue: 0, treasures: [] },
      { id: 'b2', name: 'B2', isBot: true, isDead: true, deathReason: 'magic', totalValue: 0, treasures: [] },
      { id: 'b3', name: 'B3', isBot: true, isDead: true, deathReason: 'scarabs', totalValue: 0, treasures: [] }
    ]
  };

  webGamesRouter.applyGameSettlement(
    'tomb',
    mockTombGame,
    estateProfiles,
    () => {},
    () => affConfig
  );
  assert.ok(profile.stats.tomb);
  assert.equal(profile.stats.tomb.wins, 1);
  assert.equal(profile.stats.tomb.tombSurvivals, 1);
  assert.equal(profile.stats.tomb.tombBestEscape, 240);

  // 8. 赏金对决结算应用
  const mockBountyGame = {
    status: 'finished',
    winnerId: testUserId,
    entryFee: 0,
    players: [
      { id: testUserId, name: '测试大亨', isBot: false, extracted: true, hasBounty: true, kills: 3, bossKills: 1, cluesFound: 2, roundsSurvived: 15 },
      { id: 'bot_bounty', name: 'AI', isBot: true, extracted: false, kills: 0 }
    ]
  };

  webGamesRouter.applyGameSettlement(
    'bounty',
    mockBountyGame,
    estateProfiles,
    () => {},
    () => affConfig
  );
  assert.ok(profile.stats.bounty);
  assert.equal(profile.stats.bounty.wins, 1);
  assert.equal(profile.stats.bounty.bountyEscapes, 1);
  assert.equal(profile.stats.bounty.bountyBounties, 1);
  assert.ok(profile.bounty, 'profile.bounty 必须存在');
  assert.equal(profile.bounty.escapes, 1);
  assert.equal(profile.bounty.bounties, 1);
});

test('HTTP 端到端全链路 API 覆盖（8 款小游戏状态获取、操作执行与多人联机房间）', async (t) => {
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });

  t.after(async () => {
    if (typeof server.closeAllConnections === 'function') {
      server.closeAllConnections();
    }
    await new Promise((resolve) => server.close(resolve));
  });

  const all8Games = ['demon', 'fishingCard', 'auction', 'dmd', 'love', 'alchemy', 'tomb', 'bounty'];
  const testPlayerId = 'p_e2e_all_' + Date.now();
  const testPlayerName = '游戏全能王';
  estateProfiles.set(testPlayerId,{id:testPlayerId,name:testPlayerName,registered:true,coins:10000,affection:0,stats:{},syncVersion:1});

  for (const g of all8Games) {
    await t.test(`E2E 单人模式: ${g}`, async () => {
      // 1. GET /api/<game>/single/state
      const stateRes = await httpRequest(server, {
        method: 'GET',
        path: `/api/${g}/single/state?playerId=${testPlayerId}&playerName=${encodeURIComponent(testPlayerName)}`
      });
      assert.equal(stateRes.status, 200);
      assert.equal(stateRes.json.ok, true);
      assert.ok(stateRes.json.state, `${g} 状态必须返回`);

      // 2. POST /api/<game>/single/action (restart)
      const actionRes = await httpRequest(server, {
        method: 'POST',
        path: `/api/${g}/single/action`
      }, {
        playerId: testPlayerId,
        playerName: testPlayerName,
        action: 'restart'
      });
      assert.equal(actionRes.status, 200);
      assert.equal(actionRes.json.ok, true);
      assert.ok(actionRes.json.state);
    });

    await t.test(`E2E 多人联机房间模式: ${g}`, async () => {
      // 1. 创建联机房间
      const createRes = await httpRequest(server, {
        method: 'POST',
        path: '/api/room/create'
      }, {
        title: `测试房间_${g}`,
        gameType: g,
        gameMode: g === 'bounty' ? 'pvpve' : 'classic',
        hostId: testPlayerId,
        hostName: testPlayerName
      });
      assert.equal(createRes.status, 200);
      assert.equal(createRes.json.ok, true);
      const roomId = createRes.json.room.id;

      // 2. 召唤骰娘入座 (add_bot)
      const addBotRes = await httpRequest(server, {
        method: 'POST',
        path: '/api/room/action'
      }, {
        roomId,
        actorId: testPlayerId,
        actorName: testPlayerName,
        action: 'add_bot'
      });
      assert.equal(addBotRes.status, 200);
      assert.equal(addBotRes.json.ok, true);
      assert.ok(addBotRes.json.room);

      // 3. 房间状态轮询 GET /api/room/state，脱敏验证
      const roomStateRes = await httpRequest(server, {
        method: 'GET',
        path: `/api/room/state?roomId=${roomId}&playerId=${testPlayerId}`
      });
      assert.equal(roomStateRes.status, 200);
      assert.equal(roomStateRes.json.ok, true);
      assert.ok(roomStateRes.json.room);
      assert.ok(roomStateRes.json[`${g}State`], `房间状态必须包含 ${g}State`);
    });
  }

  await t.test('E2E 用户数据读取已包含新游戏默认统计项', async () => {
    const token='all-web-own-profile';estateSessions.set(token,{playerId:testPlayerId,playerName:'测试玩家',expiresAt:Date.now()+60000});
    const profRes = await httpRequest(server, {
      method: 'GET',
      path: `/api/profile?userId=${testPlayerId}`,headers:{'x-session-token':token}
    });
    assert.equal(profRes.status, 200);
    assert.equal(profRes.json.ok, true);
    const p = profRes.json.profile;
    assert.ok(p.stats);
    assert.ok(p.stats.love, 'profile 必须包含 love 统计');
    assert.ok(p.stats.alchemy, 'profile 必须包含 alchemy 统计');
    assert.ok(p.stats.tomb, 'profile 必须包含 tomb 统计');
    assert.ok(p.stats.bounty, 'profile 必须包含 bounty 统计');
    assert.ok(p.bounty, 'profile 必须包含 bounty 专属对象');
  });
});
