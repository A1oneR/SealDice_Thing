'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createRulesRuntime}=require('../renderer/source_rules_runtime'),{createEstateEngine}=require('../renderer/estate_source_engine');
const clone=v=>JSON.parse(JSON.stringify(v));
function fixture(t){
 let now=Date.UTC(2026,9,10,4),roll=.5;const dir=fs.mkdtempSync(path.join(os.tmpdir(),'estate-multi-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const r=createRulesRuntime({now,random:()=>roll}),owner=clone(r.seedProfile({id:'QQ:multi-owner',name:'守园人'},{coins:100000,syncVersion:1})),thief=clone(r.seedProfile({id:'QQ:multi-thief',name:'潜入者'},{coins:100000,syncVersion:1}));
 const profiles=new Map([[owner.id,owner],[thief.id,thief]]),options={profiles,dataDir:dir,clock:()=>now,random:()=>roll,save(){fs.writeFileSync(path.join(dir,'profiles.json'),JSON.stringify([...profiles]));}},engine=createEstateEngine(options);
 return {owner,thief,profiles,engine,options,dir,now:()=>now,advance:ms=>now+=ms,setRoll:n=>roll=n,run:(p,domain,args)=>engine.run(p.id,domain,args)};
}
async function sourceReference(f,domain,args){
 const r=createRulesRuntime({now:f.now(),random:()=>.5});const registry={ids:[],names:{}};
 for(const p of f.profiles.values()){r.storage.set(r.api.profileKey(p.id),JSON.stringify(p));registry.ids.push(p.id);registry.names[p.id]=p.name;}r.storage.set('aff.registry.v1',JSON.stringify(registry));
 const p=r.api.loadProfile(f.thief.id,f.thief.name);await r.estateCommand(domain,p,args);r.api.saveProfile(p);return {thief:p,owner:r.profile(f.owner.id)};
}
test('八级安保签约使用原价目表和10次合同，余额不足不刷新合同',async t=>{
 const f=fixture(t),r=createRulesRuntime();for(const guard of r.api.SECURITY_DEF){const before=f.owner.coins;const result=await f.run(f.owner,'security',['雇佣',String(guard.level)]);assert.equal(result.profile.coins,before-guard.hireCost);assert.equal(result.state.security.charges,10);assert.equal(result.state.security.level,guard.level);}
 f.owner.coins=0;const security=clone(f.owner.estate.security);await f.run(f.owner,'security',['雇佣','1']);assert.deepEqual(f.owner.estate.security,security);assert.equal(f.owner.coins,0);
});
test('偷菜更新两人档案，重复及并发不会再次偷同轮作物，重启保留结果',async t=>{
 const f=fixture(t);await f.run(f.owner,'farm',['播种','1','wheat']);f.advance(3600000);const expected=await sourceReference(f,'steal',['crop',f.owner.id]);const first=await f.run(f.thief,'steal',['crop',f.owner.id]);
 assert.equal(f.thief.estate.warehouse['优质小麦'],1);assert.equal(f.owner.estate.farm.plots[0].stolen,1);assert.deepEqual(f.owner.estate.farm,expected.owner.estate.farm);assert.deepEqual(f.thief.estate.warehouse,clone(expected.thief.estate.warehouse));assert.ok(f.owner._dirty);assert.ok(f.thief._dirty);
 await Promise.all([f.run(f.thief,'steal',['crop',f.owner.id]),f.run(f.thief,'steal',['crop',f.owner.id])]);assert.equal(f.owner.estate.farm.plots[0].stolen,1);assert.equal(f.thief.estate.warehouse['优质小麦'],1);
 const profiles=new Map(JSON.parse(fs.readFileSync(path.join(f.dir,'profiles.json'),'utf8'))),engine=createEstateEngine({...f.options,profiles});await engine.run(f.thief.id,'steal',['crop',f.owner.id]);assert.equal(profiles.get(f.owner.id).estate.farm.plots[0].stolen,1);assert.equal(profiles.get(f.thief.id).estate.warehouse['优质小麦'],1);
 assert.equal(first.profile.id,f.thief.id);assert.doesNotMatch(JSON.stringify(first),/"profiles"/);
});
test('原安保抓捕扣一次次数，罚款从小偷转入主人，失败不产出库存',async t=>{
 const f=fixture(t);await f.run(f.owner,'farm',['播种','1','wheat']);await f.run(f.owner,'security',['雇佣','8']);f.advance(3600000);f.setRoll(0);
 const before=[f.owner.coins,f.thief.coins];const result=await f.run(f.thief,'steal',['crop',f.owner.id]);assert.match(result.message,/被抓/);assert.equal(f.owner.estate.security.charges,9);assert.equal(f.owner.estate.farm.plots[0].stolen,0);assert.equal(f.thief.estate.warehouse['优质小麦'],undefined);
 assert.ok(f.owner.coins>before[0]);assert.equal(f.owner.coins+f.thief.coins,before[0]+before[1]);assert.equal(before[1]-f.thief.coins,f.owner.coins-before[0]);
});
test('偷租按原8小时冷却与50%保护底线，余额与主人租金状态共同落盘',async t=>{
 const f=fixture(t);await f.run(f.owner,'housing',['建造','1','apt']);f.advance(3*3600000);const expected=await sourceReference(f,'steal',['rent',f.owner.id]),before=f.thief.coins;
 const result=await f.run(f.thief,'steal',['rent',f.owner.id]);assert.ok(f.thief.coins>before,result.message);assert.equal(f.thief.coins,expected.thief.coins);assert.deepEqual(f.owner.estate.estate,expected.owner.estate.estate);
 const balance=f.thief.coins,stolen=f.owner.estate.estate.plots[0].rentStolen;await f.run(f.thief,'steal',['rent',f.owner.id]);assert.equal(f.thief.coins,balance);assert.equal(f.owner.estate.estate.plots[0].rentStolen,stolen);
});
test('可信QQ快照导入未登录目标；旧版本快照不能覆盖较新被盗记录',async t=>{
 const f=fixture(t),other=clone(f.owner);other.id='OpenQQ:other';other.name='从未网页登录';other.syncVersion=5;
 await f.run(f.owner,'farm',['播种','1','wheat']);other.estate=clone(f.owner.estate);f.advance(3600000);
 await f.engine.run(f.thief.id,'steal',['crop',other.id],{snapshot:{profiles:[other]}});assert.equal(f.profiles.get(other.id).estate.farm.plots[0].stolen,1);
 await f.engine.run(f.thief.id,'steal',['crop',other.id],{snapshot:{profiles:[other]}});assert.equal(f.profiles.get(other.id).estate.farm.plots[0].stolen,1);assert.equal(f.thief.estate.warehouse['优质小麦'],1);
 const radar=await f.run(f.thief,'steal',['crop']);assert.ok(radar.view.stealRadarScene.targets.some(p=>p.id===other.id));assert.doesNotMatch(JSON.stringify(radar.view),/warehouseLots|stealTarget|"loan"|"bounty"/);
});
test('专属守卫设置保存且正确防注入，自身不能成为偷窃目标',async t=>{
 const f=fixture(t);await f.run(f.owner,'security',['自定义','名称','守园机甲']);assert.equal(f.owner.estate.security.custom.name,'守园机甲');await f.run(f.owner,'security',['自定义','失败','[CQ:at,qq=all]']);assert.equal(f.owner.estate.security.custom.failure,'');
 const coins=f.thief.coins;const result=await f.run(f.thief,'steal',['crop',f.thief.id]);assert.match(result.message,/不能偷自己/);assert.equal(f.thief.coins,coins);assert.equal(f.thief.estate.stealTarget,'');
});
