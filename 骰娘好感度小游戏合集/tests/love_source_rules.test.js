'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const engine=require('../renderer/love_engine'),router=require('../renderer/web_games_router'),{createRulesRuntime}=require('../renderer/source_rules_runtime');
const api=createRulesRuntime().api,clone=v=>JSON.parse(JSON.stringify(v));
const seats=[{id:'p1',name:'玩家一',isBot:false},{id:'p2',name:'玩家二',isBot:false}];
function game(options={}){return engine.createLoveGame({id:'love_test',ownerId:'p1',players:seats,isSingle:false,...options});}
function chips(g){return g.players.reduce((sum,p)=>sum+p.chips,0)+g.pot+g.carryPot;}
function normalRound(g){
  let guard=0;while(['bet1','bet2'].includes(g.phase)&&guard++<50){assert.equal(engine.stepGame(g,g.players[g.turn].id,'call').ok,true);}
}
test('49张实际构成、底注20筹码、唯一玩家自己的手牌可见',()=>{
  const g=game(),cards=[...g.deck,g.common,...g.players.flatMap(p=>p.hand)],counts={};
  assert.equal(cards.length,49);for(const c of cards)counts[c.type]=(counts[c.type]||0)+1;assert.deepEqual(counts,{S:18,R:12,P:12,L:6,C:1});
  assert.equal(chips(g),40);assert.equal(g.players[0].chips,19);
  const mine=engine.sanitizeForClient(g,'p1'),other=engine.sanitizeForClient(g,'p2'),observer=engine.sanitizeForClient(g,'observer');
  assert.ok(mine.players[0].cards.every(c=>!c.hidden));assert.ok(other.players[0].cards.every(c=>c.hidden));assert.ok(observer.players.every(p=>p.cards.every(c=>c.hidden)));
  assert.equal(mine.deck,undefined);assert.equal(mine.players[1].botMind,undefined);assert.equal(mine.privateHandCommand,undefined);
});
test('下注权限、筹码守恒、加注到本阶段总额和对手可跟上限',()=>{
  const g=game(),actor=g.players[g.turn],other=g.players[1-g.turn],before=clone(g);
  assert.equal(engine.stepGame(g,other.id,'raise',{amount:5}).ok,false);assert.deepEqual(clone(g),before);
  assert.equal(engine.stepGame(g,actor.id,'raise',{amount:5}).ok,true);assert.equal(actor.streetBet,5);assert.equal(chips(g),40);
  assert.equal(engine.stepGame(g,other.id,'check').ok,false);assert.equal(engine.stepGame(g,other.id,'call').ok,true);assert.equal(g.phase,'reveal');assert.equal(chips(g),40);
  const h=game();h.players[h.turn].chips=9;h.players[1-h.turn].chips=2;const cap=h.players[1-h.turn].streetBet+2;
  assert.equal(engine.stepGame(h,h.players[h.turn].id,'allin').ok,true);assert.equal(h.currentBet,cap);
});
test('合法宣告锁定前保密、不可重复修改，双方锁定后等待同步确认',()=>{
  const g=game();normalRound(g);assert.equal(g.phase,'reveal');
  const choice=engine.revealOptions(g,'p1')[0];assert.ok(choice);assert.equal(engine.stepGame(g,'p1','reveal',{optionIndex:0}).ok,true);
  const enemy=engine.sanitizeForClient(g,'p2');assert.equal(enemy.players[0].declaration,'');assert.equal(enemy.ownLockedSelection,null);assert.equal(enemy.players[0].revealedIndex,-1);
  assert.equal(engine.stepGame(g,'p1','reveal',{optionIndex:0}).ok,false);
  assert.equal(engine.stepGame(g,'p2','reveal',{optionIndex:0}).ok,true);assert.equal(g.phase,'reveal_confirm');
  assert.equal(engine.stepGame(g,'observer','confirm_reveal').ok,false);
  assert.equal(engine.stepGame(g,'p1','confirm_reveal').ok,true);assert.equal(g.phase,'bet2');
  const publicView=engine.sanitizeForClient(g,'observer');assert.ok(publicView.players.every(p=>p.cards.filter(c=>!c.hidden).length===1));assert.equal(chips(g),40);
});
test('私有老千同牌型输给正常牌，落败额外五筹码、公共老千需明确转化',()=>{
  const g=game();g.phase='reveal';g.common=api.loveCard('L',1);
  g.players[0].hand=[api.loveCard('C',1),api.loveCard('L',2),api.loveCard('L',3)];g.players[1].hand=[api.loveCard('L',4),api.loveCard('L',5),api.loveCard('L',6)];
  for(const p of g.players)assert.equal(engine.stepGame(g,p.id,'reveal',{cardNumber:2,declaration:'爱赢一切'}).ok,true);
  engine.stepGame(g,'p1','confirm_reveal');normalRound(g);
  assert.equal(g.phase,'round_result');assert.equal(g.roundResult.winnerIndex,1);assert.equal(g.roundResult.cheatTieLoss,true);assert.equal(g.roundResult.penalty,5);
  assert.equal(g.players[0].cheatLosses,1);assert.equal(g.players[0].cheatPenalties,5);assert.equal(chips(g),40);
  const h=game();normalRound(h);h.common=api.loveCard('C',1);h.players[0].hand=[api.loveCard('R',1),api.loveCard('R',2),api.loveCard('R',3)];
  assert.equal(engine.stepGame(h,'p1','reveal',{cardNumber:1,declaration:'4条'}).ok,false);
  assert.equal(engine.stepGame(h,'p1','reveal',{cardNumber:1,declaration:'4条',publicAs:'石头'}).ok,true);
});
test('第一段全押跟注直接摊牌，轮间停留与七轮压力洗牌',()=>{
  const g=game();const first=g.players[g.turn].id;engine.stepGame(g,first,'allin');engine.stepGame(g,g.players[g.turn].id,'call');
  assert.ok(['round_result','finished'].includes(g.phase));assert.equal(g.roundResult.allInShowdown,true);assert.equal(g.roundResult.hands[0].length,3);
  const h=game();h.phase='round_result';h.cycleRound=7;h.players[0].chips=19;h.players[1].chips=21;h.pot=0;h.carryPot=0;
  assert.equal(engine.stepGame(h,'p1','next_round').ok,true);assert.equal(h.shuffleCount,1);assert.equal(h.cycleRound,1);
  assert.equal(h.players[0].chips,9);assert.equal(h.players[1].chips,10);assert.equal(h.pot,2);
});
test('完整真实对局可结束，私密宣告不泄漏、牌库与筹码各阶段守恒',()=>{
  const g=game();let steps=0;
  while(g.status==='playing'&&steps++<1000){
    const beforeChips=chips(g),beforeShuffle=g.shuffleCount;
    let id=g.players[g.turn].id,action='call',body={};
    if(g.phase==='reveal'){id=g.players.find(p=>!p.revealLocked).id;action='reveal';body={optionIndex:0};}
    else if(g.phase==='reveal_confirm')action='confirm_reveal';
    else if(g.phase==='round_result')action='next_round';
    assert.equal(engine.stepGame(g,id,action,body).ok,true);
    if(g.shuffleCount===beforeShuffle)assert.equal(chips(g),beforeChips);
    const live=['round_result','finished'].includes(g.phase)?[]:[g.common,...g.players.flatMap(p=>p.hand)].filter(Boolean);
    assert.equal(g.deck.length+g.discard.length+live.length,49);assert.equal(new Set([...g.deck,...g.discard,...live].map(c=>c.id)).size,49);
  }
  assert.equal(g.status,'finished');assert.ok(steps<1000);
});
test('唯一冠军真实奖励、老千与最佳牌型字段同步、练习和游客不结算',()=>{
  const room={id:'love_money',gameType:'love',hostId:'p1',hostName:'玩家',players:seats.map(p=>({...p})),status:'waiting',maxPlayers:2};
  const profiles=new Map([['p1',{coins:500,affection:0,stats:{love:{plays:3,loveBestHandRank:2,loveBestHand:'1对'}}}]]);
  const act=(action,body={})=>router.handleRoomAction(room,'p1','玩家',action,body,()=> 'Bot',()=>({win:5,loss:-10}),profiles,()=>{});
  assert.equal(act('start').ok,true);assert.equal(profiles.get('p1').coins,400);const g=room.loveGame;
  g.players[1].chips=0;g.players[0].chips=40;g.players[0].bestHandRank=9;g.players[0].bestHand='爱赢一切';g.phase='round_result';
  assert.equal(act('next_round').ok,true);assert.equal(g.status,'finished');assert.equal(profiles.get('p1').coins,600);assert.equal(profiles.get('p1').affection,5);
  assert.equal(profiles.get('p1').stats.love.plays,4);assert.equal(profiles.get('p1').stats.love.loveBestHandRank,9);assert.equal(profiles.get('p1').stats.love.loveBestHand,'爱赢一切');
  assert.equal(g.players[1].coinReward,0);const before=clone([...profiles]);act('step_bots');assert.deepEqual(clone([...profiles]),before);
});
