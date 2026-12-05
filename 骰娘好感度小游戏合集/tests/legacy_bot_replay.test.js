'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {beginBotReplay}=require('../renderer/tabletop_bot_replay');
const bj=require('../renderer/blackjack_engine'),fk=require('../renderer/fourknife_engine');

test('21点Bot回放为玩家与观众分别遮蔽暗牌、牌库记牌、王牌与停牌点数',()=>{
 const g=bj.createBlackjackGame({p1Id:'own',p1Name:'玩家',isSingle:true,p2Name:'Bot'});
 g.p1.hand=[1,2];g.p2.hand=[10,8];g.p2.trumps=[];g.p1.stand=true;
 const replay=beginBotReplay(bj,g,'own',['own','spectator']);
 bj.checkBotDecision(g);replay.finish();
 assert.equal(replay.frames.length,1);assert.equal(replay.peerFrames.spectator.length,1);
 const own=replay.frames[0].state,publicView=replay.peerFrames.spectator[0].state;
 assert.deepEqual(own.p1.hand,[1,2]);assert.deepEqual(own.p2.hand,[null,8]);
 assert.deepEqual(publicView.p1.hand,[null,2]);assert.deepEqual(publicView.p2.hand,[null,8]);
 assert.deepEqual(publicView.deckUsed,[2,8]);assert.equal(typeof publicView.p1.trumps,'number');
 assert.ok(publicView.logs.every(log=>!log.includes('点数: 18')));
 g.p1.name=g.p2.name='同名牌手';g.logs.push('同名牌手 选择停牌 (点数: 18)');
 assert.ok(bj.sanitizeForClient(g,'own').logs.every(log=>!log.includes('点数: 18')),'Names do not grant private log access');
 assert.ok(!JSON.stringify(g).includes('listeners'),'Observer is not persisted');
 g.p2.stand=false;bj.checkBotDecision(g);assert.equal(replay.frames.length,1,'Detached observer stays detached');
});

test('四只刀递归Bot下注按执行先后捕获，帧不引用后续变化，双人及观众私牌隔离',()=>{
 const g=fk.createFourKnifeGame({mode:'pvp',players:[{id:'a',name:'甲'},{id:'b',name:'乙'},{id:'bot1',name:'Bot1',isBot:true},{id:'bot2',name:'Bot2',isBot:true}]});
 // Engine fixture excludes rare instant-win hands to exercise consecutive bots.
 g.status='betting';g.phase='bet';g.currentTurn=2;g.highestBet=0;
 for(const p of g.players){p.acted=false;p.folded=false;p.currentBet=0;p.frontHand={score:0};p.backHand={score:0,level:0};}
 const replay=beginBotReplay(fk,g,'b',['a','b','spectator']);fk.runBots(g);replay.finish();
 assert.deepEqual(replay.frames.map(f=>f.actorName),['Bot1','Bot2']);
 assert.equal(replay.frames[0].state.seats[2].isTurn,true);assert.equal(replay.frames[1].state.seats[3].isTurn,true);
 for(const frames of [replay.frames,replay.peerFrames.a,replay.peerFrames.spectator])for(const frame of frames){
   for(const p of frame.state.seats)if(!p.isSelf){assert.ok(p.cards.every(c=>c===null));assert.equal(p.frontHand,null);assert.equal(p.backHand,null);}
 }
 const before=JSON.stringify(replay.frames);g.players[2].cards=[];g.logs.push('later');assert.equal(JSON.stringify(replay.frames),before);
});

test('21点私人获赠及收割王牌通过公共日志保持隐藏，房间公共日志不含selfText',()=>{
 const g=bj.createBlackjackGame({p1Id:'a',p1Name:'甲',p2Id:'b',p2Name:'乙'});
 g.p1.trumps=['数字3+'];g.deck=[3,4,5];g.buffs=[{id:'收割',ownerId:'a'}];
 assert.equal(bj.playTrump(g,g.p1,'数字3+').ok,true);
 const own=bj.sanitizeForClient(g,'a'),other=bj.sanitizeForClient(g,'b');
 assert.ok(own.logs.some(log=>log.includes('并获赠【')));assert.ok(other.logs.some(log=>log.includes('并获赠一张王牌')));
 assert.ok(other.logs.every(log=>!log.includes('并获赠【')&&!log.includes('抽取【')));
 const room=require('../renderer/web_games_router').publicRoom({bjGame:g,logs:g.logs});
 assert.deepEqual(room.logs,bj.sanitizeForClient(g,'').logs);assert.ok(room.logs.every(log=>typeof log==='string'));
});
