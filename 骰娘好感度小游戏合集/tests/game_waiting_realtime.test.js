'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'waiting-ws-'));
const {WebSocket}=require(require.resolve('ws',{paths:[path.join(__dirname,'../renderer')]}));
const {server,estateProfiles,estateSessions,realtimeEvents}=require('../renderer/server');
const {createRulesRuntime}=require('../renderer/source_rules_runtime');
function apply(base,patch){let data=structuredClone(base);for(const p of patch.remove){let n=data;for(const k of p.slice(0,-1))n=n[k];delete n[p.at(-1)];}for(const edit of patch.set){if(!edit.path.length){data=edit.value;continue;}let n=data;for(const k of edit.path.slice(0,-1))n=n[k]||={};n[edit.path.at(-1)]=edit.value;}return data;}
function open(base,token){
 const ws=new WebSocket(base.replace('http:','ws:')+'/api/realtime'),messages=[],waiters=[];let state;
 const client={ws,messages,send:value=>ws.send(JSON.stringify(value)),wait(predicate,after=0){return new Promise((resolve,reject)=>{const found=messages.slice(after).find(predicate);if(found)return resolve(found);const waiter={predicate},timer=setTimeout(()=>{waiters.splice(waiters.indexOf(waiter),1);reject(Error('Waiting-room WS timed out'));},6000);waiter.resolve=value=>{clearTimeout(timer);resolve(value);};waiters.push(waiter);});}};
 ws.on('open',()=>client.send({type:'auth',token}));ws.on('error',()=>{});ws.on('message',raw=>{const packet=JSON.parse(raw);if(packet.topic==='estate'&&['snapshot','event'].includes(packet.type)){state=packet.delta?apply(state,packet.data):packet.data;packet.decoded=structuredClone(state);}messages.push(packet);for(const waiter of [...waiters])if(waiter.predicate(packet)){waiters.splice(waiters.indexOf(waiter),1);waiter.resolve(packet);}});return client;
}
test('真实HTTP与WS等待房退出：房主转交、全员退款与私人指向清理，无关账户不收到操作凭据',async t=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port,clients=[],runtime=createRulesRuntime();
 t.after(async()=>{for(const c of clients)c.ws.terminate();realtimeEvents.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
 for(const id of ['waiting-owner','waiting-peer','waiting-outsider']){estateProfiles.set(id,structuredClone(runtime.seedProfile({id,name:id},{coins:10000,syncVersion:1})));estateSessions.set(id+'-token',{playerId:id,expiresAt:Date.now()+600000});}
 for(const id of ['waiting-owner','waiting-peer','waiting-outsider']){const client=open(base,id+'-token');clients.push(client);await client.wait(p=>p.type==='ready');client.send({type:'subscribe',topic:'estate'});await client.wait(p=>p.type==='snapshot'&&p.topic==='estate');}
 const [owner,peer,outsider]=clients;let sequence=0;
 async function post(id,game,args,requestId='waiting-ws-'+(++sequence)){const response=await fetch(base+'/api/estate/command',{method:'POST',headers:{'Content-Type':'application/json','x-session-token':id+'-token'},body:JSON.stringify({domain:game,args,requestId})});assert.equal(response.status,200);return response.json();}
 for(const game of ['poker','landlord','farkle']){
  const create=await post('waiting-owner',game,['联机开房']),gid=create.state.leisure.activeRooms[game],code=gid.slice(9),fee=10000-create.profile.coins;
  await post('waiting-peer',game,['联机加入',code]);const peerBefore=peer.messages.length,ownerBefore=owner.messages.length;
  await post('waiting-owner',game,['退出']);const moved=await peer.wait(p=>p.type==='event'&&p.decoded?.state.leisure[game]?.[game==='poker'?'pokerTable':game==='landlord'?'landlordTable':'farkleTable']?.owner===true,peerBefore);
  assert.equal(moved.decoded.profile.coins,10000-fee);assert.equal(moved.decoded.state.leisure.activeRooms[game],gid);
  const exited=await owner.wait(p=>p.type==='event'&&p.decoded?.profile.coins===10000&&!p.decoded.state.leisure.activeRooms[game],ownerBefore);assert.equal(exited.decoded.profile.webLeisureRooms?.[game],undefined);
  await post('waiting-owner',game,['人机']);const personal=await post('waiting-owner',game,['状态']);assert.equal(personal.profile.coins,10000-fee,'Personal game charges once after exit');
  // Use a fresh waiting room for owner-clear so the single-player game stays live.
  const observerBefore=outsider.messages.length,peerClearBefore=peer.messages.length;
  await post('waiting-peer',game,['清理'],'waiting-ws-clear-'+game);const cleared=await peer.wait(p=>p.type==='event'&&p.decoded?.profile.coins===10000&&!p.decoded.state.leisure.activeRooms[game],peerClearBefore);
  assert.equal(cleared.decoded.profile.webLeisureRooms?.[game],undefined);await post('waiting-peer',game,['清理'],'waiting-ws-clear-'+game);assert.equal(estateProfiles.get('waiting-peer').coins,10000);
  const foreign=await outsider.wait(p=>p.type==='event'&&p.topic==='estate',observerBefore);assert.equal(foreign.decoded.event.actorId,null);assert.equal(foreign.decoded.event.requestId,null);assert.equal(foreign.decoded.profile.id,'waiting-outsider');
  // Other tests exercise full play; restore this fixture's personal table between independent games.
  estateProfiles.get('waiting-owner').coins=10000;
 }
});
