'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createGuestIdentity}=require('../renderer/web_guest_identity');
test('游客凭证：签名、到期、命名空间与服务重启',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'guest-token-'));let clock=1000;
 const issuer=createGuestIdentity(dir,{now:()=>clock,lifetime:10000}),a=issuer.issue('玩家甲');
 assert.match(a.playerId,/^guest:/);assert.equal(issuer.verify(a.token).playerId,a.playerId);
 assert.equal(createGuestIdentity(dir,{now:()=>clock}).verify(a.token).playerId,a.playerId);
 const parts=a.token.split('.'),p=JSON.parse(Buffer.from(parts[1],'base64url'));p.id='QQ:wallet';parts[1]=Buffer.from(JSON.stringify(p)).toString('base64url');
 assert.equal(issuer.verify(parts.join('.')),null);assert.equal(issuer.verify(a.token+'x'),null);assert.equal(issuer.verify('guest1.invalid.invalid'),null);
 clock=11000;assert.equal(issuer.verify(a.token),null);
});
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'guest-http-ws-'));
const {server,estateProfiles,estateSessions,realtimeEvents,webRooms}=require('../renderer/server');
const {WebSocket}=require(require.resolve('ws',{paths:[path.join(__dirname,'../renderer')]}));
function connect(base,token){
 const ws=new WebSocket(base.replace('http:','ws:')+'/api/realtime'),packets=[],pending=[];
 const client={ws,packets,send:p=>ws.send(JSON.stringify(p)),wait:predicate=>new Promise((resolve,reject)=>{const found=packets.find(predicate);if(found){resolve(found);return;}const entry={predicate,resolve};pending.push(entry);entry.timer=setTimeout(()=>{pending.splice(pending.indexOf(entry),1);reject(Error('WS observation timeout'));},5000);})};
 ws.on('open',()=>client.send({type:'auth',token}));ws.on('error',()=>{});ws.on('message',raw=>{const packet=JSON.parse(raw);packets.push(packet);for(const entry of [...pending])if(entry.predicate(packet)){clearTimeout(entry.timer);pending.splice(pending.indexOf(entry),1);entry.resolve(packet);}});return client;
}
test('真实HTTP和WS：游客私牌隔离、伪造身份拒绝、游客不能写正式账户',async t=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port,clients=[];
 t.after(async()=>{clients.forEach(c=>c.ws.terminate());realtimeEvents.close();server.closeAllConnections();await new Promise(r=>server.close(r));});
 async function call(route,body,token,account=false){const res=await fetch(base+route,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(token?{[account?'x-session-token':'x-guest-token']:token}:{})},body:body?JSON.stringify(body):undefined});return {status:res.status,data:await res.json()};}
 const health=(await call('/health')).data;assert.equal(health.estateGuestIdentity,'signed-v1');assert.equal(health.estateWebTransactions,'v1');
 const a=(await call('/api/guest/session',{playerName:'游客甲',playerId:'wallet'})).data,b=(await call('/api/guest/session',{playerName:'游客乙'})).data;
 assert.notEqual(a.playerId,b.playerId);assert.notEqual(a.playerId,'wallet');
 assert.equal((await call('/api/guest/session',{},a.token)).data.playerId,a.playerId);
 assert.equal((await call('/api/room/create',{gameType:'blackjack',hostId:'wallet'})).status,401);
 estateProfiles.set('wallet',{id:'wallet',name:'真实账户',coins:1234,affection:10,stats:{}});estateSessions.set('wallet-token',{playerId:'wallet',playerName:'真实账户',expiresAt:Date.now()+60000});const before=JSON.stringify(estateProfiles.get('wallet'));
 const created=await call('/api/room/create',{gameType:'blackjack',hostId:'wallet',password:'private'},a.token),roomId=created.data.room.id;
 assert.equal(created.data.room.hostId,a.playerId);assert.equal(webRooms.get(roomId).players[0].authenticated,false);
 assert.equal((await call('/api/room/state?roomId='+roomId+'&playerId='+a.playerId,undefined,b.token)).status,403);
 assert.equal((await call('/api/room/join',{roomId,playerId:a.playerId},b.token)).status,403);
 assert.equal((await call('/api/room/join',{roomId,playerId:a.playerId,password:'private'},b.token)).status,200);
 assert.deepEqual(webRooms.get(roomId).players.map(p=>p.id),[a.playerId,b.playerId]);
 const stateA=(await call('/api/room/state?roomId='+roomId+'&playerId='+b.playerId,undefined,a.token)).data.bjState;
 const stateB=(await call('/api/room/state?roomId='+roomId+'&playerId='+a.playerId,undefined,b.token)).data.bjState;
 assert.equal(typeof stateA.p1.hand[0],'number');assert.equal(stateA.p2.hand[0],null);assert.equal(stateB.p1.hand[0],null);assert.equal(typeof stateB.p2.hand[0],'number');
 const ca=connect(base,a.token),cb=connect(base,b.token);clients.push(ca,cb);for(const c of clients){await c.wait(p=>p.type==='ready');c.send({type:'subscribe',topic:'room:'+roomId});}
 const wa=await ca.wait(p=>p.type==='snapshot'&&p.topic==='room:'+roomId),wb=await cb.wait(p=>p.type==='snapshot'&&p.topic==='room:'+roomId);
 assert.equal(typeof wa.data.bjState.p1.hand[0],'number');assert.equal(wa.data.bjState.p2.hand[0],null);assert.equal(wb.data.bjState.p1.hand[0],null);
 ca.send({type:'subscribe',topic:'estate'});await ca.wait(p=>p.type==='error'&&p.topic==='estate');
 ca.send({type:'command',domain:'sdk',args:['pay','100'],requestId:'guest-wallet-forge'});await ca.wait(p=>p.type==='error'&&p.requestId==='guest-wallet-forge');
 const guestLobby=await call('/api/bounty/lobby/action',{playerId:'wallet',practice:false,args:['新建猎人','游客猎人']},a.token);assert.equal(guestLobby.data.state.practice,true);
 assert.equal(JSON.stringify(estateProfiles.get('wallet')),before);assert.equal(estateProfiles.has(a.playerId),false);
 assert.equal((await call('/api/room/action',{roomId,actorId:a.playerId,action:'stand'},a.token+'forged')).status,401);
 assert.equal((await call('/api/room/create',{gameType:'blackjack'},'expired-account',true)).status,401);
 // All original single-player handlers receive only the signed identity, never the supplied account key.
 for(const game of ['blackjack','fourknife','demon','fishingCard','auction','dmd','love','alchemy','tomb','bounty']){
  const r=await call('/api/'+game+'/single/state?playerId=wallet',undefined,a.token);assert.equal(r.status,200,game+': '+JSON.stringify(r.data));
 }
 assert.equal(JSON.stringify(estateProfiles.get('wallet')),before);assert.equal(estateProfiles.has(a.playerId),false);
 const practice=require('../renderer/blackjack_engine').singlePlayerGames.get(a.playerId);
 practice.p1.hand=[10,11];practice.p2.hand=[10,5];practice.p1.stand=true;practice.p2.stand=true;practice.p2.hp=1;practice.buffs=[];practice.p1.trumps=[];practice.p2.trumps=[];
 const ended=await call('/api/blackjack/single/action',{playerId:'wallet',action:'stand',requestId:'guest-practice-finish'},a.token);
 assert.equal(ended.data.state.phase,'finished');assert.equal(estateProfiles.has(a.playerId),false);
 const authRoom=await call('/api/room/create',{gameType:'blackjack',hostId:a.playerId},'wallet-token',true);assert.equal(authRoom.data.room.hostId,'wallet');
});
