'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const engine=require('../renderer/blackjack_engine');
function fixture(){
 const g=engine.createBlackjackGame({p1Id:'p1',p1Name:'玩家一',p2Id:'p2',p2Name:'玩家二'});
 g.p1.hand=[1,2];g.p2.hand=[3,4];g.deck=[5,6,7,8,9,10,11];g.p1.trumps=['护盾','护盾+'];g.p2.trumps=[];g.logs=[];
 return g;
}
test('记牌器仅含观察者自己的牌和公开明牌，双方及旁观者分别脱敏',()=>{
 const g=fixture();
 assert.deepEqual(engine.sanitizeForClient(g,'p1').deckUsed,[1,2,4]);
 assert.deepEqual(engine.sanitizeForClient(g,'p2').deckUsed,[2,3,4]);
 assert.deepEqual(engine.sanitizeForClient(g,'spectator').deckUsed,[2,4]);
});
test('交换对手暗牌与牌库中的未知牌，不改变玩家收到的任何状态',()=>{
 const g=fixture(),before=engine.sanitizeForClient(g,'p1');
 [g.p2.hand[0],g.deck[0]]=[g.deck[0],g.p2.hand[0]];
 assert.deepEqual(engine.sanitizeForClient(g,'p1'),before);
 assert.equal(before.deckRemaining,7);
});
test('记牌器跟随公开摸牌与退牌更新，结算和终局才包括双方暗牌',()=>{
 const g=fixture();engine.drawCard(g,g.p2,'specific',5);
 assert.deepEqual(engine.sanitizeForClient(g,'p1').deckUsed,[1,2,4,5]);
 g.p2.trumps=['退回'];engine.playTrump(g,g.p2,'退回');
 assert.deepEqual(engine.sanitizeForClient(g,'p1').deckUsed,[1,2,4]);
 for(const phase of ['settled','finished']){g.phase=phase;assert.deepEqual(engine.sanitizeForClient(g,'p1').deckUsed,[1,2,3,4]);assert.deepEqual(engine.sanitizeForClient(g,'spectator').deckUsed,[1,2,3,4]);}
});
test('护盾和护盾+说明与实际最低0伤害一致，网页及QQ说明同步',()=>{
 const {createRulesRuntime}=require('../renderer/source_rules_runtime');const source=createRulesRuntime().api;
 for(const name of ['护盾','护盾+']){
  assert.match(engine.TRUMPS[name][1],/最低.*0/);assert.match(source.TRUMPS[name][1],/最低.*0/);
  const g=fixture();g.p1.hand=[1,2];g.p2.hand=[3,4];g.p1.trumps=[name];engine.playTrump(g,g.p1,name);g.p1.stand=g.p2.stand=true;engine.stepGame(g);
  assert.equal(g.roundResult.damage,0);assert.equal(g.p1.hp,5);
 }
});
