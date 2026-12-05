'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {connect}=require('./helpers/natural_realtime_suite'),{server,estateProfiles,estateSessions,webRooms,webGameStore,realtimeEvents}=require('../renderer/server'),{createRulesRuntime}=require('../renderer/source_rules_runtime');
test('21点与四只刀真实HTTP/WS自然多轮终局，实际投入、结算、大厅状态和结束清理一致',async t=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port,clients=[],runtime=createRulesRuntime();
 t.after(async()=>{for(const c of clients)c.ws.terminate();realtimeEvents.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
 let seq=0;async function post(id,route,body){const response=await fetch(base+route,{method:'POST',headers:{'Content-Type':'application/json','x-session-token':id+'-token'},body:JSON.stringify({requestId:'legacy-natural-'+(++seq),...body})});const data=await response.json();assert.equal(response.status,200,JSON.stringify(data));return data;}
 for(const type of ['blackjack','fourKnife'])await t.test(type,async()=>{
  const ids=['legacy-natural-'+type+'-a','legacy-natural-'+type+'-b'],pair=[];for(const id of ids){estateProfiles.set(id,structuredClone(runtime.seedProfile({id,name:id},{coins:100000,affection:200,syncVersion:1})));estateSessions.set(id+'-token',{playerId:id,expiresAt:Date.now()+600000});const c=connect(base,id+'-token');clients.push(c);pair.push(c);await c.wait(p=>p.type==='ready');c.send({type:'subscribe',topic:'estate'});await c.wait(p=>p.type==='snapshot'&&p.topic==='estate');}
  const key=type==='blackjack'?'bjGame':'fkGame',stateKey=type==='blackjack'?'bjState':'fkState',engine=require('../renderer/'+(type==='blackjack'?'blackjack':'fourknife')+'_engine');
  const roomId=(await post(ids[0],'/api/room/create',{gameType:type,maxPlayers:type==='blackjack'?2:4,entryFee:100})).room.id,topic='room:'+roomId;
  await post(ids[1],'/api/room/join',{roomId});for(const c of pair){c.send({type:'subscribe',topic});await c.wait(p=>p.type==='snapshot'&&p.topic===topic);}
  pair[0].send({type:'subscribe',topic:'lobby'});await pair[0].wait(p=>p.type==='snapshot'&&p.topic==='lobby');
  if(type==='fourKnife')await post(ids[0],'/api/room/action',{roomId,action:'add_bot'});else if(!webRooms.get(roomId)[key])await post(ids[0],'/api/room/action',{roomId,action:'start_game'});
  let steps=0,last,lastActor;
  while(webRooms.get(roomId)[key].phase!=='finished'&&steps++<250){const g=webRooms.get(roomId)[key];let move;
   if(type==='blackjack')move=g.phase==='settled'?{id:ids[0],action:'next_round'}:{id:!g.p1.stand?g.p1.id:g.p2.id,action:'stand'};
   else if(g.status==='arranging')move={id:g.players.find(p=>!p.isBot&&!p.arranged).id,action:'auto_arrange'};
   else if(g.status==='showdown')move={id:ids[0],action:'next_round'};
   else {const p=g.players[g.currentTurn];move={id:p.isBot?ids[0]:p.id,action:p.isBot?'bot_step':'call'};}
   lastActor=move.id;last={roomId,action:move.action,requestId:'legacy-natural-step-'+type+'-'+steps};const cursors=pair.map(c=>c.messages.length);await post(move.id,'/api/room/action',last);
   for(let i=0;i<2;i++){const expected=JSON.stringify(engine.sanitizeForClient(webRooms.get(roomId)[key],ids[i]));await pair[i].wait(p=>p.type==='event'&&p.topic===topic&&JSON.stringify(p.decoded[stateKey])===expected,cursors[i]);}
   if(steps===3)webGameStore.restore(webGameStore.capture());
  }
  assert.ok(steps<250,'A real multi-round match must finish');const g=webRooms.get(roomId)[key];assert.equal(g.profileSettled,true);assert.equal(webRooms.get(roomId).status,'finished','Lobby and final game state agree');
  await pair[0].wait(p=>p.type==='event'&&p.topic==='lobby'&&p.decoded.rooms.some(r=>r.id===roomId&&r.status==='finished'));
  const saved=ids.map(id=>{const p=estateProfiles.get(id),s=p.stats[type];assert.equal(s.plays,1);assert.equal(p.coins,100000+s.profit);assert.equal(p.affection,200+s.affection);assert.equal(g.webFunding[id].invested,type==='blackjack'?100:g.players.find(p=>p.id===id).totalInvested);return structuredClone({coins:p.coins,affection:p.affection,stats:s});});
  for(let i=0;i<2;i++)await pair[i].wait(p=>p.type==='event'&&p.topic==='estate'&&p.decoded.profile.stats[type].plays===1&&p.decoded.profile.coins===saved[i].coins);
  webGameStore.restore(webGameStore.capture());assert.equal((await post(lastActor,'/api/room/action',last)).duplicate,true);
  const cursors=pair.map(c=>c.messages.length);await post(ids[0],'/api/room/close',{roomId});assert.equal(webRooms.has(roomId),false);for(let i=0;i<2;i++){await pair[i].wait(p=>p.type==='unsubscribed'&&p.topic===topic,cursors[i]);const p=estateProfiles.get(ids[i]);assert.deepEqual({coins:p.coins,affection:p.affection,stats:p.stats[type]},saved[i]);pair[i].ws.terminate();}
 });
});
