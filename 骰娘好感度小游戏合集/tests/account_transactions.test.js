'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createRulesRuntime}=require('../renderer/source_rules_runtime'),{createEstateEngine}=require('../renderer/estate_source_engine');
const clone=value=>JSON.parse(JSON.stringify(value));
function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'account-transaction-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const rt=createRulesRuntime({now:1791700000000,random:()=>.5});
 const source=clone(rt.seedProfile({id:'OpenQQ:old-source',name:'青禾'},{coins:8000,syncVersion:4}));source.estate.warehouse={'优质小麦':4};source.estate.farm.plots[0].cropId='wheat';
 const target=clone(rt.seedProfile({id:'OpenQQ:new-target',name:'临时'},{coins:2000,syncVersion:2}));target.estate.warehouse={'土豆':3};target.estate.ranch.pens[0].animalId='chicken';
 const admin=clone(rt.seedProfile({id:'QQ:master',name:'管理员'},{coins:1000,syncVersion:1})),profiles=new Map([source,target,admin].map(p=>[p.id,p]));let fail=false;
 const options={profiles,dataDir:dir,clock:()=>1791700000000,random:()=>.5,save(){if(fail)throw Error('injected account save fault');fs.writeFileSync(path.join(dir,'profiles.json'),JSON.stringify([...profiles]));}};
 const engine=createEstateEngine(options);let sequence=0;
 const command=(id,args,extra={})=>engine.run(id,'account',args,{trustedPlugin:true,requestId:'account-test-'+(++sequence),qqContext:{privilegeLevel:100},...extra});
 return {rt,source,target,admin,profiles,engine,command,options,dir,fail:value=>fail=value};
}
test('注册与找回沿用原规则，验证码仅存私有账本，确认不被旧对象覆盖',async t=>{
 const f=fixture(t),fresh=clone(f.rt.api.loadProfile('QQ:fresh'));f.profiles.set(fresh.id,fresh);
 const staged=await f.command(fresh.id,['register','青禾']);assert.match(staged.view.title,/历史档案/);
 assert.equal(f.profiles.get(fresh.id).registered,false);
 const key=f.rt.api.recoverySessionKey(fresh.id),disk=JSON.parse(fs.readFileSync(path.join(f.dir,'estate_rules_world.json'),'utf8'));
 const code=JSON.parse(disk.accountSessions[key]).code;assert.ok(code);assert.equal(Object.hasOwn(f.engine.shared().storage,key),false);assert.equal(Object.hasOwn(f.engine.shared(),'accountSessions'),false);
 const wrong=await f.command(fresh.id,['confirm','0000']);assert.equal(wrong.rejected,true);assert.ok(f.profiles.has(f.source.id));
 const result=await f.command(fresh.id,['confirm',code],{requestId:'account-confirm-recover'});
 assert.equal(result.profile.coins,8000);assert.equal(result.profile.name,'青禾');assert.equal(result.profile.estate.warehouse['优质小麦'],4);assert.equal(f.profiles.has(f.source.id),false);assert.equal(f.engine.identityStatus(f.source.id).targetId,fresh.id);
 assert.equal(f.engine.sessionEpoch(fresh.id),1);assert.equal(f.engine.sessionEpoch(f.source.id),1);
 const duplicate=await f.command(fresh.id,['confirm',code],{requestId:'account-confirm-recover'});assert.equal(duplicate.duplicate,true);assert.equal(duplicate.profile.coins,8000);
 assert.equal(JSON.parse(fs.readFileSync(path.join(f.dir,'estate_rules_world.json'),'utf8')).accountSessions[key],undefined);
});
test('管理员合并迁移完整双庄园、新目标及来源为操作者时不重建旧档案',async t=>{
 const f=fixture(t),result=await f.command(f.source.id,['admin','迁移',f.source.id,f.target.id]);
 assert.equal(result.actorRemoved,true);assert.equal(result.profile,null);assert.equal(f.profiles.has(f.source.id),false);
 const target=f.profiles.get(f.target.id);assert.equal(target.coins,9500);assert.equal(f.rt.api.estateEntries(target).length,2);assert.equal(f.rt.api.profileEstateInventory(target)['优质小麦'],4);
 const next=await f.command(f.admin.id,['admin','迁移',f.target.id,'QQ:new-created']);assert.equal(next.profile.id,f.admin.id);assert.equal(f.profiles.get('QQ:new-created').coins,9500);assert.equal(f.profiles.has(f.target.id),false);
 assert.equal(f.engine.sessionEpoch(f.target.id),2);
});
test('来源墓碑拒绝高版本旧快照、旧指令，重启后保持；无效迁移不改KV',async t=>{
 const f=fixture(t),snapshot=clone(f.source);
 await f.command(f.admin.id,['admin','迁移',f.source.id,f.target.id]);
 snapshot.syncVersion=99999;f.engine.adopt({profiles:[snapshot],storage:{},inventory:{},inventoryBaseline:{}});
 assert.equal(f.profiles.has(snapshot.id),false);
 await assert.rejects(f.engine.run(snapshot.id,'market',[''],{incoming:snapshot,trustedPlugin:true,requestId:'account-stale-source'}),/已迁移/);
 const diskProfiles=new Map(JSON.parse(fs.readFileSync(path.join(f.dir,'profiles.json'),'utf8'))),restarted=createEstateEngine({...f.options,profiles:diskProfiles,save(){}});assert.equal(restarted.identityStatus(snapshot.id).targetId,f.target.id);
 const rt=createRulesRuntime();const before=JSON.stringify([...rt.storage]);assert.equal(rt.api.migrateUserIdentity('QQ:absent','QQ:new'),false);assert.equal(JSON.stringify([...rt.storage]),before);
});
test('迁移和消费凭据同事务继承，目标可退款且不能重复返款',async t=>{
 const f=fixture(t);await f.engine.run(f.source.id,'sdk',['pay','300'],{requestId:'account-payment-300'});
 await f.command(f.admin.id,['admin','迁移',f.source.id,f.target.id]);assert.equal(f.profiles.get(f.target.id).coins,9200);
 await f.engine.run(f.target.id,'sdk',['refund','account-payment-300'],{requestId:'account-refund-300'});assert.equal(f.profiles.get(f.target.id).coins,9500);
 const duplicate=await f.engine.run(f.target.id,'sdk',['refund','account-payment-300'],{requestId:'account-refund-300'});assert.equal(duplicate.duplicate,true);assert.equal(f.profiles.get(f.target.id).coins,9500);
 await assert.rejects(f.engine.run(f.target.id,'sdk',['refund','account-payment-300'],{requestId:'account-second-refund'}),/不能再次退款/);
});
test('迁移预检保护共同房间和余额上限，失败不留下墓碑或改动资产',async t=>{
 const f=fixture(t),key=f.rt.api.roomKey('blackjack','QQ-Group:shared');f.engine.adopt({storage:{[key]:JSON.stringify({players:[{id:f.source.id},{id:f.target.id}],status:'playing'})}});
 const before=clone([...f.profiles]);await assert.rejects(f.command(f.admin.id,['admin','迁移',f.source.id,f.target.id]),/同一房间/);assert.deepEqual([...f.profiles],before);assert.equal(f.engine.identityStatus(f.source.id),null);
 const g=fixture(t);g.profiles.get(g.source.id).coins=2000000000;g.profiles.get(g.target.id).coins=2000000000;
 await assert.rejects(g.command(g.admin.id,['admin','迁移',g.source.id,g.target.id]),/账户上限/);assert.ok(g.profiles.has(g.source.id));
});
test('持久提交失败下一指令恢复同一迁移，已删除的来源操作者可重取回执',async t=>{
 const f=fixture(t),args=['admin','迁移',f.source.id,f.target.id],requestId='account-migration-durable';f.fail(true);
 await assert.rejects(f.command(f.source.id,args,{requestId}),/save fault/);assert.ok(fs.existsSync(path.join(f.dir,'estate_transaction_pending.json')));
 f.fail(false);const replay=await f.command(f.source.id,args,{requestId});assert.equal(replay.duplicate,true);assert.equal(replay.actorRemoved,true);assert.equal(f.profiles.has(f.source.id),false);assert.equal(f.profiles.get(f.target.id).coins,9500);assert.equal(fs.existsSync(path.join(f.dir,'estate_transaction_pending.json')),false);
});
