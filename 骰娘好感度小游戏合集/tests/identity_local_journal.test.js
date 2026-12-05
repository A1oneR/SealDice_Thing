'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createRulesRuntime}=require('../renderer/source_rules_runtime');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const nativeSource=fs.readFileSync(path.join(__dirname,'../骰娘好感度小游戏合集2.js'),'utf8').replace(/\}\)\(\);\s*$/,'globalThis.journalApi={loadProfile,migrateUserIdentity,jsonGet,profileKey,recoverySessionKey,roomKey};})();');
function reloadNative(storage){
 const extensions=new Map(),configs=new Map(),ext={find:name=>extensions.get(name),new:(name,author,version)=>({name,author,version,cmdMap:{},storageGet:key=>storage.get(key)||'',storageSet:(key,value)=>storage.set(key,String(value))}),register:e=>extensions.set(e.name,e),newCmdItemInfo:()=>({}),newCmdExecuteResult:solved=>({solved}),registerTask(){}};
 for(const kind of ['Int','String','Bool','Option','Template','Float']){ext['register'+kind+'Config']=(e,key,value)=>{if(!configs.has(key))configs.set(key,value);};ext['get'+kind+'Config']=(e,key)=>configs.get(key);}
 const math=Object.create(Math);math.random=()=>.5;
 const context=vm.createContext({seal:{ext,format:(ctx,text)=>text,replyToSender(){},replyPerson(){}},console,Math:math,Date:class extends Date{constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}}});
 new vm.Script(nativeSource).runInContext(context,{timeout:10000});return context.journalApi;
}
const clone=v=>JSON.parse(JSON.stringify(v)),now=1791700000000,journal='aff.identity.pending.v1';
function fixture(){const rt=createRulesRuntime({now,random:()=>.5}),a=clone(rt.seedProfile({id:'QQ:journal-source',name:'旧用户'},{coins:8000,syncVersion:1})),b=clone(rt.seedProfile({id:'QQ:journal-target',name:'临时用户'},{coins:2000,syncVersion:1}));
 a.estate.farm.plots[0].cropId='wheat';b.estate.ranch.pens[0].animalId='chicken';a.logaiModelQuotas={deepseek:3};b.logaiModelQuotas={deepseek:2};rt.api.saveProfile(a);rt.api.saveProfile(b);
 rt.api.jsonSet(rt.api.roomKey('demon','private:'+a.id),{ownerId:a.id,players:[{id:a.id,name:a.name,hand:[7,8]}],status:'playing'});
 rt.api.jsonSet(rt.api.recoverySessionKey(b.id),{sourceId:a.id,sourceName:a.name,code:'4321',expireAt:now+10000});
 const completion={registered:true,name:a.name,recoveryKey:rt.api.recoverySessionKey(b.id),logName:a.name};return {rt,a,b,completion};}
test('纯QQ迁移的每个KV写入边界发生中断，下一次读取重放最终写入，不二次合并',()=>{
 const control=fixture(),original=control.rt.storage.set;let plan;
 control.rt.storage.set=function(key,value){if(key===journal&&value)plan=JSON.parse(value);return original.call(this,key,value);};assert.equal(control.rt.api.migrateUserIdentity(control.a.id,control.b.id,control.completion),true);const expected=clone(control.rt.api.loadProfile(control.b.id));assert.ok(plan.writes.length>=5);
 for(let boundary=0;boundary<=plan.writes.length;boundary++){
  const f=fixture(),set=f.rt.storage.set;let writes=0,faulted=false;
  f.rt.storage.set=function(key,value){const pending=this.get(journal);if(!faulted&&pending&&key!==journal){if(writes++===boundary){faulted=true;set.call(this,key,value);throw Error('interrupted final KV write');}}else if(!faulted&&pending&&key===journal&&!value&&boundary===plan.writes.length){faulted=true;throw Error('interrupted journal removal');}return set.call(this,key,value);};
  assert.throws(()=>f.rt.api.migrateUserIdentity(f.a.id,f.b.id,f.completion),/interrupted/);assert.equal(faulted,true);assert.ok(f.rt.storage.get(journal));f.rt.storage.set=set;
  const restored=f.rt.api.loadProfile(f.b.id);assert.equal(restored.coins,expected.coins);assert.equal(restored.name,expected.name);assert.equal(restored.logaiModelQuotas.deepseek,5);assert.equal(f.rt.api.estateEntries(restored).length,2);
  assert.equal(f.rt.api.jsonGet(f.rt.api.profileKey(f.a.id),null),null);assert.equal(f.rt.api.jsonGet(f.rt.api.recoverySessionKey(f.b.id),null),null);assert.equal(f.rt.api.jsonGet('aff.identity.migration_logs.v1',[]).length,1);
  const room=f.rt.api.jsonGet(f.rt.api.roomKey('demon','private:'+f.b.id),null);assert.equal(room.players[0].id,f.b.id);assert.deepEqual(clone(room.players[0].hand),[7,8]);assert.equal(f.rt.storage.get(journal),'');
  assert.equal(f.rt.api.migrateUserIdentity(f.a.id,f.b.id,f.completion),false);assert.equal(f.rt.api.loadProfile(f.b.id).coins,expected.coins);
 }
});
test('迁移日志未保存不改任何资产，日志已保存但返回失败仍可恢复；超限预检无日志',()=>{
 for(const durable of [false,true]){
  const f=fixture(),before=JSON.stringify([...f.rt.storage]),set=f.rt.storage.set;let failed=false;
  f.rt.storage.set=function(key,value){if(!failed&&key===journal&&value){failed=true;if(durable)set.call(this,key,value);throw Error('journal result lost');}return set.call(this,key,value);};
  assert.throws(()=>f.rt.api.migrateUserIdentity(f.a.id,f.b.id,f.completion),/journal result/);f.rt.storage.set=set;
  if(!durable){assert.equal(JSON.stringify([...f.rt.storage]),before);assert.equal(f.rt.api.migrateUserIdentity(f.a.id,f.b.id,f.completion),true);}
  assert.equal(f.rt.api.loadProfile(f.b.id).coins,9500);assert.equal(f.rt.api.jsonGet(f.rt.api.profileKey(f.a.id),null),null);
 }
 const f=fixture();f.a.coins=f.b.coins=2000000000;f.rt.api.saveProfile(f.a);f.rt.api.saveProfile(f.b);const before=JSON.stringify([...f.rt.storage]);assert.equal(f.rt.api.migrateUserIdentity(f.a.id,f.b.id),false);assert.equal(JSON.stringify([...f.rt.storage]),before);assert.equal(f.rt.storage.get(journal)||'','');
});
test('纯QQ迁移写入中断后重新加载原插件，启动读取完成日志，不重建旧账户或重复继承',()=>{
 for(const boundary of [0,1,5,1000]){
  const f=fixture(),set=f.rt.storage.set;let writes=0,faulted=false;
  f.rt.storage.set=function(key,value){if(!faulted&&this.get(journal)&&(key!==journal&&writes++===boundary||key===journal&&!value&&boundary===1000)){faulted=true;if(key!==journal)set.call(this,key,value);throw Error('native reload interruption');}return set.call(this,key,value);};
  assert.throws(()=>f.rt.api.migrateUserIdentity(f.a.id,f.b.id,f.completion),/native reload interruption/);assert.equal(faulted,true);
  const disk=new Map([...f.rt.storage]),api=reloadNative(disk),restored=api.loadProfile(f.b.id);
  assert.equal(restored.coins,9500);assert.equal(restored.logaiModelQuotas.deepseek,5);assert.equal(restored.estateHoldings.length,1);assert.equal(restored.registered,true);assert.equal(restored.name,f.a.name);
  assert.equal(api.jsonGet(api.profileKey(f.a.id),null),null);assert.equal(api.jsonGet(api.recoverySessionKey(f.b.id),null),null);assert.equal(api.jsonGet('aff.identity.migration_logs.v1',[]).length,1);assert.equal(disk.get(journal),'');
  assert.equal(api.migrateUserIdentity(f.a.id,f.b.id,f.completion),false);const room=api.jsonGet(api.roomKey('demon','private:'+f.b.id),null);assert.equal(room.players[0].id,f.b.id);assert.deepEqual(clone(room.players[0].hand),[7,8]);
 }
});
test('管理员迁移补齐空档案昵称，并保留目标已有昵称',async()=>{
 for(const targetName of ['', '已注册的新昵称']){
  const rt=createRulesRuntime({now,random:()=>.5}),source=rt.seedProfile({id:'QQ:empty-name-source',name:'来源昵称'},{coins:1000}),target=rt.seedProfile({id:'QQ:empty-name-target',name:targetName},{coins:1000});
  const actor=rt.seedProfile({id:'QQ:empty-name-admin',name:'管理员'});
  await rt.accountCommand(actor,['迁移',source.id,target.id],{privilegeLevel:100},'admin');
  const result=rt.api.loadProfile(target.id);assert.equal(result.registered,true);assert.equal(result.name,targetName||source.name);assert.equal(rt.profile(source.id),null);
 }
});
