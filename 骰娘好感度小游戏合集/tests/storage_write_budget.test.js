'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'storage-budget-'));
const {server,estateProfiles,estateEngine,realtimeEvents}=require('../renderer/server');
const source=fs.readFileSync(path.join(__dirname,'../骰娘好感度小游戏合集2.js'),'utf8').replace(/\}\)\(\);\s*$/,'globalThis.api={loadProfile,saveProfile,jsonGet,jsonSet,profileKey,handleEstateWebLogin,reconcileExternalEconomy,applyEstateSharedWorld,estateWorldSnapshot,externalEconomySnapshot};})();');
function plugin(saved){
 const storage=saved||new Map(),configs=new Map(),extensions=new Map(),writes=[],requests=[];let lose=0,offline=false,oldBackend=false;
 const changedPaths=(old,next,prefix='')=>JSON.stringify(old)===JSON.stringify(next)?[]:old&&next&&typeof old==='object'&&typeof next==='object'?Array.from(new Set([...Object.keys(old),...Object.keys(next)])).flatMap(k=>changedPaths(old[k],next[k],prefix+'.'+k)).slice(0,16):[prefix];
 const ext={find:n=>extensions.get(n),new:(name,author,version)=>({name,version,cmdMap:{},storageGet:k=>storage.get(k)||'',storageSet:(k,v)=>{writes.push({key:k,bytes:Buffer.byteLength(v),...(k.startsWith('aff.profile.v1:')?{changed:changedPaths(JSON.parse(storage.get(k)||'null'),JSON.parse(v||'null'))}:{})});storage.set(k,v);}}),register:e=>extensions.set(e.name,e),newCmdItemInfo:()=>({}),newCmdExecuteResult:()=>({}),registerTask(){}};
 for(const type of ['Int','String','Bool','Option','Template','Float']){ext['register'+type+'Config']=(e,k,v)=>configs.set(k,v);ext['get'+type+'Config']=(e,k)=>configs.get(k);}
 const context=vm.createContext({seal:{ext,replyToSender(){},replyPerson(){},format:(c,t)=>t},console,setTimeout,clearTimeout,fetch:async(url,opts)=>{
  const body=opts?.body?JSON.parse(opts.body):null;requests.push({url,body});
  if(url.endsWith('/plugin-economy')){
   if(offline)throw Error('backend unavailable');
   if(oldBackend)return {ok:false,status:400,json:async()=>({ok:false,error:'缺少外部结算档案'})};
  }
  const response=await fetch(url,opts);
  if(lose&&url.endsWith('/plugin-economy')){lose--;await response.arrayBuffer();throw Error('response lost after commit');}
  return response;
 }});new vm.Script(source).runInContext(context);configs.set('启用图片输出',false);
 return {storage,configs,writes,requests,api:context.api,bridge:context.SealAffectionBridge,lose:n=>lose=n,offline:v=>offline=v,oldBackend:v=>oldBackend=v};
}
test('unchanged profile/registry saves append no records; a changed value still persists and external edits are rechecked',()=>{
 const h=plugin(),p=h.api.loadProfile('QQ:budget','写入预算');Object.assign(p,{registered:true,name:'写入预算'});h.api.saveProfile(p);h.writes.length=0;
 for(let i=0;i<100;i++)h.api.saveProfile(h.api.loadProfile(p.id,p.name));
 assert.equal(h.writes.length,0);
 p.coins+=7;h.api.saveProfile(p);assert.equal(h.writes.filter(w=>w.key===h.api.profileKey(p.id)).length,1);
 assert.equal(h.api.loadProfile(p.id).coins,p.coins);
 const key='aff.test.no-stale-cache';h.api.jsonSet(key,{value:1});h.storage.set(key,'{"value":2}');h.api.jsonSet(key,{value:1});
 assert.equal(h.api.jsonGet(key,null).value,1);
 p.unrelatedGame={machines:{},lastTick:123};h.api.saveProfile(p);assert.equal(h.api.jsonGet(h.api.profileKey(p.id),null).unrelatedGame.lastTick,123);
});
test('repeated shared-world sync does not append unchanged rooms, markets, authority flags or fee receipts',()=>{
 const h=plugin(),world={revision:5,financeAuthority:'source-v1',storage:{'aff.exchange.global.v1':'{"tick":1}','aff.room.v1:blackjack:private%3Abudget':'{"phase":"ready"}'},identities:{},groupIdentities:{},fees:[]};
 h.api.applyEstateSharedWorld(world);h.writes.length=0;
 for(let i=0;i<100;i++)h.api.applyEstateSharedWorld(world);
 assert.equal(h.writes.length,0);
 world.revision++;world.storage['aff.exchange.global.v1']='{"tick":2}';h.api.applyEstateSharedWorld(world);
 assert.equal(h.writes.filter(w=>w.key==='aff.exchange.global.v1').length,1);
});
test('real HTTP lean quota recovery keeps assets/inventory/catalogue and stays small with a large legacy world',async t=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(async()=>{realtimeEvents.close();server.closeAllConnections();await new Promise(r=>server.close(r));});
 const base='http://127.0.0.1:'+server.address().port,h=plugin();h.configs.set('图片服务地址',base);
 const health=await (await fetch(base+'/health')).json();
 assert.equal(health.estateRulesBuild.packageVersion,'1.48.15');
 assert.equal(health.estateRulesBuild.warehouseBatchPolicy,'industrial-self-zero-at-write-v2');
 assert.equal(health.estateRulesBuild.sourceHash,require('../renderer/source_rules_runtime').sourceHash);
 assert.equal((await(await fetch(base+'/health')).json()).estateEconomyTransactions,'lean-v1');
 const p=h.api.loadProfile('QQ:lean-budget','精简事务');Object.assign(p,{registered:true,name:'精简事务',coins:10000,syncVersion:1,logaiPromptQuota:4,logaiModelQuotas:{deepseek:5}});h.api.saveProfile(p);
 for(let i=0;i<12;i++){const other=h.api.loadProfile('QQ:budget-other-'+i,'其他'+i);Object.assign(other,{registered:true,name:'其他'+i,snapshotPadding:'x'.repeat(128*1024)});h.api.saveProfile(other);}
 const fullWorldBytes=Buffer.byteLength(JSON.stringify(h.api.estateWorldSnapshot()));assert.ok(fullWorldBytes>1500000);
 const ctx={isPrivate:true,player:{userId:p.id,name:p.name}},msg={sender:{userId:p.id,nickname:p.name}};
 await h.api.handleEstateWebLogin(ctx,msg,['网页','654321'],p);assert.equal(h.storage.get('aff.estate.remoteAuthority.v1'),'1');
 await h.bridge.getStoreDataAsync(ctx,msg);h.writes.length=0;h.requests.length=0;
 const receiptFile=path.join(process.env.AFF_ESTATE_DATA_DIR,'estate_rules_world.json');
 const receiptsBefore=Object.keys(JSON.parse(fs.readFileSync(receiptFile,'utf8')).receipts).length;
 for(let i=0;i<8;i++)assert.equal((await h.bridge.getStoreDataAsync(ctx,msg)).ok,true);
 assert.equal(h.writes.filter(w=>w.key==='aff.estate.economy.pending.v1').length,0);
 assert.equal(h.writes.filter(w=>w.key.startsWith('aff.profile.v1:')).length,0,JSON.stringify(h.writes.filter(w=>w.key.startsWith('aff.profile.v1:'))));
 assert.equal(Object.keys(JSON.parse(fs.readFileSync(receiptFile,'utf8')).receipts).length,receiptsBefore,'queries do not accumulate transaction receipts');
 for(const request of h.requests.filter(r=>r.url.endsWith('/plugin-economy'))){assert.equal(request.body.profile,undefined);assert.equal(request.body.economyProtocol,'lean-v1');assert.ok(Buffer.byteLength(JSON.stringify(request.body))<32000);}
 const beforeWorld=JSON.parse(fs.readFileSync(receiptFile,'utf8'));assert.ok(Object.keys(beforeWorld.inventoryBaseline).length>1);
 const used=await h.bridge.consumeModelQuotaAsync(ctx,msg,'deepseek','lean-budget-consume',{recoverByCaller:true});assert.equal(used.ok,true);
 let pending=JSON.parse(h.storage.get('aff.estate.economy.pending.v1'));assert.equal(pending.length,1);assert.equal(pending[0].profile.estate,undefined);assert.equal(pending[0].world.profiles,undefined);assert.ok(Buffer.byteLength(JSON.stringify(pending))<32000);
 const leanBytes=Buffer.byteLength(JSON.stringify(pending));assert.ok(leanBytes<fullWorldBytes/20);t.diagnostic('Full world snapshot '+fullWorldBytes+' bytes; durable lean quota entry '+leanBytes+' bytes; unchanged saves/world sync 0 writes per 100 repeats.');
 const afterWorld=JSON.parse(fs.readFileSync(receiptFile,'utf8'));assert.deepEqual(afterWorld.inventory,beforeWorld.inventory);assert.deepEqual(afterWorld.inventoryBaseline,beforeWorld.inventoryBaseline);
 assert.equal(estateProfiles.get(p.id).logaiModelQuotas.deepseek,4);
 await h.bridge.acknowledgeGenerationQuota(ctx,msg,'lean-budget-consume');
 assert.equal(await h.bridge.refundModelQuotaAsync(ctx,msg,used.receipt,'lean-budget-refund'),true);assert.equal(estateProfiles.get(p.id).logaiModelQuotas.deepseek,5);
 h.lose(2);const unknown=await h.bridge.consumePromptQuotaAsync(ctx,msg,'lean-budget-lost');assert.equal(unknown.reason,'result_unknown');assert.equal(estateProfiles.get(p.id).logaiPromptQuota,3);
 const reload=plugin(new Map(h.storage));reload.configs.set('图片服务地址',base);await reload.api.reconcileExternalEconomy();assert.equal(estateProfiles.get(p.id).logaiPromptQuota,4);await reload.api.reconcileExternalEconomy();assert.equal(estateProfiles.get(p.id).logaiPromptQuota,4);
 h.offline(true);h.writes.length=0;assert.equal((await h.bridge.getStoreDataAsync(ctx,msg)).reason,'service_unavailable');assert.equal(h.writes.filter(w=>w.key==='aff.estate.economy.pending.v1').length,0);h.offline(false);
 h.oldBackend(true);const denied=await h.bridge.consumeModelQuotaAsync(ctx,msg,'deepseek','lean-old-backend');assert.equal(denied.reason,'rejected');assert.match(denied.error,/同步更新/);assert.equal(estateProfiles.get(p.id).logaiModelQuotas.deepseek,5);h.oldBackend(false);
 const key=h.storage.get('aff.estate.webSecret.v1'),headers={'Content-Type':'application/json','x-estate-plugin-key':key};
 const request=body=>fetch(base+'/api/estate/plugin-economy',{method:'POST',headers,body:JSON.stringify(body)});
 const bad={economyProtocol:'lean-v1',actorId:p.id,args:['model-consume','deepseek'],requestId:'lean-reject-full',world:{economyConfigOnly:'v1',storage:{},profiles:[{...p,coins:999999}]}};
 assert.equal((await request(bad)).status,400);assert.equal(estateProfiles.get(p.id).coins,10000);
 assert.equal((await request({...bad,world:{economyConfigOnly:'v1',storage:{}},profile:p})).status,400);
 // Pre-upgrade pending entries still replay using their original request IDs and full payloads.
 const legacy={requestId:'legacy-full-recovery',originId:p.id,profile:JSON.parse(h.storage.get(h.api.profileKey(p.id))),args:['model-consume','deepseek'],world:h.api.estateWorldSnapshot(),refundOnRecovery:true};
 h.storage.set('aff.estate.economy.pending.v1',JSON.stringify([legacy]));await h.api.reconcileExternalEconomy();assert.equal(estateProfiles.get(p.id).logaiModelQuotas.deepseek,5);assert.deepEqual(JSON.parse(h.storage.get('aff.estate.economy.pending.v1')),[]);
});
