'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const { server } = require('../renderer/server.js');

function httpRequest(serverInstance, options, postData) {
  return new Promise((resolve, reject) => {
    const addr = serverInstance.address();
    const opt = Object.assign({
      host: '127.0.0.1',
      port: addr.port,
      headers: {}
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

test('生化危机7 21点 端到端全链路 API 测试（单机练习场 + 联机多人房间）', async (t) => {
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  // ================= 1. 单机练习场测试 =================
  await t.test('1.1 单机初始状态获取与脱敏验证', async () => {
    const res = await httpRequest(server, {
      method: 'GET',
      path: `/api/blackjack/single/state?playerId=p_solo_1&playerName=${encodeURIComponent('孤胆特工')}`
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.ok, true);
    const state = res.json.state;
    assert.equal(state.isSingle, true);
    assert.equal(state.target, 21);
    assert.equal(state.p1.hp, 5);
    assert.equal(state.p2.hp, 5);
    assert.equal(state.p1.hand.length, 2);
    assert.equal(typeof state.p1.hand[0], 'number'); // 自己能看暗牌
    assert.equal(state.p2.hand[0], null); // 对手暗牌为 null
    assert.equal(typeof state.p2.hand[1], 'number'); // 对手明牌可见
    assert.equal(state.deckRemaining, 7); // 11 - 4 = 7
  });

  await t.test('1.2 单机抽牌与停牌链路', async () => {
    // Fixed legal deck: Bot must act after the player's stop declaration.
    // A successful Bot draw or trump reopens that declaration, as in QQ rules.
    const game = require('../renderer/blackjack_engine').getOrCreateSingleGame('p_solo_1', '孤胆特工');
    game.p1.hand = [7, 8]; game.p2.hand = [5, 6]; game.deck = [1, 2, 3, 4, 9, 10, 11];
    game.p1.trumps = []; game.p2.trumps = []; game.buffs = [];
    game.p1.stand = game.p2.stand = game.p1.busted = game.p2.busted = false;
    // 抽牌
    const drawRes = await httpRequest(server, {
      method: 'POST',
      path: '/api/blackjack/single/action'
    }, {
      action: 'draw',
      playerId: 'p_solo_1',
      playerName: '孤胆特工'
    });
    assert.equal(drawRes.status, 200);
    assert.equal(drawRes.json.ok, true);
    const afterDraw = drawRes.json.state;
    assert.ok(afterDraw.p1.hand.length >= 3);

    // 停牌
    const standRes = await httpRequest(server, {
      method: 'POST',
      path: '/api/blackjack/single/action'
    }, {
      action: 'stand',
      playerId: 'p_solo_1',
      playerName: '孤胆特工'
    });
    assert.equal(standRes.status, 200);
    assert.equal(standRes.json.ok, true);
    const afterStand = standRes.json.state;
    assert.equal(afterStand.p1.stand, false, 'Bot行动后应重置玩家旧停牌声明');
    assert.equal(afterStand.phase, 'playing');
    let state = afterStand;
    for (let i = 0; i < 20 && state.phase === 'playing'; i++) {
      const response = await httpRequest(server, {method:'POST',path:'/api/blackjack/single/action'}, {action:'stand',playerId:'p_solo_1',playerName:'孤胆特工'});
      assert.equal(response.status, 200); assert.equal(response.json.ok, true); state = response.json.state;
    }
    assert.ok(['settled','finished'].includes(state.phase), '合法停牌请求最终完成结算');
  });

  await t.test('1.3 单机使用王牌为自由动作，不跳过回合且玩家可继续操作', async () => {
    // 重启一局
    const restartRes = await httpRequest(server, {
      method: 'POST',
      path: '/api/blackjack/single/action'
    }, {
      action: 'restart',
      playerId: 'p_solo_trump',
      playerName: '王牌特工'
    });
    assert.equal(restartRes.status, 200);

    // 给玩家打一张王牌（直接使用自带的王牌或者先获取一张）
    const stateRes = await httpRequest(server, {
      method: 'GET',
      path: `/api/blackjack/single/state?playerId=p_solo_trump&playerName=${encodeURIComponent('王牌特工')}`
    });
    const { getOrCreateSingleGame } = require('../renderer/blackjack_engine');
    const trumpGame = getOrCreateSingleGame('p_solo_trump', '王牌特工');
    trumpGame.p1.hand = [2, 3]; // 安全点数
    trumpGame.p1.trumps = ['护盾'];

    // 施放该王牌
    const playRes = await httpRequest(server, {
      method: 'POST',
      path: '/api/blackjack/single/action'
    }, {
      action: 'play_trump',
      trumpName: '护盾',
      playerId: 'p_solo_trump',
      playerName: '王牌特工'
    });
    assert.equal(playRes.status, 200);
    const afterPlay = playRes.json.state;

    // 验证核心规则：打出王牌后绝不跳过玩家回合！
    assert.equal(afterPlay.p1.stand, false, '打出王牌后玩家依然未停牌');
    assert.equal(afterPlay.phase, 'playing', '游戏依然处于出牌阶段');

    // 玩家可以继续摸牌
    const continueDraw = await httpRequest(server, {
      method: 'POST',
      path: '/api/blackjack/single/action'
    }, {
      action: 'draw',
      playerId: 'p_solo_trump',
      playerName: '王牌特工'
    });
    assert.equal(continueDraw.status, 200);
    assert.equal(continueDraw.json.ok, true);
  });

  await t.test('1.4 系统配置同步骰娘名称，牌桌自动对齐插件配置', async () => {
    // 模拟插件向后端同步骰娘名称
    const syncRes = await httpRequest(server, {
      method: 'POST',
      path: '/api/system/config'
    }, {
      botName: '小海豹'
    });
    assert.equal(syncRes.status, 200);
    assert.ok(syncRes.json.botName.includes('小海豹'));

    // 获取新开牌局，验证骰娘名称已自动应用
    const singleRes = await httpRequest(server, {
      method: 'POST',
      path: '/api/blackjack/single/action'
    }, {
      action: 'restart',
      playerId: 'p_test_bot_name',
      playerName: '测试员'
    });
    assert.equal(singleRes.status, 200);
    assert.ok(singleRes.json.state.p2.name.includes('小海豹'), '骰娘名称必须匹配插件设置的称呼');
  });

  // ================= 2. 联机多人房间测试 =================
  let testRoomId = '';

  await t.test('2.1 创建生化危机7 21点联机房间', async () => {
    const createRes = await httpRequest(server, {
      method: 'POST',
      path: '/api/room/create'
    }, {
      title: '生化21点高手局',
      gameType: 'blackjack',
      gameMode: '生化7赌命',
      hostId: 'host_player_1',
      hostName: '伊森·温特斯'
    });
    assert.equal(createRes.status, 200);
    assert.equal(createRes.json.ok, true);
    const room = createRes.json.room;
    testRoomId = room.id;
    assert.equal(room.status, 'waiting', '创建房间后必须为 waiting 等待状态');
    assert.equal(createRes.json.bjState, undefined, '创建房间且未入满时不能直接开始对决');
    assert.equal(room.players.length, 1, '创建房间后仅有房主一人');
  });

  await t.test('2.2 挑战者加入房间并自动启动对决', async () => {
    const joinRes = await httpRequest(server, {
      method: 'POST',
      path: '/api/room/join'
    }, {
      roomId: testRoomId,
      playerId: 'guest_player_2',
      playerName: '克里斯·雷德菲尔德',
      role: 'player'
    });
    assert.equal(joinRes.status, 200);
    assert.equal(joinRes.json.ok, true);
    assert.equal(joinRes.json.room.status, 'playing', '挑战者加入后席位满2人，状态变更为 playing');
    assert.ok(joinRes.json.bjState, '应同步返回 blackjack 状态');
    assert.equal(joinRes.json.bjState.target, 21);
    assert.equal(joinRes.json.bjState.isSingle, false);
    assert.equal(joinRes.json.bjState.entryFee, 100);
    assert.equal(joinRes.json.bjState.prizePool, 200, '双倍胜者奖池回报');

    // 视角脱敏测试：挑战者视角下，自己的暗牌可见，房主的暗牌为 null
    const bj = joinRes.json.bjState;
    assert.equal(bj.p2.isSelf, true);
    assert.equal(typeof bj.p2.hand[0], 'number');
    assert.equal(bj.p1.hand[0], null);
  });

  await t.test('2.3 房主视角查询房间状态', async () => {
    const stateRes = await httpRequest(server, {
      method: 'GET',
      path: `/api/room/state?roomId=${testRoomId}&playerId=host_player_1`
    });
    assert.equal(stateRes.status, 200);
    assert.equal(stateRes.json.ok, true);
    const bj = stateRes.json.bjState;
    assert.ok(bj);
    assert.equal(bj.p1.isSelf, true);
    assert.equal(typeof bj.p1.hand[0], 'number');
    assert.equal(bj.p2.hand[0], null);
  });

  await t.test('2.4 联机双方操作与停牌结算', async () => {
    // 房主停牌
    const p1StandRes = await httpRequest(server, {
      method: 'POST',
      path: '/api/room/action'
    }, {
      roomId: testRoomId,
      actorId: 'host_player_1',
      actorName: '伊森·温特斯',
      action: 'stand'
    });
    assert.equal(p1StandRes.status, 200);
    assert.equal(p1StandRes.json.bjState.p1.stand, true);

    // 挑战者停牌，双方均停牌触发结算
    const p2StandRes = await httpRequest(server, {
      method: 'POST',
      path: '/api/room/action'
    }, {
      roomId: testRoomId,
      actorId: 'guest_player_2',
      actorName: '克里斯·雷德菲尔德',
      action: 'stand'
    });
    assert.equal(p2StandRes.status, 200);
    const finalState = p2StandRes.json.bjState;
    assert.equal(finalState.phase, 'settled', '双方停牌后应进入 settled 阶段');
    assert.ok(finalState.roundResult, '应生成回合比点结算结果');
    // 结算后双方暗牌全部公开
    assert.notEqual(finalState.p1.hand[0], null);
    assert.notEqual(finalState.p2.hand[0], null);
  });

  await t.test('2.5 单人开房可召唤骰娘入座', async () => {
    const soloRoomRes = await httpRequest(server, {
      method: 'POST',
      path: '/api/room/create'
    }, {
      title: '单人等待房',
      gameType: 'blackjack',
      gameMode: '生化7赌命',
      hostId: 'solo_host_123',
      hostName: '贝克大叔'
    });
    const soloRoomId = soloRoomRes.json.room.id;
    assert.equal(soloRoomRes.json.room.status, 'waiting');

    // 召唤骰娘
    const addBotRes = await httpRequest(server, {
      method: 'POST',
      path: '/api/room/action'
    }, {
      roomId: soloRoomId,
      actorId: 'solo_host_123',
      actorName: '贝克大叔',
      action: 'add_bot'
    });
    assert.equal(addBotRes.status, 200);
    assert.equal(addBotRes.json.room.status, 'playing');
    assert.ok(addBotRes.json.bjState);
    assert.equal(addBotRes.json.bjState.p2.isBot, true);
    assert.ok(addBotRes.json.bjState.p2.name.includes('🎲'));

    // 恢复测试环境骰娘称呼
    await httpRequest(server, { method: 'POST', path: '/api/system/config' }, { botName: '骰娘' });
  });

  await t.test('2.6 对决彻底终局时发放双倍入场费收益与好感度入账', async () => {
    const pId = 'p_settle_winner';
    const initRes = await httpRequest(server, {
      method: 'POST',
      path: '/api/blackjack/single/action'
    }, {
      action: 'restart',
      playerId: pId,
      playerName: '卢卡斯'
    });
    assert.equal(initRes.status, 200);

    const { getOrCreateSingleGame } = require('../renderer/blackjack_engine');
    const game = getOrCreateSingleGame(pId, '卢卡斯');
    game.p1.hand = [10, 11]; // 21点
    game.p1.stand = true;
    game.p1.trumps = [];
    game.p2.hand = [10, 5]; // 15点
    game.p2.hp = 1; // 仅剩1血
    game.p2.stand = true;
    game.p2.trumps = [];
    game.buffs = [];

    // 触发结算
    const finishRes = await httpRequest(server, {
      method: 'POST',
      path: '/api/blackjack/single/action'
    }, {
      action: 'stand',
      playerId: pId,
      playerName: '卢卡斯'
    });
    assert.equal(finishRes.status, 200);
    assert.equal(finishRes.json.state.phase, 'finished');
    assert.ok(finishRes.json.state.settlement);
    assert.equal(finishRes.json.state.settlement.prizePool, 200);
    assert.equal(finishRes.json.state.settlement.p1AffectionDelta, 5);
  });
});
