'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {createRulesRuntime}=require('../renderer/source_rules_runtime');
const source=fs.readFileSync(path.join(__dirname,'../骰娘好感度小游戏合集2.js'),'utf8').replace(/\}\)\(\);\s*$/,'globalThis.cycleApi={applyEstateIdentityMarkers,applyEstateSharedWorld,applyExternalEconomyResult,ensureBoundUserIdentity,resolvedMigratedIdentity,identityMigrationFailure};})();');
const key=id=>'aff.identity.migrated.v1:'+encodeURIComponent(id),profileKey=id=>'aff.profile.v1:'+encodeURIComponent(id);
function fixture(){
 const rt=createRulesRuntime({now:1791700000000,random:()=>.5});
 const a=rt.seedProfile({id:'QQ:cycle-keeper',name:'主账户'},{coins:150660,affection:85}),b=rt.seedProfile({id:'OpenQQ:401-cycle-old',name:'旧账户'},{coins:1000});
 const storage=rt.storage,extensions=new Map(),configs=new Map();
 const ext={find:n=>extensions.get(n),new:n=>({name:n,cmdMap:{},storageGet:k=>storage.get(k)||'',storageSet:(k,v)=>storage.set(k,String(v))}),register:e=>extensions.set(e.name,e),registerTask(){},newCmdItemInfo:()=>({}),newCmdExecuteResult:solved=>({solved})};
 for(const kind of ['Int','String','Bool','Option','Template','Float']){ext['register'+kind+'Config']=(e,k,v)=>{if(!configs.has(k))configs.set(k,v);};ext['get'+kind+'Config']=(e,k)=>configs.get(k);}
 const ctx=vm.createContext({seal:{ext,format:(c,t)=>t,replyToSender(){},replyPerson(){}},console});new vm.Script(source).runInContext(ctx);
 return {rt,a,b,storage,api:ctx.cycleApi,context:ctx};
}
test('纯QQ禁止将现存账户迁回已经指向自己的旧身份，所有资产和标记不变',()=>{
 const f=fixture();f.storage.set(profileKey(f.b.id),'');f.storage.set(key(f.b.id),f.a.id);
 const before=JSON.stringify([...f.storage]);assert.equal(f.rt.api.migrateUserIdentity(f.a.id,f.b.id),false);assert.equal(JSON.stringify([...f.storage]),before);
});
test('纯QQ目标已迁移到第三个账户时拒绝复活旧身份',()=>{
 const f=fixture();f.storage.set(key(f.b.id),'QQ:cycle-final');const before=JSON.stringify([...f.storage]);assert.equal(f.rt.api.migrateUserIdentity(f.a.id,f.b.id),false);assert.equal(JSON.stringify([...f.storage]),before);
});
test('后端回传的反向边不能覆盖本地保留账户或构造循环',()=>{
 const f=fixture();f.storage.set(key(f.a.id),f.b.id);const before=JSON.stringify([...f.storage]);assert.throws(()=>f.api.applyEstateIdentityMarkers({[f.b.id]:{targetId:f.a.id}}),/循环|迁移/);assert.equal(JSON.stringify([...f.storage]),before);
});
test('后端回传同批次两边循环时整批拒绝，不写前半条或删除档案',()=>{
 const f=fixture(),before=JSON.stringify([...f.storage]);assert.throws(()=>f.api.applyEstateIdentityMarkers({[f.a.id]:{targetId:f.b.id},[f.b.id]:{targetId:f.a.id}}),/循环|迁移/);assert.equal(JSON.stringify([...f.storage]),before);
});
test('世界回传的循环必须在权限、版本、费用或档案写入前拒绝',()=>{
 const f=fixture(),before=JSON.stringify([...f.storage]);assert.throws(()=>f.api.applyEstateSharedWorld({revision:123,financeAuthority:'source-v1',identities:{[f.a.id]:{targetId:f.b.id},[f.b.id]:{targetId:f.a.id}},fees:[{id:'must-not-charge',amount:100}]}),/循环|迁移/);assert.equal(JSON.stringify([...f.storage]),before);
});
test('合法多段迁移回传允许汇聚到现存末端，后续重放不改末端资产',()=>{
 const f=fixture(),final=f.rt.seedProfile({id:'QQ:cycle-final',name:'末端账户'},{coins:9123}),saved=f.storage.get(profileKey(final.id));
 const identities={[f.a.id]:{targetId:f.b.id},[f.b.id]:{targetId:final.id}};f.api.applyEstateIdentityMarkers(identities);assert.equal(f.api.resolvedMigratedIdentity(f.a.id),final.id);assert.equal(f.storage.get(profileKey(final.id)),saved);f.api.applyEstateIdentityMarkers(identities);assert.equal(f.storage.get(profileKey(final.id)),saved);
});
test('外部经济回传带循环时，档案和金币在世界预检之前不得写入',()=>{
 const f=fixture(),before=JSON.stringify([...f.storage]);assert.throws(()=>f.api.applyExternalEconomyResult({profile:{...f.a,coins:999999,syncVersion:1000},world:{revision:1000,identities:{[f.a.id]:{targetId:f.b.id},[f.b.id]:{targetId:f.a.id}}}}),/循环|迁移/);assert.equal(JSON.stringify([...f.storage]),before);
});
test('新自动绑定遇到本地迁出目标，在任何HTTP请求及意图写入之前拒绝',async()=>{
 const f=fixture();f.storage.set('aff.estate.remoteAuthority.v1','1');f.storage.set(key(f.a.id),f.b.id);
 f.context.SealOfficialQQIdentityBridge={resolveUserId:id=>id===f.b.id?f.a.id:id};let requests=0;f.context.fetch=async()=>{requests++;throw Error('must not submit');};
 const before=JSON.stringify([...f.storage]);await assert.rejects(f.api.ensureBoundUserIdentity({player:{userId:f.b.id}},{sender:{userId:f.b.id}}),/目标身份已迁移/);assert.equal(requests,0);assert.equal(JSON.stringify([...f.storage]),before);
});
