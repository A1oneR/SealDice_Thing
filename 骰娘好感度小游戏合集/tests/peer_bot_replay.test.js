'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {beginBotReplay}=require('../renderer/tabletop_bot_replay');
const engine=require('../renderer/alchemy_engine');
test('机器人逐步回放为每个观察者独立脱敏，不把操作玩家的私牌广播给对手',()=>{
  const game=engine.createAlchemyGame({id:'peer-replay',players:[{id:'a',name:'甲'},{id:'b',name:'乙'},{id:'bot-1',name:'一号机器人',isBot:true},{id:'bot-2',name:'二号机器人',isBot:true}],random:()=>0});
  assert.equal(engine.stepGame(game,'a','end').ok,true);
  const replay=beginBotReplay(engine,game,'b',['a','b','spectator']);
  try{assert.equal(engine.stepGame(game,'b','end').ok,true);engine.stepBots(game);}finally{replay.finish();}
  assert.ok(replay.frames.length);assert.equal(replay.peerFrames.a.length,replay.frames.length);assert.equal(replay.peerFrames.spectator.length,replay.frames.length);
  for(let i=0;i<replay.frames.length;i++){
    const own=replay.frames[i].state,peer=replay.peerFrames.a[i].state,spectator=replay.peerFrames.spectator[i].state;
    assert.ok(own.players.find(p=>p.id==='b').hand.length);
    assert.ok(peer.players.find(p=>p.id==='a').hand.length);
    assert.equal(peer.players.find(p=>p.id==='b').hand.length,0);
    assert.ok(spectator.players.every(p=>p.hand.length===0));
    assert.equal(peer.currentPlayerId,own.currentPlayerId);
  }
});
