'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const {createRulesRuntime}=require('../renderer/source_rules_runtime'),{createEstateEngine}=require('../renderer/estate_source_engine');
const clone=value=>JSON.parse(JSON.stringify(value)),now=1791700000000;
function fixture(t){
 const rt=createRulesRuntime({now,random:()=>.5}),api=rt.api;
 const source=clone(rt.seedProfile({id:'OpenQQ:estate-old',name:'青禾'},{coins:20000,syncVersion:1})),target=clone(rt.seedProfile({id:'QQ:estate-new',name:'海棠'},{coins:20000,syncVersion:1})),other=clone(rt.seedProfile({id:'QQ:estate-neighbour',name:'邻居'},{coins:20000,syncVersion:1}));
 for(const p of [source,target,other])Object.assign(p.estate.farm.plots[0],{cropId:'wheat',plantTime:now-10000,matureTime:now-1000,yield:6,seedCost:50,climateProcessed:true});
 other.estateHoldings=[{id:'estate:neighbour-second',name:'邻居二号庄园',estate:clone(other.estate)}];
 const profiles=new Map([source,target,other].map(p=>[p.id,p])),dir=fs.mkdtempSync(path.join(os.tmpdir(),'estate-identity-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));let fail=false;
 const options={profiles,dataDir:dir,clock:()=>now,random:()=>.5,save(){if(fail)throw Error('estate identity disk fault');fs.writeFileSync(path.join(dir,'profiles.json'),JSON.stringify([...profiles]));}},engine=createEstateEngine(options);
 const migrate=(requestId='estate-reference-migrate')=>engine.run(source.id,'account',['admin','迁移',source.id,target.id],{trustedPlugin:true,requestId,qqContext:{privilegeLevel:100}});
 return {rt,api,source,target,other,profiles,dir,options,engine,migrate,fail:value=>fail=value};
}
function mark(f){
 for(const p of [f.source,f.target,f.other])for(const {estate} of f.api.estateEntries(p)){
  estate.farm.plots[0].stolenThieves=[f.source.id,f.target.id,f.source.id];
  estate.ranch.pens[0].stolenThieves=[f.source.id,'QQ:unrelated'];
  estate.lastStealRent={[f.source.id]:now-1000,[f.target.id]:now-10000,'QQ:unrelated':now-20000};
  estate.stealTarget=f.source.id;
 }
 f.other.logaiGenerationTransactions={untouched:{originalUserId:f.source.id,requestId:'old-task',refunded:false}};
}
test('账户迁移保留全部庄园的偷窃限制和锁定归属，冲突冷却取较晚时间，外部任务凭据不改写',async t=>{
 const f=fixture(t);mark(f);const task=clone(f.other.logaiGenerationTransactions),events=[];f.engine.subscribe(event=>events.push(event));
 await f.migrate();
 for(const p of [f.target,f.other])for(const {estate} of f.api.estateEntries(p)){
  assert.deepEqual(estate.farm.plots[0].stolenThieves,[f.target.id]);
  assert.deepEqual(estate.ranch.pens[0].stolenThieves,[f.target.id,'QQ:unrelated']);
  assert.equal(estate.lastStealRent[f.target.id],now-1000);assert.equal(estate.lastStealRent[f.source.id],undefined);
  assert.equal(estate.lastStealRent['QQ:unrelated'],now-20000);assert.equal(estate.stealTarget,f.target.id);
 }
 assert.deepEqual(f.other.logaiGenerationTransactions,task);assert.ok(events[0].changedIds.includes(f.other.id),'WS event includes affected neighbour');
 const before=clone(f.other.estate),coins=f.target.coins;await f.engine.run(f.target.id,'steal',['crop',f.other.id],{requestId:'estate-no-second-theft'});
 assert.deepEqual(f.other.estate.farm.plots,before.farm.plots);assert.equal(f.target.coins,coins);assert.equal(f.target.estate.warehouse['优质小麦'],undefined);
});
test('纯QQ持久迁移包含邻居记录，KV中断重放不重新偷窃或丢失较晚冷却',()=>{
 const rt=createRulesRuntime({now,random:()=>.5}),api=rt.api;
 const source=rt.seedProfile({id:'QQ:local-old',name:'旧账户'},{coins:8000}),target=rt.seedProfile({id:'QQ:local-new',name:'新账户'},{coins:2000}),other=rt.seedProfile({id:'QQ:local-neighbour',name:'邻居'},{coins:2000});
 other.estate.farm.plots[0].stolenThieves=[source.id,target.id];other.estate.lastStealRent={[source.id]:now-10,[target.id]:now-100};other.estate.stealTarget=source.id;api.saveProfile(other);
 const set=rt.storage.set;let fault=false;rt.storage.set=function(key,value){if(!fault&&this.get('aff.identity.pending.v1')&&key===api.profileKey(other.id)){fault=true;set.call(this,key,value);throw Error('reference write interrupted');}return set.call(this,key,value);};
 assert.throws(()=>api.migrateUserIdentity(source.id,target.id),/reference write interrupted/);rt.storage.set=set;
 const restored=api.loadProfile(target.id),neighbour=api.loadProfile(other.id);assert.equal(restored.coins,9500);assert.deepEqual(clone(neighbour.estate.farm.plots[0].stolenThieves),[target.id]);assert.equal(neighbour.estate.lastStealRent[target.id],now-10);assert.equal(neighbour.estate.stealTarget,target.id);assert.equal(api.migrateUserIdentity(source.id,target.id),false);
});
test('迟到QQ快照和显式操作者档案不能复活已迁移的偷窃ID，连续迁移仍保留限制',async t=>{
 const f=fixture(t);mark(f);const old=clone(f.other);await f.migrate();old.syncVersion=100;
 f.engine.adopt({profiles:[old]});let live=f.profiles.get(old.id);assert.equal(live.estate.lastStealRent[f.target.id],now-1000);assert.equal(live.estate.lastStealRent[f.source.id],undefined);
 const incoming=clone(old);incoming.syncVersion=101;await f.engine.run(old.id,'security',['查看'],{incoming,trustedPlugin:true,requestId:'estate-late-actor'});live=f.profiles.get(old.id);assert.equal(live.estate.stealTarget,f.target.id);
 const next=clone(f.rt.seedProfile({id:'QQ:estate-final',name:'新归属'},{coins:2000}));f.profiles.set(next.id,next);
 await f.engine.run(f.target.id,'account',['admin','迁移',f.target.id,next.id],{trustedPlugin:true,requestId:'estate-second-migrate',qqContext:{privilegeLevel:100}});
 old.syncVersion=200;f.engine.adopt({profiles:[old]});live=f.profiles.get(old.id);assert.equal(live.estate.stealTarget,next.id);assert.equal(live.estate.lastStealRent[next.id],now-1000);assert.deepEqual(live.estate.farm.plots[0].stolenThieves,[next.id]);
});
test('双庄园迁移保留两份已付费本期量子报告，切换、重启、复看都不重新收费或抽取',async t=>{
 const f=fixture(t),reports=[];
 for(const p of [f.source,f.target]){const r=await f.engine.run(p.id,'equipment',['租用','oracle','1'],{requestId:'oracle-buy-'+p.id.replace(/\W/g,'')});reports.push(clone(r.view.rentalScene));}
 const oldCache=JSON.parse(f.engine.shared().storage['aff.estate.oracleDossiers.v3']);delete oldCache.holdings;
 // Exercise a pre-upgrade cache with two independently paid user dossiers.
 const worldPath=path.join(f.dir,'estate_rules_world.json'),disk=JSON.parse(fs.readFileSync(worldPath,'utf8'));disk.storage['aff.estate.oracleDossiers.v3']=JSON.stringify(oldCache);fs.writeFileSync(worldPath,JSON.stringify(disk));
 const legacy=createEstateEngine(f.options);await legacy.run(f.source.id,'account',['admin','迁移',f.source.id,f.target.id],{trustedPlugin:true,requestId:'oracle-legacy-migrate',qqContext:{privilegeLevel:100}});
 const balance=f.target.coins;
 for(const [index,owner] of [f.source,f.target].entries()){
  await legacy.run(f.target.id,'holdings',['切换','estate:'+owner.id]);const r=await legacy.run(f.target.id,'equipment',['情报']);assert.equal(reports[index].reports.length,6);assert.deepEqual(r.view.rentalScene.reports,reports[index].reports);
  assert.equal(f.target.coins,balance);assert.equal(JSON.stringify(r.state).includes('newsKind'),false);assert.equal(JSON.stringify(r.profile).includes('newsKind'),false);
 }
 const reloaded=createEstateEngine({...f.options,profiles:new Map(JSON.parse(fs.readFileSync(path.join(f.dir,'profiles.json'),'utf8')))}),r=await reloaded.run(f.target.id,'equipment',['情报']);assert.deepEqual(r.view.rentalScene.reports,reports[1].reports);assert.equal(r.profile.coins,balance);
});
test('雷达分别显示名下全部活跃庄园，按固定庄园偷取，锁定后主人切换也不串库',async t=>{
 const f=fixture(t),holding=f.other.estateHoldings[0];holding.estate.farm.plots[0].cropId='potato';
 let result=await f.engine.run(f.target.id,'steal',['crop']);const targets=result.view.stealRadarScene.targets.filter(row=>row.id===f.other.id);assert.equal(targets.length,2);assert.deepEqual(new Set(targets.map(row=>row.estateId)),new Set(['estate:'+f.other.id,holding.id]));
 assert.equal(result.view.stealRadarScene.targets.some(row=>row.id===f.target.id),false);
 const rootBefore=clone(f.other.estate.farm.plots),activeBefore=f.other.estateHoldingId;
 result=await f.engine.run(f.target.id,'steal',['crop',f.other.id,'庄园',holding.id],{requestId:'holding-explicit-theft'});assert.match(result.message,/成功顺走/);assert.equal(f.other.estateHoldingId,activeBefore);assert.deepEqual(f.other.estate.farm.plots,rootBefore);assert.equal(f.other.estateHoldings[0].estate.farm.plots[0].stolen,1);assert.equal(f.target.estate.warehouse['沙面大土豆'],1);assert.equal(f.target.estate.warehouse['优质小麦'],undefined);
 await f.engine.run(f.target.id,'steal',['animal','锁定',f.other.id,'庄园','estate:'+f.other.id]);await f.engine.run(f.other.id,'holdings',['切换',holding.id]);
 result=await f.engine.run(f.target.id,'steal',['crop','目标'],{requestId:'holding-locked-theft'});assert.match(result.message,/成功顺走/);assert.equal(f.target.estate.warehouse['优质小麦'],1);assert.equal(f.other.estateHoldingId,holding.id);assert.equal(f.other.estate.farm.plots[0].cropId,'potato');assert.equal(f.other.estateHoldings[0].estate.farm.plots[0].stolen,1);
 const wallet=f.target.coins;result=await f.engine.run(f.target.id,'steal',['crop',f.other.id,'庄园','estate:foreign-missing']);assert.match(result.message,/未找到/);assert.equal(f.target.coins,wallet);assert.equal(f.target.estate.stealTargetHoldingId,'estate:'+f.other.id);
});
test('原QQ雷达序号锁定具体庄园，安保芯片及罚金只结算被选庄园，攻击设备属于当前庄园',async t=>{
 const f=fixture(t),holding=f.other.estateHoldings[0];Object.assign(holding.estate.security,{level:5,charges:2});holding.estate.rental.armed.chip=true;f.other.estate.rental.armed.chip=true;
 const rt=createRulesRuntime({now,random:()=>0});for(const p of [f.source,f.target,f.other])rt.api.saveProfile(p);
 const actor=rt.api.loadProfile(f.target.id),original=rt.api.loadProfile(f.other.id);actor.estate.rental.armed.escape=true;rt.api.saveProfile(actor);
 const radar=rt.api.stealRadarView({},actor,'crop'),index=radar.stealRadarScene.targets.findIndex(row=>row.id===f.other.id&&row.estateId===holding.id);assert.ok(index>=0);
 await rt.estateCommand('steal',actor,['crop','锁定',String(index+1)]);assert.equal(actor.estate.stealTargetHoldingId,holding.id);
 const money=actor.coins;await rt.estateCommand('steal',actor,['crop','目标']);let owner=rt.api.loadProfile(f.other.id);assert.equal(actor.coins,money);assert.equal(owner.coins,original.coins);assert.equal(owner.estateHoldings[0].estate.security.charges,1);assert.equal(owner.estateHoldings[0].estate.rental.armed.chip,undefined);assert.equal(owner.estate.rental.armed.chip,true);assert.equal(actor.estate.rental.armed.escape,undefined);
 await rt.estateCommand('steal',actor,['crop',f.other.id,'庄园',holding.id]);owner=rt.api.loadProfile(f.other.id);assert.ok(actor.coins<money);assert.equal(owner.coins-original.coins,money-actor.coins);assert.equal(owner.estate.security.charges,original.estate.security.charges);assert.equal(owner.estateHoldings[0].estate.farm.plots[0].stolen,0);
});
test('偷租冷却在攻击者各庄园共享且跨目标庄园仍生效，失败与重试不重复发钱',async t=>{
 const f=fixture(t),holding=f.other.estateHoldings[0];for(const {estate} of f.api.estateEntries(f.other))estate.estate.plots[0]={id:1,buildingId:'apt',stars:0,lastCollectTime:now-36000000,buildCost:1200,rentStolen:0};
 f.target.estateHoldings=[{id:'estate:attacker-second',name:'攻击者二号',estate:clone(f.target.estate)}];const root=clone(f.other.estate.estate.plots);
 const balance=f.target.coins;const args=['rent',f.other.id,'庄园',holding.id],r=await f.engine.run(f.target.id,'steal',args,{requestId:'holding-rent-once'});assert.match(r.message,/一键偷租成功/);const paid=f.target.coins;assert.ok(paid>balance);assert.deepEqual(f.other.estate.estate.plots,root);assert.ok(f.other.estateHoldings[0].estate.estate.plots[0].rentStolen>0);
 const replay=await f.engine.run(f.target.id,'steal',args,{requestId:'holding-rent-once'});assert.equal(replay.duplicate,true);assert.equal(f.target.coins,paid);
 await f.engine.run(f.target.id,'holdings',['切换','estate:attacker-second']);const blocked=await f.engine.run(f.target.id,'steal',['rent',f.other.id,'庄园','estate:'+f.other.id],{requestId:'holding-rent-cooldown'});assert.match(blocked.message,/冷却中/);assert.equal(f.target.coins,paid);assert.deepEqual(f.other.estate.estate.plots,root);
});
test('原QQ提及目标保留锁定操作和庄园定位，不把锁定误转发为偷窃，空编号拒绝',async()=>{
 const extensions=new Map(),configs=new Map(),storage=new Map(),replies=[];
 const ext={find:name=>extensions.get(name),new:name=>({name,cmdMap:{},storageGet:key=>storage.get(key)||'',storageSet:(key,value)=>storage.set(key,String(value))}),register:extension=>extensions.set(extension.name,extension),registerTask(){},newCmdItemInfo:()=>({}),newCmdExecuteResult:solved=>({solved})};
 for(const kind of ['Int','String','Bool','Option','Template','Float']){ext['register'+kind+'Config']=(extension,key,value)=>configs.set(key,value);ext['get'+kind+'Config']=(extension,key)=>configs.get(key);}
 const code=fs.readFileSync(path.join(__dirname,'../骰娘好感度小游戏合集2.js'),'utf8').replace(/\}\)\(\);\s*$/,'forwardEstateToWeb=async(ctx,msg,domain,args)=>{globalThis.forwarded={domain,args};return true;};globalThis.stealTest={handleSteal,newProfile};})();');
 const context=vm.createContext({seal:{ext,format:(ctx,text)=>text,replyToSender:(ctx,msg,text)=>replies.push(text),replyPerson(){}},console});new vm.Script(code).runInContext(context);
 const ctx={isPrivate:false,player:{userId:'QQ:mention-actor',name:'攻击者'},group:{groupId:'QQ-Group:mention'}},msg={sender:{userId:ctx.player.userId}},p=context.stealTest.newProfile(ctx.player.userId),cmdArgs={at:[{userId:'QQ:mention-target'}]};
 for(const args of [['锁定','@某人','庄园','estate:target-second'],['设定目标','@某人','庄园','estate:target-second']]){await context.stealTest.handleSteal(ctx,msg,args,p,'crop',cmdArgs);assert.deepEqual(clone(context.forwarded.args),['crop','锁定','QQ:mention-target','庄园','estate:target-second']);}
 await context.stealTest.handleSteal(ctx,msg,['@某人','庄园','estate:target-second'],p,'rent',cmdArgs);assert.deepEqual(clone(context.forwarded.args),['rent','QQ:mention-target','庄园','estate:target-second']);
 context.forwarded=null;await context.stealTest.handleSteal(ctx,msg,['QQ:mention-target','庄园',''],p,'crop',cmdArgs);assert.equal(context.forwarded,null);assert.match(replies.at(-1),/不能为空/);
});
test('庄园身份归属和私有情报进入同一事务，提交失败后重试恢复一次并保留邻居事件',async t=>{
 const f=fixture(t);mark(f);await f.engine.run(f.source.id,'equipment',['租用','oracle','1'],{requestId:'oracle-durable-buy'});const balance=f.source.coins+f.target.coins-500;
 f.fail(true);await assert.rejects(f.migrate('estate-durable-migrate'),/disk fault/);f.fail(false);const response=await f.migrate('estate-durable-migrate');assert.equal(response.duplicate,true);assert.equal(f.target.coins,balance);assert.equal(f.other.estate.stealTarget,f.target.id);
 const cache=JSON.parse(f.engine.shared().storage['aff.estate.oracleDossiers.v3']);assert.ok(cache.holdings['estate:'+f.source.id]);
 const restarted=createEstateEngine({...f.options,profiles:new Map(JSON.parse(fs.readFileSync(path.join(f.dir,'profiles.json'),'utf8')))});assert.equal(restarted.identityStatus(f.source.id).targetId,f.target.id);const other=await restarted.run(f.other.id,'security',['查看']);assert.equal(other.profile.estate.lastStealRent[f.target.id],now-1000);
});
