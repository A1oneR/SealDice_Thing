'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'natural-table-ws-'));
const {WebSocket}=require(require.resolve('ws',{paths:[path.join(__dirname,'../../renderer')]}));
const {server,estateProfiles,estateSessions,webRooms,webGameStore,realtimeEvents}=require('../../renderer/server');
const {createRulesRuntime}=require('../../renderer/source_rules_runtime'),router=require('../../renderer/web_games_router');
const {isDeepStrictEqual}=require('node:util');
function comparableView(view,type){const copy=JSON.parse(JSON.stringify(view));if(type==='tomb')delete copy.secondsRemaining;return copy;}
function patch(base,delta){const data=structuredClone(base);for(const p of delta.remove){let n=data;for(const k of p.slice(0,-1))n=n[k];delete n[p.at(-1)];}for(const edit of delta.set){if(!edit.path.length)return edit.value;let n=data;for(const k of edit.path.slice(0,-1))n=n[k]||={};n[edit.path.at(-1)]=edit.value;}return data;}
function connect(base,token,previous=new Map()){
 const ws=new WebSocket(base.replace('http:','ws:')+'/api/realtime'),messages=[],waiters=[];
 const c={ws,messages,states:previous,send:m=>ws.send(JSON.stringify(m)),wait(predicate,after=0){return new Promise((resolve,reject)=>{const found=messages.slice(after).find(predicate);if(found)return resolve(found);const w={predicate},timer=setTimeout(()=>{waiters.splice(waiters.indexOf(w),1);reject(Error('Natural table WS timeout'));},6000);w.resolve=value=>{clearTimeout(timer);resolve(value);};waiters.push(w);});}};
 ws.on('error',()=>{});ws.on('open',()=>c.send({type:'auth',token}));ws.on('message',raw=>{const m=JSON.parse(raw);if(['event','snapshot'].includes(m.type)){const decoded=m.delta?patch(previous.get(m.topic),m.data):m.data;previous.set(m.topic,decoded);m.decoded=structuredClone(decoded);}messages.push(m);for(const w of [...waiters])if(w.predicate(m)){waiters.splice(waiters.indexOf(w),1);w.resolve(m);}});return c;
}
function nextMove(type,g,engine,owner){
 const api=engine.getRulesRuntime(g).api;
 if(type==='demon'){const actor=g.current();return actor.isBot?{id:owner,action:'bot_step'}:{id:actor.id,action:'shoot',targetId:g.players.find(p=>p.id!==actor.id&&p.hp>0).id};}
 if(type==='auction'){
  const player=g.players.find(p=>!p.isBot&&p.active&&p.confirmedRound!==g.round);
  assert.ok(player,'A live auction has an unconfirmed human');
  return player.submittedRound===g.round?{id:player.id,action:'confirm'}:{id:player.id,action:'bid',amount:player.id===owner?2000000:1000000};
 }
 if(type==='bounty'){
  const player=g.players.find(p=>!p.isBot&&!p.dead&&!p.extracted&&!p.locked);
  return player?{id:player.id,action:'submit',commands:'等待；等待'}:{id:owner,action:'bot_step'};
 }
 if(type==='alchemy')return {id:g.players[g.turn].id,action:'end'};
 if(type==='tomb'){if(g.status==='between_games')return {id:owner,action:'next_expedition'};return {id:api.tombCurrentPlayer(g).id,action:'pick',slot:g.treasures.find(x=>!x.claimedById).slot};}
 if(type==='fishingCard'){
  if(g.status==='round_result')return {id:owner,action:'next_round'};
  if(g.status==='dealing'){const player=g.phase==='dealer_draw'?g.players[g.round===0?g.deal.dealerDraws.length:g.loserIndex??0]:g.players[g.deal.distributor];return {id:player.id,action:g.phase==='dealer_draw'?'dealer_draw':'deal',selected:[0,1,2,3],order:[1,2,3,4,5,6]};}
  return {id:g.players[g.turn].id,action:g.phase==='draw'?'draw':'discard',cardIndex:0};
 }
 if(type==='dmd')return {id:g.players[g.current].id,action:g.pending?'use_effect':g.board.length&&api.dmdSeaMonsterRemaining(g)===0?'bank':'draw',optionIndex:0};
 if(type==='love'){
  if(g.phase==='round_result')return {id:owner,action:'next_round'};
  if(g.phase==='reveal')return {id:g.players.find(p=>!p.revealLocked).id,action:'reveal',optionIndex:0};
  if(g.phase==='reveal_confirm')return {id:owner,action:'confirm_reveal'};
  return {id:g.players[g.turn].id,action:'allin'};
 }
 throw Error('Unknown natural strategy');
}
async function runNaturalRealtime(t,types){
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port,clients=[],runtime=createRulesRuntime();
 t.after(async()=>{for(const c of clients)c.ws.terminate();realtimeEvents.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
 let sequence=0;async function post(id,route,body){const response=await fetch(base+route,{method:'POST',headers:{'Content-Type':'application/json','x-session-token':id+'-token'},body:JSON.stringify({requestId:'natural-ws-'+(++sequence),...body})});const data=await response.json();assert.equal(response.status,200,JSON.stringify(data));assert.equal(data.ok,true,JSON.stringify(data));return data;}
 for(const type of types)await t.test(type,async()=>{
  const ids=['natural-'+type+'-a','natural-'+type+'-b'];for(const id of ids){estateProfiles.set(id,structuredClone(runtime.seedProfile({id,name:id},{coins:10000,affection:200,syncVersion:1})));estateSessions.set(id+'-token',{playerId:id,expiresAt:Date.now()+600000});}
  const pair=[];for(const id of ids){const c=connect(base,id+'-token');clients.push(c);pair.push(c);await c.wait(p=>p.type==='ready');c.send({type:'subscribe',topic:'estate'});await c.wait(p=>p.type==='snapshot'&&p.topic==='estate');}
  const roomId=(await post(ids[0],'/api/room/create',{gameType:type,maxPlayers:type==='love'?2:type==='bounty'?6:4,gameMode:type==='fishingCard'?'short':type==='tomb'?'耐久':type==='auction'?'新手仓':type==='bounty'?'duo':'经典'})).room.id,topic='room:'+roomId,entry=router.ENGINES[type],engine=entry.engine;
  await post(ids[1],'/api/room/join',{roomId});for(const c of pair){c.send({type:'subscribe',topic});await c.wait(p=>p.type==='snapshot'&&p.topic===topic);}
  await post(ids[0],'/api/room/action',{roomId,action:'add_bot'});let steps=0,replayCount=0,lastMove,lastActor;
  while(webRooms.get(roomId).status!=='finished'&&steps++<750){
   const g=webRooms.get(roomId)[entry.gameKey],move=nextMove(type,g,engine,ids[0]);assert.ok(ids.includes(move.id),'The bots automatically stop at a human turn');lastActor=move.id;lastMove={roomId,...move,requestId:'natural-terminal-'+type+'-'+steps};delete lastMove.id;
   const cursors=pair.map(c=>c.messages.length);await post(move.id,'/api/room/action',lastMove);
   const current=webRooms.get(roomId)[entry.gameKey];
   for(let i=0;i<2;i++){
    const expected=JSON.parse(JSON.stringify(engine.sanitizeForClient(current,ids[i])));
    const stable=comparableView(expected,type);
    const event=await pair[i].wait(p=>p.type==='event'&&p.topic===topic&&isDeepStrictEqual(comparableView(p.decoded[entry.stateKey],type),stable),cursors[i]);
    assert.deepEqual(comparableView(event.decoded[entry.stateKey],type),stable);
    // These two genuine reads can straddle a wall-clock second. Compare the
    // full logical table exactly, and validate the live countdown separately.
    if(type==='tomb'){assert.ok(event.decoded[entry.stateKey].secondsRemaining>=0);assert.ok(Math.abs(event.decoded[entry.stateKey].secondsRemaining-expected.secondsRemaining)<=1);}
    for(const frame of event.decoded.event.replay){replayCount++;if(['alchemy','fishingCard'].includes(type)&&!['finished','round_result'].includes(frame.state.status||frame.state.state))for(const p of frame.state.players){if(p.id!==ids[i])assert.ok((p.hand||[]).every(c=>c===null),'Replay masks every other hand');}}
   }
   if(steps===4){
    // Restore the real serialized rules context; do not alter the dealt cards or results.
    webGameStore.restore(webGameStore.capture());const old=pair[1],last=old.messages.findLast(p=>p.topic===topic&&['event','snapshot'].includes(p.type));old.ws.terminate();
    const c=connect(base,ids[1]+'-token',new Map([...old.states].map(([k,v])=>[k,structuredClone(v)])));clients.push(c);pair[1]=c;await c.wait(p=>p.type==='ready');c.send({type:'subscribe',topic,after:last.seq-1,boot:last.boot});await c.wait(p=>p.type==='subscribed'&&p.topic===topic);assert.deepEqual(c.states.get(topic),old.states.get(topic));
    c.send({type:'subscribe',topic:'estate'});await c.wait(p=>p.type==='snapshot'&&p.topic==='estate');
   }
  }
  assert.ok(steps<750,type+' did not finish naturally');const g=webRooms.get(roomId)[entry.gameKey];assert.equal(g.settled,true);assert.equal(g.profileSettled,true);
  if(['alchemy','fishingCard','tomb','dmd','demon','auction','bounty'].includes(type))assert.ok(replayCount>0,'Observers received actual bot frames');
  const saved=[];for(let i=0;i<2;i++){const p=estateProfiles.get(ids[i]),s=p.stats[type];assert.equal(s.plays,1);assert.equal(p.coins,10000+s.profit);assert.equal(p.affection,200+s.affection);await pair[i].wait(m=>m.type==='event'&&m.topic==='estate'&&m.decoded.profile.coins===p.coins&&m.decoded.profile.affection===p.affection&&m.decoded.profile.stats[type].plays===1);saved.push(structuredClone({coins:p.coins,affection:p.affection,stats:s}));}
  webGameStore.restore(webGameStore.capture());const repeated=await post(lastActor,'/api/room/action',lastMove);
  // Replay the last stable operation with its real actor, rather than applying a second settlement.
  assert.equal(repeated.duplicate,true);
  for(let i=0;i<2;i++){const p=estateProfiles.get(ids[i]);assert.deepEqual({coins:p.coins,affection:p.affection,stats:p.stats[type]},saved[i]);pair[i].ws.terminate();}
 });
}
module.exports={runNaturalRealtime,connect};
