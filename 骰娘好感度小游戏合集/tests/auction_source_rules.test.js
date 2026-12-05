'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const engine = require('../renderer/auction_engine'), router = require('../renderer/web_games_router');
const { createRulesRuntime } = require('../renderer/source_rules_runtime');
const clone = v => JSON.parse(JSON.stringify(v));
const rng = (seed = 918) => () => ((seed = Math.imul(seed, 1664525) + 1013904223 | 0) >>> 0) / 4294967296;
const human = { id:'p1', name:'玩家一', isBot:false, paid:true };
function game(options = {}) { return engine.createAuctionGame({ id:'auction_test', ownerId:'p1', players:[human], isSingle:true, random:rng(), ...options }); }
function freezeBots(g, amount = 100000) {
  for (const p of g.players.filter(p => p.isBot)) { p.active = true; p.bid = amount; p.confirmedRound = g.round; p.submittedRound = g.round; }
}
function fixture() {
  const room = { id:'money_room', hostId:'p1', hostName:'玩家一', gameType:'auction', gameMode:'新手仓', maxPlayers:8, status:'waiting', players:[human,{ id:'p2', name:'玩家二', isBot:false }], logs:[] };
  const profiles = new Map([['p1',{coins:600,affection:10,stats:{auction:{plays:7,auctionDex:{old:{count:2}},auctionVenueStats:{旧仓:{plays:2}}},demon:{wins:9}},estate:{keep:true}}], ['p2',{coins:600,affection:10,stats:{}}]]);
  let saves = 0;
  const act = (id, action, body = {}) => router.handleRoomAction(room,id,id,action,body,()=> '骰娘',()=>({win:5,loss:-10}),profiles,()=>saves++);
  assert.equal(act('p1','start').ok,true);
  return { room, profiles, act, saves:()=>saves };
}

test('原版八席、三名必要Bot、十一助手、六工具和场地目录', () => {
  const native = createRulesRuntime().api;
  assert.equal(engine.AUCTION_MAX_PLAYERS,8); assert.equal(engine.AUCTION_RATE,10000);
  assert.deepEqual(engine.assistants,clone(native.auctionAssistantList())); assert.equal(engine.assistants.length,11);
  assert.deepEqual(engine.AUCTION_TOOLS,clone(native.AUCTION_TOOLS)); assert.equal(engine.AUCTION_TOOLS.length,6);
  assert.deepEqual(engine.venues,clone(native.auctionVenueList()));
  assert.equal(game().players.filter(p=>p.isBot).length,3);
  const five = Array.from({length:5},(_,i)=>({id:'p'+(i+1),name:'玩家'+i,isBot:false}));
  assert.equal(game({players:five,isSingle:false}).players.length,8);
  assert.throws(()=>game({players:[...five,{id:'p6',name:'多余',isBot:false}]}),/五位真人/);
});

test('战争迷雾、个人探索、暗标和助手报告按视角保密', () => {
  const g=game({isSingle:false,players:[human,{id:'p2',name:'玩家二',isBot:false}]});
  engine.stepGame(g,'p1','bid',{amount:170000});
  const mine=engine.sanitizeForClient(g,'p1'), enemy=engine.sanitizeForClient(g,'p2'), spectator=engine.sanitizeForClient(g,'observer');
  assert.equal(mine.ownBid,170000); assert.equal(enemy.ownBid,0); assert.equal(spectator.ownBid,0);
  assert.equal(enemy.players.find(p=>p.id==='p1').ownBid,0);
  assert.equal(mine.cells.length,120); assert.equal(mine.container.saleValue,undefined); assert.equal(mine.container.items,undefined);
  assert.equal(mine.items.every(i=>i.value===0),true); assert.equal(mine.tools.length,2); assert.equal(spectator.tools.length,0);
  const cell=mine.cells.find(c=>!c.revealed).label;
  assert.equal(engine.stepGame(g,'p1','explore',{cell}).ok,true);
  assert.equal(engine.sanitizeForClient(g,'p1').cells.find(c=>c.label===cell).revealed,true);
  assert.equal(engine.sanitizeForClient(g,'p2').cells.find(c=>c.label===cell).revealed,false);
  const before=clone(g);
  assert.equal(engine.stepGame(g,'p1','explore',{cell:'L10'}).ok,false);
  assert.deepEqual(clone(g),before);
  assert.equal(engine.stepGame(g,'observer','bid',{amount:10000}).ok,false);
});

test('六种工具均复用原规则、消耗持有工具、拒绝无效目标', () => {
  for (const tool of engine.AUCTION_TOOLS) {
    const g=game(), p=g.players.find(p=>p.id==='p1'); p.tools=[tool.name];
    if (tool.mode!=='shapes') {
      const before=clone(g); assert.equal(engine.stepGame(g,'p1','use_tool',{tool:tool.name,cell:'M11'}).ok,false); assert.deepEqual(clone(g),before);
    }
    const item=g.container.items[0], cell=String.fromCharCode(65+item.gridX)+(item.gridY+1);
    assert.equal(engine.stepGame(g,'p1','use_tool',{tool:tool.name,cell}).ok,true);
    assert.equal(p.tools.length,0); assert.equal(engine.stepGame(g,'p1','use_tool',{tool:tool.name,cell}).ok,false);
  }
});

test('全部助手可选，开局被动和主动技能消耗遵守原规则', () => {
  for (const helper of engine.assistants) {
    const g=game({assistant:helper.name}); const p=g.players.find(p=>p.id==='p1');
    assert.equal(p.assistant,helper.name);
    const def=engine.AUCTION_ASSISTANTS[helper.name];
    if (def.autoStart) { assert.equal(p.skillUsed,true); assert.ok(p.assistantReport); assert.equal(engine.stepGame(g,'p1','use_skill').ok,false); }
    else {
      assert.equal(p.skillUsed,false); const result=engine.stepGame(g,'p1','use_skill');
      if (result.ok) { assert.equal(p.skillUsed,true); assert.equal(engine.stepGame(g,'p1','use_skill').ok,false); }
      else { assert.match(result.error,/合法情报/); assert.equal(p.skillUsed,false); }
    }
  }
});

test('完整五轮暗标、确认撤回、同价加赛及一次结算', () => {
  const g=game({isSingle:false,players:[human,{id:'p2',name:'玩家二',isBot:false}]});
  for(let round=1;round<=5;round++) {
    freezeBots(g);
    for(const id of ['p1','p2']) assert.equal(engine.stepGame(g,id,'bid',{amount:100000}).ok,true);
    assert.equal(engine.stepGame(g,'p1','confirm').ok,true); engine.stepBots(g); assert.equal(g.round,round);
    assert.equal(engine.stepGame(g,'p1','bid',{amount:110000}).ok,false);
    assert.equal(engine.stepGame(g,'p1','withdraw').ok,true); assert.equal(engine.stepGame(g,'p1','confirm').ok,true);
    assert.equal(engine.stepGame(g,'p2','confirm').ok,true); engine.stepBots(g); assert.equal(g.round,round+1);
    assert.equal(g.status,'playing');
  }
  freezeBots(g); engine.stepGame(g,'p1','bid',{amount:110000}); engine.stepGame(g,'p2','bid',{amount:100000});
  engine.stepGame(g,'p1','confirm'); engine.stepGame(g,'p2','confirm'); engine.stepBots(g);
  assert.equal(g.status,'finished'); assert.equal(g.result.winningBid,110000); assert.equal(g.result.winnerId,'p1');
  assert.equal(g.result.saleValue,g.result.items.reduce((sum,i)=>sum+i.value,0));
  const before=clone(g); engine.stepBots(g); assert.deepEqual(clone(g),before);
  assert.equal(engine.stepGame(g,'p1','bid',{amount:120000}).ok,false);
});

test('原版四轮提前成交阈值严格大于，非达到即可成交', () => {
  for(const [round,ratio] of [[1,2],[2,1.6],[3,1.3],[4,1.1]]) {
    const g=game(); g.round=round; freezeBots(g,100000);
    assert.equal(engine.stepGame(g,'p1','bid',{amount:Math.round(100000*ratio)}).ok,true); engine.stepBots(g);
    assert.equal(g.status,'playing');
    const h=game(); h.round=round; freezeBots(h,100000);
    engine.stepGame(h,'p1','bid',{amount:Math.round(100000*ratio)+10000}); engine.stepBots(h);
    assert.equal(h.status,'finished'); assert.equal(h.winnerId,'p1');
  }
});

test('真实钱包：免费入场、按比例托管、调低退差额、并发余额和放弃退款', () => {
  const {room,profiles,act}=fixture(); const p=profiles.get('p1');
  assert.equal(room.entryFee,0); assert.equal(p.coins,600);
  assert.equal(act('p1','bid',{amount:200003}).ok,true); assert.equal(p.coins,580); assert.equal(p.webAuctionEscrow[room.id],20);
  assert.equal(act('p1','bid',{amount:50000}).ok,true); assert.equal(p.coins,595); assert.equal(p.webAuctionEscrow[room.id],5);
  p.coins=1; // another table/spend changed the wallet after our previous bid.
  assert.equal(act('p1','bid',{amount:70000}).ok,false); assert.equal(p.coins,1);
  assert.equal(act('p1','pass').ok,true); assert.equal(p.coins,6); assert.equal(p.webAuctionEscrow[room.id],undefined);
  assert.equal(act('p1','pass').ok,false); assert.equal(p.coins,6);
  assert.deepEqual(p.estate,{keep:true}); assert.deepEqual(p.stats.demon,{wins:9});
});

test('成交销售和落拍退款仅执行一次，图鉴和场地历史保留', () => {
  const {room,profiles,act}=fixture(); const g=room.auctionGame;
  g.round=5; freezeBots(g,100000);
  act('p1','bid',{amount:200000}); act('p2','bid',{amount:100000});
  assert.equal(profiles.get('p1').coins,580); assert.equal(profiles.get('p2').coins,590);
  act('p1','confirm'); assert.equal(g.status,'playing'); act('p2','confirm');
  assert.equal(g.status,'finished'); assert.equal(g.winnerId,'p1');
  const profile=profiles.get('p1'); assert.equal(profile.coins,580+Math.floor(g.result.saleValue/10000));
  assert.equal(profiles.get('p2').coins,600); assert.equal(profile.stats.auction.plays,8);
  assert.equal(profile.stats.auction.auctionDex.old.count,2); assert.equal(profile.stats.auction.auctionVenueStats.旧仓.plays,2);
  assert.equal(profile.stats.auction.auctionSpend,200000); assert.equal(profile.stats.auction.auctionContainers,1);
  assert.equal(profile.webAuctionEscrow[room.id],undefined);
  const before=clone([...profiles]); act('p1','step_bots'); router.applyGameSettlement('auction',g,profiles,()=>assert.fail('重复结算不应保存'));
  assert.deepEqual(clone([...profiles]),before);
});

test('游客无资产副作用、单人练习不结算、服务重启退还托管且幂等', () => {
  const {room,profiles,act}=fixture(); room.players.push({id:'guest',name:'游客',isBot:false});
  const guestRoom={id:'guest_room',hostId:'guest',hostName:'游客',gameType:'auction',maxPlayers:8,status:'waiting',players:[{id:'guest',name:'游客',isBot:false,authenticated:false}]};
  profiles.set('guest',{coins:300,affection:0,stats:{}});
  const guestAct=a=>router.handleRoomAction(guestRoom,'guest','游客',a,{amount:10000},()=> 'Bot',()=>({win:5}),profiles,()=>{});
  guestAct('start'); assert.equal(guestRoom.auctionGame.players.find(p=>p.id==='guest').paid,false);
  guestAct('bid'); guestAct('pass'); assert.deepEqual(profiles.get('guest'),{coins:300,affection:0,stats:{}});
  const practice=game(); practice.status='finished'; router.applyGameSettlement('auction',practice,profiles,()=>assert.fail('练习不得保存'));
  act('p1','bid',{amount:200000}); assert.equal(profiles.get('p1').coins,580);
  let saves=0; assert.equal(router.recoverAuctionEscrow(profiles,()=>saves++),true); assert.equal(profiles.get('p1').coins,600);
  assert.equal(router.recoverAuctionEscrow(profiles,()=>saves++),false); assert.equal(saves,1);
});
