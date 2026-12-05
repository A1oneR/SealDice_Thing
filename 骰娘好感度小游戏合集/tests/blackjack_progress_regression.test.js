'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),engine=require('../renderer/blackjack_engine');
function game(){const g=engine.createBlackjackGame({p1Id:'progress-player',p1Name:'玩家',isSingle:true});g.p1.hand=[7,8];g.p2.hand=[5,6];g.deck=[1,2,3,4,9,10,11];g.p1.lastDrawn=8;g.p2.lastDrawn=6;g.p1.trumps=[];g.p2.trumps=['数字10','护盾'];g.p1.stand=g.p2.stand=false;g.p1.busted=g.p2.busted=false;g.buffs=[];return g;}
test('网页单人：封印Bot王牌后继续停牌仍推进，牌和王牌不凭空消失，最终结算',()=>{
 const g=game();g.buffs=[{id:'破坏++',ownerId:g.p1.id}];const cards=()=>[...g.deck,...g.p1.hand,...g.p2.hand].sort((a,b)=>a-b);
 for(let i=0;i<5&&g.phase==='playing';i++){g.p1.stand=true;const before=g.logs.length;engine.checkBotDecision(g);assert.ok(g.logs.length>before);engine.stepGame(g);assert.deepEqual(cards(),Array.from({length:11},(_,i)=>i+1));assert.deepEqual(g.p2.trumps.slice(0,2),['数字10','护盾']);}
 assert.ok(['settled','finished'].includes(g.phase));
});
test('网页单人：停牌后Bot成功抽牌解除旧停牌，真人可重新拿牌；成功王牌同样解除旧停牌',()=>{
 const g=game();g.p2.trumps=[];g.p1.stand=true;engine.checkBotDecision(g);assert.equal(g.p1.stand,false);assert.equal(g.p2.hand.length,3);
 assert.equal(engine.drawCard(g,g.p1).ok,true);
 g.p1.stand=g.p2.stand=true;g.p1.trumps=['护盾'];assert.equal(engine.playTrump(g,g.p1,'护盾').ok,true);assert.equal(g.p1.stand,false);assert.equal(g.p2.stand,false);
});
test('网页单人：死寂禁抽、牌库耗尽及封印退回均让Bot选择停牌，失败王牌不改变旧停牌',()=>{
 for(const mode of ['dead','empty','return']){const g=game();g.p1.stand=true;g.p2.trumps=[];
  if(mode==='dead')g.buffs=[{id:'死寂',ownerId:g.p1.id}];
  if(mode==='empty')g.deck=[];
  if(mode==='return'){g.p2.busted=true;g.p2.trumps=['退回'];g.buffs=[{id:'破坏++',ownerId:g.p1.id}];}
  engine.checkBotDecision(g);assert.equal(g.p2.stand,true);engine.stepGame(g);assert.ok(['settled','finished'].includes(g.phase));
 }
 const g=game();g.p1.stand=true;g.p1.trumps=['护盾'];g.buffs=[{id:'破坏++',ownerId:g.p2.id}];assert.equal(engine.playTrump(g,g.p1,'护盾').ok,false);assert.equal(g.p1.stand,true);assert.deepEqual(g.p1.trumps,['护盾']);
});
test('网页HTTP：单人牌局封印Bot后重复停牌请求正常结算，不暴露暗牌',async t=>{
 const app=require('../renderer/server'),g=game(),id=g.p1.id,token='progress-http-test';app.estateSessions.set(token,{playerId:id,playerName:'玩家',expiresAt:Date.now()+60000});engine.singlePlayerGames.set(id,g);
 await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));t.after(async()=>{await new Promise(resolve=>app.server.close(resolve));});
 const base='http://127.0.0.1:'+app.server.address().port;g.buffs=[{id:'破坏++',ownerId:id}];let response;
 for(let i=0;i<5&&g.phase==='playing';i++){const http=await fetch(base+'/api/blackjack/single/action',{method:'POST',headers:{'Content-Type':'application/json','x-session-token':token},body:JSON.stringify({action:'stand',requestId:'progress-stop-'+i})});assert.equal(http.status,200);response=await http.json();assert.equal(response.ok,true);if(response.state.phase==='playing')assert.equal(response.state.p2.hand[0],null);}
 assert.ok(['settled','finished'].includes(response.state.phase));
});
