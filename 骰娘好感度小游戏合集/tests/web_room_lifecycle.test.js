'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const {execFileSync}=require('node:child_process');
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'web-room-lifecycle-'));
const {server,estateProfiles,estateSessions,webRooms,realtimeEvents}=require('../renderer/server');
const {createRulesRuntime}=require('../renderer/source_rules_runtime');
const {WebSocket}=require(require.resolve('ws',{paths:[path.join(__dirname,'../renderer')]}));
function open(base,token){
 const ws=new WebSocket(base.replace('http:','ws:')+'/api/realtime'),messages=[],waiters=[];
 const client={ws,messages,send:data=>ws.send(JSON.stringify(data)),wait:predicate=>new Promise((resolve,reject)=>{const found=messages.find(predicate);if(found)return resolve(found);const entry={predicate},timer=setTimeout(()=>{const i=waiters.indexOf(entry);if(i>=0)waiters.splice(i,1);reject(Error('WS lifecycle timed out'));},6000);entry.resolve=value=>{clearTimeout(timer);resolve(value);};waiters.push(entry);})};
 ws.on('open',()=>client.send({type:'auth',token}));ws.on('error',()=>{});ws.on('message',raw=>{const packet=JSON.parse(raw);messages.push(packet);for(const waiter of [...waiters])if(waiter.predicate(packet)){waiters.splice(waiters.indexOf(waiter),1);waiter.resolve(packet);}});return client;
}
test('实际房间退出与关闭：身份、房主转移、WS退订、真实资金及重启',async t=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port,clients=[],runtime=createRulesRuntime();
 t.after(async()=>{for(const c of clients)c.ws.terminate();realtimeEvents.close();server.closeAllConnections();await new Promise(r=>server.close(r));});
 for(const id of ['lifecycle-a','lifecycle-b','lifecycle-outsider']){estateProfiles.set(id,structuredClone(runtime.seedProfile({id,name:id},{coins:1000,syncVersion:1})));estateSessions.set(id+'-token',{playerId:id,playerName:id,expiresAt:Date.now()+600000});}
 let sequence=0;async function post(id,route,body){const response=await fetch(base+route,{method:'POST',headers:{'Content-Type':'application/json','x-session-token':id+'-token'},body:JSON.stringify({requestId:'lifecycle-request-'+(++sequence),...body})});return {status:response.status,data:await response.json()};}
 const a=open(base,'lifecycle-a-token'),b=open(base,'lifecycle-b-token');clients.push(a,b);for(const c of clients)await c.wait(p=>p.type==='ready');
 const waiting=await post('lifecycle-a','/api/room/create',{gameType:'fishingCard'}),id=waiting.data.room.id;
 assert.equal((await post('lifecycle-b','/api/room/join',{roomId:id})).status,200);
 for(const c of clients){c.send({type:'subscribe',topic:'room:'+id});await c.wait(p=>p.type==='snapshot'&&p.topic==='room:'+id);}
 assert.equal((await post('lifecycle-b','/api/room/close',{roomId:id,actorId:'lifecycle-a'})).status,403);
 assert.equal((await post('lifecycle-outsider','/api/room/leave',{roomId:id,actorId:'lifecycle-a'})).status,403);
 const leave={roomId:id,requestId:'lifecycle-host-leave-stable'};
 assert.equal((await post('lifecycle-a','/api/room/leave',leave)).data.left,true);await a.wait(p=>p.type==='unsubscribed'&&p.topic==='room:'+id);
 assert.equal(webRooms.get(id).hostId,'lifecycle-b');assert.equal(webRooms.get(id).hostName,'lifecycle-b');await b.wait(p=>p.type==='event'&&p.topic==='room:'+id&&JSON.stringify(p.data).includes('lifecycle-b'));
 assert.equal((await fetch(base+'/api/room/state?roomId='+id,{headers:{'x-session-token':'lifecycle-a-token'}})).status,403);
 assert.equal((await post('lifecycle-a','/api/room/leave',leave)).data.duplicate,true);assert.equal(estateProfiles.get('lifecycle-a').coins,1000);
 const close={roomId:id,requestId:'lifecycle-host-close-stable'};
 assert.equal((await post('lifecycle-b','/api/room/close',close)).data.roomClosed,true);await b.wait(p=>p.type==='unsubscribed'&&p.topic==='room:'+id);assert.equal(webRooms.has(id),false);
 assert.equal((await post('lifecycle-b','/api/room/close',close)).data.duplicate,true);
 // Reuse a room code in a fixture: a retired stream must not send its old
 // snapshot, private cards or replay to the new room's same-name subscriber.
 const fresh=await post('lifecycle-b','/api/room/create',{gameType:'tomb',title:'新房间快照'}),freshRoom=webRooms.get(fresh.data.room.id);webRooms.delete(freshRoom.id);freshRoom.id=id;webRooms.set(id,freshRoom);
 const before=b.messages.length;b.send({type:'subscribe',topic:'room:'+id});const freshSnapshot=await b.wait(p=>p.type==='snapshot'&&p.topic==='room:'+id&&p.data.room.title==='新房间快照');assert.equal(freshSnapshot.seq,0);assert.equal(b.messages.slice(before).filter(p=>p.type==='snapshot').length,1);
 assert.equal((await post('lifecycle-b','/api/room/close',close)).data.duplicate,true);assert.equal(webRooms.has(id),true,'Replaying an old close cannot close a new room');
 await post('lifecycle-b','/api/room/close',{roomId:id});
 // The same lifecycle applies to every existing room type before play; no
 // entry fee has been charged yet by these waiting web rooms.
 for(const gameType of ['blackjack','fourKnife','demon','fishingCard','auction','dmd','love','alchemy','tomb','bounty']){
  const room=(await post('lifecycle-a','/api/room/create',{gameType})).data.room;
  const result=await post('lifecycle-a','/api/room/leave',{roomId:room.id});assert.equal(result.data.roomClosed,true,gameType);assert.equal(webRooms.has(room.id),false,gameType);
 }
 assert.equal(estateProfiles.get('lifecycle-a').coins,1000);
 // Paid active seats keep their game and invested money when returning to
 // the lobby, while spectators can leave and lose private room access.
 const paid=(await post('lifecycle-a','/api/room/create',{gameType:'blackjack',entryFee:100})).data.room.id;
 await post('lifecycle-b','/api/room/join',{roomId:paid});const game=webRooms.get(paid).bjGame;
 assert.equal(estateProfiles.get('lifecycle-a').coins,900);assert.equal(estateProfiles.get('lifecycle-b').coins,900);
 const gameBefore=JSON.stringify(game),returned=await post('lifecycle-a','/api/room/leave',{roomId:paid});assert.equal(returned.data.retainedSeat,true);assert.equal(JSON.stringify(webRooms.get(paid).bjGame),gameBefore);assert.equal(webRooms.get(paid).players.length,2);
 assert.equal((await post('lifecycle-a','/api/room/close',{roomId:paid})).status,409);assert.equal(estateProfiles.get('lifecycle-a').coins,900);
 await post('lifecycle-outsider','/api/room/join',{roomId:paid,role:'spectator'});const watcher=open(base,'lifecycle-outsider-token');clients.push(watcher);await watcher.wait(p=>p.type==='ready');watcher.send({type:'subscribe',topic:'room:'+paid});await watcher.wait(p=>p.type==='snapshot'&&p.topic==='room:'+paid);
 assert.equal((await post('lifecycle-outsider','/api/room/leave',{roomId:paid})).data.left,true);await watcher.wait(p=>p.type==='unsubscribed'&&p.topic==='room:'+paid);assert.equal(webRooms.get(paid).spectators.length,0);
 assert.equal((await fetch(base+'/api/room/state?roomId='+paid,{headers:{'x-session-token':'lifecycle-outsider-token'}})).status,403);
 // Complete the original actual 21-point round instead of merely setting a
 // finished marker, then close it without a second refund or settlement.
 const live=webRooms.get(paid).bjGame;live.p1.hand=[10,11];live.p2.hand=[10,5];live.p2.hp=1;live.p1.trumps=[];live.p2.trumps=[];live.buffs=[];
 await post('lifecycle-a','/api/room/action',{roomId:paid,action:'stand'});await post('lifecycle-b','/api/room/action',{roomId:paid,action:'stand'});assert.equal(webRooms.get(paid).bjGame.phase,'finished');assert.equal(estateProfiles.get('lifecycle-a').coins,1100);
 const stats=structuredClone(estateProfiles.get('lifecycle-a').stats);assert.equal((await post('lifecycle-a','/api/room/close',{roomId:paid})).data.roomClosed,true);assert.equal(estateProfiles.get('lifecycle-a').coins,1100);assert.deepEqual(estateProfiles.get('lifecycle-a').stats,stats);
 const keep=(await post('lifecycle-a','/api/room/create',{gameType:'auction'})).data.room.id;
 const code='const a=require('+JSON.stringify(path.resolve(__dirname,'../renderer/server'))+');console.log("LIFECYCLE="+JSON.stringify({closed:a.webRooms.has('+JSON.stringify(paid)+'),waiting:a.webRooms.has('+JSON.stringify(keep)+'),coins:a.estateProfiles.get("lifecycle-a").coins}));';
 const output=execFileSync(process.execPath,['-e',code],{env:{...process.env},encoding:'utf8'});assert.deepEqual(JSON.parse(output.match(/LIFECYCLE=(.*)/)[1]),{closed:false,waiting:true,coins:1100});
});
test('浏览器WS退订立即通知清理，异步旧牌面不覆盖重订阅快照',async()=>{
 const sockets=[],warnings=[];
 class FakeWebSocket{static OPEN=1;static CONNECTING=0;constructor(){this.readyState=0;this.sent=[];sockets.push(this);}send(raw){this.sent.push(JSON.parse(raw));}close(){this.readyState=3;}receive(data){this.onmessage({data:JSON.stringify(data)});}}
 const window={},context=vm.createContext({window,WebSocket:FakeWebSocket,location:{protocol:'http:',host:'localhost'},document:{getElementById:()=>null},structuredClone,setTimeout,clearTimeout,console:{warn:(...args)=>warnings.push(args)}});
 new vm.Script(fs.readFileSync(path.join(__dirname,'../renderer/realtime_client.js'),'utf8')).runInContext(context);
 const client=window.estateRealtime;client.connect('session');const socket=sockets[0];socket.readyState=1;socket.onopen();socket.receive({type:'ready',boot:'test-boot'});
 let release,entered;const gate=new Promise(r=>release=r),started=new Promise(r=>entered=r),applied=[];let cleared=false;
 client.subscribe('room:123456',async(data,control)=>{if(control.unsubscribed){cleared=true;return;}entered();await gate;if(control.valid())applied.push(data.privateCard);});
 socket.receive({type:'snapshot',topic:'room:123456',seq:0,data:{privateCard:'旧私人手牌'}});await started;
 socket.receive({type:'event',topic:'room:123456',seq:1,data:{privateCard:'旧排队牌面'}});
 socket.receive({type:'unsubscribed',topic:'room:123456',reason:'房间已关闭'});assert.equal(cleared,true);assert.equal(client.connected('room:123456'),false);
 client.subscribe('room:123456',(data,control)=>{if(control.valid())applied.push(data.privateCard);});
 socket.receive({type:'snapshot',topic:'room:123456',seq:0,data:{privateCard:'新房间牌面'}});release();await new Promise(r=>setImmediate(r));
 assert.deepEqual(applied,['新房间牌面']);assert.equal(warnings.length,0);assert.equal(socket.sent.filter(p=>p.type==='subscribe').at(-1).after,undefined);client.close();
});
