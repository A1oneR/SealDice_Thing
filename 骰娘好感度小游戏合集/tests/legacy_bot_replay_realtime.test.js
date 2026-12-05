'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {connect}=require('./helpers/natural_realtime_suite');
const {server,estateProfiles,estateSessions,webRooms,realtimeEvents}=require('../renderer/server');
const {createRulesRuntime}=require('../renderer/source_rules_runtime');

test('旧桌游实际HTTP/WS机器人回放、观战脱敏、重复凭据和21点重开',async t=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port,clients=[],runtime=createRulesRuntime();let seq=0;
 t.after(async()=>{for(const c of clients)c.ws.terminate();realtimeEvents.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
 async function post(id,route,body){const res=await fetch(base+route,{method:'POST',headers:{'Content-Type':'application/json','x-session-token':id+'-token'},body:JSON.stringify({requestId:'legacy-bot-'+(++seq),...body})});const data=await res.json();assert.equal(res.status,200,JSON.stringify(data));return data;}
 for(const type of ['blackjack','fourKnife'])await t.test(type,async()=>{
  const ids=['replay-'+type+'-a','replay-'+type+'-b','replay-'+type+'-spectator'];
  for(const id of ids){estateProfiles.set(id,structuredClone(runtime.seedProfile({id,name:id},{coins:100000,affection:200,syncVersion:1})));estateSessions.set(id+'-token',{playerId:id,playerName:id,expiresAt:Date.now()+600000});}
  const roomId=(await post(ids[0],'/api/room/create',{gameType:type,maxPlayers:type==='blackjack'?2:4,entryFee:100})).room.id;
  if(type==='fourKnife')await post(ids[1],'/api/room/join',{roomId});
  await post(ids[2],'/api/room/join',{roomId,role:'spectator'});
  const observers=type==='blackjack'?[ids[2]]:[ids[0],ids[1],ids[2]],pair=[];
  for(const id of observers){const c=connect(base,id+'-token');clients.push(c);pair.push(c);await c.wait(m=>m.type==='ready');c.send({type:'subscribe',topic:'room:'+roomId});await c.wait(m=>m.type==='snapshot'&&m.topic==='room:'+roomId);}
  const started=await post(ids[0],'/api/room/action',{roomId,action:'add_bot'});
  const key=type==='blackjack'?'bjGame':'fkGame',stateKey=type==='blackjack'?'bjState':'fkState',engine=require('../renderer/'+(type==='blackjack'?'blackjack':'fourknife')+'_engine');
  assert.equal(started.room.status,'playing');assert.equal(started[stateKey].id,webRooms.get(roomId)[key].id);
  let frames=0,steps=0,last,lastActor;
  while(steps++<250&&webRooms.get(roomId)[key].phase!=='finished'){
   const g=webRooms.get(roomId)[key];let actor,action;
   if(type==='blackjack'){actor=ids[0];action=g.phase==='settled'?'next_round':'stand';}
   else if(g.status==='arranging'){actor=g.players.find(p=>!p.isBot&&!p.arranged).id;action='auto_arrange';}
   else if(g.status==='showdown'){actor=ids[0];action='next_round';}
   else{const p=g.players[g.currentTurn];actor=p.isBot?ids[0]:p.id;action=p.isBot?'bot_step':'call';}
   const cursors=pair.map(c=>c.messages.length),body={roomId,action,requestId:'replay-natural-'+type+'-'+steps};
   const data=await post(actor,'/api/room/action',body);
   for(let i=0;i<pair.length;i++){
    const expected=JSON.stringify(engine.sanitizeForClient(webRooms.get(roomId)[key],observers[i]));
    const event=await pair[i].wait(m=>m.type==='event'&&m.topic==='room:'+roomId&&JSON.stringify(m.decoded[stateKey])===expected,cursors[i]);
    const own=data.botReplay||[],peer=event.decoded.event.replay;
    assert.equal(peer.length,observers[i]===actor?0:own.length);
    for(const frame of peer){
     assert.equal(typeof frame.actorName,'string');
     if(type==='blackjack'){
      assert.equal(frame.state.p1.hand[0],null);assert.equal(frame.state.p2.hand[0],null);
      assert.equal(typeof frame.state.p1.trumps,'number');assert.ok(frame.state.logs.every(log=>typeof log==='string'&&!/\(点数:/.test(log)));
     }else for(const seat of frame.state.seats)if(!seat.isSelf){assert.ok(seat.cards.every(c=>c===null));assert.equal(seat.frontHand,null);assert.equal(seat.backHand,null);}
    }
    assert.ok(event.decoded.room.logs.every(log=>typeof log==='string'),'Shared logs never expose selfText');
   }
   if(data.botReplay?.length){frames+=data.botReplay.length;last=body;lastActor=actor;}
  }
  assert.ok(steps<250);assert.ok(frames>0,'Natural game executes bot operations');
  const balances=ids.map(id=>estateProfiles.get(id).coins),dup=await post(lastActor,'/api/room/action',last);
  assert.equal(dup.duplicate,true);assert.equal(dup.botReplay,undefined);assert.deepEqual(ids.map(id=>estateProfiles.get(id).coins),balances);
  if(type==='blackjack'){
   const previous=webRooms.get(roomId).bjGame.id,restarted=await post(ids[0],'/api/room/action',{roomId,action:'restart'});
   assert.notEqual(restarted.bjState.id,previous);assert.equal(restarted.bjState.id,webRooms.get(roomId).bjGame.id);assert.equal(restarted.bjState.phase,'playing');assert.equal(restarted.room.status,'playing');
  }
  for(const c of pair)c.ws.terminate();
 });
 await t.test('单人真实接口仍执行原Bot并返回脱敏回放',async()=>{
  const id='replay-single';estateSessions.set(id+'-token',{playerId:id,playerName:id,expiresAt:Date.now()+600000});
  for(const type of ['blackjack','fourknife']){
   const route='/api/'+type+'/single/action';let data=await post(id,route,{action:type==='blackjack'?'stand':'auto_arrange'}),n=0;
   if(type==='fourknife'){
    while(data.state.status==='betting'&&n++<40){const p=data.state.seats[data.state.currentTurn];data=await post(id,route,{action:p.isBot?'bot_step':'call'});if(data.botReplay?.length)break;}
   }
   assert.ok(data.botReplay?.length);for(const frame of data.botReplay){
    if(type==='blackjack')assert.equal(frame.state.p2.hand[0],null);
    else for(const p of frame.state.seats)if(!p.isSelf)assert.ok(p.cards.every(c=>c===null));
   }
  }
 });
});
