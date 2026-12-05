'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const clone=value=>JSON.parse(JSON.stringify(value));
const root=path.join(__dirname,'..'),current=fs.readFileSync(path.join(root,'骰娘好感度小游戏合集2.js'),'utf8');
const old=require('./fixtures/warehouse_rules_1.48.13.json');
const oldWriter=require('./fixtures/profile_writer_1.48.14.json').function;
function factory(legacy,legacyWriterOnly=false){
  const source=legacy?current.replace(/\}\)\(\);\s*$/,Object.values(old.functions).join('\n')+'\n'+oldWriter+'\n})();'):legacyWriterOnly?current.replace(/\}\)\(\);\s*$/,oldWriter+'\n})();'):current;
  let loader=fs.readFileSync(path.join(root,'renderer/source_rules_runtime.js'),'utf8')
    .replace("const source = fs.readFileSync(sourcePath, 'utf8');",'const source = '+JSON.stringify(source)+';')
    .replace("names.push('TRUMPS'","names.push('compactIndustrialSelfLots','addWarehouseLot','syncWarehouseItem','syncDirtyProfilesBackground');\nnames.push('TRUMPS'")
    .replace('return { api, storage, configs, sourceHash,','return { context, api, storage, configs, sourceHash,');
  const filename=path.join(root,'renderer/__warehouse_reference_'+Boolean(legacy)+'.js'),mod=new Module(filename,module);
  mod.filename=filename;mod.paths=Module._nodeModulePaths(path.dirname(filename));mod._compile(loader,filename);
  return mod.exports.createRulesRuntime;
}
const newer=factory(false),older=factory(true);
const previousWriter=factory(false,true);
let now=Date.UTC(2026,9,9,4);
while(newer({now}).api.getMarketState(now).weather.id!=='sunny')now+=1800000;
const lot=(count=1,storedAt=now,extra={})=>({source:'self',count,cost:0,storedAt,protected:true,...extra});
function populated(make,{name='铁矿石',lots=Array.from({length:6843},(_,i)=>lot(i%3+1,now-(6843-i)*30000))}={}){
  const rt=make({now,random:()=>.5}),p=rt.seedProfile({id:'QQ:batch-fixture',name:'批次测试'},{coins:1000000,affection:100});
  p.estate.warehouse={[name]:lots.reduce((n,l)=>n+l.count,0)};p.estate.warehouseProduced={[name]:lots.reduce((n,l)=>n+(l.protected?l.count:0),0)};
  p.estate.warehouseLots={[name]:clone(lots)};p.estate.warehouseCosts={[name]:0};p.estate.warehouseStoredTime={[name]:now-1000};
  rt.api.saveProfile(p);return {rt,p:rt.api.loadProfile(p.id)};
}
function economic(p){return clone({coins:p.coins,affection:p.affection,stats:p.stats,warehouse:p.estate.warehouse,produced:p.estate.warehouseProduced,costs:p.estate.warehouseCosts,industry:p.estate.industry});}
function rows(rt,p){return clone(rt.api.warehouseSourceRows(p.estate,rt.api.getMarketState(now),now,p));}

test('6843 industrial production batches shrink on normal read/save; market valuation and restart assets match 1.48.13',t=>{
  const a=populated(newer),b=populated(older),before=b.rt.storage.get(b.rt.api.profileKey(b.p.id));
  assert.equal(a.p.estate.warehouseLots['铁矿石'].length,1);assert.equal(b.p.estate.warehouseLots['铁矿石'].length,6843);
  assert.deepEqual(economic(a.p),economic(b.p));assert.deepEqual(rows(a.rt,a.p),rows(b.rt,b.p));
  a.rt.api.saveProfile(a.p);const after=a.rt.storage.get(a.rt.api.profileKey(a.p.id));
  assert.ok(Buffer.byteLength(after)<Buffer.byteLength(before)*.1);
  const restart=newer({now,random:()=>.5});restart.storage.set(a.rt.api.profileKey(a.p.id),after);
  assert.deepEqual(economic(restart.api.loadProfile(a.p.id)),economic(a.p));
  t.diagnostic(JSON.stringify({fixtureBatches:6843,beforeBytes:Buffer.byteLength(before),afterBytes:Buffer.byteLength(after),liveDataUsed:false}));
});

test('partial sale then clear returns identical net coins, fees, costs and receipts to old rules',async()=>{
  const a=populated(newer),b=populated(older);
  for(const args of [['出售','铁矿石','2311'],['清仓']]){
    const x=await a.rt.estateCommand('warehouse',a.p,args),y=await b.rt.estateCommand('warehouse',b.p,args);
    assert.deepEqual(clone(x),clone(y));assert.deepEqual(economic(a.p),economic(b.p));
  }
  assert.deepEqual(clone(a.p.estate.warehouse),{});assert.ok(a.p.coins>1000000);
});

test('deducting factory/SDK inputs across batch boundaries preserves quantities and never produces twice',()=>{
  const a=populated(newer),b=populated(older);
  for(const qty of [3,5211,999999]){
    assert.equal(a.rt.api.deductWarehouseStock(a.p.estate,'铁矿石',qty),b.rt.api.deductWarehouseStock(b.p.estate,'铁矿石',qty));
    assert.deepEqual(economic(a.p),economic(b.p));
  }
  assert.deepEqual(clone(a.p.estate.warehouse),{});
});

test('mixed industrial source/cost/protection keeps FIFO lots and equal partial-sale cost basis',async()=>{
  const variants=[{source:'market',protected:false,cost:7},{cost:3},{protected:false},{source:'other',protected:false,cost:9}];
  for(const extra of variants){
    const lots=[lot(3,now-90000),lot(4,now-60000,extra),lot(5,now-30000)],a=populated(newer,{lots}),b=populated(older,{lots});
    assert.deepEqual(clone(a.p.estate.warehouseLots),clone(b.p.estate.warehouseLots));assert.equal(a.p.estate.warehouseLots['铁矿石'].length,3);
    const x=await a.rt.estateCommand('market',a.p,['出售','铁矿石','6']),y=await b.rt.estateCommand('market',b.p,['出售','铁矿石','6']);
    assert.deepEqual(clone(x),clone(y));assert.deepEqual(economic(a.p),economic(b.p));
  }
});

test('farm and ranch dates, depreciation, cooler use and partial-sale revenue remain identical',async()=>{
  for(const name of ['优质小麦','优质土鸡蛋']){
    const lots=[lot(3,now-3600000),lot(4,now-12*3600000),lot(5,now-24*3600000)],a=populated(newer,{name,lots}),b=populated(older,{name,lots});
    assert.deepEqual(clone(a.p.estate.warehouseLots),clone(b.p.estate.warehouseLots));assert.equal(a.p.estate.warehouseLots[name].length,3);
    assert.deepEqual(rows(a.rt,a.p),rows(b.rt,b.p));
    for(const [domain,args] of [['equipment',['租用','1']],['market',['出售',name,'6']]]){
      const x=await a.rt.estateCommand(domain,a.p,args),y=await b.rt.estateCommand(domain,b.p,args);
      assert.deepEqual(clone(x),clone(y));assert.deepEqual(economic(a.p),economic(b.p));
      assert.deepEqual(clone(a.p.estate.warehouseLots),clone(b.p.estate.warehouseLots));
    }
  }
});

test('30-second production and 36-hour offline restart match old production with bounded new batch history',async t=>{
  const rt=newer({now,random:()=>.5}),p=rt.seedProfile({id:'QQ:factory-batches',name:'工业对照'},{coins:10000000,registered:true});
  p.estate.industry.veinOverrides['1,1']={type:'iron_ore',name:'铁矿石',richness:50000,icon:'⛏️'};
  for(const args of [['建造','miner','A1','>'],['建造','conveyor','B1','>'],['建造','smelter','C1','>'],['配方','C1','iron_plate'],['建造','exporter','D1'],['建造','solar_panel','A3'],['建造','solar_panel','B3']])await rt.estateCommand('industry',p,args);
  rt.api.saveProfile(p);const key=rt.api.profileKey(p.id);let modern=rt.storage.get(key),legacy=modern,lastA,lastB;
  const times=Array.from({length:30},(_,i)=>now+(i+1)*30000);times.push(times.at(-1)+36*3600000);
  for(const time of times){
    const a=newer({now:time,random:()=>.5}),b=older({now:time,random:()=>.5});a.storage.set(key,modern);b.storage.set(key,legacy);
    lastA=a.api.loadProfile(p.id);lastB=b.api.loadProfile(p.id);assert.deepEqual(economic(lastA),economic(lastB));
    a.api.saveProfile(lastA);b.api.saveProfile(lastB);modern=a.storage.get(key);legacy=b.storage.get(key);
    assert.deepEqual(economic(a.api.loadProfile(p.id)),economic(lastA),'same-time read does not advance production');
  }
  t.diagnostic(JSON.stringify({checkpoints:times.length,quantity:lastA.estate.warehouse['铁板'],newBatchRows:lastA.estate.warehouseLots['铁板'].length,oldBatchRows:lastB.estate.warehouseLots['铁板'].length}));
  assert.ok(lastA.estate.warehouse['铁板']>0);assert.equal(lastA.estate.warehouseLots['铁板'].length,1);assert.ok(lastB.estate.warehouseLots['铁板'].length>1);
});

test('exact item identity, unknown metadata and unsafe quantities are excluded; ID-form industrial batches remain compatible',()=>{
  const {api}=newer({now});
  for(const [name,lots] of [['铁矿石纪念品',[lot(),lot()]],['铁矿石',[lot(1,now,{custom:'keep'}),lot()]],['铁矿石',[lot(Number.MAX_SAFE_INTEGER),lot()]],['铁矿石',[lot(1,Infinity),lot()]],['铁矿石',[lot(.5),lot()]]]){
    assert.equal(api.compactIndustrialSelfLots(name,lots),lots);
  }
  const lots=[lot(2,now-30000),lot(3,now)];const merged=api.compactIndustrialSelfLots('iron_ore',lots);
  assert.equal(merged.length,1);assert.equal(merged[0].count,5);assert.equal(merged[0].storedAt,now-12000);
  assert.equal(lots.length,2);assert.equal(lots[0].count,2);
});

test('dirty backend snapshots cannot restore thousands of old lots after read-time normalization; save and ack preserve assets',async t=>{
  const rt=newer({now,random:()=>.5}),p=rt.seedProfile({id:'QQ:remote-batches',name:'远端同步'},{coins:12345,affection:101,syncVersion:1});
  const key=rt.api.profileKey(p.id),incoming=clone(p),requests=[];
  incoming.estate.warehouse={'铁板':7775};incoming.estate.warehouseProduced={'铁板':7775};incoming.estate.warehouseCosts={'铁板':0};
  incoming.estate.warehouseLots={'铁板':Array.from({length:7775},(_,i)=>lot(1,now-i*30000))};
  incoming.logaiModelQuotas={model:3};incoming.logaiGenerationTransactions={receipt:{refunded:false}};
  incoming.syncVersion=2;incoming.coins+=19;
  const oldRt=previousWriter({now,random:()=>.5});oldRt.api.jsonSet(key,incoming);
  assert.equal(JSON.parse(oldRt.storage.get(key)).estate.warehouseLots['铁板'].length,7775,'1.48.14 writer reproduces snapshot bypass');
  rt.storage.set('aff.estate.webSecret.v1','fixture-secret');rt.storage.set('aff.estate.remoteAuthority.v1','1');
  rt.context.setTimeout=setTimeout;rt.context.clearTimeout=clearTimeout;
  rt.context.fetch=async(url,options)=>{
    requests.push({url,body:options?.body?JSON.parse(options.body):null});
    if(url.endsWith('/sync/dirty'))return {ok:true,json:async()=>({ok:true,profiles:[clone(incoming)]})};
    return {ok:!url.endsWith('/world'),json:async()=>({ok:true})};
  };
  const large=JSON.stringify(incoming);
  for(let i=0;i<2;i++){
    await rt.api.syncDirtyProfilesBackground();const saved=JSON.parse(rt.storage.get(key));
    assert.equal(saved.estate.warehouseLots['铁板'].length,1);assert.equal(saved.estate.warehouse['铁板'],7775);
    assert.equal(saved.coins,12364);assert.equal(saved.affection,101);assert.equal(saved.logaiModelQuotas.model,3);
    assert.equal(saved.logaiGenerationTransactions.receipt.refunded,false);assert.equal(saved.syncVersion,incoming.syncVersion);
    assert.ok(Buffer.byteLength(rt.storage.get(key))<Buffer.byteLength(large)*.1);
    assert.equal(incoming.estate.warehouseLots['铁板'].length,7775,'Caller snapshot must stay unmodified');
    incoming.syncVersion++;
  }
  assert.equal(requests.filter(r=>r.url.endsWith('/sync/ack')).length,2);
  t.diagnostic(JSON.stringify({remoteSnapshotBytes:Buffer.byteLength(large),storedBytes:Buffer.byteLength(rt.storage.get(key)),inputRows:7775,storedRows:1}));
});
