'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),engine=require('../renderer/alchemy_engine'),router=require('../renderer/web_games_router'),{createRulesRuntime}=require('../renderer/source_rules_runtime');
const api=createRulesRuntime().api,clone=v=>JSON.parse(JSON.stringify(v));
const seats=Array.from({length:4},(_,i)=>({id:'p'+i,name:'玩家'+i,isBot:false}));
function game(options={}){return engine.createAlchemyGame({id:'alchemy_test',ownerId:'p0',players:seats,isSingle:false,...options});}
function cards(g){return [...g.deck,...g.discard,...g.players.flatMap(p=>[...p.hand,...p.pool])];}
function conserve(g){assert.equal(cards(g).length,80);assert.equal(new Set(cards(g).map(c=>c.id)).size,80);}
function fixture(g,attrs){
  g.deck=api.alchemyBuildDeck();g.discard=[];g.turn=0;g.starter=0;
  for(const p of g.players){p.hand=[];p.pool=[];p.collected={};p.actionsLeft=2;}
  const take=attr=>{const i=g.deck.findIndex(c=>c.attr===attr);assert.ok(i>=0);return g.deck.splice(i,1)[0];};
  g.players[0].hand=attrs.map(take);for(const p of g.players.slice(1))p.hand=g.deck.splice(0,7);return take;
}
test('80张真实构成、四人7手牌、两个动作与私密手牌',()=>{
  const g=game(),counts={};for(const c of cards(g))counts[c.attr]=(counts[c.attr]||0)+1;
  assert.deepEqual(counts,{SPIRIT:14,WATER:14,FIRE:14,EARTH:14,AIR:14,CONSERVATION:2,DARKSACRIFICE:2,SNATCH:2,ORACLE:2,TIMEMACHINE:2});conserve(g);
  assert.ok(g.players.every(p=>p.hand.length===7));assert.equal(g.players[g.turn].actionsLeft,2);
  const own=engine.sanitizeForClient(g,'p0'),view=engine.sanitizeForClient(g,'observer');assert.equal(own.players[0].hand.length,7);assert.ok(view.players.every(p=>p.hand.length===0));assert.equal(view.deck,undefined);
});
test('同属性任意多张、守恒随元素转化、场上乘数、下次自身回合清池',()=>{
  const g=game(),take=fixture(g,['WATER','WATER','CONSERVATION','FIRE','ORACLE','SNATCH','TIMEMACHINE']);
  // Move two existing physical water cards from a hand/deck into another pool.
  const pool=[];for(let n=0;n<2;n++){let c;const h=g.players[1].hand.findIndex(c=>c.attr==='WATER');if(h>=0)c=g.players[1].hand.splice(h,1)[0];else c=take('WATER');pool.push(c);}
  g.players[1].pool=pool;g.players[1].collected.WATER=2;conserve(g);
  assert.equal(engine.stepGame(g,'p0','collect',{indexes:[1,2,3]}).ok,true);assert.equal(g.players[0].score,15);assert.equal(g.players[0].conservationUsed,1);assert.equal(g.players[0].actionsLeft,1);conserve(g);
  assert.equal(engine.stepGame(g,'p0','collect',{indexes:[1]}).ok,true);assert.equal(g.turn,1);assert.equal(g.players[0].pool.length,4);conserve(g);
  for(let i=1;i<4;i++)assert.equal(engine.stepGame(g,'p'+i,'end_turn').ok,true);
  assert.equal(g.turn,0);assert.equal(g.players[0].pool.length,0);assert.deepEqual(clone(g.players[0].collected),{});conserve(g);
});
test('非法混合属性、单独守恒、重复序号、越权及结束后操作均拒绝',()=>{
  const g=game();fixture(g,['WATER','FIRE','CONSERVATION','ORACLE']);const before=clone(g);
  for(const indexes of [[1,2],[3],[1,1],[99],[4]])assert.equal(engine.stepGame(g,'p0','collect',{indexes}).ok,false);
  assert.equal(engine.stepGame(g,'p1','collect',{indexes:[1]}).ok,false);assert.deepEqual(clone(g),before);
  g.status='finished';assert.equal(engine.stepGame(g,'p0','use_magic',{magic:'O'}).ok,false);assert.equal(engine.stepGame(g,'p0','end_turn').ok,false);
});
test('四魔法各自效果与牌数守恒：全场清池、抽四、加五、100机会',()=>{
  for(const magic of ['DARKSACRIFICE','SNATCH','ORACLE','TIMEMACHINE']){
    const g=game();fixture(g,[magic,'WATER','FIRE','EARTH','AIR','SPIRIT','CONSERVATION']);
    const p=g.players[0],score=p.score;
    if(magic==='DARKSACRIFICE'){const card=g.players[1].hand.shift();g.players[1].pool=[card];g.players[1].collected[card.attr]=1;}
    assert.equal(engine.stepGame(g,'p0','use_magic',{cardIndex:1}).ok,true);assert.equal(p.magicUsed,1);
    if(magic==='DARKSACRIFICE')assert.ok(g.players.every(p=>p.pool.length===0));
    if(magic==='SNATCH')assert.equal(p.hand.length,10);
    if(magic==='ORACLE')assert.equal(p.score,score+5);
    assert.equal(p.actionsLeft,magic==='TIMEMACHINE'?100:1);conserve(g);
  }
});
test('完整十二轮原牌局含Bot可结束，每步保持80张牌',()=>{
  const g=game({isSingle:true,players:seats.map((p,i)=>({...p,isBot:i>0}))});let steps=0;
  while(g.status==='playing'&&steps++<200){
    const p=g.players[g.turn];if(p.isBot)engine.stepBots(g);else{const first=p.hand.find(c=>c.type==='ELEMENT'&&c.attr!=='CONSERVATION');
      const indexes=first?p.hand.map((c,i)=>c.type==='ELEMENT'&&(c.attr===first.attr||c.attr==='CONSERVATION')?i+1:0).filter(Boolean):[];
      assert.equal(engine.stepGame(g,p.id,indexes.length?'collect':'end_turn',{indexes}).ok,true);}
    conserve(g);
  }
  assert.equal(g.status,'finished');assert.ok(steps<200);assert.equal(g.ranking.length,4);assert.ok(g.round>=13);
});
test('持续并列最多追加三轮，最终并列玩家不被座位顺序判输赢',()=>{
  const g=game();let turns=0;
  while(g.status==='playing'&&turns++<70)assert.equal(engine.stepGame(g,g.players[g.turn].id,'end_turn').ok,true);
  assert.equal(g.status,'finished');assert.equal(g.maxRounds,15);assert.equal(turns,60);
  assert.ok(g.ranking.every(r=>r.rank===1&&r.coinReward===0&&r.affectionDelta===0));conserve(g);
});
test('入场与真实胜者返还、炼金统计、游客和重复结算',()=>{
  const room={id:'alchemy_money',gameType:'alchemy',hostId:'p0',hostName:'玩家',players:seats.map(p=>({...p})),status:'waiting',maxPlayers:4};
  const profiles=new Map([['p0',{coins:500,affection:0,stats:{}}]]),act=a=>router.handleRoomAction(room,'p0','玩家',a,{},()=> 'Bot',()=>({win:5,loss:-10}),profiles,()=>{});
  assert.equal(act('start').ok,true);assert.equal(profiles.get('p0').coins,400);const g=room.alchemyGame;g.turn=0;g.starter=1;g.round=12;g.players[0].score=100;
  assert.equal(act('end_turn').ok,true);assert.equal(g.status,'finished');assert.equal(profiles.get('p0').coins,600);assert.equal(profiles.get('p0').affection,5);
  assert.equal(profiles.get('p0').stats.alchemy.alchemyBestScore,100);const before=clone([...profiles]);act('step_bots');assert.deepEqual(clone([...profiles]),before);
});
