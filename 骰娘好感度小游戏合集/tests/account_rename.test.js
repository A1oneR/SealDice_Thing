'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const {execFileSync}=require('node:child_process');
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'account-rename-'));
const {server,estateProfiles,estateEngine,estateSessions,webRooms,webGameStore,realtimeEvents}=require('../renderer/server');
const {WebSocket}=require(require.resolve('ws',{paths:[path.join(__dirname,'../renderer')]}));
const router=require('../renderer/web_games_router');
const source=fs.readFileSync(path.join(__dirname,'../骰娘好感度小游戏合集2.js'),'utf8').replace(/\}\)\(\);\s*$/,'globalThis.renameTest={loadProfile,saveProfile,profileKey,roomKey,syncRoomPlayerName,handleEstateWebLogin,handleRename,syncProfileFromWebServer,syncDirtyProfilesBackground};})();');
function plugin(){
 const storage=new Map(),configs=new Map(),extensions=new Map(),replies=[],requests=[];let offline=false,lose=0;
 const ext={find:n=>extensions.get(n),new:name=>({name,cmdMap:{},storageGet:k=>storage.get(k)||'',storageSet:(k,v)=>storage.set(k,String(v))}),register:e=>extensions.set(e.name,e),newCmdItemInfo:()=>({}),newCmdExecuteResult:()=>({solved:true}),registerTask(){}};
 for(const type of ['Int','String','Bool','Option','Template','Float']){ext['register'+type+'Config']=(e,k,v)=>configs.set(k,v);ext['get'+type+'Config']=(e,k)=>configs.get(k);}
 const context=vm.createContext({seal:{ext,replyToSender(c,m,text){replies.push(text);},replyPerson(){},format:(c,text)=>text},console,setTimeout,clearTimeout,fetch:async(url,options)=>{
  if(offline)throw Error('test backend offline');if(options?.body&&url.endsWith('/plugin-command'))requests.push(JSON.parse(options.body));
  const response=await fetch(url,options);if(lose&&url.endsWith('/plugin-command')){lose--;await response.arrayBuffer();throw Error('test reply lost after commit');}return response;
 }});
 new vm.Script(source).runInContext(context);configs.set('启用图片输出',false);
 const ctx={isPrivate:false,privilegeLevel:0,player:{userId:'QQ:rename-user',name:'原昵称'},group:{groupId:'QQ-Group:rename-current'}},msg={groupId:ctx.group.groupId,sender:{userId:ctx.player.userId,nickname:ctx.player.name}};
 const p=context.renameTest.loadProfile(ctx.player.userId,ctx.player.name);Object.assign(p,{name:ctx.player.name,registered:true,coins:10000,syncVersion:1});context.renameTest.saveProfile(p);
 return {storage,configs,replies,requests,api:context.renameTest,ctx,msg,p,offline:value=>offline=value,lose:value=>lose=value,command:args=>extensions.get('骰娘好感度（小游戏合集）').cmdMap.yan.solve(ctx,msg,{command:'改名',at:[],getArgN:i=>args[i-1]||''})};
}
function open(base,token){
 const ws=new WebSocket(base.replace('http:','ws:')+'/api/realtime'),messages=[],waiters=[];
 const client={ws,messages,send:data=>ws.send(JSON.stringify(data)),wait:predicate=>new Promise((resolve,reject)=>{
  const found=messages.find(predicate);if(found)return resolve(found);
  const entry={predicate},timer=setTimeout(()=>{const i=waiters.indexOf(entry);if(i>=0)waiters.splice(i,1);reject(Error('WS rename timed out'));},5000);
  entry.resolve=value=>{clearTimeout(timer);resolve(value);};waiters.push(entry);
 })};
 ws.on('open',()=>client.send({type:'auth',token}));ws.on('error',()=>{});ws.on('message',raw=>{const packet=JSON.parse(raw);messages.push(packet);for(const waiter of [...waiters])if(waiter.predicate(packet)){waiters.splice(waiters.indexOf(waiter),1);waiter.resolve(packet);}});
 return client;
}
test('改名复用原验证和房间字段：纯QQ模式仍可用，不改牌面或余额',async()=>{
 const h=plugin();h.offline(true);await h.command(['纯QQ新名']);
 const p=h.api.loadProfile(h.p.id);assert.equal(p.name,'纯QQ新名');assert.equal(p.coins,10000);
 const room={ownerId:p.id,ownerName:'旧名',players:[{id:p.id,name:'旧名',hand:[1,2]}],lastRanking:[{id:p.id,name:'旧名',score:8}],result:{winnerId:p.id,winnerName:'旧名',profit:40}};
 assert.equal(h.api.syncRoomPlayerName(room,p.id,p.name),true);assert.equal(room.ownerName,p.name);assert.equal(room.result.winnerName,p.name);assert.deepEqual(room.players[0].hand,[1,2]);assert.equal(room.lastRanking[0].score,8);
 await h.command(['名字长度超过九个字的输入']);assert.equal(h.api.loadProfile(p.id).name,p.name);
});
test('真实QQ改名事务：并发余额、跨房间名称、WS、幂等与失败恢复',async t=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port,clients=[],h=plugin();
 t.after(async()=>{for(const c of clients)c.ws.terminate();realtimeEvents.close();server.closeAllConnections();await new Promise(r=>server.close(r));});
 h.configs.set('图片服务地址',base);await h.api.handleEstateWebLogin(h.ctx,h.msg,['网页','654321'],h.p);
 const jsonPost=async(route,body,headers={})=>{const response=await fetch(base+route,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});return {status:response.status,data:await response.json()};};
 const login=await jsonPost('/api/estate/login',{name:h.p.name,code:'654321'});assert.equal(login.status,200);const token=login.data.token,headers={'x-session-token':token},trusted={'x-estate-plugin-key':h.storage.get('aff.estate.webSecret.v1')};
 let sequence=0;const post=(route,body,auth=headers)=>jsonPost(route,{requestId:'rename-http-'+(++sequence),...body},auth);
 const owner=open(base,token);clients.push(owner);await owner.wait(p=>p.type==='ready');owner.send({type:'subscribe',topic:'estate'});await owner.wait(p=>p.type==='snapshot'&&p.topic==='estate');
 const guest=await jsonPost('/api/guest/session',{playerName:'改名观察者'}),guestHeaders={'x-guest-token':guest.data.token};
 const created=await post('/api/room/create',{gameType:'blackjack',entryFee:100}),roomId=created.data.room.id;assert.equal(created.status,200);
 // Use a separate zero-fee practice room for a guest observer; paid seats keep real funds.
 const watched=await post('/api/room/create',{gameType:'blackjack',entryFee:0,practice:true}),watchId=watched.data.room.id;
 const joined=await post('/api/room/join',{roomId:watchId},guestHeaders);assert.equal(joined.status,200,JSON.stringify(joined.data));
 const peer=open(base,guest.data.token);clients.push(peer);await peer.wait(p=>p.type==='ready');peer.send({type:'subscribe',topic:'room:'+watchId});peer.send({type:'subscribe',topic:'lobby'});await peer.wait(p=>p.type==='snapshot'&&p.topic==='room:'+watchId);await peer.wait(p=>p.type==='snapshot'&&p.topic==='lobby');
 // Persist native QQ rooms in two different groups before using the actual command dispatcher.
 for(const [game,gid] of [['blackjack','QQ-Group:rename-current'],['fourKnife','QQ-Group:rename-other']]){
  await estateEngine.run(h.p.id,'qqGame',[game,'人机'],{trustedPlugin:true,qqContext:{groupId:gid,isPrivate:false},requestId:'rename-native-'+game});
 }
 await post('/api/estate/command',{domain:'poker',args:['联机开房']});
 const nativeBefore=JSON.parse(estateEngine.shared().storage[h.api.roomKey('fourKnife','QQ-Group:rename-other')]),webBefore=structuredClone(webRooms.get(watchId).bjGame);
 await t.test('网页消费与真实QQ改名共享队列，旧档案不回写余额，跨组房间与对手WS同步',async()=>{
  const coins=estateProfiles.get(h.p.id).coins;
  await Promise.all([post('/api/estate/command',{domain:'sdk',args:['pay','300']}),h.command(['新名字'])]);
  assert.equal(estateProfiles.get(h.p.id).coins,coins-300);assert.equal(estateProfiles.get(h.p.id).name,'新名字',JSON.stringify({replies:h.replies,requests:h.requests.length}));
  await owner.wait(p=>p.type==='event'&&p.topic==='estate'&&JSON.stringify(p.data).includes('新名字'));
  await peer.wait(p=>p.type==='event'&&p.topic==='room:'+watchId&&JSON.stringify(p.data).includes('新名字'));
  await peer.wait(p=>p.type==='event'&&p.topic==='lobby'&&JSON.stringify(p.data).includes('新名字'));
  const current=JSON.parse(estateEngine.shared().storage[h.api.roomKey('fourKnife','QQ-Group:rename-other')]);assert.equal(current.ownerName,'新名字');assert.equal(current.players[0].name,'新名字');assert.deepEqual(current.players.map(p=>p.hand),nativeBefore.players.map(p=>p.hand));
  const pokerKey=estateProfiles.get(h.p.id).webLeisureRooms.poker;assert.equal(JSON.parse(estateEngine.shared().storage[h.api.roomKey('poker',pokerKey)]).players[0].name,'新名字');
  assert.equal(webRooms.get(roomId).hostName,'新名字');assert.equal(webRooms.get(watchId).bjGame.p1.name,'新名字');assert.deepEqual(webRooms.get(watchId).bjGame.p1.hand,webBefore.p1.hand);assert.deepEqual(webRooms.get(watchId).bjGame.p2.hand,webBefore.p2.hand);
  const next=await post('/api/room/create',{gameType:'blackjack',entryFee:0});assert.equal(next.data.room.hostName,'新名字');assert.equal(estateSessions.get(token).playerName,'新名字');
 });
 await t.test('可信改名去重并拒绝浏览器与游客冒充，不改变统计或反复扣费',async()=>{
  const last=h.requests.at(-1),before=estateProfiles.get(h.p.id).coins,stats=structuredClone(estateProfiles.get(h.p.id).stats);
  const duplicate=await jsonPost('/api/estate/plugin-command',last,trusted);assert.equal(duplicate.status,200);assert.equal(duplicate.data.duplicate,true);assert.equal(duplicate.data.profile.name,'新名字');
  assert.equal(estateProfiles.get(h.p.id).coins,before);assert.deepEqual(estateProfiles.get(h.p.id).stats,stats);
  assert.equal((await post('/api/estate/command',{domain:'account',args:['rename','冒充']})).status,400);
  assert.equal((await post('/api/estate/plugin-command',{...last,requestId:'rename-spoof-web'})).status,403);
  peer.send({type:'command',domain:'account',args:['rename','游客改名'],requestId:'rename-spoof-guest'});await peer.wait(p=>p.type==='error'&&p.requestId==='rename-spoof-guest');
  owner.send({type:'command',domain:'account',args:['rename','网页改名'],requestId:'rename-spoof-ws'});await owner.wait(p=>p.type==='error'&&p.requestId==='rename-spoof-ws');
  const invalid=await jsonPost('/api/estate/plugin-command',{...last,requestId:'rename-invalid-name',args:['rename','太长的名字超过了九个字']},trusted);assert.equal(invalid.status,200);assert.equal(invalid.data.profile.name,'新名字');assert.match(invalid.data.view.quote,/超过9/);
 });
 await t.test('八种原规则房间和单人局同步姓名，改名失败同时回滚规则上下文和档案',async()=>{
  const sourceRooms=[];
  for(const [type,entry] of Object.entries(router.ENGINES)){
   const created=await post('/api/room/create',{gameType:type});assert.equal(created.status,200,type);sourceRooms.push([type,created.data.room.id]);
   assert.equal((await post('/api/room/action',{roomId:created.data.room.id,action:'add_bot'})).status,200,type);
   const single=await fetch(base+'/api/'+type+'/single/state',{headers});assert.equal(single.status,200,type+': single');await single.arrayBuffer();
   assert.ok(entry.engine.singleGames.has(h.p.id),type);
  }
  // This assertion compares an exact transaction snapshot. Stop this one
  // observer's clock subscription and drain queued work first; an unrelated
  // five-second production tick must not be mistaken for failed rollback.
  const messageStart=owner.messages.length;owner.send({type:'unsubscribe',topic:'estate'});owner.send({type:'ping'});
  await owner.wait(packet=>packet.type==='pong'&&owner.messages.indexOf(packet)>=messageStart);
  assert.equal(realtimeEvents.subjects('estate').some(subject=>subject.playerId===h.p.id),false);
  await estateEngine.run(h.p.id,null,[],{silentEvents:true});
  const before=JSON.stringify(webGameStore.capture()),profile=structuredClone(estateProfiles.get(h.p.id)),rename=webGameStore.rename,last=h.requests.at(-1),body={...last,args:['rename','失败回滚名'],requestId:'rename-rollback-before-journal'};
  webGameStore.rename=function(id,name){rename(id,name);throw Error('test failure after web names mutated');};
  let failed;try{failed=await jsonPost('/api/estate/plugin-command',body,trusted);}finally{webGameStore.rename=rename;}
  try{assert.equal(failed.status,400);assert.equal(JSON.stringify(webGameStore.capture()),before);assert.deepEqual(estateProfiles.get(h.p.id),profile);}
  finally{owner.send({type:'subscribe',topic:'estate'});}
  const changed=await jsonPost('/api/estate/plugin-command',{...body,args:['rename','全部新名']},trusted);assert.equal(changed.status,200);assert.equal(changed.data.duplicate,false);
  for(const [type,roomId] of sourceRooms){
   const entry=router.ENGINES[type],game=webRooms.get(roomId)[entry.gameKey];assert.equal(game.players.find(p=>p.id===h.p.id).name,'全部新名',type+': room');
   const single=entry.engine.singleGames.get(h.p.id);assert.equal(single.players.find(p=>p.id===h.p.id).name,'全部新名',type+': single');
   for(const table of [game,single]){const rt=entry.engine.getRulesRuntime(table);assert.equal(JSON.parse(rt.storage.get(rt.api.profileKey(h.p.id))).name,'全部新名',type+': original profile');}
  }
  const snapshot=webGameStore.capture();webGameStore.restore(snapshot);assert.equal(JSON.stringify(webGameStore.capture()),JSON.stringify(snapshot));
 });
 await t.test('写盘失败保留事务日志，同凭据恢复档案与房间，不重复消费',async()=>{
  const last=h.requests.at(-1),body={...last,args:['rename','恢复新名'],requestId:'rename-journal-retry'},coins=estateProfiles.get(h.p.id).coins;
  const rename=fs.renameSync;let failed=false;fs.renameSync=function(from,to){if(String(to).endsWith('estate_profiles.json')&&JSON.parse(fs.readFileSync(from,'utf8'))[h.p.id]?.name==='恢复新名'){failed=true;throw Error('test rename persistence failure');}return rename.apply(this,arguments);};
  let result;try{result=await jsonPost('/api/estate/plugin-command',body,trusted);assert.equal(failed,true);assert.equal(result.status,400);assert.equal(fs.existsSync(path.join(process.env.AFF_ESTATE_DATA_DIR,'estate_transaction_pending.json')),true);}finally{fs.renameSync=rename;}
  result=await jsonPost('/api/estate/plugin-command',body,trusted);assert.equal(result.status,200);assert.equal(result.data.duplicate,true);assert.equal(result.data.profile.name,'恢复新名');assert.equal(result.data.profile.coins,coins);assert.equal(webRooms.get(watchId).hostName,'恢复新名');
  await peer.wait(p=>p.type==='event'&&p.topic==='room:'+watchId&&JSON.stringify(p.data).includes('恢复新名'));
  await owner.wait(p=>p.type==='event'&&p.topic==='estate'&&JSON.stringify(p.data).includes('恢复新名'));
  assert.equal(fs.existsSync(path.join(process.env.AFF_ESTATE_DATA_DIR,'estate_transaction_pending.json')),false);
  const output=execFileSync(process.execPath,['-e','const a=require('+JSON.stringify(path.resolve(__dirname,'../renderer/server'))+');console.log("RENAMED="+JSON.stringify({name:a.estateProfiles.get("QQ:rename-user").name,host:a.webRooms.get('+JSON.stringify(watchId)+').hostName,coins:a.estateProfiles.get("QQ:rename-user").coins}));'],{env:{...process.env},encoding:'utf8'});
  assert.deepEqual(JSON.parse(output.match(/RENAMED=(.*)/)[1]),{name:'恢复新名',host:'恢复新名',coins});
 });
 await t.test('后台名称同步修复QQ旧昵称；后端不可用及丢回复不回退本地写档案',async()=>{
  const live=estateProfiles.get(h.p.id),raw=JSON.parse(h.storage.get(h.api.profileKey(h.p.id)));raw.name='旧缓存';raw.syncVersion=1;h.storage.set(h.api.profileKey(h.p.id),JSON.stringify(raw));
  await h.api.syncDirtyProfilesBackground();assert.equal(h.api.loadProfile(h.p.id).name,'恢复新名');assert.equal(h.api.loadProfile(h.p.id).coins,live.coins);
  raw.name='另一旧缓存';raw.syncVersion=1;h.storage.set(h.api.profileKey(h.p.id),JSON.stringify(raw));const stale=h.api.loadProfile(h.p.id);await h.api.syncProfileFromWebServer(stale);assert.equal(stale.name,'恢复新名');
  h.lose(1);await h.command(['回复丢失名']);assert.equal(estateProfiles.get(h.p.id).name,'回复丢失名');assert.match(h.replies.at(-1),/暂未确认/);await h.api.syncDirtyProfilesBackground();assert.equal(h.api.loadProfile(h.p.id).name,'回复丢失名');
  h.offline(true);const stored=h.storage.get(h.api.profileKey(h.p.id));await h.command(['离线新名']);assert.equal(h.storage.get(h.api.profileKey(h.p.id)),stored);assert.match(h.replies.at(-1),/暂不可用/);assert.equal(estateProfiles.get(h.p.id).name,'回复丢失名');
 });
});
