'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const { server, estateProfiles } = require('../renderer/server.js');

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

test('四只刀 端到端全链路 API 测试（单机练习场 + 联机多人房间）', async (t) => {
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  const testPlayerId = 'fk_player_' + Date.now();
  const testPlayerName = '刀神阿伟';

  // 1.1 单机初始状态获取与脱敏
  const stateRes1 = await httpRequest(server, {
    method: 'GET',
    path: `/api/fourknife/single/state?playerId=${testPlayerId}&playerName=${encodeURIComponent(testPlayerName)}`
  });
  assert.equal(stateRes1.status, 200);
  assert.equal(stateRes1.json.ok, true);
  const state1 = stateRes1.json.state;
  assert.equal(state1.mode, 'pve');
  assert.equal(state1.status, 'arranging');
  assert.equal(state1.seats.length, 4);

  // 验证手牌脱敏：玩家自己能看手牌，机器人手牌为 null
  assert.ok(state1.seats[0].cards[0] !== null, '真人应能看手牌');
  assert.equal(state1.seats[1].cards[0], null, 'AI 1 手牌必须脱敏');

  // 1.2 单机智能一键刁牌
  const arrangeRes = await httpRequest(server, {
    method: 'POST',
    path: '/api/fourknife/single/action'
  }, {
    playerId: testPlayerId,
    playerName: testPlayerName,
    action: 'auto_arrange'
  });
  assert.equal(arrangeRes.status, 200);
  assert.equal(arrangeRes.json.ok, true);
  const state2 = arrangeRes.json.state;
  assert.equal(state2.seats[0].arranged, true, '真人应已刁牌锁定');
  assert.equal(state2.status, 'betting', '全员刁牌后进入押注轮');

  // 1.3 押注操作（过牌/跟注）
  if (state2.currentTurn === 0) {
    const betRes = await httpRequest(server, {
      method: 'POST',
      path: '/api/fourknife/single/action'
    }, {
      playerId: testPlayerId,
      playerName: testPlayerName,
      action: 'check'
    });
    assert.equal(betRes.status, 200);
    assert.equal(betRes.json.ok, true);
  }

  // 2.1 联机对决房间创建
  const createRes = await httpRequest(server, {
    method: 'POST',
    path: '/api/room/create'
  }, {
    title: '民间四只刀高奖池争霸',
    gameType: 'fourKnife',
    gameMode: '标准对决',
    entryFee: 200,
    maxPlayers: 4,
    hostId: testPlayerId,
    hostName: testPlayerName
  });
  assert.equal(createRes.status, 200);
  assert.equal(createRes.json.ok, true);
  const room = createRes.json.room;
  assert.equal(room.gameType, 'fourKnife');

  // 2.2 召唤骰娘/AI入座
  const addBotRes = await httpRequest(server, {
    method: 'POST',
    path: '/api/room/action'
  }, {
    roomId: room.id,
    action: 'add_bot',
    actorId: testPlayerId
  });
  assert.equal(addBotRes.status, 200);
  assert.equal(addBotRes.json.ok, true);
  assert.ok(addBotRes.json.fkState, '入座后应返回四只刀对局状态');
  assert.equal(addBotRes.json.fkState.status, 'arranging');
});
