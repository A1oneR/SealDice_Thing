'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'account-http-'));
const {server,estateEngine,estateProfiles,estateSessions,webRooms,webGameStore,realtimeEvents}=require('../renderer/server');
const {createRulesRuntime}=require('../renderer/source_rules_runtime'),router=require('../renderer/web_games_router');
const {WebSocket}=require(require.resolve('ws',{paths:[path.join(__dirname,'../renderer')]}));
function plugin(){
 const storage=new Map(),configs=new Map(),extensions=new Map(),replies=[],requests=[];let lose=0;
 const ext={find:n=>extensions.get(n),new:name=>({name,cmdMap:{},storageGet:k=>storage.get(k)||'',storageSet:(k,v)=>storage.set(k,String(v))}),register:e=>extensions.set(e.name,e),newCmdItemInfo:()=>({}),newCmdExecuteResult:solved=>({solved}),registerTask(){}};
 for(const type of ['Int','String','Bool','Option','Template','Float']){ext['register'+type+'Config']=(e,k,v)=>configs.set(k,v);ext['get'+type+'Config']=(e,k)=>configs.get(k);}
 const source=fs.readFileSync(path.join(__dirname,'../骰娘好感度小游戏合集2.js'),'utf8').replace(/\}\)\(\);\s*$/,'globalThis.accountTest={loadProfile,saveProfile,profileKey,recoverySessionKey,handleEstateWebLogin,syncDirtyProfilesBackground,syncProfileFromWebServer};})();');
 const context=vm.createContext({seal:{ext,replyToSender(c,m,text){replies.push(String(text));},replyPerson(){},format:(c,text)=>text},console,setTimeout,clearTimeout,fetch:async(url,options)=>{if(url.endsWith('/plugin-command'))requests.push(JSON.parse(options.body));const response=await fetch(url,options);if(lose&&url.endsWith('/plugin-command')){lose--;await response.arrayBuffer();throw Error('reply lost after durable commit');}return response;}});
 new vm.Script(source).runInContext(context);configs.set('启用图片输出',false);
 const api=context.accountTest,ctx={isPrivate:true,privilegeLevel:100,player:{userId:'QQ:account-master',name:'主控'},group:{groupId:'QQ-Group:account'}},msg={groupId:ctx.group.groupId,sender:{userId:ctx.player.userId,nickname:ctx.player.name}};
 const p=api.loadProfile(ctx.player.userId);Object.assign(p,{name:ctx.player.name,registered:true,coins:10000,syncVersion:1});api.saveProfile(p);
 return {api,p,ctx,msg,storage,configs,replies,requests,lose:value=>lose=value,command:async(command,args)=>extensions.get('骰娘好感度（小游戏合集）').cmdMap.yan.solve(ctx,msg,{command,at:[],getArgN:i=>args[i-1]||''})};
}
test('原QQ账户指令/HTTP/WS联合：身份、私牌、稳定请求与登录失效',async t=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port,sockets=[],h=plugin();
 t.after(async()=>{for(const ws of sockets)ws.terminate();realtimeEvents.close();server.closeAllConnections();await new Promise(r=>server.close(r));fs.rmSync(process.env.AFF_ESTATE_DATA_DIR,{recursive:true,force:true});});
 h.configs.set('图片服务地址',base);await h.api.handleEstateWebLogin(h.ctx,h.msg,['网页','123456'],h.p);
 const trusted={'x-estate-plugin-key':h.storage.get('aff.estate.webSecret.v1')},post=async(route,body,headers=trusted)=>{const res=await fetch(base+route,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});return {status:res.status,data:await res.json()};};
 const rt=createRulesRuntime(),source=JSON.parse(JSON.stringify(rt.seedProfile({id:'OpenQQ:past-owner',name:'旧庄园主'},{coins:10000,syncVersion:3}))),target=JSON.parse(JSON.stringify(rt.seedProfile({id:'OpenQQ:present-owner',name:'新庄园主'},{coins:3000,syncVersion:2})));
 source.estate.farm.plots[0].cropId='wheat';target.estate.ranch.pens[0].animalId='chicken';h.api.saveProfile(source);h.api.saveProfile(target);
 async function login(p,code){const ticket=await post('/api/estate/ticket',{playerId:p.id,playerName:p.name,profile:p,code,config:{estatePluginSecret:trusted['x-estate-plugin-key']}});assert.equal(ticket.status,200);const result=await post('/api/estate/login',{name:p.name,code},{});assert.equal(result.status,200);return result.data.token;}
 const oldToken=await login(source,'234567'),targetToken=await login(target,'345678'),headers={'x-session-token':oldToken};let sequence=0;
 const webPost=(route,body)=>post(route,{requestId:'migration-web-'+(++sequence),...body},headers);
 const roomIds=[];
 for(const [type,entry] of Object.entries(router.ENGINES)){
  const made=await webPost('/api/room/create',{gameType:type,entryFee:0});assert.equal(made.status,200,type);roomIds.push([type,made.data.room.id]);
  assert.equal((await webPost('/api/room/action',{roomId:made.data.room.id,action:'add_bot'})).status,200,type);
  const single=await fetch(base+'/api/'+type+'/single/state',{headers});assert.equal(single.status,200,type);await single.arrayBuffer();assert.ok(entry.engine.singleGames.has(source.id));
 }
 const blackjack=await webPost('/api/room/create',{gameType:'blackjack',entryFee:0});assert.equal(blackjack.status,200);assert.equal((await webPost('/api/room/action',{roomId:blackjack.data.room.id,action:'add_bot'})).status,200);
 const before=webGameStore.capture(),plainBefore=JSON.parse(JSON.stringify(webRooms.get(blackjack.data.room.id).bjGame)),mergedCoins=estateProfiles.get(source.id).coins+estateProfiles.get(target.id).coins-500;
 const ws=new WebSocket(base.replace('http:','ws:')+'/api/realtime');sockets.push(ws);const ready=new Promise((resolve,reject)=>{ws.on('error',reject);ws.on('message',raw=>{if(JSON.parse(raw).type==='ready')resolve();});});ws.on('open',()=>ws.send(JSON.stringify({type:'auth',token:oldToken})));await ready;
 const closed=new Promise(resolve=>ws.once('close',(code)=>resolve(code)));
 h.lose(1);await h.command('好感',['管理','迁移',source.id,target.id]);assert.match(h.replies.at(-1),/暂未确认/);
 assert.equal(await closed,4001);assert.equal(estateSessions.has(oldToken),false);assert.equal(estateSessions.has(targetToken),false);assert.equal(estateProfiles.has(source.id),false);
 const operationId=h.requests.at(-1).requestId;await h.command('好感',['管理','迁移',source.id,target.id]);assert.equal(h.requests.at(-1).requestId,operationId);assert.match(h.replies.at(-1),/成功/);
 assert.equal(estateProfiles.get(target.id).coins,mergedCoins);assert.equal(estateEngine.sessionEpoch(target.id),1);
 for(const [type,id] of roomIds){const entry=router.ENGINES[type],game=webRooms.get(id)[entry.gameKey],single=entry.engine.singleGames.get(target.id);assert.equal(webRooms.get(id).hostId,target.id,type);assert.equal(entry.engine.singleGames.has(source.id),false,type);assert.ok(single,type);
  for(const record of [game,single]){assert.ok(record.players.some(p=>p.id===target.id),type);assert.equal(record.players.some(p=>p.id===source.id),false,type);const runtime=entry.engine.getRulesRuntime(record);assert.equal(runtime.profile(source.id),null,type);assert.equal(runtime.profile(target.id).id,target.id,type);}
 }
 const bj=webRooms.get(blackjack.data.room.id).bjGame;assert.equal(bj.p1.id,target.id);assert.deepEqual(bj.p1.hand,plainBefore.p1.hand);assert.deepEqual(bj.p2.hand,plainBefore.p2.hand);
 assert.equal((await fetch(base+'/api/estate/profile',{headers})).status,401);assert.equal((await fetch(base+'/api/estate/profile',{headers:{'x-session-token':targetToken}})).status,401);
 const stale={...source,syncVersion:999999};assert.equal((await post('/api/estate/sync',{profile:stale})).status,409);assert.equal((await post('/api/estate/ticket',{playerId:source.id,playerName:source.name,profile:stale,code:'456789',config:{estatePluginSecret:trusted['x-estate-plugin-key']}})).status,409);
 const sync=await fetch(base+'/api/estate/sync?playerId='+encodeURIComponent(source.id),{headers:trusted});assert.equal((await sync.json()).deleted,true);
 await h.api.syncDirtyProfilesBackground();assert.equal(h.api.loadProfile(target.id).coins,mergedCoins);assert.equal(h.storage.get(h.api.profileKey(source.id)),'');assert.ok(h.storage.get('aff.identity.migrated.v1:'+encodeURIComponent(source.id)));
 const freshId='QQ:new-registration';h.ctx.player.userId=freshId;h.msg.sender.userId=freshId;
 await h.command('注册',['新朋友']);assert.equal(estateProfiles.get(freshId).registered,true);assert.equal(estateProfiles.get(freshId).name,'新朋友');assert.equal(h.api.loadProfile(freshId).name,'新朋友');
 await h.command('好感',['找回','主控']);const durable=JSON.parse(fs.readFileSync(path.join(process.env.AFF_ESTATE_DATA_DIR,'estate_rules_world.json'),'utf8')),code=JSON.parse(durable.accountSessions[h.api.recoverySessionKey(freshId)]).code;
 assert.equal(Object.keys(estateEngine.shared().storage).some(key=>key.startsWith('aff.recovery.')),false);
 await h.command('好感',['确认找回',code]);assert.equal(estateProfiles.has(h.p.id),false);assert.equal(h.api.loadProfile(freshId).name,'主控');assert.ok(estateProfiles.get(freshId).coins>=10000);
 assert.equal((await post('/api/estate/plugin-command',{domain:'account',args:['admin','迁移',target.id,'QQ:spoof'],profile:estateProfiles.get(freshId),requestId:'migration-spoof-request'},{})).status,403);
 assert.ok(before.rooms.length>0);
});
