'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createRulesRuntime}=require('../renderer/source_rules_runtime');
const {createEstateEngine,normalize}=require('../renderer/estate_source_engine');
const clone=v=>JSON.parse(JSON.stringify(v));
let sunny=Date.UTC(2026,9,9,4);
while(createRulesRuntime({now:sunny}).api.getMarketState(sunny).weather.id!=='sunny')sunny+=1800000;
function fixture(coins=100000) {
  let now=sunny;const dir=fs.mkdtempSync(path.join(os.tmpdir(),'estate-rules-test-'));
  const runtime=createRulesRuntime({now,random:()=>0.5}),p=clone(runtime.seedProfile({id:'estate-test',name:'庄园测试'},{coins,affection:100,syncVersion:1}));
  const profiles=new Map([[p.id,p]]), options={profiles,save(){},dataDir:dir,clock:()=>now,random:()=>0.5};
  const engine=createEstateEngine(options);
  return {p,profiles,dir,engine,options,setTime:t=>now=t,getTime:()=>now,run:(domain,args)=>engine.run(p.id,domain,args)};
}
test('初始化使用原档案三农田三兽栏一地皮，不赠送网页示例资产',()=>{
  const p={coins:0,estate:{farms:[{ripe:true,yield:999}],houses:[{value:99999}],pendingRent:9999}};normalize(p);
  assert.equal(p.coins,0);assert.equal(p.estate.farm.unlockedPlots,3);assert.equal(p.estate.ranch.unlockedPens,3);assert.equal(p.estate.estate.unlockedPlots,1);
  assert.ok(p.estate.farm.plots.every(p=>!p.cropId));assert.deepEqual(p.estate.warehouse,{});assert.equal(p.estateWebLegacy.pendingRent,9999);assert.equal(p.estate.houses,undefined);
});
test('网页播种与原插件直接执行具有相同扣款、时间、产量和成本',async()=>{
  const f=fixture(),base=clone(f.p),reference=createRulesRuntime({now:f.getTime(),random:()=>0.5});
  reference.storage.set(reference.api.profileKey(base.id),JSON.stringify(base));const local=reference.api.loadProfile(base.id,base.name);
  await reference.estateCommand('farm',local,['播种','1','wheat']);const web=await f.run('farm',['播种','1','wheat']);
  assert.equal(web.profile.coins,local.coins);assert.deepEqual(web.profile.estate.farm,clone(local.estate.farm));
});
test('未成熟收获不产出；指定地块收获不影响其他地块；重复收获不复制物资',async()=>{
  const f=fixture();await f.run('farm',['播种','一键','wheat']);const mature=f.p.estate.farm.plots[0].matureTime;
  await f.run('farm',['收获','1']);assert.deepEqual(f.p.estate.warehouse,{});
  f.setTime(mature);await f.run('farm',['收获','1']);const count=f.p.estate.warehouse['优质小麦'];assert.ok(count>0);assert.equal(f.p.estate.farm.plots[0].cropId,'');assert.equal(f.p.estate.farm.plots[1].cropId,'wheat');
  await f.run('farm',['收获','1']);assert.equal(f.p.estate.warehouse['优质小麦'],count);
  const lot=f.p.estate.warehouseLots['优质小麦'][0];assert.equal(lot.source,'self');assert.ok(lot.cost>0);assert.equal(lot.storedAt,mature);
});
test('开垦使用递增费用，余额不足无扣款，上限二十块',async()=>{
  const f=fixture(99),old=f.p.coins;await f.run('farm',['开垦']);assert.equal(f.p.coins,old);assert.equal(f.p.estate.farm.unlockedPlots,3);
  f.p.coins=100000;await f.run('farm',['开垦']);assert.equal(f.p.coins,99900);
  for(let i=4;i<20;i++)await f.run('farm',['开垦']);const balance=f.p.coins;await f.run('farm',['开垦']);assert.equal(f.p.coins,balance);assert.equal(f.p.estate.farm.plots.length,20);
});
test('饲料消耗库存并缩短剩余时间，不立即产出牲畜产品',async()=>{
  const f=fixture();await f.run('ranch',['养殖','1','dairy_cow']);const end=f.p.estate.ranch.pens[0].matureTime;
  await f.run('equipment',['使用','feed','牧场','1']);assert.equal(f.p.estate.ranch.pens[0].matureTime,end);
  await f.run('equipment',['租用','feed']);await f.run('equipment',['使用','feed','牧场','1']);assert.equal(f.p.estate.rental.inventory.feed,0);assert.equal(f.p.estate.ranch.pens[0].matureTime,f.getTime()+(end-f.getTime())*0.75);assert.deepEqual(f.p.estate.warehouse,{});
});
test('化肥一次一作物；营养液每瓶一次可重复，失败不额外消耗',async()=>{
  const f=fixture();await f.run('farm',['播种','1','wheat']);await f.run('equipment',['租用','fertilizer','2']);
  await f.run('equipment',['使用','fertilizer','农场','1']);const end=f.p.estate.farm.plots[0].matureTime;
  await f.run('equipment',['使用','fertilizer','农场','1']);assert.equal(f.p.estate.farm.plots[0].matureTime,end);assert.equal(f.p.estate.rental.inventory.fertilizer,1);
  await f.run('equipment',['租用','nutrient','2']);await f.run('equipment',['使用','nutrient','农场','1']);await f.run('equipment',['使用','nutrient','农场','1']);assert.equal(f.p.estate.rental.inventory.nutrient,0);
});
test('重复持续型租赁在到期时间后追加，并保留效果窗口',async()=>{
  const f=fixture();await f.run('equipment',['租用','rent']);const first=f.p.estate.rental.buffs.rent;
  f.setTime(f.getTime()+3600000);await f.run('equipment',['租用','rent']);assert.equal(f.p.estate.rental.buffs.rent,first+6*3600000);
  assert.equal(f.p.estate.rental.windows.rent[0][0],sunny);assert.equal(f.p.estate.rental.windows.rent.at(-1)[1],first+6*3600000);
});

test('设备中心公开完整固定编号、当前费用、租期和累计支出；雷达已支持网页',async()=>{
  const f=fixture(),initial=await f.engine.run(f.p.id);
  assert.equal(initial.state.catalogue.equipment.length,18);
  assert.equal(initial.state.catalogue.equipment.find(d=>d.id==='radar').webSupported,true);
  const rent=await f.run('equipment',['租用','fridge','2']),d=rent.state.catalogue.equipment.find(d=>d.id==='fridge');
  assert.equal(d.number,2);assert.equal(d.expiresAt,f.getTime()+48*3600000);assert.equal(d.active,true);
  assert.equal(rent.state.equipment.spent,d.cost*2);assert.equal(rent.profile.coins,100000-d.cost*2);
  const p=fixture(1),failure=await p.run('equipment',['租用','fertilizer','2']);assert.match(failure.message,/余额不足/);assert.equal(failure.state.equipment.spent,0);assert.equal(failure.profile.coins,1);
});

test('雨天设备报价与原规则扣费一致；多页制冷报告完整返回',async()=>{
  const f=fixture();let rain=sunny;
  while(!['moderate_rain','heavy_rain'].includes(createRulesRuntime({now:rain}).api.getMarketState(rain).weather.id))rain+=1800000;
  f.setTime(rain);const purchase=await f.run('equipment',['租用','fertilizer','3']),d=purchase.state.catalogue.equipment.find(d=>d.id==='fertilizer');
  assert.equal(purchase.state.equipment.isRainDoubled,true);assert.equal(d.cost,d.baseCost*2);assert.equal(purchase.profile.coins,100000-d.cost*3);
  for(const crop of purchase.state.catalogue.crops.slice(0,12))await f.run('market',['买入',crop.id,'1']);
  const receipt=await f.run('equipment',['租用','cooler']);assert.equal(receipt.views.length,2);
  assert.equal(receipt.views.flatMap(v=>v.rentalScene.reports).length,12);
  assert.ok(receipt.views.every(v=>v.rentalScene.mode==='cooler'));
});
test('建造零初始租金，时间推进后收租，重复收租不再到账，拆迁保持地皮且补偿封顶',async()=>{
  const f=fixture();const build=await f.run('housing',['建造','1','apt']);assert.equal(build.state.housing.totalAccruedRent,0);
  const cost=f.p.estate.estate.plots[0].buildCost;await f.run('housing',['升级','1']);const balance=f.p.coins;
  f.setTime(f.getTime()+3600000);await f.run('housing',['收租']);assert.ok(f.p.coins>balance);const paid=f.p.coins;
  await f.run('housing',['收租']);assert.equal(f.p.coins,paid);
  const dem=await f.run('housing',['拆迁','1']);assert.equal(f.p.estate.estate.plots[0].buildingId,'');assert.equal(f.p.estate.estate.unlockedPlots,1);assert.ok(dem.profile.coins-paid<=Math.floor((cost+216)*1.5));
});
test('市场来源成本、库存限额与整单原子性使用原规则',async()=>{
  const f=fixture();const state=await f.engine.run(f.p.id),price=state.state.market.products.find(p=>p.id==='wheat').price;
  const old=f.p.coins;await f.run('market',['买入','小麦','10']);assert.equal(f.p.coins,old-price*10);assert.equal(f.p.estate.warehouseLots['优质小麦'][0].source,'market');
  const snap=JSON.stringify({coins:f.p.coins,wh:f.p.estate.warehouse,limits:f.p.estate.marketBuyLimits});
  await f.run('market',['买入','小麦','21','玉米','1']);assert.equal(JSON.stringify({coins:f.p.coins,wh:f.p.estate.warehouse,limits:f.p.estate.marketBuyLimits}),snap);
  await f.run('market',['买入','不存在物品','1']);assert.equal(f.p.estate.warehouse['不存在物品'],undefined);
});
test('并发订单不会超额买入；库存售出按来源清算，手续费进入持久化回执',async()=>{
  const f=fixture();await Promise.all([f.run('market',['买入','小麦','20']),f.run('market',['买入','小麦','20'])]);assert.equal(f.p.estate.warehouse['优质小麦'],20);
  const sale=await f.run('market',['出售','市场','优质小麦','20']);assert.equal(f.p.estate.warehouse['优质小麦'],undefined);
  assert.ok(sale.view);const fees=f.engine.shared().fees;assert.ok(fees.length>0);assert.ok(fees[0].amount>0);
  const recovered=createEstateEngine(f.options);assert.deepEqual(recovered.shared().fees,fees);recovered.ackFees(fees.map(f=>f.id));assert.equal(recovered.shared().fees.length,0);
});
test('过期档案不能覆盖网页余额或地块；新QQ修改进入同一经营档案',async()=>{
  const f=fixture(),old=clone(f.p);await f.run('farm',['开垦']);const balance=f.p.coins;
  const result=await f.engine.run(f.p.id,'ranch',['扩建'],{incoming:old});assert.equal(result.profile.coins,balance-150);assert.equal(result.profile.estate.farm.unlockedPlots,4);
  const qq=clone(result.profile);qq.coins+=100;const next=await f.engine.run(qq.id,'farm',['查看'],{incoming:qq});assert.equal(next.profile.coins,qq.coins);
});
test('行情终端输出五条专属信号，复看一致，公开数据无完整未来行情或真伪标识',async()=>{
  const f=fixture();const first=await f.run('equipment',['租用','oracle']),again=await f.run('equipment',['情报']);assert.deepEqual(first.view.rentalScene.reports,again.view.rentalScene.reports);
  assert.equal(first.view.rentalScene.reports.length,6);const publicJson=JSON.stringify(first);assert.doesNotMatch(publicJson,/newsKind|oracleDossiers|rentalForecast|cropPrecisePrices/);
  assert.ok(f.engine.shared().storage['aff.estate.rentalForecast.v1']);
});
test('非法指令、跨范围设备及负数量不能修改资产',async()=>{
  const f=fixture(),coins=f.p.coins;await assert.rejects(f.run('farm',['__proto__']),/无效/);await assert.rejects(f.run('equipment',['__proto__','radar']),/无效/);
  assert.throws(()=>f.engine.legacy('marketBuy',{item:'wheat',qty:-1},f.p),/整数/);assert.throws(()=>f.engine.legacy('plantCrop',{slot:25,crop:'wheat'},f.p),/地块/);assert.equal(f.p.coins,coins);
});
