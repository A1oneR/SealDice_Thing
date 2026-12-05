'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'estate-http-test-'));
const {server,estateProfiles,estateSessions}=require('../renderer/server');
function plugin(fetchImpl=fetch) {
  const storage=new Map(),configs=new Map(),extensions=new Map(),messages=[];
  const ext={find:n=>extensions.get(n),new:name=>({name,cmdMap:{},storageGet:k=>storage.get(k)||'',storageSet:(k,v)=>storage.set(k,String(v))}),register:e=>extensions.set(e.name,e),newCmdItemInfo:()=>({}),newCmdExecuteResult:()=>({}),registerTask(){}};
  for(const kind of ['Int','String','Bool','Option','Template','Float']){ext['register'+kind+'Config']=(e,k,v)=>configs.set(k,v);ext['get'+kind+'Config']=(e,k)=>configs.get(k);}
  const code=fs.readFileSync(path.join(__dirname,'../骰娘好感度小游戏合集2.js'),'utf8').replace(/\}\)\(\);\s*$/,'globalThis.api={loadProfile,saveProfile,handleEstateWebLogin,handleFarm,handleRanch,handleMarket,handleRental,handleIndustry,handleSecurity,handleSteal,handleExchange,handleScratch,handleSlot,handleVideoPoker,handleLottery,handleDeathDice,handleLoan,syncDirtyProfilesBackground,grandJackpot};})();');
  const context=vm.createContext({seal:{ext,replyToSender:(c,m,t)=>messages.push(t),replyPerson(){},format:(c,t)=>t},console,fetch:fetchImpl,setTimeout,clearTimeout});new vm.Script(code).runInContext(context);configs.set('启用图片输出',false);
  return {api:context.api,configs,storage,messages};
}
test('QQ插件→HTTP后端→网页→QQ：同档案经营、版本保护、手续费回执及确认重试',async(t)=>{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});
  const base='http://127.0.0.1:'+server.address().port,h=plugin();h.configs.set('图片服务地址',base);
  const p=h.api.loadProfile('QQ:estate-http','联动玩家');Object.assign(p,{name:'联动玩家',registered:true,coins:100000,affection:100,syncVersion:1});h.api.saveProfile(p);
  const ctx={isPrivate:true,player:{userId:p.id,name:p.name}},msg={sender:{userId:p.id,nickname:p.name}};
  await h.api.handleEstateWebLogin(ctx,msg,['网页','123456'],p);assert.match(h.messages.at(-1),/准入凭证/);
  const login=await(await fetch(base+'/api/estate/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:p.name,code:'123456'})})).json();assert.ok(login.ok,login.error);
  const headers={'Content-Type':'application/json','x-session-token':login.token},key=h.storage.get('aff.estate.webSecret.v1');assert.ok(key);
  assert.equal((await fetch(base+'/api/estate/domain')).status,401);assert.equal((await fetch(base+'/api/estate/world')).status,403);
  const post=(route,body,extra=headers)=>fetch(base+route,{method:'POST',headers:extra,body:JSON.stringify(body)});
  await h.api.handleFarm(ctx,msg,['播种','1','wheat'],p);assert.equal(p.estate.farm.plots[0].cropId,'wheat');assert.equal(estateProfiles.get(p.id).coins,p.coins);
  const source=await(await fetch(base+'/api/estate/domain',{headers})).json();assert.equal(source.state.farm.plots[0].status,'growing');assert.equal(source.profile.coins,p.coins);
  const before=p.coins;const expand=await(await post('/api/estate/command',{domain:'farm',args:['开垦']})).json();assert.equal(expand.profile.coins,before-100);assert.equal(expand.profile.estate.farm.unlockedPlots,4);
  // QQ deliberately still holds the old version. The server uses the new profile.
  await h.api.handleRanch(ctx,msg,['扩建'],p);assert.equal(p.coins,before-250);assert.equal(p.estate.farm.unlockedPlots,4);assert.equal(p.estate.ranch.unlockedPens,4);
  const unsafe=await(await post('/api/estate/command',{domain:'farm',args:['播种','1','__proto__']})).json();assert.ok(unsafe.ok);assert.equal(unsafe.profile.estate.farm.plots[0].cropId,'wheat');
  const market=source.state.market.products.find(d=>d.id==='iron_ore');
  await post('/api/estate/command',{domain:'market',args:['买入',market.name,'10']});await post('/api/estate/command',{domain:'market',args:['出售',market.name,'10']});
  const pool=h.api.grandJackpot();await h.api.syncDirtyProfilesBackground();const fresh=h.api.loadProfile(p.id,p.name);assert.equal(fresh.coins,estateProfiles.get(p.id).coins);
  assert.ok(h.api.grandJackpot()>pool);const settledPool=h.api.grandJackpot();await h.api.syncDirtyProfilesBackground();assert.equal(h.api.grandJackpot(),settledPool);
  const world=await(await fetch(base+'/api/estate/world',{headers:{'x-estate-plugin-key':key}})).json();assert.equal(world.world.fees.length,0);
  const live=estateProfiles.get(p.id);live._dirty=true;live.syncVersion++;
  assert.equal((await fetch(base+'/api/estate/sync/dirty')).status,403);
  assert.equal((await fetch(base+'/api/estate/sync?playerId='+encodeURIComponent(p.id))).status,403);
  assert.equal((await fetch(base+'/api/profile?userId='+encodeURIComponent(p.id))).status,401);
  const internalHeaders={'x-estate-plugin-key':key};
  const first=await(await fetch(base+'/api/estate/sync/dirty',{headers:internalHeaders})).json(),second=await(await fetch(base+'/api/estate/sync/dirty',{headers:internalHeaders})).json();assert.ok(first.profiles.length);assert.ok(second.profiles.length);
  const auth={'Content-Type':'application/json','x-estate-plugin-key':key};await post('/api/estate/sync/ack',{versions:[{id:p.id,version:live.syncVersion-1}]},auth);assert.equal(live._dirty,true);
  await post('/api/estate/sync/ack',{versions:[{id:p.id,version:live.syncVersion}]},auth);assert.equal(live._dirty,false);
  assert.equal((await post('/api/estate/ticket',{playerId:p.id,playerName:p.name,code:'999999',profile:p,config:{estatePluginSecret:'incorrect'}})).status,403);
  assert.doesNotMatch(JSON.stringify(source),/newsKind|oracleDossiers|cropPrecisePrices|estatePluginSecret/);
  const industrialBalance=estateProfiles.get(p.id).coins;
  await h.api.handleIndustry(ctx,msg,['建造','assembler','A1','>','2x2'],p);
  assert.equal(p.coins,industrialBalance-3500);assert.equal(estateProfiles.get(p.id).estate.industry.machines['2,2'].anchor,'1,1');
  const upgrade=await(await post('/api/estate/action',{action:'upgradeMachine',payload:{coord:'2,2'}})).json();
  assert.equal(upgrade.profile.coins,industrialBalance-7000);assert.equal(upgrade.profile.estate.industry.machines['1,1'].level,2);
  await h.api.handleIndustry(ctx,msg,['拆除','B2'],p);assert.equal(p.coins,industrialBalance);assert.equal(p.estate.industry.machines['1,1'],undefined);
  const beforeCreation=p.coins;
  const denied=await(await post('/api/estate/action',{action:'createVein',payload:{coord:'3,3',type:'iron_ore'}})).json();
  assert.equal(denied.profile.coins,beforeCreation);assert.match(denied.message,/里程碑未解锁/);
  const owner=h.api.loadProfile('OpenQQ:unlogged-owner','未登录庄园主');Object.assign(owner,{registered:true,name:'未登录庄园主',coins:100000,syncVersion:1});
  owner.estate.farm.plots[0]=Object.assign(owner.estate.farm.plots[0],{cropId:'wheat',plantTime:Date.now()-3600000,matureTime:Date.now()-1000,yield:20});h.api.saveProfile(owner);
  await h.api.handleSteal(ctx,msg,[owner.id],p,'crop');assert.equal(estateProfiles.get(owner.id).estate.farm.plots[0].stolen,1);assert.equal(p.estate.warehouse['优质小麦'],1);
  await h.api.syncDirtyProfilesBackground();const syncedOwner=h.api.loadProfile(owner.id,owner.name);assert.equal(syncedOwner.estate.farm.plots[0].stolen,1);
  const privateOther=await fetch(base+'/api/profile?userId='+encodeURIComponent(owner.id),{headers});assert.equal(privateOther.status,403);
  assert.equal((await post('/api/estate/sync',{profile:{...p,coins:999999999}})).status,403);
  const beforeSecurity=p.coins;await h.api.handleSecurity(ctx,msg,['雇佣','1'],p);assert.equal(estateProfiles.get(p.id).estate.security.charges,10);assert.ok(p.coins<beforeSecurity);
  await h.api.handleExchange(ctx,msg,['股票','买入','6001','5'],p);assert.equal(p.exchange.stocks['6001'].shares,5);const sold=await(await post('/api/estate/command',{domain:'finance',args:['股票','卖出','6001','2'],requestId:'finance-sale-0001'})).json();assert.equal(sold.profile.exchange.stocks['6001'].shares,3);await h.api.syncDirtyProfilesBackground();assert.equal(h.api.loadProfile(p.id,p.name).exchange.stocks['6001'].shares,3);
  const scratchBefore=estateProfiles.get(p.id).coins;await h.api.handleScratch(ctx,msg,['买','10','倍率寻宝']);assert.equal(estateProfiles.get(p.id).coins,scratchBefore-10);const covered=await(await fetch(base+'/api/estate/domain',{headers})).json();assert.equal(covered.state.scratch.view.scratchTicket.revealed,false);assert.equal(covered.state.scratch.view.scratchTicket.multiplier,0);const reveal=await(await post('/api/estate/command',{domain:'scratch',args:['刮开'],requestId:'scratch-reveal-0001'})).json();assert.equal(reveal.state.scratch.view.scratchTicket.revealed,true);await h.api.syncDirtyProfilesBackground();assert.equal(h.api.loadProfile(p.id,p.name).coins,estateProfiles.get(p.id).coins);assert.equal(h.storage.get('aff.scratch.ticket.v1:'+encodeURIComponent(p.id)),'');await h.api.handleScratch(ctx,msg,['刮开']);assert.equal(estateProfiles.get(p.id).coins,reveal.profile.coins);
  // All scratch aliases now submit native intents to the same ledger.
  await h.api.handleSlot(ctx,msg,['20']);assert.ok(estateProfiles.get(p.id).stats.scratch.slotBet>=20);
  const webPoker=await(await post('/api/estate/command',{domain:'videoPoker',args:['20000','五手扑克'],requestId:'web-poker-large-0001'})).json();assert.equal(webPoker.view.videoPokerScene.phase,'deal');
  await h.api.handleVideoPoker(ctx,msg,['保留','全部']);const afterPoker=await(await fetch(base+'/api/estate/domain',{headers})).json();assert.equal(afterPoker.state.arcade.videoPoker.videoPokerScene.phase,'complete');assert.equal(afterPoker.state.arcade.videoPoker.videoPokerScene.stake,20000);assert.equal(h.storage.get('aff.videoPoker.session.v1:'+encodeURIComponent(p.id)),'');
  await h.api.handleLottery(ctx,msg,['机选','1']);assert.equal(estateProfiles.get(p.id).lottery.tickets.length,1);const webLottery=await(await post('/api/estate/command',{domain:'lottery',args:['机选倍投','100'],requestId:'web-lottery-large-0001'})).json();assert.ok(webLottery.ok,webLottery.error);await h.api.syncDirtyProfilesBackground();assert.equal(h.api.loadProfile(p.id,p.name).lottery.tickets[1].count,100);
  await h.api.handleLoan(ctx,msg,['状态']);assert.equal(h.api.loadProfile(p.id,p.name).coins,estateProfiles.get(p.id).coins);
  // An all-in at zero cannot mutate either account; the QQ command still reaches the server.
  const dead=h.api.loadProfile('QQ:zero-arcade','零余额游艺玩家');Object.assign(dead,{registered:true,name:'零余额游艺玩家',coins:0,syncVersion:1});h.api.saveProfile(dead);const deadCtx={isPrivate:true,player:{userId:dead.id,name:dead.name}},deadMsg={sender:{userId:dead.id,nickname:dead.name}};await h.api.handleDeathDice(deadCtx,deadMsg,['简单']);assert.equal(estateProfiles.get(dead.id).coins,0);
});
test('提交后结果不明不会再执行一遍本地扣费；旧版或不可用后端保留原QQ规则',async()=>{
  let calls=0;const h=plugin(async url=>{calls++;if(url.endsWith('/health'))return {ok:true,json:async()=>({estateRules:'source-v1'})};throw Error('模拟连接在提交后中断');});
  const p=h.api.loadProfile('QQ:uncertain','结果未确认');Object.assign(p,{registered:true,coins:1000});h.api.saveProfile(p);
  await h.api.handleFarm({}, {}, ['开垦'],p);assert.equal(calls,2);assert.equal(p.coins,1000);assert.equal(p.estate.farm.unlockedPlots,3);assert.match(h.messages.at(-1),/结果暂未确认/);
  const old=plugin(async()=>({ok:true,json:async()=>({service:'old-renderer'})})),local=old.api.loadProfile('QQ:offline','离线');Object.assign(local,{registered:true,coins:1000});
  await old.api.handleFarm({}, {}, ['开垦'],local);assert.equal(local.coins,900);assert.equal(local.estate.farm.unlockedPlots,4);
});
