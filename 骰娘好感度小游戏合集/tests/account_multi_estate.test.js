'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createRulesRuntime}=require('../renderer/source_rules_runtime'),{createEstateEngine}=require('../renderer/estate_source_engine');
const clone=value=>JSON.parse(JSON.stringify(value)),initialNow=1791700000000;
function fixture(t){
 let now=initialNow,failSave=false;
 const runtime=createRulesRuntime({now,random:()=>.5}),api=runtime.api;
 const a=clone(runtime.seedProfile({id:'QQ:holding-a',name:'青禾'},{coins:1000000,syncVersion:1})),b=clone(runtime.seedProfile({id:'OpenQQ:holding-b',name:'海棠'},{coins:1000000,syncVersion:1}));
 a.estate.farm.plots[0].cropId='wheat';b.estate.farm.plots[0].cropId='potato';
 a.estate.farm.plots[0].matureTime=b.estate.farm.plots[0].matureTime=now+3600000;
 a.estate.warehouse={'优质小麦':2};b.estate.warehouse={'土豆':3};
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'account-holdings-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 function engineFor(p){const profiles=new Map([[p.id,p]]),options={profiles,dataDir:dir,clock:()=>now,random:()=>.5,save(){if(failSave)throw Error('test holding disk fault');fs.writeFileSync(path.join(dir,'profiles.json'),JSON.stringify([...profiles]));}};return {profiles,options,engine:createEstateEngine(options)};}
 return {runtime,api,a,b,dir,engineFor,now:()=>now,advance:ms=>now+=ms,failSave:value=>failSave=value};
}

test('两份占用庄园完整继承原20地块和2x2工厂，稳定ID、原矿脉与设备时间窗不改变',t=>{
 const f=fixture(t);
 for(const p of [f.a,f.b]){
  p.estate.farm.unlockedPlots=p.estate.ranch.unlockedPens=p.estate.estate.unlockedPlots=20;
  p.estate.farm.plots=Array.from({length:20},(_,i)=>({...p.estate.farm.plots[0],id:i+1}));
  p.estate.ranch.pens=Array.from({length:20},(_,i)=>({...p.estate.ranch.pens[0],id:i+1}));
  p.estate.estate.plots=Array.from({length:20},(_,i)=>({id:i+1,buildingId:'apt',stars:5,lastCollectTime:initialNow-10000,buildCost:3000}));
  p.estate.industry.machines={'1,1':{type:'assembler',size:'2x2',w:2,h:2,level:3,buffer:{iron_plate:7},outBuffer:{iron_gear:2},totalCost:6000},'2,1':{isPart:true,parent:'1,1'}};
  p.estate.industry.veinOverrides['6,6']={type:'iron_ore',name:'自定义铁矿',richness:777};
  p.estate.rental.buffs.fridge=initialNow+(p===f.a?10000:20000);p.estate.rental.windows.fridge=[[initialNow-1000,p.estate.rental.buffs.fridge]];
 }
 const before=clone([f.a,f.b]),p=clone(f.api.mergeProfiles(f.a,f.b,f.b.id,f.a.id)),entries=f.api.estateEntries(p);
 assert.equal(entries.length,2);assert.deepEqual(clone(entries.map(e=>e.id)),['estate:'+f.a.id,'estate:'+f.b.id]);
 for(let index=0;index<2;index++){
  const current=entries[index].estate,original=before[index].estate;
  assert.equal(current.farm.plots.length,20);assert.equal(current.estate.plots.length,20);
  assert.deepEqual(current.industry.machines,original.industry.machines);assert.deepEqual(current.rental.windows,original.rental.windows);
  for(const [x,y] of [[1,1],[6,6],[16,21],[30,30]])assert.deepEqual(clone(f.api.getIndustryVeinAt({...p,estate:current},x,y)),clone(f.api.getIndustryVeinAt(before[index],x,y)));
 }
 assert.deepEqual(clone([f.a,f.b]),before,'pure merger does not mutate original assets');
 f.api.saveProfile(p);const loaded=f.api.loadProfile(p.id);assert.equal(loaded.estateHoldings.length,1);assert.equal(loaded.estateHoldings[0].estate.industry.machines['1,1'].buffer.iron_plate,7);
});

test('QQ身份迁移不再拦截双设施，三次合并保留全部庄园，不生成新默认资产',t=>{
 const f=fixture(t);f.api.saveProfile(f.a);f.api.saveProfile(f.b);
 assert.equal(f.api.migrateUserIdentity(f.b.id,f.a.id),true);
 let p=f.api.loadProfile(f.a.id);assert.equal(f.api.estateEntries(p).length,2);assert.equal(f.api.jsonGet(f.api.profileKey(f.b.id),null),null);
 const c=clone(f.runtime.seedProfile({id:'QQ:holding-c',name:'山岚'},{coins:4000}));c.estate.ranch.pens[0].animalId='chicken';
 p=clone(f.api.mergeProfiles(p,c,c.id,p.id));assert.equal(f.api.estateEntries(p).length,3);
 const oldIds=f.api.estateEntries(p).map(e=>e.id),empty=f.api.loadProfile('QQ:empty-target');
 p=clone(f.api.mergeProfiles(empty,p,p.id,empty.id));assert.deepEqual(f.api.estateEntries(p).map(e=>e.id),oldIds);assert.equal(f.api.estateEntries(p).length,3);
 assert.equal(f.api.profileEstateInventory(p)['土豆'],3);assert.equal(f.api.profileEstateInventory(p)['优质小麦'],2);
});

test('切换后沿用原播种/收获/售卖与设备规则；同一钱包，采购限额和偷租冷却不能重置',async t=>{
 const f=fixture(t),epoch=f.api.getMarketState(initialNow).epoch;
 f.a.estate.marketBuyLimits={epoch,items:{'优质小麦':10}};f.b.estate.marketBuyLimits={epoch,items:{'优质小麦':15}};
 f.a.estate.lastStealRent={'QQ:neighbour':initialNow-1000};f.b.estate.lastStealRent={'QQ:neighbour':initialNow-500};
 const p=clone(f.api.mergeProfiles(f.a,f.b,f.b.id,f.a.id)),g=f.engineFor(p),run=(domain,args,id)=>g.engine.run(p.id,domain,args,{requestId:id});
 let result=await run('holdings',['切换','estate:'+f.b.id],'switch-estate-b');assert.equal(result.profile.estateHoldingId,'estate:'+f.b.id);assert.equal(result.profile.estate.farm.plots[0].cropId,'potato');
 const paid=result.profile.coins;await run('market',['买入','wheat','5'],'holding-buy-five');assert.ok(p.coins<paid);assert.equal(p.estate.marketBuyLimits.items['优质小麦'],30);
 await run('holdings',['切换','estate:'+f.a.id],'switch-estate-a');const balance=p.coins;result=await run('market',['买入','wheat','1'],'holding-buy-denied');assert.equal(result.rejected,true);assert.equal(p.coins,balance);assert.equal(p.estate.marketBuyLimits.items['优质小麦'],30);assert.equal(p.estate.lastStealRent['QQ:neighbour'],initialNow-500);
 await run('farm',['播种','2','wheat'],'holding-plant-a');assert.equal(p.estate.farm.plots[1].cropId,'wheat');assert.equal(p.estateHoldings[0].estate.farm.plots[1].cropId,'');
 f.advance(7200000);await run('farm',['收获','2'],'holding-harvest-a');const held=p.estate.warehouse['优质小麦'];assert.ok(held>2);
 await run('holdings',['切换','estate:'+f.b.id],'switch-estate-b-again');assert.equal(p.estate.warehouse['优质小麦'],5);await run('warehouse',['出售','土豆','1'],'holding-sell-potato');assert.equal(p.estate.warehouse['土豆'],2);
 await run('holdings',['切换','estate:'+f.a.id],'switch-estate-a-again');assert.equal(p.estate.warehouse['优质小麦'],held);
 const count=f.api.estateEntries(p).length;result=await run('holdings',['切换','estate:somebody-else'],'holding-invalid');assert.equal(result.rejected,true);assert.equal(f.api.estateEntries(p).length,count);assert.equal(p.estateHoldingId,'estate:'+f.a.id);
});

test('未选中的庄园继续执行原机器人、返还舱和工业产线规则；切换不会重复收获',async t=>{
 const f=fixture(t);
 for(const p of [f.a,f.b]){
  Object.assign(p.estate.farm.plots[0],{cropId:'wheat',plantTime:initialNow-30000,matureTime:initialNow+1000,yield:5,seedCost:100,climateProcessed:true});
  Object.assign(p.estate.rental,{robotAfter:initialNow,armed:{robot:true},buffs:{rebate:initialNow+60000},windows:{rebate:[[initialNow-1000,initialNow+60000]]}});
 }
 // Build identical real source production lines under each original owner.
 for(const p of [f.a,f.b]){
  p.estate.industry.veinOverrides['1,1']={type:'iron_ore',name:'铁矿石',richness:50000};
  for(const args of [['建造','miner','A1','>'],['建造','conveyor','B1','>'],['建造','smelter','C1','>'],['配方','C1','iron_plate'],['建造','exporter','D1'],['建造','solar_panel','A3'],['建造','solar_panel','B3']])await f.runtime.estateCommand('industry',p,args);
 }
 const base=[clone(f.a),clone(f.b)],merged=clone(f.api.mergeProfiles(f.a,f.b,f.b.id,f.a.id)),g=f.engineFor(merged);f.advance(15000);
 let expected=base,entries;
 for(let step=0;step<8;step++){
  f.advance(60000);expected=expected.map(original=>{const r=createRulesRuntime({now:f.now(),random:()=>.5});r.storage.set(r.api.profileKey(original.id),JSON.stringify(original));return clone(r.api.loadProfile(original.id));});
  await g.engine.run(merged.id,null,[]);entries=f.api.estateEntries(merged);
  for(let i=0;i<2;i++)assert.deepEqual(clone(entries[i].estate.industry.stats),expected[i].estate.industry.stats);
 }
 for(let i=0;i<2;i++){assert.equal(entries[i].estate.farm.plots[0].cropId,'');assert.deepEqual(clone(entries[i].estate.warehouse),expected[i].estate.warehouse);assert.equal(entries[i].estate.rental.armed.robot,undefined);assert.ok(entries[i].estate.industry.stats.totalProduced.iron_plate>0);}
 assert.equal(merged.coins,expected[0].coins+expected[1].coins-Number(f.runtime.configs.get('初始游戏币')));
 const warehouses=clone(entries.map(e=>e.estate.warehouse));await g.engine.run(merged.id,'holdings',['切换',entries[1].id]);entries=f.api.estateEntries(merged);assert.deepEqual(clone(entries.map(e=>e.estate.warehouse)),warehouses.reverse());
});

test('切换与资产持久提交能故障恢复、去重；荣誉与全服库存包含未选庄园且不重复计入',async t=>{
 const f=fixture(t);f.a.estate.farm.totalHarvests=7;f.b.estate.farm.totalHarvests=13;f.a.estate.ranch.totalHarvests=3;f.b.estate.ranch.totalHarvests=4;
 f.a.estate.estate.totalRentCollected=1000;f.b.estate.estate.totalRentCollected=2000;
 const p=clone(f.api.mergeProfiles(f.a,f.b,f.b.id,f.a.id)),g=f.engineFor(p),events=[];g.engine.subscribe(event=>events.push(event));
 f.api.saveProfile(p);assert.deepEqual(clone(f.api.getAllPlayersInventory()),{'优质小麦':2,'土豆':3});
 const progress=()=>f.api.getMilestoneProgress(p,'estate_nature_pastoral').conditions.find(c=>c.id==='harvest_count').current;
 assert.equal(progress(),27);const target=p.estateHoldings[0].id;
 f.failSave(true);await assert.rejects(g.engine.run(p.id,'holdings',['切换',target],{requestId:'holding-failed-commit'}),/disk fault/);assert.ok(fs.existsSync(path.join(f.dir,'estate_transaction_pending.json')));f.failSave(false);
 const response=await g.engine.run(p.id,'holdings',['切换',target],{requestId:'holding-failed-commit'});assert.equal(response.duplicate,true);assert.equal(p.estateHoldingId,target);assert.equal(events[0].domain,'recovery');assert.equal(progress(),27);
 const profiles=new Map(JSON.parse(fs.readFileSync(path.join(f.dir,'profiles.json'),'utf8'))),restarted=createEstateEngine({...g.options,profiles});
 const restored=await restarted.run(p.id,null,[]);assert.equal(restored.profile.estateHoldingId,target);assert.equal(restored.state.holdings.length,2);assert.equal(restored.profile.coins,response.profile.coins);assert.equal(f.api.profileEstateInventory(restored.profile)['土豆'],3);
 const snapshot=clone(restored.profile);snapshot.syncVersion--;snapshot.estateHoldingId='estate:'+f.a.id;
 const stable=await restarted.run(p.id,'holdings',['查看'],{incoming:snapshot});assert.equal(stable.profile.estateHoldingId,target);
});
