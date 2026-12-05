'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'native-web-ws-'));
const {WebSocket}=require(require.resolve('ws',{paths:[path.join(__dirname,'../renderer')]}));
const {server,estateEngine,estateProfiles,estateSessions,realtimeEvents}=require('../renderer/server');
const {createRulesRuntime}=require('../renderer/source_rules_runtime');
function patch(base,delta){const next=structuredClone(base);for(const p of delta.remove){let node=next;for(const k of p.slice(0,-1))node=node[k];delete node[p.at(-1)];}for(const edit of delta.set){if(!edit.path.length)return edit.value;let node=next;for(const k of edit.path.slice(0,-1))node=node[k] ||= {};node[edit.path.at(-1)]=edit.value;}return next;}
function open(base,id){
  const ws=new WebSocket(base.replace('http:','ws:')+'/api/realtime'),messages=[],waiters=[];let state;
  const client={ws,messages,get state(){return state;},send(data){ws.send(JSON.stringify(data));},wait(predicate){return new Promise((resolve,reject)=>{const existing=messages.find(predicate);if(existing)return resolve(existing);const waiter={predicate,resolve:null};const timer=setTimeout(()=>{waiters.splice(waiters.indexOf(waiter),1);reject(Error('Native WS observation timed out'));},5000);waiter.resolve=value=>{clearTimeout(timer);resolve(value);};waiters.push(waiter);});}};
  ws.on('open',()=>client.send({type:'auth',token:id+'-token'}));ws.on('error',()=>{});
  ws.on('message',raw=>{const packet=JSON.parse(raw);if(['snapshot','event'].includes(packet.type)&&packet.topic==='estate'){state=packet.delta?patch(state,packet.data):packet.data;packet.decoded=state;}messages.push(packet);for(const waiter of [...waiters])if(waiter.predicate(packet)){waiters.splice(waiters.indexOf(waiter),1);waiter.resolve(packet);}});return client;
}
test('真实HTTP/WS：QQ原炼金房双玩家私牌、网页行动回写原房间、QQ下一步同步、无关账号隔离和幂等',async t=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port,clients=[];
  t.after(async()=>{for(const client of clients)client.ws.terminate();realtimeEvents.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
  const runtime=createRulesRuntime(),ids=['native-a','native-b','native-c'],gid='QQ-Group:native-realtime',key=runtime.api.roomKey('alchemy',gid);
  for(const id of ids){estateProfiles.set(id,structuredClone(runtime.seedProfile({id,name:id},{coins:10000,affection:200,syncVersion:1})));estateSessions.set(id+'-token',{playerId:id,expiresAt:Date.now()+600000});}
  let seq=0;const qq=(id,args)=>estateEngine.run(id,'qqGame',['alchemy',...args],{trustedPlugin:true,qqContext:{groupId:gid},requestId:'native-qq-wire-'+(++seq)});
  for(const id of ids){const client=open(base,id);clients.push(client);await client.wait(packet=>packet.type==='ready');client.send({type:'subscribe',topic:'estate'});await client.wait(packet=>packet.type==='snapshot');}
  await qq(ids[0],['开房']);await qq(ids[1],['加入']);await qq(ids[0],['开始']);await qq(ids[0],['状态']);
  for(const [i,client] of clients.slice(0,2).entries()){
    const expected=estateEngine.inspect(ids[i]).state.nativeGames[0];
    await client.wait(packet=>packet.decoded?.state.nativeGames[0]?.status==='playing'&&JSON.stringify(packet.decoded.state.nativeGames[0])===JSON.stringify(expected));
  }
  const native=JSON.parse(estateEngine.shared().storage[key]),tableId=clients[0].state.state.nativeGames[0].id;
  for(const [i,client] of clients.slice(0,2).entries()){
    const view=client.state.state.nativeGames[0].view.alchemyTable;
    assert.deepEqual(view.players.find(player=>player.name===ids[i]).hand,native.players.find(player=>player.id===ids[i]).hand.map(({id,...card})=>card));
    for(const seat of view.players.filter(player=>player.name!==ids[i]))assert.ok(!seat.hand?.length,'Other private hands never enter this account snapshot');
  }
  assert.equal(clients[2].state.state.nativeGames.length,0);
  const actor=native.players[native.turn].id;assert.ok(ids.includes(actor));const actorClient=clients[ids.indexOf(actor)],peer=clients[1-ids.indexOf(actor)];
  actorClient.send({type:'command',domain:'nativeGame',args:['alchemy',tableId,'结束'],requestId:'native-ws-action-end01'});
  const result=await actorClient.wait(packet=>packet.type==='result'&&packet.requestId==='native-ws-action-end01');assert.equal(result.data.ok,true);
  const after=JSON.parse(estateEngine.shared().storage[key]);assert.equal(after._nativeWebId,native._nativeWebId);assert.notEqual(JSON.stringify(after),JSON.stringify(native));
  const expected=estateEngine.inspect(peer.state.profile.id).state.nativeGames[0].view.alchemyTable;
  await peer.wait(packet=>packet.type==='event'&&JSON.stringify(packet.decoded?.state.nativeGames[0]?.view.alchemyTable)===JSON.stringify(expected));
  assert.deepEqual(ids.map(id=>estateProfiles.get(id).coins),[9900,9900,10000]);
  const retry=await fetch(base+'/api/estate/command',{method:'POST',headers:{'Content-Type':'application/json','x-session-token':actor+'-token'},body:JSON.stringify({domain:'nativeGame',args:['alchemy',tableId,'结束'],requestId:'native-ws-action-end01'})}).then(response=>response.json());
  assert.equal(retry.duplicate,true);assert.deepEqual(JSON.parse(estateEngine.shared().storage[key]),after);
  const next=after.players[after.turn].id;await qq(next,['结束']);
  const qqExpected=estateEngine.inspect(ids[0]).state.nativeGames[0].view.alchemyTable;
  await clients[0].wait(packet=>packet.type==='event'&&JSON.stringify(packet.decoded?.state.nativeGames[0]?.view.alchemyTable)===JSON.stringify(qqExpected));
  const denied=await fetch(base+'/api/estate/command',{method:'POST',headers:{'Content-Type':'application/json','x-session-token':ids[2]+'-token'},body:JSON.stringify({domain:'nativeGame',args:['alchemy',tableId,'结束'],requestId:'native-other-forged01',qqContext:{groupId:gid,privilegeLevel:100},playerId:actor})}).then(response=>response.json());
  assert.equal(denied.ok,false);assert.match(denied.error,/参与的QQ牌局/);
});
