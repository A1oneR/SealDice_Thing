'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const engine = require('../renderer/demon_engine');
const { createRulesRuntime } = require('../renderer/source_rules_runtime');
const router = require('../renderer/web_games_router');
const seats = [{ id: 'human', name: '玩家', isBot: false }, { id: 'bot', name: '固定对手', isBot: true }];
function rng(seed = 1234) { return () => ((seed = Math.imul(seed, 1664525) + 1013904223 | 0) >>> 0) / 4294967296; }
function game(modeKey = '经典', isSingle = true) {
  const g = engine.createDemonGame({ id: 'test', ownerId: 'human', players: seats, modeKey, isSingle, random: rng() });
  g.turn = g.players.findIndex(p => p.id === 'human');
  g.current().items = [];
  g.shells = [0, 1, 1, 0]; g.displayLive = 2; g.displayBlank = 2;
  return g;
}
const snapshot = g => JSON.parse(JSON.stringify({ players: g.players, turn: g.turn, shells: g.shells, round: g.round,
  damageMod: g.damageMod, sawed: g.sawed, glassActive: g.glassActive, glassResult: g.glassResult, displayLive: g.displayLive, displayBlank: g.displayBlank }));

test('序列化恢复已淘汰玩家：后续结算的金币、好感、战绩与原QQ规则一致且只结算一次',async()=>{
 const players=[{id:'restore-a',name:'甲',isBot:false},{id:'restore-b',name:'乙',isBot:false},{id:'restore-c',name:'丙',isBot:false},{id:'restore-d',name:'丁',isBot:false}];
 for(const path of ['web','native']){
  const original=engine.createDemonGame({id:'restore-dead',ownerId:players[0].id,players,random:rng(12)});
  original.players.forEach(p=>{p.hp=4;p.amulets=0;p.items=[];});
  original.damage(original.players.find(p=>p.id==='restore-a'),4,original.players.find(p=>p.id==='restore-b'));
  const serial=engine.exportState(original);let restored,runtime;
  if(path==='web'){restored=engine.restoreState(serial);runtime=engine.getRulesRuntime(restored);}
  else {runtime=createRulesRuntime();for(const p of players)runtime.seedProfile(p,{coins:0});restored=runtime.api.DemonGame.revive(JSON.parse(JSON.stringify(original)));}
  assert.equal(restored.deadPlayers[0],restored.players.find(p=>p.id==='restore-a'),path+': dead seats must point to canonical players after JSON');
  restored.damage(restored.players.find(p=>p.id==='restore-b'),4,restored.players.find(p=>p.id==='restore-c'));
  restored.damage(restored.players.find(p=>p.id==='restore-c'),4,restored.players.find(p=>p.id==='restore-d'));restored.status='finished';
  let settlement;if(path==='web')settlement=engine.settleGame(restored);else await runtime.api.demonSettle(restored,{},{});
  const profiles=new Map(players.map(p=>[p.id,{id:p.id,coins:9900,affection:200,stats:{},demon:{rating:1000}}]));
  if(path==='web'){
   assert.equal(settlement.affection['restore-a'],-10);assert.equal(settlement.affection['restore-b'],0);assert.equal(settlement.affection['restore-c'],2);assert.equal(settlement.affection['restore-d'],5);
   router.applyGameSettlement('demon',restored,profiles,()=>{});
   for(const p of players){const live=profiles.get(p.id);assert.equal(live.affection,200+(live.stats.demon.affection||0));assert.equal(live.coins,10000+live.stats.demon.profit);assert.equal(live.stats.demon.plays,1);}
   const saved=JSON.stringify([...profiles]);const again=engine.restoreState(engine.exportState(restored));router.applyGameSettlement('demon',again,profiles,()=>{});assert.equal(JSON.stringify([...profiles]),saved);
  }else {
   for(const p of restored.players){assert.equal(p.affectionDelta,runtime.profile(p.id).stats.demon.affection);assert.equal(p.coinReward,runtime.profile(p.id).coins);}
   const saved=JSON.stringify([...runtime.storage]);restored=runtime.api.DemonGame.revive(JSON.parse(JSON.stringify(restored)));await runtime.api.demonSettle(restored,{},{});assert.equal(JSON.stringify([...runtime.storage]),saved);
  }
 }
});

for (const modeKey of Object.keys(engine.DEMON_MODES)) {
  test('原源码逐步一致：' + modeKey, () => {
    const g = engine.createDemonGame({ id: 'parity', players: seats, modeKey, isSingle: true, random: rng(918) });
    const runtime = createRulesRuntime({ random: rng(918), botIds: ['bot'] });
    const native = new runtime.api.DemonGame('parity', modeKey, 'human', '玩家', true);
    native.join('bot', '固定对手', true); native.start(); runtime.seedProfile(seats[0]);
    assert.deepEqual(snapshot(g), snapshot(native));
    for (let i = 0; i < 20 && !native.checkOver(); i++) {
      const actor = native.current().id;
      const expected = native.shoot('opp');
      const actual = engine.stepGame(g, actor, 'shoot', { target: 'opp' });
      assert.equal(actual.ok, expected.ok);
      assert.deepEqual(snapshot(g), snapshot(native), '射击后状态必须保持原规则一致');
    }
  });
}
test('单人固定一个对手、轮询不重置模式、练习不改档案', () => {
  const g = engine.getOrCreateSingleGame('solo', '玩家', ['固定对手', '多余1', '多余2']);
  assert.equal(g.players.length, 2);
  assert.equal(g.players.find(p => p.isBot).name, '固定对手');
  engine.stepGame(g, 'solo', 'switch_mode', { modeKey: '道具' });
  assert.equal(engine.getOrCreateSingleGame('solo', '玩家', ['换名']).modeKey, '道具');
  const profiles = new Map([['solo', { coins: 500, affection: 10 }]]);
  g.status = 'finished';
  router.applyGameSettlement('demon', g, profiles, () => assert.fail('练习不得保存资产'));
  assert.equal(profiles.get('solo').coins, 500);
});
test('香烟取空包、红牛回血、牛奶自己2张其他人1张', () => {
  const g = game('道具'); g.current().hp = 3;
  g.current().items = ['香烟', '红牛', '牛奶'];
  const other = g.players.find(p => p.id === 'bot'); other.items = [];
  assert.ok(engine.stepGame(g, 'human', 'use_item', { item: '香烟' }).ok);
  assert.equal(g.shells.filter(s => s === 0).length, 1); assert.equal(g.current().hp, 3);
  assert.ok(engine.stepGame(g, 'human', 'use_item', { item: '红牛' }).ok);
  assert.equal(g.current().hp, 4);
  assert.ok(engine.stepGame(g, 'human', 'use_item', { item: '牛奶' }).ok);
  assert.equal(g.current().items.length, 2); assert.equal(other.items.length, 1);
});
test('道具保留回合、邀请函切回合、金币明确选择兑换', () => {
  const g = game('道具'); g.current().items = ['锯子', '放大镜', '金币', '邀请函'];
  for (const item of ['锯子', '放大镜']) {
    assert.ok(engine.stepGame(g, 'human', 'use_item', { item }).ok); assert.equal(g.current().id, 'human');
  }
  const before = snapshot(g);
  assert.equal(engine.stepGame(g, 'human', 'use_item', { item: '金币' }).ok, false);
  assert.deepEqual(snapshot(g), before);
  assert.ok(engine.stepGame(g, 'human', 'use_item', { item: '金币', buyItem: '红牛' }).ok);
  assert.ok(g.current().items.includes('红牛'));
  assert.ok(engine.stepGame(g, 'human', 'use_item', { item: '邀请函' }).ok);
  assert.equal(g.current().id, 'bot');
});
test('勇者空包吞枪再动，仅射击者补给；随机受伤仅受创者补给', () => {
  let g = game('勇者'); const victim = g.players.find(p => p.id === 'bot'); victim.items = [];
  assert.ok(engine.stepGame(g, 'human', 'shoot_self').ok);
  assert.equal(g.current().id, 'human'); assert.equal(g.current().items.length, 2); assert.equal(victim.items.length, 0);
  g = game('随机'); g.players.forEach(p => { p.runes = []; p.amulets = 0; p.items = []; }); g.shells = [1, 1, 0];
  assert.ok(engine.stepGame(g, 'human', 'shoot_opp').ok);
  assert.equal(g.players.find(p => p.id === 'human').items.length, 0);
  assert.equal(g.players.find(p => p.id === 'bot').items.length, 2);
});
test('初始护符、随机HP、全符文与原源码常数一致', () => {
  assert.equal(engine.ALL_ITEMS.length, 13); assert.equal(Object.keys(engine.DEMON_RUNES).length, 8);
  const g = game('欧皇'); assert.equal(g.players[0].runes.length, 8); assert.equal(g.players[0].amulets, 1);
  const r = game('随机'); assert.ok(r.players.every(p => p.hp >= 4 && p.hp <= 8));
  assert.equal(game('简易').current().items.length, 0);
});
test('非本人回合、非法目标、非法道具不改变状态；敌方和观战者无弹仓及手牌', () => {
  const g = game(); g.current().items = ['放大镜'];
  let before = snapshot(g);
  assert.equal(engine.stepGame(g, 'bot', 'shoot_opp').ok, false);
  assert.equal(engine.stepGame(g, 'human', 'shoot', { targetId: 'missing' }).ok, false);
  assert.deepEqual(snapshot(g), before);
  assert.ok(engine.stepGame(g, 'human', 'use_item', { item: '放大镜' }).ok);
  for (const observer of ['bot', 'spectator']) {
    const safe = engine.sanitizeForClient(g, observer);
    assert.equal(safe.cylinder, null); assert.equal(safe.shells, undefined); assert.equal(safe.config, undefined);
    assert.equal(safe.glassResult, null); assert.ok(!safe.logs.join('\n').includes('下一发子弹是'));
    assert.ok(!safe.players.find(p => p.id === 'human').items.includes('放大镜'));
  }
  assert.equal(engine.sanitizeForClient(g, 'spectator').isMyTurn, false);
});
test('单人接口明确失败且不推进Bot，会话身份优先', async () => {
  let response;
  const call = async body => router.handleSingle({ method: 'POST' }, {}, '/api/demon/single/action', new URL('http://localhost/'),
    async () => body, () => ({ playerId: 'route_human', playerName: '会话玩家' }), () => '固定对手', () => ({}),
    (res, status, data) => { response = { status, data }; }, new Map(), () => {});
  const g = engine.getOrCreateSingleGame('route_human', '会话玩家', ['固定对手']);
  g.turn = g.players.findIndex(p => p.id === 'route_human');
  const before = snapshot(g);
  await call({ playerId: 'spoofed', action: 'invalid' });
  assert.equal(response.status, 400); assert.equal(response.data.ok, false); assert.deepEqual(snapshot(g), before);
});
test('联机权限、入场、原版奖励、重复结算和中途重开防护', () => {
  const room = { id: 'room', hostId: 'human', hostName: '玩家', gameType: 'demon', gameMode: '经典', maxPlayers: 2, players: [seats[0]], logs: [] };
  const profiles = new Map([['human', { coins: 500, affection: 0, stats: {}, demon: { rating: 1000 } }]]);
  const act = (actorId, action, body = {}) => router.handleRoomAction(room, actorId, '玩家', action, body, () => '固定对手', () => ({ win: 5, loss: -10 }), profiles, () => {});
  assert.equal(act('spectator', 'add_bot').ok, false);
  assert.ok(act('human', 'add_bot').ok);
  assert.equal(profiles.get('human').coins, 400); assert.equal(room.players.length, 2);
  assert.equal(act('human', 'restart').ok, false);
  const g = room.demonGame; g.turn = g.players.findIndex(p => p.id === 'human');
  const target = g.players.find(p => p.isBot); target.hp = 1; target.amulets = 0;
  g.shells = [1, 1];
  assert.ok(act('human', 'shoot_opp').ok);
  assert.equal(profiles.get('human').coins, 612); // 200 entry return + 2 damage + 10 kill
  assert.equal(profiles.get('human').affection, 5); assert.equal(profiles.get('human').stats.demon.plays, 1);
  act('human', 'step_bots'); assert.equal(profiles.get('human').coins, 612);
  const safe = act('human', 'step_bots'); assert.equal(safe.room.demonGame, undefined);
});
