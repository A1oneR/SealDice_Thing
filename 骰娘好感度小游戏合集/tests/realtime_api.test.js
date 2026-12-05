'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'estate-ws-'));
const {WebSocket}=require(require.resolve('ws',{paths:[path.join(__dirname,'../renderer')]}));
const {server,estateEngine,estateProfiles,estateSessions,realtimeEvents}=require('../renderer/server');
const {createRulesRuntime}=require('../renderer/source_rules_runtime');
function apply(base,patch){const data=structuredClone(base);for(const p of patch.remove){let n=data;for(const k of p.slice(0,-1))n=n[k];delete n[p.at(-1)];}for(const edit of patch.set){if(!edit.path.length)return edit.value;let n=data;for(const k of edit.path.slice(0,-1))n=n[k] ||= {};n[edit.path.at(-1)]=edit.value;}return data;}
function open(base,token,initial={}){
  const ws=new WebSocket(base.replace('http:','ws:')+'/api/realtime'),messages=[],states=new Map(Object.entries(initial)),waiters=[];
  const client={ws,messages,states,send:data=>ws.send(JSON.stringify(data)),wait:predicate=>new Promise((resolve,reject)=>{const found=messages.find(predicate);if(found){resolve(found);return;}const entry={predicate,resolve};waiters.push(entry);const timer=setTimeout(()=>{waiters.splice(waiters.indexOf(entry),1);reject(Error('WS observation timed out'));},5000);entry.resolve=data=>{clearTimeout(timer);resolve(data);};})};
  ws.on('open',()=>client.send({type:'auth',token}));ws.on('error',()=>{});
  ws.on('message',raw=>{const packet=JSON.parse(raw);if(['snapshot','event'].includes(packet.type)){const value=packet.delta?apply(states.get(packet.topic),packet.data):packet.data;states.set(packet.topic,value);packet.decoded=value;}messages.push(packet);for(const item of [...waiters])if(item.predicate(packet)){waiters.splice(waiters.indexOf(item),1);item.resolve(packet);}});
  return client;
}
test('真实WS：账户隔离、增量同步、双账号私牌、断线补播、去重和退出吊销',async t=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port,clients=[];
  t.after(async()=>{for(const c of clients)c.ws.terminate();realtimeEvents.close();server.closeAllConnections();await new Promise(r=>server.close(r));});
  const runtime=createRulesRuntime();for(const id of ['ws-a','ws-b','ws-c']){estateProfiles.set(id,JSON.parse(JSON.stringify(runtime.seedProfile({id,name:id},{coins:10000,syncVersion:1}))));estateSessions.set(id+'-token',{playerId:id,expiresAt:Date.now()+600000});}
  const a=open(base,'ws-a-token'),b=open(base,'ws-b-token'),c=open(base,'ws-c-token');clients.push(a,b,c);
  for(const client of clients){await client.wait(p=>p.type==='ready');client.send({type:'subscribe',topic:'estate'});await client.wait(p=>p.type==='snapshot'&&p.topic==='estate');}
  assert.equal(a.states.get('estate').profile.id,'ws-a');assert.equal(b.states.get('estate').profile.id,'ws-b');
  const post=(id,domain,args,requestId)=>fetch(base+'/api/estate/command',{method:'POST',headers:{'Content-Type':'application/json','x-session-token':id+'-token'},body:JSON.stringify({domain,args,requestId})}).then(r=>r.json());
  a.send({type:'command',domain:'sdk',args:['transfer','500','ws-b'],requestId:'ws-transfer-0001'});
  await a.wait(p=>p.type==='result'&&p.requestId==='ws-transfer-0001');await b.wait(p=>p.type==='event'&&p.decoded.profile.coins===10500);
  assert.equal(a.states.get('estate').profile.coins,9500);assert.equal(c.states.get('estate').profile.coins,10000);
  const transfer=b.messages.find(p=>p.type==='event'&&p.decoded.profile.coins===10500);assert.equal(transfer.delta,true);assert.ok(JSON.stringify(transfer.data).length<JSON.stringify(transfer.decoded).length/5);
  for(const [client,id] of [[a,'ws-a'],[b,'ws-b'],[c,'ws-c']])assert.ok(client.messages.filter(p=>p.topic==='estate').every(p=>p.decoded.profile.id===id));
  assert.ok(c.messages.filter(p=>p.type==='event'&&p.topic==='estate').every(p=>!p.decoded.event.actorId&&!p.decoded.event.requestId),'Unrelated private commands do not appear in other accounts');
  await post('ws-a','sdk',['transfer','500','ws-b'],'ws-transfer-0001');assert.equal(estateProfiles.get('ws-b').coins,10500);
  const create=await post('ws-a','poker',['联机开房'],'ws-poker-create01'),code=create.state.leisure.activeRooms.poker.slice('web-room-'.length);
  await post('ws-b','poker',['联机加入',code],'ws-poker-join001');await post('ws-a','poker',['机器人','1'],'ws-poker-bots001');await post('ws-a','poker',['开始'],'ws-poker-start01');
  await b.wait(p=>p.type==='event'&&p.decoded.state.leisure.poker?.pokerTable?.status==='playing');
  const table=b.states.get('estate').state.leisure.poker.pokerTable;
  assert.equal(table.seats[table.viewerIndex].cards.length,2);assert.ok(table.seats[table.viewerIndex].cards.every(card=>card.rank&&!card.hidden));
  for(const [i,seat] of table.seats.entries())if(i!==table.viewerIndex)assert.ok(seat.cards.every(card=>card.hidden&&!card.rank&&!card.suit));
  const last=b.messages.filter(p=>p.topic==='estate').at(-1),cached=structuredClone(b.states.get('estate'));b.ws.terminate();
  await post('ws-b','sdk',['pay','100'],'ws-offline-pay01');
  const again=open(base,'ws-b-token',{estate:cached});clients.push(again);await again.wait(p=>p.type==='ready');again.send({type:'subscribe',topic:'estate',boot:last.boot,after:last.seq});
  const replay=await again.wait(p=>p.type==='event'&&p.seq>last.seq);assert.equal(replay.decoded.profile.coins,estateProfiles.get('ws-b').coins);assert.equal(replay.delta,true);
  c.send({type:'subscribe',topic:'room:private-no-such-room'});await c.wait(p=>p.type==='error'&&/无权/.test(p.error));
  a.send({type:'command',domain:'external',args:['reward','9999','0'],requestId:'ws-forged-grant01'});await a.wait(p=>p.type==='error'&&p.requestId==='ws-forged-grant01'&&/可信插件/.test(p.error));
  const closed=new Promise(resolve=>again.ws.once('close',code=>resolve(code)));await fetch(base+'/api/estate/logout',{method:'POST',headers:{'x-session-token':'ws-b-token'}});assert.equal(await closed,4001);assert.equal(estateSessions.has('ws-b-token'),false);
});
