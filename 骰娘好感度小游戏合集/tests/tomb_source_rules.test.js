'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),engine=require('../renderer/tomb_engine'),router=require('../renderer/web_games_router'),{createRulesRuntime}=require('../renderer/source_rules_runtime');
const api=createRulesRuntime().api,clone=v=>JSON.parse(JSON.stringify(v)),seats=Array.from({length:4},(_,i)=>({id:'p'+i,name:'玩家'+i,isBot:false}));
function game(options={}){return engine.createTombGame({id:'tomb_test',ownerId:'p0',players:seats,isSingle:true,...options});}
function treasure(id,slot,fields={}){return {id,slot,name:id,weight:0,magic:0,scarabs:0,value:1,claimedById:'',claimedByName:'',...fields};}
test('完整46种宝物、日月套装加12、圣甲虫负值归零和固定四席',()=>{
  assert.equal(api.TOMB_TREASURES.length,46);const g=game();assert.equal(g.players.length,4);assert.equal(g.treasures.length,5);assert.equal(g.maxRounds,8);
  assert.equal(api.tombTotals({bag:[{id:'sun_half',value:7},{id:'moon_half',value:7}]}).value,26);
  assert.equal(api.tombTotals({bag:[{scarabs:-3},{scarabs:1}]}).scarabs,0);
  assert.throws(()=>game({players:seats.slice(0,3)}),/四个不同席位/);
});
test('每轮四人取一、剩余吞噬、轮转首选、非法与越权不推进',()=>{
  const g=game();g.treasures=Array.from({length:5},(_,i)=>treasure("plain"+i,i+1));const before=clone(g);assert.equal(engine.stepGame(g,'p1','pick',{slot:1}).ok,false);assert.equal(engine.stepGame(g,'p0','pick',{slot:99}).ok,false);assert.deepEqual(clone(g),before);
  for(let i=0;i<4;i++)assert.equal(engine.stepGame(g,'p'+i,'pick',{slot:i+1}).ok,true);
  assert.equal(g.round,2);assert.equal(g.swallowed.slot,5);assert.equal(g.order[0],1);assert.ok(g.players.every(p=>p.bag.length===1));
});
test('机关首选、诅咒末席、回声加值、下一轮缩池与当前遗留物吞噬',()=>{
  const g=game();g.treasures=[treasure('seal',1,{effect:'poolShrink'}),...Array.from({length:4},(_,i)=>treasure('plain'+i,i+2))];
  engine.stepGame(g,'p0','pick',{slot:1});for(let i=1;i<4;i++)engine.stepGame(g,'p'+i,'pick',{slot:i+1});
  assert.equal(g.round,2);assert.equal(g.treasures.length,4);assert.equal(g.swallowed?.slot,5);
  const h=game();h.players[2].nextRoundPriority=1;api.tombStartRound(h);assert.equal(h.order[0],2);
  h.players[3].bag=[treasure('heavy',1,{weight:100})];h.nextRoundCurse='weight';api.tombStartRound(h);assert.equal(h.order.at(-1),3);
  const k=game();k.treasures=[treasure('echo',1,{effect:'valueEcho',effectAmount:5}),...Array.from({length:4},(_,i)=>treasure('plain'+i,i+2))];
  engine.stepGame(k,'p0','pick',{slot:1});assert.equal(k.players[0].pendingValueEcho,5);
  k.pickIndex=0;k.order=[0,1,2,3];k.treasures=[treasure('gold',1,{value:10})];engine.stepGame(k,'p0','pick',{slot:1});assert.equal(k.players[0].bag.at(-1).value,15);assert.equal(k.players[0].pendingValueEcho,0);
});
test('三灾严格顺序：最高重量先死、余众最高魔力再死、虫数超过魔力者最后死',()=>{
  const g=game();g.players[0].bag=[treasure('a',1,{weight:10,magic:1,value:20})];g.players[1].bag=[treasure('b',1,{weight:9,magic:10,value:30})];g.players[2].bag=[treasure('c',1,{weight:5,magic:2,scarabs:3,value:40})];g.players[3].bag=[treasure('d',1,{weight:3,magic:1,scarabs:1,value:200})];
  g.round=8;g.pickIndex=3;g.order=[0,1,2,3];g.treasures=[treasure('last',1,{value:0})];
  assert.equal(engine.stepGame(g,'p3','pick',{slot:1}).ok,true);assert.equal(g.status,'finished');
  assert.deepEqual(clone(g.settlement.stages.map(s=>s.victims)),[['p0'],['p1'],['p2']]);assert.deepEqual(clone(g.settlement.survivors),['p3']);
  assert.equal(g.players[3].coinReward,300);assert.equal(g.players[0].coinReward,0);assert.equal(g.players[3].extractedValue,200);
});
test('超时只能其他真人代跳且须等60秒，不能越权或跳自己',()=>{
  const g=game();assert.equal(engine.stepGame(g,'p0','skip').ok,false);assert.equal(engine.stepGame(g,'p1','skip').ok,false);assert.equal(engine.stepGame(g,'observer','skip').ok,false);
  g.turnStartedAt=Date.now()-61000;assert.equal(engine.stepGame(g,'p1','skip').ok,true);assert.equal(g.pickIndex,1);assert.equal(g.players[0].bag.length,1);
});
test('常规一墓八轮与耐久四墓完整完成，各墓32次取宝且局间保留结算',()=>{
  for(const mode of ['normal','durable']){
    const g=game({mode}),expected=mode==='durable'?4:1;let picks=0;
    while(g.status!=='finished'&&picks<130){
      if(g.status==='between_games'){const n=g.gameNo;assert.equal(g.players[0].gameResults.length,n);assert.equal(engine.stepGame(g,'p1','next_expedition').ok,true);assert.equal(g.gameNo,n+1);}
      const current=g.players[g.order[g.pickIndex]],item=g.treasures.find(t=>!t.claimedById);assert.equal(engine.stepGame(g,current.id,'pick',{slot:item.slot}).ok,true);picks++;
    }
    assert.equal(g.status,'finished');assert.equal(g.gameNo,expected);assert.equal(picks,expected*32);assert.equal(g.players[0].gameResults.length,expected);
    const before=clone(g);assert.equal(engine.stepGame(g,'p0','pick',{slot:1}).ok,false);assert.equal(engine.stepGame(g,'p0','next_expedition').ok,false);assert.deepEqual(clone(g),before);
  }
});
test('联机原入场100，耐久原300/100奖励和统计不重复入账',()=>{
  const room={id:'tomb_money',gameType:'tomb',gameMode:'durable',hostId:'p0',hostName:'玩家',players:seats.map(p=>({...p})),status:'waiting',maxPlayers:4};
  const profiles=new Map([['p0',{coins:500,affection:0,stats:{}}]]),act=a=>router.handleRoomAction(room,'p0','玩家',a,{},()=> 'Bot',()=>({win:5,loss:-10}),profiles,()=>{});
  assert.equal(act('start').ok,true);assert.equal(profiles.get('p0').coins,400);const g=room.tombGame;
  // Finish the final expedition through a legitimate pick, with deterministic judgment bags.
  g.gameNo=4;g.round=8;g.pickIndex=3;g.order=[1,2,3,0];g.players[0].extractedValue=200;g.players[0].bag=[treasure('a',1,{weight:1,magic:1,value:20})];g.players[1].bag=[treasure('b',1,{weight:10,magic:1})];g.players[2].bag=[treasure('c',1,{weight:9,magic:10})];g.players[3].bag=[treasure('d',1,{weight:5,magic:2,scarabs:3})];g.treasures=[treasure('last',1,{value:0})];
  assert.equal(router.handleRoomAction(room,'p0','玩家','pick',{slot:1},()=> 'Bot',()=>({win:5}),profiles,()=>{}).ok,true);assert.equal(profiles.get('p0').coins,700);assert.equal(profiles.get('p0').stats.tomb.tombDurableWins,1);
  const before=clone([...profiles]);act('step_bots');assert.deepEqual(clone([...profiles]),before);
});
