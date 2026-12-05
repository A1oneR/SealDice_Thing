'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm'),{spawn}=require('node:child_process'),readline=require('node:readline');
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'logai-job-economy-'));
const {server,estateProfiles,estateEngine,realtimeEvents}=require('../renderer/server');
const native=fs.readFileSync(path.join(__dirname,'../骰娘好感度小游戏合集2.js'),'utf8').replace(/\}\)\(\);\s*$/,'globalThis.jobFixture={loadProfile,saveProfile,handleEstateWebLogin,reconcileExternalEconomy,migrateUserIdentity,profileKey};})();');
const logai=fs.readFileSync(path.join(__dirname,'../../人工智障Log分析器2_7.js'),'utf8');
const intentKey='logai_job_intents_v1';let serial=0;
async function backend(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'logai-job-python-'));
 const child=spawn(process.env.AFF_TEST_PYTHON||'python',[path.join(__dirname,'../tools/logai_submission_test_server.py'),dir],{stdio:['ignore','pipe','pipe'],windowsHide:true});
 let errors='';child.stderr.on('data',data=>errors+=data);const lines=readline.createInterface({input:child.stdout});
 const info=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Python fixture did not start: '+errors)),10000);lines.once('line',line=>{clearTimeout(timer);resolve(JSON.parse(line));});child.once('error',reject);});
 t.after(async()=>{lines.close();if(child.exitCode===null){await new Promise(resolve=>{child.once('exit',resolve);child.kill();});}fs.rmSync(dir,{recursive:true,force:true});});
 return 'http://127.0.0.1:'+info.port;
}
function fixture(base,{remote='',coins=10000,quota=4,fixedClock=false}={}){
 const stores=new Map(),configs=new Map(),extensions=new Map(),replies=[],requests=[];let context,hook=null,loseSubmit=0,loseBeforeSubmit=0,loseEconomy=0,loseEconomyBefore=0,loseKind=null,autoComplete=true;
 const id='QQ:logai-job-'+(++serial),ctx={isPrivate:false,privilegeLevel:0,player:{userId:id,name:'任务测试'+serial},group:{groupId:'QQ-Group:9001'}},msg={sender:{userId:id,nickname:ctx.player.name},groupId:ctx.group.groupId,messageType:'group'};
 const store=name=>{if(!stores.has(name))stores.set(name,new Map());return stores.get(name);};
 const ext={find:name=>extensions.get(name),new:name=>({name,cmdMap:{},storageGet:k=>store(name).get(k)||'',storageSet(k,v){if(hook)hook(name,k,v);store(name).set(k,String(v));}}),register:e=>extensions.set(e.name,e),newCmdItemInfo:()=>({}),newCmdExecuteResult:()=>({solved:true}),registerTask(){}};
 for(const type of ['Int','String','Bool','Option','Template','Float']){ext['register'+type+'Config']=(e,k,v)=>{if(!configs.has(e.name+':'+k))configs.set(e.name+':'+k,v);};ext['get'+type+'Config']=(e,k)=>configs.get(e.name+':'+k);}
 const control=async body=>{const response=await fetch(base+'/__test/control',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});return response.json();};
 function reload(){
  context=vm.createContext({seal:{ext,format:(c,t)=>t,replyToSender(c,m,text){replies.push(String(text));},replyPerson(){}},console:{log(){},warn(){},error(){}},setTimeout(fn,ms){return setTimeout(fn,ms===2000?2:ms);},clearTimeout,fetch:async(url,options)=>{
   requests.push({url,body:options?.body&&JSON.parse(options.body)});
   if(url.includes('/get_stranger_info'))return {ok:true,status:200,text:async()=>JSON.stringify({status:'ok',data:{nickname:ctx.player.name}}),json:async()=>({status:'ok',data:{nickname:ctx.player.name}})};
   if(loseBeforeSubmit&&/\/api\/(submit|submit_file|submit_comic|test_comic_prompt)$/.test(url)){loseBeforeSubmit--;throw Error('submission not yet delivered');}
   if(loseEconomyBefore&&url.endsWith('/plugin-economy')&&JSON.parse(options.body).args[0]==='model-consume'){loseEconomyBefore--;throw Error('consumption not yet delivered');}
   const actual=url.replace('http://127.0.0.1:8000',base),response=await fetch(actual,options);
   if(/\/api\/(submit|submit_file|submit_comic|test_comic_prompt)$/.test(url)){
    if(autoComplete)await control({complete:true});
    if(loseSubmit){loseSubmit--;await response.arrayBuffer();throw Error('submit reply lost');}
   }
   if(loseEconomy&&url.endsWith('/plugin-economy')&&(!loseKind||JSON.parse(options.body).args[0]===loseKind)){loseEconomy--;await response.arrayBuffer();throw Error('economy reply lost');}
   return response;
  }});
  if(fixedClock){context.Date=class extends Date{constructor(...args){super(...(args.length?args:[1791700000000]));}static now(){return 1791700000000;}};context.Math=Object.create(Math);context.Math.random=()=>0.5;}
  new vm.Script(native).runInContext(context);new vm.Script(logai).runInContext(context);
 }
 // All fixture users belong to one SealDice installation and must share its
 // trusted plugin key. The backend deliberately rejects a second installation.
 if(remote)store('骰娘好感度（小游戏合集）').set('aff.estate.webSecret.v1','logai-job-fixture-installation');
 reload();configs.set('骰娘好感度（小游戏合集）:启用图片输出',false);
 const profile=context.jobFixture.loadProfile(id,ctx.player.name);Object.assign(profile,{registered:true,name:ctx.player.name,coins,logaiModelQuotas:{deepseek:quota},syncVersion:1});context.jobFixture.saveProfile(profile);
 const call=async args=>{const before=replies.length;await extensions.get('log-analyzer').cmdMap.logai.solve(ctx,msg,{args,rawArgs:args.join(' '),at:[],getArgN:i=>args[i-1]||''});return replies.slice(before).join('\n');};
 const h={ctx,msg,id,replies,requests,configs,call,reload,control,hook:fn=>hook=fn,loseSubmit:n=>loseSubmit=n,loseBeforeSubmit:n=>loseBeforeSubmit=n,loseEconomyBefore:n=>loseEconomyBefore=n,loseEconomy(n,kind){loseEconomy=n;loseKind=kind;},auto:value=>autoComplete=value,get intents(){return JSON.parse(store('log-analyzer').get(intentKey)||'{}');},get logaiStore(){return store('log-analyzer');},get nativeStore(){return store('骰娘好感度（小游戏合集）');},get profile(){return remote?estateProfiles.get(id):context.jobFixture.loadProfile(id,ctx.player.name);},get bridge(){return context.SealAffectionBridge;},get globals(){return context;},recover:()=>context.recoverLogaiJobs(),reconcile:()=>context.jobFixture.reconcileExternalEconomy(),async connect(){configs.set('骰娘好感度（小游戏合集）:图片服务地址',remote);await context.jobFixture.handleEstateWebLogin(ctx,msg,['网页','654321'],profile);assert.ok(estateProfiles.get(id),'fixture account must be registered before testing consumption: '+replies.join('\n'));}};
 return h;
}
const args=['deepseek','http://log.weizaima.com/?key=test#123'];
test('LogAI任务接口404：能力检查失败时不消费、不提交、不创建待退款意图',async t=>{
 const h=fixture(await backend(t));let consumes=0;
 h.bridge.consumeModelQuotaAsync=async()=>{consumes++;throw Error('quota must not be consumed');};
 const originalFetch=h.globals.fetch;
 h.globals.fetch=async(url,options)=>url.endsWith('/api/submission/capabilities')?{ok:false,status:404,text:async()=>'<!doctype html><title>404 Not Found</title>'}:originalFetch(url,options);
 const reply=await h.call(args);assert.match(reply,/404|非JSON/);assert.equal(consumes,0);assert.equal(h.profile.logaiModelQuotas.deepseek,4);assert.deepEqual(h.intents,{});
 assert.equal(h.requests.filter(request=>request.url.endsWith('/api/submit')).length,0);assert.equal((await h.control({})).calls,0);
});
test('LogAI任务消费与原Flask提交联合恢复',async t=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(async()=>{realtimeEvents?.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
 const remote='http://127.0.0.1:'+server.address().port;
 await t.test('相同任务并发合并只扣一次，重复提交报告阶段而非新建消费',async t=>{
  const h=fixture(await backend(t),{remote});await h.connect();h.auto(false);
  const original=h.globals.fetch;let resolveEntered,release;
  const entered=new Promise(r=>resolveEntered=r),held=new Promise(r=>release=r);let checks=0;
  h.globals.fetch=async(url,options)=>{if(url.includes('/api/status?id=')&&++checks===1){resolveEntered();await held;}return original(url,options);};
  const first=h.call(args);await entered;
  await h.control({progress_phase:'refining',elapsed_seconds:125});
  const duplicate=await h.call(args);assert.match(duplicate,/已合并到原任务/);assert.match(duplicate,/研磨定稿/);assert.match(duplicate,/2分5秒/);
  assert.equal(h.profile.logaiModelQuotas.deepseek,3);
  assert.equal(h.requests.filter(r=>r.url.endsWith('/api/submit')).length,1);
  await h.control({complete:true});release();await first;
  assert.equal(h.profile.logaiModelQuotas.deepseek,3);assert.deepEqual(h.intents,{});assert.equal((await h.control({})).generated,1);
 });
 await t.test('缓存预检期间重复输入不创建第二个预检或消费',async t=>{
  const h=fixture(await backend(t),{remote});await h.connect();await h.control({analysis_cache:true,cache_hit:false});h.auto(false);
  const original=h.globals.fetch;let resolveEntered,release;
  const entered=new Promise(r=>resolveEntered=r),held=new Promise(r=>release=r);let checks=0;
  h.globals.fetch=async(url,options)=>{if(url.includes('/api/status?id=')&&++checks===1){resolveEntered();await held;}return original(url,options);};
  const first=h.call(args);await entered;
  assert.match(await h.call(args),/已合并到原任务/);
  assert.equal(h.profile.logaiModelQuotas.deepseek,4);
  assert.equal(h.requests.filter(r=>r.url.endsWith('/api/submit')).length,1);
  await h.control({complete:true});h.auto(true);release();await first;
  assert.equal(h.profile.logaiModelQuotas.deepseek,3);assert.equal((await h.control({})).generated,1);assert.deepEqual(h.intents,{});
 });
 await t.test('Pro最后一次额度已被原任务预留时，重复输入仍合并而不另开备用模型',async t=>{
  const h=fixture(await backend(t));h.auto(false);h.configs.set('log-analyzer:每日Pro全局限额',1);h.configs.set('log-analyzer:每日单人Pro限额',1);
  const original=h.globals.fetch;let resolveEntered,release;
  const entered=new Promise(r=>resolveEntered=r),held=new Promise(r=>release=r);let checks=0;
  h.globals.fetch=async(url,options)=>{if(url.includes('/api/status?id=')&&++checks===1){resolveEntered();await held;}return original(url,options);};
  const first=h.call(['pro',args[1]]);await entered;
  assert.match(await h.call(['pro',args[1]]),/已合并到原任务/);
  const submissions=h.requests.filter(r=>r.url.endsWith('/api/submit'));assert.equal(submissions.length,1);assert.equal(submissions[0].body.ds,false);
  await h.control({complete:true});release();await first;
  assert.deepEqual(Object.values(JSON.parse(h.logaiStore.get('logai_pro_ledger_v1')).counts),[1,1]);
 });
 await t.test('重载后重复输入接回未完成任务，不再次扣费或提交，结果可继续送达',async t=>{
  const h=fixture(await backend(t),{remote});await h.connect();h.auto(false);h.loseSubmit(1);await h.call(args);
  assert.equal(h.profile.logaiModelQuotas.deepseek,3);assert.equal(Object.keys(h.intents).length,1);
  h.reload();const original=h.globals.fetch;let resolveEntered,release;
  const entered=new Promise(r=>resolveEntered=r),held=new Promise(r=>release=r);let checks=0;
  h.globals.fetch=async(url,options)=>{if(url.includes('/api/status?id=')&&++checks===2){resolveEntered();await held;}return original(url,options);};
  const resumed=h.call(args);await entered;
  assert.equal(h.requests.filter(r=>r.url.endsWith('/api/submit')).length,1);
  await h.control({complete:true});release();assert.match(await resumed,/已接回原分析结果/);
  assert.equal(h.profile.logaiModelQuotas.deepseek,3);assert.deepEqual(h.intents,{});assert.equal((await h.control({})).generated,1);
 });
 await t.test('正文缓存预检先于扣费：余额为零仍可换主题，零模型请求与零扣费',async t=>{
  const h=fixture(await backend(t),{remote,quota:0});await h.connect();
  await h.control({analysis_cache:true,cache_hit:true});
  let consumed=0;h.bridge.consumeModelQuotaAsync=async()=>{consumed++;throw Error('cache hit must not reserve quota');};
  const reply=await h.call([...args,'赛博']);
  assert.match(reply,/复用分析正文.*未消耗模型次数/);assert.match(reply,/CQ:image/);
  assert.equal(consumed,0);assert.equal(h.profile.logaiModelQuotas.deepseek,0);assert.deepEqual(h.intents,{});
  assert.equal((await h.control({})).generated,0);
  assert.equal(h.requests.filter(r=>r.url.endsWith('/api/submit')&&r.body?.cache_only!==true).length,0);
 });
 await t.test('缓存未命中生成只扣一次，再换主题命中不多扣；Pro预检也不占每日次数',async t=>{
  const h=fixture(await backend(t),{remote});await h.connect();await h.control({analysis_cache:true,cache_hit:false});
  await h.call(args);assert.equal(h.profile.logaiModelQuotas.deepseek,3);assert.equal((await h.control({})).generated,1);
  await h.control({cache_hit:true});const reply=await h.call([...args,'克苏鲁']);
  assert.match(reply,/复用分析正文/);assert.equal(h.profile.logaiModelQuotas.deepseek,3);assert.equal((await h.control({})).generated,1);
  const proReply=await h.call(['pro',args[1]]);assert.match(proReply,/未消耗模型次数/);
  assert.equal(h.logaiStore.get('logai_pro_ledger_v1')||'','');assert.deepEqual(h.intents,{});
 });
 await t.test('并发复用命中后退款；提交回复丢失重载按cached收据恢复，不重复消费',async t=>{
  const h=fixture(await backend(t),{remote});await h.connect();
  await h.control({analysis_cache:false,reuse_on_generation:true});
  const reply=await h.call(args);assert.match(reply,/本次模型次数已退还/);
  assert.equal(h.profile.logaiModelQuotas.deepseek,4);assert.deepEqual(h.intents,{});
  h.loseSubmit(1);h.loseEconomy(2,'model-refund');await h.call(args);
  h.reload();await h.recover();await h.recover();
  assert.equal(h.profile.logaiModelQuotas.deepseek,4);assert.deepEqual(h.intents,{});
  assert.equal((await h.control({})).generated,0);
 });
 await t.test('加载诊断只读：远端资产使用异步模型扣费，不调用旧同步接口',async t=>{
  const h=fixture(await backend(t),{remote});await h.connect();
  const before=h.requests.length,balance=h.profile.logaiModelQuotas.deepseek;
  const diagnostic=await h.call(['联动诊断']);assert.match(diagnostic,/2\.2\.19 \/ async-quota-20261014/);assert.match(diagnostic,/资产归属：庄园后端/);assert.match(diagnostic,/异步额度接口：完整/);
  assert.equal(h.requests.length,before);assert.equal(h.profile.logaiModelQuotas.deepseek,balance);assert.deepEqual(h.intents,{});
  let syncCalls=0;h.bridge.consumeModelQuota=()=>{syncCalls++;throw Error('legacy synchronous debit must not run');};
  await h.call(args);assert.equal(syncCalls,0);assert.equal(h.profile.logaiModelQuotas.deepseek,balance-1);assert.equal((await h.control({})).calls,1);
 });
 await t.test('异步消费或退款接口不全，在扣费前停止并保留全部额度',async t=>{
  for(const method of ['consumeModelQuotaAsync','refundModelQuotaAsync']){
   const h=fixture(await backend(t),{remote});await h.connect();delete h.bridge[method];
   const reply=await h.call(args);assert.match(reply,/缺少异步任务额度事务接口/);assert.equal(h.profile.logaiModelQuotas.deepseek,4);assert.deepEqual(h.intents,{});
   assert.equal(h.requests.filter(request=>request.url.endsWith('/plugin-economy')&&request.body.args[0]==='model-consume').length,0);
   assert.equal(h.requests.filter(request=>request.url.endsWith('/api/submit')).length,0);
  }
 });
 await t.test('明确同步接口限制不重新消费、不启动任务，也不保留虚假的待退款意图',async t=>{
  const h=fixture(await backend(t),{remote});await h.connect();let calls=0;
  h.bridge.consumeModelQuotaAsync=async()=>{calls++;return {ok:false,reason:'async_bridge_required'};};
  const reply=await h.call(args);assert.match(reply,/同步接口限制/);assert.equal(calls,1);assert.equal(h.profile.logaiModelQuotas.deepseek,4);assert.deepEqual(h.intents,{});
  assert.equal(h.requests.filter(request=>request.url.endsWith('/api/submit')).length,0);assert.equal((await h.control({})).calls,0);
 });
 await t.test('正常任务/分镜：成功扣一次；无效文件与链接在扣费前拦截',async t=>{
  const h=fixture(await backend(t));const result=await h.call(args);assert.match(result,/调用大模型/);assert.equal(h.profile.logaiModelQuotas.deepseek,3);assert.deepEqual(h.intents,{});
  const submitted=h.requests.find(x=>/\/api\/submit$/.test(x.url));assert.ok(submitted.body.operation_id);assert.equal(submitted.body.backup_model,'DeepSeek-V3');
  const before=h.profile.logaiModelQuotas.deepseek;await h.call(['deepseek','文件','999']);assert.equal(h.profile.logaiModelQuotas.deepseek,before);assert.deepEqual(h.intents,{});
  const prompt=await h.call(['漫画提示词','deepseek',args[1]]);assert.match(prompt,/original prompt/);assert.equal(h.profile.logaiModelQuotas.deepseek,2);assert.deepEqual(h.intents,{});
 });
 await t.test('确认消费后收据写入失败，重放原消费并退款；保存意图失败不扣费',async t=>{
  const h=fixture(await backend(t));let fail=true;h.hook((name,key,value)=>{if(fail&&name==='log-analyzer'&&key===intentKey&&String(value).includes('"receipt"')){fail=false;throw Error('receipt intent unavailable');}});
  await h.call(args);assert.equal(h.profile.logaiModelQuotas.deepseek,4);assert.deepEqual(h.intents,{});assert.equal(h.requests.filter(x=>/\/api\/submit$/.test(x.url)).length,0);
  h.hook((name,key)=>{if(name==='log-analyzer'&&key===intentKey)throw Error('intent unavailable');});await h.call(args);assert.equal(h.profile.logaiModelQuotas.deepseek,4);assert.deepEqual(h.intents,{});
 });
 await t.test('完成任务提交回复丢失：重载只确认消费，不重复生成或退款',async t=>{
  const h=fixture(await backend(t));h.loseSubmit(1);await h.call(args);assert.equal(h.profile.logaiModelQuotas.deepseek,3);assert.deepEqual(h.intents,{});
  const counts=await h.control({});assert.equal(counts.calls,1);h.reload();await h.recover();assert.equal(h.profile.logaiModelQuotas.deepseek,3);assert.equal((await h.control({})).calls,1);
 });
 await t.test('处理中且提交回复丢失：保留调用方消费；成功后确认，失败后退款',async t=>{
  const base=await backend(t),h=fixture(base,{remote});await h.connect();h.auto(false);h.loseSubmit(1);
  await h.call(args);assert.equal(h.profile.logaiModelQuotas.deepseek,3);assert.equal(Object.keys(h.intents).length,1);await h.reconcile();assert.equal(h.profile.logaiModelQuotas.deepseek,3);
  h.reload();await h.recover();assert.equal(Object.keys(h.intents).length,1);await h.control({complete:true});await h.recover();assert.deepEqual(h.intents,{});assert.equal(h.profile.logaiModelQuotas.deepseek,3);
  h.loseSubmit(1);await h.call(args);assert.equal(h.profile.logaiModelQuotas.deepseek,2);await h.control({result:'error',complete:true});await h.recover();assert.equal(h.profile.logaiModelQuotas.deepseek,3);assert.deepEqual(h.intents,{});
  assert.equal(JSON.parse(h.nativeStore.get('aff.estate.economy.pending.v1')).length,0);
 });
 await t.test('消费回复及再次核对均丢失：保留稳定凭据；关闭联动和移除模型后仍能退款',async t=>{
  const h=fixture(await backend(t),{remote});await h.connect();h.loseEconomy(4,'model-consume');await h.call(args);assert.equal(h.profile.logaiModelQuotas.deepseek,3);assert.equal(Object.keys(h.intents).length,1);
  h.configs.set('log-analyzer:是否联动好感度插件',false);h.reload();await h.recover();assert.equal(h.profile.logaiModelQuotas.deepseek,4);assert.deepEqual(h.intents,{});
  const pure=fixture(await backend(t));let failure=true;pure.hook((name,key,value)=>{if(failure&&name==='log-analyzer'&&key===intentKey&&String(value).includes('"decision"'))throw Error('settlement unavailable');});
  pure.hook((name,key,value)=>{if(name==='log-analyzer'&&key===intentKey&&(String(value).includes('"receipt"')||String(value).includes('"decision"'))&&failure)throw Error('settlement unavailable');});
  await pure.call(args);assert.equal(pure.profile.logaiModelQuotas.deepseek,3);assert.equal(Object.keys(pure.intents).length,1);failure=false;pure.hook(null);pure.nativeStore.set('aff.logai.models.v1','[]');pure.reload();await pure.recover();assert.equal(pure.profile.logaiModelQuotas.deepseek,4);assert.deepEqual(pure.intents,{});
 });
 await t.test('漫画与模型双消费：缓存、任务错误及额度不足不丢模型或周权益',async t=>{
  const h=fixture(await backend(t),{remote});await h.connect();const comic=['漫画',...args];await h.call(comic);assert.equal(h.profile.coins,10000);assert.equal(h.profile.logaiModelQuotas.deepseek,3);
  await h.control({result:'error'});await h.call(comic);assert.equal(h.profile.coins,10000);assert.equal(h.profile.logaiModelQuotas.deepseek,3);assert.deepEqual(h.intents,{});
  await h.control({cached:true});await h.call(comic);assert.equal(h.profile.coins,10000);assert.equal(h.profile.logaiModelQuotas.deepseek,3);assert.deepEqual(h.intents,{});
  const poor=fixture(await backend(t),{coins:0});await poor.call(['漫画',args[1]]);await poor.call(comic);assert.equal(poor.profile.logaiModelQuotas.deepseek,4);assert.equal(poor.profile.coins,0);assert.deepEqual(poor.intents,{});
 });
 await t.test('Pro计数并发受限、镜像写入失败原子退款，后台任务错误不占每日次数',async t=>{
  const h=fixture(await backend(t));h.configs.set('log-analyzer:每日Pro全局限额',1);h.configs.set('log-analyzer:每日单人Pro限额',1);
  await Promise.all([h.call(['pro',args[1]]),h.call(['pro','http://log.weizaima.com/?key=different-pro-log#123'])]);const submitted=h.requests.filter(x=>/\/api\/submit$/.test(x.url));assert.equal(submitted.filter(x=>!x.body.ds).length,1);assert.equal(submitted.filter(x=>x.body.ds).length,1);
  const ledger=JSON.parse(h.logaiStore.get('logai_pro_ledger_v1'));assert.deepEqual(Object.values(ledger.counts),[1,1]);
  const fail=fixture(await backend(t));await fail.control({result:'error'});await fail.call(['pro',args[1]]);assert.deepEqual(Object.values(JSON.parse(fail.logaiStore.get('logai_pro_ledger_v1')).counts),[0,0]);
  const disk=fixture(await backend(t));let failure=true;disk.hook((name,key)=>{if(failure&&name==='log-analyzer'&&key.startsWith('logai_pro_usage_')){failure=false;throw Error('mirror unavailable');}});await disk.call(['pro',args[1]]);assert.deepEqual(Object.values(JSON.parse(disk.logaiStore.get('logai_pro_ledger_v1')).counts),[0,0]);assert.deepEqual(disk.intents,{});
 });
 await t.test('未到达提交先持久取消再退款，迟到原请求不能启动AI任务',async t=>{
  const base=await backend(t),h=fixture(base,{remote});await h.connect();h.loseBeforeSubmit(1);await h.call(args);
  assert.equal(h.profile.logaiModelQuotas.deepseek,4);assert.deepEqual(h.intents,{});
  const original=h.requests.find(x=>/\/api\/submit$/.test(x.url));assert.ok(original?.body.operation_id);
  const late=await fetch(base+'/api/submit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(original.body)});
  assert.equal(late.status,409);const counts=await h.control({complete:true});assert.equal(counts.queued,0);assert.equal(counts.calls,0);
 });
 await t.test('退款回复丢失与终态意图删除失败：持久收据恢复不多退或错误退款',async t=>{
  const h=fixture(await backend(t),{remote});await h.connect();await h.control({result:'error'});h.loseEconomy(4,'model-refund');
  await h.call(args);assert.equal(h.profile.logaiModelQuotas.deepseek,4);assert.deepEqual(h.intents,{});h.reload();await h.recover();assert.equal(h.profile.logaiModelQuotas.deepseek,4);
  // The caller confirms the refunded receipt; the independent bridge still
  // owns its lost HTTP reply and clears it on the next recovery heartbeat.
  await h.reconcile();assert.equal(h.profile.logaiModelQuotas.deepseek,4);assert.equal(JSON.parse(h.nativeStore.get('aff.estate.economy.pending.v1')).length,1,'second lost reply retains bridge recovery');
  await h.reconcile();assert.equal(h.profile.logaiModelQuotas.deepseek,4);assert.equal(JSON.parse(h.nativeStore.get('aff.estate.economy.pending.v1')).length,1,'third lost reply also retains bridge recovery');
  await h.reconcile();assert.equal(h.profile.logaiModelQuotas.deepseek,4);assert.equal(JSON.parse(h.nativeStore.get('aff.estate.economy.pending.v1')).length,0);
  await h.control({result:'done'});let fail=true;h.hook((name,key,value)=>{if(fail&&name==='log-analyzer'&&key===intentKey&&value==='{}')throw Error('terminal intent removal unavailable');});
  await h.call(args);assert.equal(h.profile.logaiModelQuotas.deepseek,3);assert.equal(Object.values(h.intents)[0].decision,'keep');fail=false;h.hook(null);h.reload();
  await h.recover();assert.equal(h.profile.logaiModelQuotas.deepseek,3);assert.deepEqual(h.intents,{});assert.equal(JSON.parse(h.nativeStore.get('aff.estate.economy.pending.v1')).length,0);
 });
 await t.test('固定时钟与随机数、插件重载仍为每次请求生成独立任务编号',async t=>{
  const h=fixture(await backend(t),{fixedClock:true});await h.call(args);await h.call(args);h.reload();await h.call(args);
  const ids=h.requests.filter(x=>/\/api\/submit$/.test(x.url)).map(x=>x.body.operation_id);
  assert.equal(new Set(ids).size,3);assert.equal(h.profile.logaiModelQuotas.deepseek,1);assert.equal((await h.control({})).calls,3);assert.deepEqual(h.intents,{});
 });
 await t.test('真实在途任务跨账户迁移：保留Python原查询键，成功确认、失败退款、未到达消费终止恢复',async t=>{
  for(const scenario of ['done','error','lost-consumption-reply','consumption-not-delivered']){
   const h=fixture(await backend(t),{remote});await h.connect();
   if(['done','error'].includes(scenario)){h.auto(false);h.loseSubmit(1);}else if(scenario==='lost-consumption-reply')h.loseEconomy(4,'model-consume');else h.loseEconomyBefore(4);
   await h.call(args);assert.equal(Object.keys(h.intents).length,1,scenario);const intent=Object.values(h.intents)[0],targetId=h.id+'-migrated';
   await estateEngine.run(h.id,'account',['admin','迁移',h.id,targetId],{trustedPlugin:true,requestId:'job-identity-'+scenario,qqContext:{privilegeLevel:100}});assert.equal(estateProfiles.has(h.id),false);
   h.reload();if(['done','error'].includes(scenario))await h.control({result:scenario,complete:true});
   await h.recover();await h.reconcile();assert.deepEqual(h.intents,{},scenario);assert.equal(estateProfiles.get(targetId).logaiModelQuotas.deepseek,scenario==='done'?3:4,scenario);
   assert.equal(JSON.parse(h.nativeStore.get('aff.estate.economy.pending.v1')||'[]').length,0,scenario);assert.equal(h.nativeStore.get(h.globals.jobFixture.profileKey(h.id))||'','');
   const counts=await h.control({});assert.equal(counts.calls,['done','error'].includes(scenario)?1:0,scenario);
   const queries=h.requests.filter(request=>request.url.includes('/api/submission/status?'));for(const query of queries){assert.ok(query.url.includes('user_key='+encodeURIComponent(intent.userKey)));assert.ok(query.url.includes('operation_id='+encodeURIComponent(intent.operationId)));}
  }
 });
 await t.test('成功任务收据确认回复丢失：保留恢复意图，重载后不再次提交或退款',async t=>{
  const h=fixture(await backend(t),{remote});await h.connect();h.loseEconomy(4,'receipt-status');await h.call(args);
  assert.equal(Object.keys(h.intents).length,1);assert.equal(h.profile.logaiModelQuotas.deepseek,3);assert.equal((await h.control({})).calls,1);
  h.reload();await h.recover();assert.deepEqual(h.intents,{});assert.equal(h.profile.logaiModelQuotas.deepseek,3);assert.equal((await h.control({})).calls,1);
 });
 await t.test('纯QQ原任务处理中迁移后重载，错误任务退回新档案，不生成旧钱包',async t=>{
  const h=fixture(await backend(t));h.auto(false);h.loseSubmit(1);await h.call(args);assert.equal(Object.keys(h.intents).length,1);
  const targetId=h.id+'-new';assert.equal(h.globals.jobFixture.migrateUserIdentity(h.id,targetId),true);h.reload();await h.control({result:'error',complete:true});await h.recover();
  assert.deepEqual(h.intents,{});assert.equal(h.globals.jobFixture.loadProfile(targetId).logaiModelQuotas.deepseek,4);assert.equal(h.nativeStore.get(h.globals.jobFixture.profileKey(h.id))||'','');assert.equal((await h.control({})).calls,1);
 });
});
