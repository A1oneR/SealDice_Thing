'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const engine=require('../renderer/dmd_engine'),router=require('../renderer/web_games_router');
const clone=v=>JSON.parse(JSON.stringify(v)), seats=[{id:'p1',name:'玩家',isBot:false},{id:'p2',name:'对手',isBot:false}];
function game(options={}){return engine.createDmdGame({id:'dmd_test',ownerId:'p1',players:seats,isSingle:true,...options});}
function count(g){return g.deck.length+g.discard.length+g.board.length+g.players.reduce((sum,p)=>sum+Object.values(p.collected).reduce((n,a)=>n+a.length,0),0)+(g.pending?.type==='T'?g.pending.options.length:0);}
function putDeck(g,codes){const chosen=codes.map(code=>{const i=g.deck.findIndex(c=>c.suit===code[0]&&c.value===Number(code.slice(1)));assert.ok(i>=0);return g.deck.splice(i,1)[0];});g.deck.unshift(...chosen);}

test('60张、十花色、2至6人，单人一个Bot且牌库顺序不外泄',()=>{
  const g=game();assert.equal(count(g),60);assert.equal(Object.keys(engine.sanitizeForClient(g,'p1').suits).length,10);
  assert.equal(engine.getOrCreateSingleGame('solo_dmd','玩家',['骰娘','多余Bot']).players.length,2);
  assert.equal(game({players:Array.from({length:6},(_,i)=>({id:'p'+(i+1),name:'玩家'+i,isBot:false}))}).players.length,6);
  assert.throws(()=>game({players:Array.from({length:7},(_,i)=>({id:'p'+i,name:'玩家',isBot:false}))}),/2至6/);
  const safe=engine.sanitizeForClient(g,'observer');assert.equal(safe.deck,undefined);assert.equal(safe.discard,undefined);assert.equal(safe.isMyTurn,false);
});

test('船锚保护的牌只收入战利品，不同时留在弃牌堆',()=>{
  const g=game();putDeck(g,['Y2','C2','Y3']);
  for(let i=0;i<3;i++)assert.equal(engine.stepGame(g,'p1','draw').ok,true);
  assert.deepEqual(clone(g.players[0].collected.Y),[2]);assert.equal(g.current,1);
  assert.equal(g.discard.some(c=>c.suit==='Y'&&c.value===2),false);
  assert.equal(count(g),60);
});

test('美人鱼强制移动并触发旧牌效果；不能抽牌、收手或跳过',()=>{
  const g=game();putDeck(g,['Y2','M2']);engine.stepGame(g,'p1','draw');engine.stepGame(g,'p1','draw');
  assert.equal(g.pending.type,'M');const before=clone(g);
  for(const action of ['draw','bank','skip_effect'])assert.equal(engine.stepGame(g,'p1',action).ok,false);
  assert.equal(engine.stepGame(g,'p1','use_effect',{optionIndex:9}).ok,false);assert.deepEqual(clone(g),before);
  assert.equal(engine.stepGame(g,'p1','use_effect',{optionIndex:0}).ok,true);assert.equal(g.board.at(-1).suit,'Y');assert.equal(g.pending,null);
  assert.equal(count(g),60);
});

test('藏宝图取一退其余，钩子回收，弯刀抢夺和大炮摧毁顶牌',()=>{
  for(const suit of ['T','G','D','P']){
    const g=game();putDeck(g,[suit+'2']);
    const take=code=>{const i=g.deck.findIndex(c=>c.suit===code[0]&&c.value===Number(code[1]));return g.deck.splice(i,1)[0];};
    if(suit==='T')g.discard.push(take('Y2'),take('B2'),take('C2'));
    else if(suit==='G')g.players[0].collected.Y.push(take('Y2').value);
    else {g.players[1].collected.Y.push(take('Y2').value,take('Y3').value);g.players[1].collected.Y.sort((a,b)=>b-a);}
    assert.equal(engine.stepGame(g,'p1','draw').ok,true);assert.equal(g.pending.type,suit);assert.equal(count(g),60);
    assert.equal(engine.stepGame(g,'p1','use_effect',{optionIndex:0}).ok,true);
    if(suit==='P'){assert.deepEqual(clone(g.players[1].collected.Y),[2]);assert.ok(g.discard.some(c=>c.suit==='Y'&&c.value===3));}
    else assert.equal(g.board.at(-1).suit,'Y');
    assert.equal(count(g),60);
  }
});

test('海怪强制两抽，钥匙宝箱额外收弃牌，占卜球公开下一张',()=>{
  const g=game();putDeck(g,['H2','Y2','B2','Z2','C2']);
  const i=g.deck.findIndex(c=>c.suit==='D'&&c.value===7);g.discard.push(g.deck.splice(i,1)[0]);
  engine.stepGame(g,'p1','draw');assert.equal(g.forcedDraws,2);assert.equal(engine.stepGame(g,'p1','bank').ok,false);
  engine.stepGame(g,'p1','draw');assert.equal(g.forcedDraws,1);engine.stepGame(g,'p1','draw');assert.equal(g.forcedDraws,0);
  engine.stepGame(g,'p1','draw');assert.match(g.logs.at(-1),/船锚2/);
  assert.equal(engine.stepGame(g,'p1','bank').ok,true);assert.deepEqual(clone(g.players[0].collected.D),[7]);assert.equal(count(g),60);
});

test('完整牌局每步牌数守恒，pending可处理，Bot后返回玩家直至终局',()=>{
  const g=game({players:[seats[0],{id:'bot',name:'骰娘',isBot:true}]});let steps=0;
  while(g.status==='playing'&&steps++<500){
    const p=g.players[g.current];
    if(p.isBot)engine.stepBots(g);
    else {const action=g.pending?'use_effect':g.board.length>=2&&!g.forcedDraws?'bank':'draw';assert.equal(engine.stepGame(g,p.id,action,{optionIndex:0}).ok,true);}
    assert.equal(count(g),60,'第'+steps+'步不得复制或丢失牌');
  }
  assert.equal(g.status,'finished');assert.ok(steps<500);assert.equal(g.ranking.length,2);
});

test('原版入场100、胜者200、大满贯60额外好感、游客无奖励与防重复结算',()=>{
  const room={id:'dmd_money',gameType:'dmd',hostId:'p1',hostName:'玩家',players:seats.map(p=>({...p})),status:'waiting',maxPlayers:2};
  const profiles=new Map([['p1',{coins:500,affection:0,stats:{}}]]);
  const act=(action)=>router.handleRoomAction(room,'p1','玩家',action,{},()=> 'Bot',()=>({win:5,loss:-10}),profiles,()=>{});
  assert.equal(act('start').ok,true);assert.equal(profiles.get('p1').coins,400);
  const g=room.dmdGame;g.board=Object.keys(g.players[0].collected).map(suit=>({suit,value:7}));g.deck=[];
  assert.equal(act('bank').ok,true);assert.equal(g.players[0].grandSlams,1);
  assert.equal(profiles.get('p1').coins,600);assert.equal(profiles.get('p1').affection,65);assert.equal(profiles.get('p1').stats.dmd.grandSlams,1);
  assert.equal(g.players[1].coinReward,0);const before=clone([...profiles]);act('step_bots');assert.deepEqual(clone([...profiles]),before);
});
