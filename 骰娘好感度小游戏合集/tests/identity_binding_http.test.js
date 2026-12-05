'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'identity-bind-http-'));
const {server,estateProfiles,estateEngine,estateSessions,realtimeEvents}=require('../renderer/server');
const {WebSocket}=require(require.resolve('ws',{paths:[path.join(__dirname,'../renderer')]}));
function socketClient(base,token){
 const ws=new WebSocket(base.replace('http:','ws:')+'/api/realtime'),messages=[],waiters=[],states=new Map();
 const wait=predicate=>new Promise((resolve,reject)=>{const found=messages.find(predicate);if(found)return resolve(found);const waiter={predicate,resolve},timer=setTimeout(()=>{waiters.splice(waiters.indexOf(waiter),1);reject(Error('group binding WS timed out'));},5000);waiter.resolve=packet=>{clearTimeout(timer);resolve(packet);};waiters.push(waiter);});
 ws.on('open',()=>ws.send(JSON.stringify({type:'auth',token})));ws.on('error',()=>{});
 ws.on('message',raw=>{const packet=JSON.parse(raw);if(['snapshot','event'].includes(packet.type)){
  let value=packet.data;if(packet.delta){value=structuredClone(states.get(packet.topic));for(const path of packet.data.remove){let node=value;for(const key of path.slice(0,-1))node=node[key];delete node[path.at(-1)];}for(const edit of packet.data.set){if(!edit.path.length){value=edit.value;continue;}let node=value;for(const key of edit.path.slice(0,-1))node=node[key]||={};node[edit.path.at(-1)]=edit.value;}}
  states.set(packet.topic,value);packet.decoded=value;
 }messages.push(packet);for(const waiter of [...waiters])if(waiter.predicate(packet)){waiters.splice(waiters.indexOf(waiter),1);waiter.resolve(packet);}});
 return {ws,messages,states,wait,subscribe:()=>ws.send(JSON.stringify({type:'subscribe',topic:'estate'}))};
}
const native=fs.readFileSync(path.join(__dirname,'../骰娘好感度小游戏合集2.js'),'utf8').replace(/\}\)\(\);\s*$/,'globalThis.bindingApi={ensureBoundIdentity,uid,groupId,loadProfile,saveProfile,profileKey,jsonSet,jsonGet,roomKey,privateActiveRoomKey,handleEstateWebLogin,migrateUserIdentity,migrateBoundGroupIdentity,resolvedGroupIdentity};})();');
const logai=fs.readFileSync(path.join(__dirname,'../../人工智障Log分析器2_7.js'),'utf8');
let fixtureSerial=0;
function fixture(base){
 const stores=new Map(),configs=new Map(),extensions=new Map(),requests=[],replies=[];let context,bound=false,groupBound=null,groupTarget=null,lose=false,loseCommand=false,before=false;
 const sequence=++fixtureSerial,source='OpenQQ:4010359044-bind-user-'+sequence,target='QQ:'+(998811+sequence),sourceGroup='OpenQQ-Group:4010359044-bind-group-'+sequence,targetGroup='QQ-Group:'+(889900+sequence);
 const store=name=>{if(!stores.has(name))stores.set(name,new Map());return stores.get(name);};
 const ext={find:name=>extensions.get(name),new:name=>({name,cmdMap:{},storageGet:key=>store(name).get(key)||'',storageSet:(key,value)=>store(name).set(key,String(value))}),register:e=>extensions.set(e.name,e),newCmdItemInfo:()=>({}),newCmdExecuteResult:()=>({solved:true}),registerTask(){}};
 for(const kind of ['Int','String','Bool','Option','Template','Float']){ext['register'+kind+'Config']=(e,key,value)=>{if(!configs.has(e.name+':'+key))configs.set(e.name+':'+key,value);};ext['get'+kind+'Config']=(e,key)=>configs.get(e.name+':'+key);}
 const ctx={isPrivate:false,player:{userId:source,name:'旧用户'},group:{groupId:sourceGroup}},msg={sender:{userId:source,nickname:'旧用户'},groupId:sourceGroup};
 const reload=()=>{
  context=vm.createContext({seal:{ext,format:(c,text)=>text,replyToSender:(c,m,text)=>replies.push(String(text)),replyPerson(){}},console,setTimeout,clearTimeout,SealOfficialQQIdentityBridge:{resolveUserId:id=>bound&&id===source?target:id,resolveGroupId:id=>(groupBound??bound)&&id===sourceGroup?(groupTarget||targetGroup):id,getAllBindings:()=>bound?[{officialId:source,legacyId:target}]:[]},fetch:async(url,options)=>{
   requests.push({url,body:options?.body&&JSON.parse(options.body)});
   if(url.includes('/get_stranger_info'))return {ok:true,status:200,json:async()=>({status:'ok',data:{nickname:'测试'}}),text:async()=>JSON.stringify({status:'ok',data:{nickname:'测试'}})};
   if(before&&url.endsWith('/plugin-binding'))throw Error('binding not delivered');const response=await fetch(url,options);
   if(lose&&url.endsWith('/plugin-binding')){lose=false;await response.arrayBuffer();throw Error('binding response lost');}
   if(loseCommand&&url.endsWith('/plugin-command')){loseCommand=false;await response.arrayBuffer();throw Error('exit response lost');}return response;
  }});
  new vm.Script(native).runInContext(context);new vm.Script(logai).runInContext(context);
 };
 reload();configs.set('骰娘好感度（小游戏合集）:图片服务地址',base);configs.set('骰娘好感度（小游戏合集）:启用图片输出',false);
 const api=()=>context.bindingApi,p=api().loadProfile(source),q=api().loadProfile(target);Object.assign(p,{registered:true,name:'旧用户',coins:8000,syncVersion:1,logaiPromptQuota:3,logaiModelQuotas:{deepseek:4}});Object.assign(q,{registered:true,name:'新用户',coins:2000,syncVersion:1});p.estate.farm.plots[0].cropId='wheat';q.estate.ranch.pens[0].animalId='chicken';api().saveProfile(p);api().saveProfile(q);
 const command=async(args,c={isPrivate:true,player:{userId:target,name:'新用户'}})=>extensions.get('log-analyzer').cmdMap.logai.solve(c,{sender:{userId:c.player.userId,nickname:c.player.name}},{args,rawArgs:args.join(' '),getArgN:i=>args[i-1]||''});
 const gameCommand=async(section,args,c=ctx)=>extensions.get('骰娘好感度（小游戏合集）').cmdMap[section].solve(c,{...msg,groupId:c.group?.groupId??msg.groupId,sender:{userId:c.player.userId,nickname:c.player.name}},{command:section,args,getArgN:i=>args[i-1]||'',getKwarg:()=>null});
 return {source,target,sourceGroup,targetGroup,ctx,msg,configs,requests,replies,store,reload,command,gameCommand,binding:value=>bound=value,groupBinding:(value,next)=>{groupBound=value;groupTarget=next||null;},lose:()=>lose=true,loseCommand:()=>loseCommand=true,before:value=>before=value,get api(){return api();},get globals(){return context;},get bridge(){return context.SealAffectionBridge;},async connect(){await api().handleEstateWebLogin(ctx,msg,['网页','654321'],p);assert.ok(estateProfiles.has(source));assert.ok(estateProfiles.has(target));}};
}
test('可信自动绑定：原JS/HTTP资产与群房间迁移、回复丢失重载、每日次数与配置归属',async t=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(async()=>{realtimeEvents.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});const base='http://127.0.0.1:'+server.address().port,h=fixture(base);await h.connect();
 const used=await h.bridge.consumeModelQuotaAsync(h.ctx,h.msg,'deepseek','bound-inflight-model',{recoverByCaller:true});assert.equal(used.ok,true);assert.equal(estateProfiles.get(h.source).logaiModelQuotas.deepseek,3);
 await t.test('跨官方Bot群：恢复既有请求、LogAI前置同步、回复丢失重放与循环/冲突保护',async()=>{
  const g=fixture(base);g.store('骰娘好感度（小游戏合集）').set('aff.estate.webSecret.v1',h.store('骰娘好感度（小游戏合集）').get('aff.estate.webSecret.v1'));await g.connect();g.ctx.player.userId=g.target;g.msg.sender.userId=g.target;
  const destination='OpenQQ-Group:4018454469-cross-bot-'+fixtureSerial,next='OpenQQ-Group:4018454469-next-bot-'+fixtureSerial;
  await estateEngine.run(g.target,'poker',['开房'],{requestId:'cross-bot-room-'+g.target.slice(3),trustedPlugin:true,qqContext:{isPrivate:false,groupId:g.sourceGroup}});
  const sourceKey=g.api.roomKey('poker',g.sourceGroup),destinationKey=g.api.roomKey('poker',destination),nextKey=g.api.roomKey('poker',next);
  const money=estateProfiles.get(g.target).coins,quota=estateProfiles.get(g.target).logaiPromptQuota,sourceMoney=estateProfiles.get(g.source).coins,epoch=estateEngine.sessionEpoch(g.target);
  g.groupBinding(true,destination);g.before(true);await assert.rejects(g.api.ensureBoundIdentity(g.ctx,g.msg),/not delivered/);
  const pendingKey='aff.identity.group.intent.v1:'+encodeURIComponent(g.sourceGroup),entry=JSON.parse(g.store('骰娘好感度（小游戏合集）').get(pendingKey)),requestId=entry.requestId;
  assert.equal(entry.binding.targetGroupId,destination);
  g.before(false);await g.api.ensureBoundIdentity(g.ctx,g.msg);
  assert.equal(g.api.resolvedGroupIdentity(g.sourceGroup),destination);assert.equal(estateEngine.shared().storage[sourceKey],'');assert.ok(estateEngine.shared().storage[destinationKey]);
  assert.ok(g.requests.filter(r=>r.body?.binding?.mode==='group').every(r=>r.body.requestId===requestId));
  assert.equal(g.store('骰娘好感度（小游戏合集）').get(pendingKey),'');
  const beforeReply=g.replies.length;await g.command(['模型','列表'],g.ctx);assert.ok(g.replies.length>beforeReply);assert.doesNotMatch(g.replies.slice(beforeReply).join('\n'),/❌/);
  assert.equal(estateProfiles.get(g.target).coins,money);assert.equal(estateProfiles.get(g.source).coins,sourceMoney);assert.equal(estateProfiles.get(g.target).logaiPromptQuota,quota);assert.equal(estateEngine.sessionEpoch(g.target),epoch);
  g.groupBinding(true,next);g.lose();await assert.rejects(g.api.ensureBoundIdentity(g.ctx,g.msg),/response lost/);
  const second=JSON.parse(g.store('骰娘好感度（小游戏合集）').get(pendingKey)).requestId;
  assert.ok(estateEngine.shared().storage[nextKey]);g.reload();await g.api.ensureBoundIdentity(g.ctx,g.msg);
  assert.equal(g.api.resolvedGroupIdentity(g.sourceGroup),next);assert.equal(estateEngine.shared().storage[destinationKey],'');
  assert.ok(g.requests.filter(r=>r.body?.binding?.targetGroupId===next).every(r=>r.body.requestId===second));
  assert.equal(estateProfiles.get(g.target).coins,money);assert.equal(estateProfiles.get(g.source).coins,sourceMoney);
  const secret=g.store('骰娘好感度（小游戏合集）').get('aff.estate.webSecret.v1');
  const post=async(source,target,actor=g.target)=>{
   const response=await fetch(base+'/api/estate/plugin-binding',{method:'POST',headers:{'Content-Type':'application/json','x-estate-plugin-key':secret},body:JSON.stringify({requestId:'cross-bot-proof-'+Math.random().toString(36).slice(2),profile:estateProfiles.get(g.target),binding:{mode:'group',sourceId:source,targetId:actor,sourceGroupId:source,targetGroupId:target}})});
   return {status:response.status,body:await response.json()};
  };
  const roomBefore=estateEngine.shared().storage[nextKey];
  const cycle=await post(next,g.sourceGroup);assert.equal(cycle.status,400);assert.match(cycle.body.error,/目标群已迁移/);assert.equal(estateEngine.shared().storage[nextKey],roomBefore);
  for(const target of ['private:QQ:123','QQ:123','OpenQQ-Group:','OpenQQ-Group:app-']){const rejected=await post(next,target);assert.equal(rejected.status,400);assert.match(rejected.body.error,/无效的群绑定/);}
  const actor=await post(next,destination,g.source);assert.equal(actor.status,400);assert.match(actor.body.error,/无效的群绑定/);
  const browser=await fetch(base+'/api/estate/command',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({domain:'account',args:['group-bind',next,destination]})});assert.equal(browser.status,401);
  const other=fixture(base);other.store('骰娘好感度（小游戏合集）').set('aff.estate.webSecret.v1',secret);await other.connect();const conflict='OpenQQ-Group:4018454469-conflict-bot-'+fixtureSerial;
  await estateEngine.run(other.target,'poker',['开房'],{requestId:'cross-bot-conflict-'+other.target.slice(3),trustedPlugin:true,qqContext:{isPrivate:false,groupId:conflict}});
  const conflictKey=g.api.roomKey('poker',conflict),protectedRoom=estateEngine.shared().storage[conflictKey];
  const rejected=await post(next,conflict);assert.equal(rejected.status,400);assert.equal(rejected.body.bindingConflict,true);assert.equal(estateEngine.shared().storage[nextKey],roomBefore);assert.equal(estateEngine.shared().storage[conflictKey],protectedRoom);
  assert.equal(estateProfiles.get(g.target).coins,money);assert.equal(estateProfiles.get(g.target).logaiPromptQuota,quota);assert.equal(estateProfiles.get(g.source).coins,sourceMoney);
 });
 const roomKey=h.api.roomKey('demon',h.sourceGroup),room={ownerId:h.source,players:[{id:h.source,name:'旧用户',hand:[7,8]}],status:'playing'};h.api.jsonSet(roomKey,room);
 // Before commit, the source and target wallets remain separate locally and
 // in the backend; even a synchronous read cannot merge a remote wallet.
 h.binding(true);h.before(true);await assert.rejects(h.api.ensureBoundIdentity(h.ctx,h.msg),/not delivered/);assert.throws(()=>h.api.uid(h.ctx,h.msg),/统一迁移/);assert.equal(h.api.jsonGet(h.api.profileKey(h.source),null).coins,8000);assert.equal(estateProfiles.get(h.source).coins,8000);
 h.before(false);h.lose();await assert.rejects(h.api.ensureBoundIdentity(h.ctx,h.msg),/response lost/);assert.equal(estateProfiles.has(h.source),false);assert.equal(estateProfiles.get(h.target).coins,9500);assert.ok(h.api.jsonGet(h.api.profileKey(h.source),null));
 const operation=h.requests.filter(r=>r.url.endsWith('/plugin-binding'))[0].body.requestId;h.reload();await h.api.ensureBoundIdentity(h.ctx,h.msg);assert.equal(h.api.jsonGet(h.api.profileKey(h.source),null),null);assert.equal(h.api.loadProfile(h.target).coins,9500);assert.equal(h.api.uid(h.ctx,h.msg),h.target);assert.ok(h.requests.filter(r=>r.url.endsWith('/plugin-binding')).every(r=>r.body.requestId===operation));
 const moved=JSON.parse(estateEngine.shared().storage[h.api.roomKey('demon',h.targetGroup)]);assert.equal(moved.players[0].id,h.target);assert.deepEqual(moved.players[0].hand,[7,8]);assert.equal(estateEngine.shared().storage[roomKey],'');assert.equal(h.api.loadProfile(h.target).estateHoldings.length,1);
 const aliases=h.bridge.getAccountIdentity(h.target).aliases;assert.ok(aliases.includes(h.source));assert.ok(aliases.includes(h.target));assert.equal(estateEngine.sessionEpoch(h.source),1);assert.equal(estateEngine.sessionEpoch(h.target),1);
 const [recoveryCtx,recoveryMsg]=h.globals.logaiIntentContext({identity:h.source,userName:'旧用户'});const replay=await h.bridge.consumeModelQuotaAsync(recoveryCtx,recoveryMsg,'deepseek','bound-inflight-model',{recoverByCaller:true});assert.equal(replay.receipt,used.receipt);assert.equal(estateProfiles.get(h.target).logaiModelQuotas.deepseek,3);
 assert.equal(await h.bridge.refundModelQuotaAsync(recoveryCtx,recoveryMsg,used.receipt,'bound-inflight-model-refund'),true);assert.equal(estateProfiles.get(h.target).logaiModelQuotas.deepseek,4);assert.equal((await h.bridge.getQuotaReceiptAsync(recoveryCtx,recoveryMsg,used.receipt)).refunded,true);h.bridge.acknowledgeGenerationQuota(recoveryCtx,recoveryMsg,'bound-inflight-model');assert.equal(estateProfiles.has(h.source),false);
 const day=new Date(Date.now()+8*3600000),date=day.getUTCFullYear()+'-'+(day.getUTCMonth()+1)+'-'+day.getUTCDate(),oldDaily='logai_config_create_'+date+'_'+h.source,newDaily='logai_config_create_'+date+'_'+h.target;
 h.store('log-analyzer').set(oldDaily,'1');h.store('log-analyzer').set('logai_custom_prompts',JSON.stringify({旧配置:{owner:h.source,creatorName:'旧用户',content:'原文'}}));
 await h.command(['配置','添加','新配置','新的文本']);assert.equal(estateProfiles.get(h.target).logaiPromptQuota,2);assert.equal(h.store('log-analyzer').get(newDaily),'1');assert.equal(h.globals.logaiPromptCreateUsage(newDaily),2);
 await h.command(['配置','添加','旧配置','修改后的原文']);assert.equal(JSON.parse(h.store('log-analyzer').get('logai_custom_prompts')).旧配置.content,'修改后的原文');assert.equal(estateProfiles.get(h.target).logaiPromptQuota,2);
 await h.command(['配置','删除','旧配置'],{isPrivate:true,player:{userId:'QQ:outsider',name:'旁人'}});assert.ok(JSON.parse(h.store('log-analyzer').get('logai_custom_prompts')).旧配置);await h.command(['配置','删除','旧配置']);assert.equal(JSON.parse(h.store('log-analyzer').get('logai_custom_prompts')).旧配置,undefined);
 const oldPro='logai_pro_usage_'+date+'_'+h.source,newPro='logai_pro_usage_'+date+'_'+h.target,globalPro='logai_pro_usage_'+date+'_global';h.store('log-analyzer').set(oldPro,'1');h.store('log-analyzer').set(globalPro,'1');
 const pro={globalKey:globalPro,userKey:newPro,globalLimit:10,userLimit:2,admin:false};assert.equal(h.globals.reserveLogaiPro({operationId:'new-pro-after-bind',pro}),true);assert.equal(h.globals.logaiProUsage(newPro),2);assert.equal(h.globals.reserveLogaiPro({operationId:'over-pro-after-bind',pro}),false);
 h.globals.refundLogaiPro({operationId:'new-pro-after-bind',pro});assert.equal(h.globals.logaiProUsage(newPro),1);h.globals.refundLogaiPro({operationId:'new-pro-after-bind',pro});assert.equal(h.globals.logaiProUsage(newPro),1);
 const res=await fetch(base+'/api/estate/plugin-binding',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({})});assert.equal(res.status,403);
 estateSessions.set('binding-web-token',{playerId:h.target,playerName:'新用户',expiresAt:Date.now()+60000,identityEpoch:estateEngine.sessionEpoch(h.target)});
 const denied=await fetch(base+'/api/estate/command',{method:'POST',headers:{'Content-Type':'application/json','x-session-token':'binding-web-token'},body:JSON.stringify({domain:'account',args:['bind','QQ:888'],requestId:'web-binding-spoof'})});assert.equal(denied.status,400);
 await t.test('单独改群绑定：真实牌局/HTTP/WS、回复丢失恢复、二次改群与旧快照隔离',async()=>{
  const g=fixture(base);g.store('骰娘好感度（小游戏合集）').set('aff.estate.webSecret.v1',h.store('骰娘好感度（小游戏合集）').get('aff.estate.webSecret.v1'));await g.connect();g.binding(true);g.groupBinding(false);await g.api.ensureBoundIdentity(g.ctx,g.msg);
  await estateEngine.run(g.target,'poker',['开房','50'],{requestId:'group-only-create-'+g.target.slice(3),trustedPlugin:true,qqContext:{isPrivate:false,groupId:g.sourceGroup}});
  await estateEngine.run(g.target,'poker',['状态'],{requestId:'group-only-status-'+g.target.slice(3),trustedPlugin:true,qqContext:{isPrivate:false,groupId:g.sourceGroup}});
  const sourceKey=g.api.roomKey('poker',g.sourceGroup),targetKey=g.api.roomKey('poker',g.targetGroup),original=estateEngine.shared().storage[sourceKey],beforeCoins=estateProfiles.get(g.target).coins,beforeQuota=estateProfiles.get(g.target).logaiPromptQuota,beforeEpoch=estateEngine.sessionEpoch(g.target);
  const token='group-only-token-'+g.target,otherToken='group-only-other-'+g.target;estateSessions.set(token,{playerId:g.target,expiresAt:Date.now()+60000,identityEpoch:beforeEpoch});estateSessions.set(otherToken,{playerId:h.target,expiresAt:Date.now()+60000,identityEpoch:estateEngine.sessionEpoch(h.target)});
  const client=socketClient(base,token),other=socketClient(base,otherToken);
  try{
   for(const c of [client,other]){await c.wait(p=>p.type==='ready');c.subscribe();await c.wait(p=>p.type==='snapshot');}
   g.groupBinding(true);g.before(true);await assert.rejects(g.api.ensureBoundIdentity(g.ctx,g.msg),/not delivered/);assert.throws(()=>g.api.groupId(g.ctx,g.msg),/群绑定尚未完成/);assert.equal(estateEngine.shared().storage[sourceKey],original);
   g.before(false);g.lose();await assert.rejects(g.api.ensureBoundIdentity(g.ctx,g.msg),/response lost/);
   const operation=g.requests.find(r=>r.body?.binding?.mode==='group').body.requestId;
   await client.wait(p=>p.type==='event'&&p.decoded.state.leisure.activeRooms.poker===g.targetGroup);
   assert.equal(client.states.get('estate').profile.coins,beforeCoins);assert.equal(estateSessions.has(token),true);assert.equal(estateEngine.sessionEpoch(g.target),beforeEpoch);
   g.reload();await g.api.ensureBoundIdentity(g.ctx,g.msg);assert.equal(g.api.groupId(g.ctx,g.msg),g.targetGroup);assert.equal(g.api.resolvedGroupIdentity(g.sourceGroup),g.targetGroup);
   assert.ok(g.requests.filter(r=>r.body?.binding?.mode==='group').every(r=>r.body.requestId===operation));assert.equal(estateEngine.shared().storage[sourceKey],'');assert.equal(JSON.parse(estateEngine.shared().storage[targetKey]).players[0].id,g.target);assert.equal(estateProfiles.get(g.target).coins,beforeCoins);assert.equal(estateProfiles.get(g.target).logaiPromptQuota,beforeQuota);
   assert.equal(JSON.parse(estateEngine.shared().storage[g.api.privateActiveRoomKey('poker',g.target)]).gid,g.targetGroup);
   const nextGroup='QQ-Group:'+(990000+fixtureSerial);g.groupBinding(true,nextGroup);await g.api.ensureBoundIdentity(g.ctx,g.msg);await client.wait(p=>p.type==='event'&&p.decoded.state.leisure.activeRooms.poker===nextGroup);
   assert.equal(g.api.resolvedGroupIdentity(g.sourceGroup),nextGroup);assert.equal(estateEngine.shared().storage[targetKey],'');assert.equal(estateProfiles.get(g.target).coins,beforeCoins);assert.equal(estateEngine.sessionEpoch(g.target),beforeEpoch);
   const deadRoom=g.api.roomKey('demon',g.sourceGroup);estateEngine.adopt({storage:{[sourceKey]:original,[deadRoom]:JSON.stringify({players:[{id:g.target}],status:'waiting'})},profiles:[]});assert.equal(estateEngine.shared().storage[sourceKey],'');assert.equal(estateEngine.shared().storage[deadRoom],undefined);
   assert.ok(other.messages.filter(p=>p.type==='event').every(p=>p.decoded.event.requestId!==operation&&!p.decoded.event.actorId));
   const spoof=await fetch(base+'/api/estate/command',{method:'POST',headers:{'Content-Type':'application/json','x-session-token':token},body:JSON.stringify({domain:'account',args:['group-bind',g.sourceGroup,g.targetGroup],requestId:'browser-group-spoof'})});assert.equal(spoof.status,400);
   const conflictGroup='QQ-Group:'+(991000+fixtureSerial),sourceNow=g.api.roomKey('poker',nextGroup);
   await estateEngine.run(h.target,'poker',['开房'],{requestId:'group-conflict-create-'+g.target.slice(3),trustedPlugin:true,qqContext:{isPrivate:false,groupId:conflictGroup}});
   const conflictKey=g.api.roomKey('poker',conflictGroup),protectedRoom=estateEngine.shared().storage[conflictKey],refundableRoom=JSON.parse(estateEngine.shared().storage[sourceNow]),refund=refundableRoom.players[0].paidEntry??refundableRoom.entry;
   g.groupBinding(true,conflictGroup);await assert.rejects(g.api.ensureBoundIdentity(g.ctx,g.msg),error=>error.bindingConflict===true);
   g.before(true);await g.gameCommand('德州',['退出']);assert.equal(estateProfiles.get(g.target).coins,beforeCoins);assert.equal(estateEngine.shared().storage[conflictKey],protectedRoom);
   g.before(false);g.loseCommand();await g.gameCommand('德州',['退出']);assert.equal(estateProfiles.get(g.target).coins,beforeCoins+refund);assert.equal(estateEngine.shared().storage[sourceNow],'');assert.equal(estateEngine.shared().storage[conflictKey],protectedRoom);
   const exitRequests=g.requests.filter(r=>r.body?.context?.bindingExit),exitOperation=exitRequests[0].body.requestId;assert.ok(g.store('骰娘好感度（小游戏合集）').get('aff.identity.exit.intent.v1:'+encodeURIComponent(g.target)).includes(exitOperation));
   g.reload();await g.api.ensureBoundIdentity(g.ctx,g.msg);assert.equal(estateProfiles.get(g.target).coins,beforeCoins+refund);assert.equal(g.api.groupId(g.ctx,g.msg),conflictGroup);assert.equal(estateEngine.shared().storage[conflictKey],protectedRoom);assert.ok(g.requests.filter(r=>r.body?.context?.bindingExit).every(r=>r.body.requestId===exitOperation));assert.equal(g.store('骰娘好感度（小游戏合集）').get('aff.identity.exit.intent.v1:'+encodeURIComponent(g.target)),'{}');
   await g.gameCommand('德州',['退出']);assert.equal(estateProfiles.get(g.target).coins,beforeCoins+refund);assert.equal(estateEngine.shared().storage[conflictKey],protectedRoom);
   const restarted=require('../renderer/estate_source_engine').createEstateEngine({profiles:new Map(structuredClone([...estateProfiles])),save(){},dataDir:process.env.AFF_ESTATE_DATA_DIR});assert.deepEqual(restarted.shared().groupIdentities,estateEngine.shared().groupIdentities);assert.equal(restarted.shared().storage[sourceKey],'');assert.equal(restarted.shared().storage[conflictKey],protectedRoom);
  }finally{client.ws.terminate();other.ws.terminate();}
 });
 await t.test('只绑定群、不绑定用户：官方身份钱包不合并，群指向可独立迁移',async()=>{
  const g=fixture(base);g.store('骰娘好感度（小游戏合集）').set('aff.estate.webSecret.v1',h.store('骰娘好感度（小游戏合集）').get('aff.estate.webSecret.v1'));await g.connect();g.groupBinding(true);await g.api.ensureBoundIdentity(g.ctx,g.msg);assert.equal(g.api.uid(g.ctx,g.msg),g.source);assert.equal(g.api.groupId(g.ctx,g.msg),g.targetGroup);assert.equal(estateProfiles.get(g.source).coins,8000);assert.equal(estateProfiles.get(g.target).coins,2000);assert.equal(estateEngine.sessionEpoch(g.source),0);assert.equal(estateEngine.identityStatus(g.source),null);
 });
 await t.test('用户绑定冲突：原身份退出先确认，再合并钱包，目标群牌局完整保留',async()=>{
  const g=fixture(base);g.store('骰娘好感度（小游戏合集）').set('aff.estate.webSecret.v1',h.store('骰娘好感度（小游戏合集）').get('aff.estate.webSecret.v1'));await g.connect();
  for(const [id,gid] of [[g.source,g.sourceGroup],[g.target,g.targetGroup]]){await estateEngine.run(id,'poker',['开房'],{requestId:'user-conflict-'+fixtureSerial+'-'+(id===g.source?'source':'target'),trustedPlugin:true,qqContext:{isPrivate:false,groupId:gid}});await estateEngine.run(id,'poker',['状态'],{requestId:'user-conflict-status-'+fixtureSerial+'-'+(id===g.source?'source':'target'),trustedPlugin:true,qqContext:{isPrivate:false,groupId:gid}});}
  const privateContext={...g.ctx,isPrivate:true,group:{groupId:''}},privateMessage={...g.msg,groupId:''};
  // Refresh the original private-room pointer before the external bridge binds.
  await g.bridge.prepareIdentityAsync(g.ctx,g.msg);
  const sourceKey=g.api.roomKey('poker',g.sourceGroup),targetKey=g.api.roomKey('poker',g.targetGroup),targetRoom=estateEngine.shared().storage[targetKey],sourceRoom=JSON.parse(estateEngine.shared().storage[sourceKey]),refund=sourceRoom.players[0].paidEntry??sourceRoom.entry,sourceCoins=estateProfiles.get(g.source).coins,targetCoins=estateProfiles.get(g.target).coins;
  g.binding(true);await assert.rejects(g.api.ensureBoundIdentity(privateContext,privateMessage),error=>error.bindingConflict===true&&error.bindingExit.owner===g.source&&error.bindingExit.rooms.poker===g.sourceGroup);
  const rejectedBody=g.requests.filter(r=>r.body?.binding).at(-1).body,conflictResponse=await fetch(base+'/api/estate/plugin-binding',{method:'POST',headers:{'Content-Type':'application/json','x-estate-plugin-key':g.store('骰娘好感度（小游戏合集）').get('aff.estate.webSecret.v1')},body:JSON.stringify(rejectedBody)}),minimal=await conflictResponse.json();assert.equal(conflictResponse.status,400);assert.deepEqual(Object.keys(minimal).sort(),['bindingConflict','bindingExit','error','ok']);assert.deepEqual(minimal.bindingExit,{owner:g.source,rooms:{poker:g.sourceGroup}});
  g.loseCommand();await g.gameCommand('德州',['退出'],privateContext);assert.equal(estateProfiles.get(g.source).coins,sourceCoins+refund);assert.equal(estateProfiles.get(g.target).coins,targetCoins);assert.equal(estateEngine.shared().storage[targetKey],targetRoom);
  const exits=g.requests.filter(r=>r.body?.context?.bindingExit),originalId=exits[0].body.requestId;assert.equal(exits[0].body.profile.id,g.source);
  g.reload();await g.api.ensureBoundIdentity(g.ctx,g.msg);assert.equal(estateProfiles.has(g.source),false);assert.equal(estateProfiles.get(g.target).coins,sourceCoins+refund+targetCoins-500);assert.equal(estateEngine.shared().storage[targetKey],targetRoom);assert.equal(estateEngine.shared().storage[sourceKey],'');assert.ok(g.requests.filter(r=>r.body?.context?.bindingExit).every(r=>r.body.requestId===originalId));assert.equal(estateEngine.sessionEpoch(g.source),1);assert.equal(estateEngine.sessionEpoch(g.target),1);
 });
});
test('纯QQ自动绑定群房间与资产在同一日志中恢复；共同席位与群房间冲突先拦截',async()=>{
 const h=fixture('http://127.0.0.1:1');h.binding(true);const store=h.store('骰娘好感度（小游戏合集）'),sourceRoom=h.api.roomKey('demon',h.sourceGroup),targetRoom=h.api.roomKey('demon',h.targetGroup);
 h.api.jsonSet(sourceRoom,{players:[{id:h.source,hand:[1,2]}],status:'playing'});h.api.jsonSet(targetRoom,{players:[{id:h.target,hand:[3,4]}],status:'playing'});const before=JSON.stringify([...store]);
 assert.throws(()=>h.api.uid(h.ctx,h.msg),/群内都有同类牌局/);assert.equal(JSON.stringify([...store]),before);
 store.delete(targetRoom);h.api.jsonSet(sourceRoom,{players:[{id:h.source},{id:h.target}],status:'playing'});const same=JSON.stringify([...store]);assert.throws(()=>h.api.uid(h.ctx,h.msg),/同时参与同一牌局/);assert.equal(JSON.stringify([...store]),same);
 h.api.jsonSet(sourceRoom,{ownerId:h.source,players:[{id:h.source,hand:[1,2]}],status:'playing'});const set=store.set;let interrupted=false;
 store.set=function(key,value){if(!interrupted&&this.get('aff.identity.pending.v1')&&key===targetRoom){interrupted=true;set.call(this,key,value);throw Error('bound room final write interrupted');}return set.call(this,key,value);};
 assert.throws(()=>h.api.uid(h.ctx,h.msg),/interrupted/);assert.equal(interrupted,true);store.set=set;h.reload();const profile=h.api.loadProfile(h.target);assert.equal(profile.coins,9500);assert.equal(h.api.jsonGet(h.api.profileKey(h.source),null),null);assert.equal(store.get(sourceRoom),'');assert.equal(h.api.jsonGet(targetRoom,null).players[0].id,h.target);assert.deepEqual(JSON.parse(JSON.stringify(h.api.jsonGet(targetRoom,null).players[0].hand)),[1,2]);assert.equal(store.get('aff.identity.pending.v1'),'');
});
test('LogAI在途Pro退款保留原计数键，合并后总量仅减一次；无好感档案的真实绑定也继承次数',()=>{
 const h=fixture('http://127.0.0.1:1'),day='2026-10-11',oldKey='logai_pro_usage_'+day+'_'+h.source,newKey='logai_pro_usage_'+day+'_'+h.target,globalKey='logai_pro_usage_'+day+'_global';h.binding(true);h.api.uid(h.ctx,h.msg);
 h.store('log-analyzer').set('logai_pro_ledger_v1',JSON.stringify({counts:{[oldKey]:1,[newKey]:1,[globalKey]:2},operations:{original:{globalKey,userKey:oldKey,refunded:false}}}));assert.equal(h.globals.logaiProUsage(newKey),2);
 h.globals.refundLogaiPro({operationId:'original',pro:{globalKey,userKey:oldKey}});assert.equal(h.globals.logaiProUsage(newKey),1);h.globals.refundLogaiPro({operationId:'original',pro:{globalKey,userKey:oldKey}});assert.equal(h.globals.logaiProUsage(newKey),1);
 assert.equal(JSON.parse(h.store('log-analyzer').get('logai_pro_ledger_v1')).operations.original.userKey,oldKey);
 const fresh=fixture('http://127.0.0.1:1');fresh.binding(true);const nativeStore=fresh.store('骰娘好感度（小游戏合集）');nativeStore.delete(fresh.api.profileKey(fresh.source));nativeStore.delete(fresh.api.profileKey(fresh.target));const key='logai_config_create_'+day+'_';fresh.store('log-analyzer').set(key+fresh.source,'1');assert.equal(fresh.globals.logaiPromptCreateUsage(key+fresh.target),1);assert.equal(nativeStore.get(fresh.api.profileKey(fresh.target)),undefined);
});

test('纯QQ单独群绑定：冲突零写入、迁移日志重载、所有玩家指向与钱包不变',async()=>{
 const h=fixture('http://127.0.0.1:1');h.binding(true);h.groupBinding(false);h.api.uid(h.ctx,h.msg);
 const extra=h.api.loadProfile('QQ:extra-group-participant');Object.assign(extra,{registered:true,name:'同行玩家',coins:3210,webLeisureRooms:{poker:h.sourceGroup}});h.api.saveProfile(extra);h.api.jsonSet(h.api.privateActiveRoomKey('poker',extra.id),{gid:h.sourceGroup});
 const p=h.api.loadProfile(h.target);p.webLeisureRooms={poker:h.sourceGroup};h.api.saveProfile(p);h.api.jsonSet(h.api.privateActiveRoomKey('love',h.target),{gid:h.sourceGroup,updatedAt:99});
 const sourceKey=h.api.roomKey('poker',h.sourceGroup),targetKey=h.api.roomKey('poker',h.targetGroup);h.api.jsonSet(sourceKey,{ownerId:h.target,players:[{id:h.target,hand:[1,2]}],status:'waiting'});h.api.jsonSet(targetKey,{ownerId:'QQ:another',players:[{id:'QQ:another',hand:[3,4]}],status:'waiting'});
 h.groupBinding(true);const store=h.store('骰娘好感度（小游戏合集）'),before=JSON.stringify([...store]);await assert.rejects(h.api.ensureBoundIdentity(h.ctx,h.msg),/群内都有同类牌局/);assert.equal(JSON.stringify([...store]),before);
 store.delete(targetKey);const coins=h.api.loadProfile(h.target).coins,set=store.set;let interrupted=false;
 store.set=function(key,value){if(!interrupted&&this.get('aff.identity.pending.v1')&&key===targetKey){interrupted=true;set.call(this,key,value);throw Error('group transaction interrupted');}return set.call(this,key,value);};
 await assert.rejects(h.api.ensureBoundIdentity(h.ctx,h.msg),/interrupted/);store.set=set;h.reload();assert.equal(h.api.groupId(h.ctx,h.msg),h.targetGroup);assert.equal(h.api.loadProfile(h.target).coins,coins);assert.equal(h.api.loadProfile(h.target).webLeisureRooms.poker,h.targetGroup);assert.equal(h.api.jsonGet(h.api.privateActiveRoomKey('love',h.target),null).gid,h.targetGroup);assert.equal(store.get(sourceKey),'');assert.equal(store.get('aff.identity.pending.v1'),'');
 const legacy=h.api.loadProfile(extra.id);legacy.webLeisureRooms.poker=h.sourceGroup;h.api.saveProfile(legacy);h.api.jsonSet(h.api.privateActiveRoomKey('poker',extra.id),{gid:h.sourceGroup});
 const next='QQ-Group:712345';h.groupBinding(true,next);await h.api.ensureBoundIdentity(h.ctx,h.msg);assert.equal(h.api.resolvedGroupIdentity(h.sourceGroup),next);assert.equal(h.api.loadProfile(h.target).coins,coins);assert.equal(h.api.jsonGet(h.api.roomKey('poker',next),null).players[0].id,h.target);assert.equal(h.api.loadProfile(extra.id).coins,3210);assert.equal(h.api.loadProfile(extra.id).webLeisureRooms.poker,next);assert.equal(h.api.jsonGet(h.api.privateActiveRoomKey('poker',extra.id),null).gid,next);
});

test('纯QQ原指令解除用户/群绑定冲突：退出退费后保留目标桌，下一次绑定不重复继承',async()=>{
 const h=fixture('http://127.0.0.1:1');await h.gameCommand('德州',['开房']);await h.gameCommand('德州',['开房'],{isPrivate:false,player:{userId:h.target,name:'新用户'},group:{groupId:h.targetGroup}});
 const sourceKey=h.api.roomKey('poker',h.sourceGroup),targetKey=h.api.roomKey('poker',h.targetGroup),targetRoom=JSON.stringify(h.api.jsonGet(targetKey,null)),sourceRoom=h.api.jsonGet(sourceKey,null),refund=sourceRoom.players[0].paidEntry??sourceRoom.entry,sourceCoins=h.api.loadProfile(h.source).coins,targetCoins=h.api.loadProfile(h.target).coins;
 h.binding(true);await h.gameCommand('德州',['退出']);assert.equal(h.api.loadProfile(h.source).coins,sourceCoins+refund);assert.equal(h.api.loadProfile(h.target).coins,targetCoins);assert.equal(JSON.stringify(h.api.jsonGet(targetKey,null)),targetRoom);assert.equal(h.api.jsonGet(sourceKey,null),null);
 await h.api.ensureBoundIdentity(h.ctx,h.msg);assert.equal(h.api.loadProfile(h.target).coins,sourceCoins+refund+targetCoins-500);assert.equal(h.api.jsonGet(h.api.profileKey(h.source),null),null);assert.equal(JSON.stringify(h.api.jsonGet(targetKey,null)),targetRoom);const coins=h.api.loadProfile(h.target).coins;await h.api.ensureBoundIdentity(h.ctx,h.msg);assert.equal(h.api.loadProfile(h.target).coins,coins);
});

test('先独立改群再绑定用户：实际旧群内的重复席位在任何资产写入前拒绝',async()=>{
 const h=fixture('http://127.0.0.1:1'),first='QQ-Group:734001',next='QQ-Group:734002';h.groupBinding(true,first);await h.api.ensureBoundIdentity(h.ctx,h.msg);h.api.jsonSet(h.api.roomKey('demon',first),{players:[{id:h.source},{id:h.target}],status:'waiting'});h.binding(true);h.groupBinding(true,next);const store=h.store('骰娘好感度（小游戏合集）'),before=JSON.stringify([...store]);await assert.rejects(h.api.ensureBoundIdentity(h.ctx,h.msg),/同时参与同一牌局/);assert.equal(JSON.stringify([...store]),before);assert.equal(h.api.jsonGet(h.api.profileKey(h.source),null).coins,8000);assert.equal(h.api.jsonGet(h.api.profileKey(h.target),null).coins,2000);
});
