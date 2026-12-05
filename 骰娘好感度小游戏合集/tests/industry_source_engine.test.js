'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createRulesRuntime}=require('../renderer/source_rules_runtime');
const {createEstateEngine,normalize}=require('../renderer/estate_source_engine');
const clone=v=>JSON.parse(JSON.stringify(v));
function fixture(t,coins=100000){
  let now=Date.UTC(2026,9,10,4);const dir=fs.mkdtempSync(path.join(os.tmpdir(),'industry-source-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const r=createRulesRuntime({now,random:()=>0.5}),p=clone(r.seedProfile({id:'industry-test',name:'工业联动测试'},{coins,syncVersion:1}));
  const profiles=new Map([[p.id,p]]),options={profiles,dataDir:dir,clock:()=>now,random:()=>0.5,save(){fs.writeFileSync(path.join(dir,'profiles.json'),JSON.stringify([...profiles]));}};
  const engine=createEstateEngine(options);
  return {p,engine,profiles,options,dir,time:()=>now,advance:ms=>now+=ms,run:(args)=>engine.run(p.id,'industry',args),action:async(action,payload)=>engine.run(p.id,...engine.legacy(action,payload,p))};
}
async function reference(profile,now,args){const r=createRulesRuntime({now,random:()=>0.5});r.storage.set(r.api.profileKey(profile.id),JSON.stringify(profile));const p=r.api.loadProfile(profile.id,profile.name);await r.estateCommand('industry',p,args);return p;}
function sameFactory(web,ref){assert.equal(web.coins,ref.coins);assert.deepEqual(web.estate.industry.machines,clone(ref.estate.industry.machines));assert.deepEqual(web.estate.industry.unlockedMap,clone(ref.estate.industry.unlockedMap));assert.deepEqual(web.estate.industry.stats,clone(ref.estate.industry.stats));assert.deepEqual(web.estate.warehouse,clone(ref.estate.warehouse));}

test('工业网页建造、升级、2x2副格拆除与原处理函数相同',async t=>{
  const f=fixture(t);for(const args of [['建造','assembler','A1','>','2x2'],['升级','B2'],['配方','B2','iron_gear'],['拆除','B2']]){
    const expected=await reference(clone(f.p),f.time(),args);const actual=await f.run(args);sameFactory(actual.profile,expected);
  }assert.equal(f.p.coins,100000);assert.deepEqual(f.p.estate.industry.machines,{});
});
test('余额不足扩地不会预先解锁；批量扩地费用与原规则一致',async t=>{
  const f=fixture(t,1),land=clone(f.p.estate.industry.unlockedMap);const failed=await f.action('expandLand',{coord:'11,1'});
  assert.equal(failed.rejected,true);assert.equal(f.p.coins,1);assert.deepEqual(f.p.estate.industry.unlockedMap,land);
  f.p.coins=100000;const expected=await reference(clone(f.p),f.time(),['扩建','5x5']);sameFactory((await f.action('expandLand',{mode:'batch5x5'})).profile,expected);
});
test('未解锁科技不能创生，错误配方不能建造，非法坐标不能扩地',async t=>{
  const f=fixture(t);const empty=Object.keys((await f.engine.run(f.p.id)).profile.estate.industry.veins).find(k=>!f.p.estate.industry.veins[k]&&f.p.estate.industry.unlockedMap[k]);
  const failed=await f.action('createVein',{coord:empty,type:'iron_ore'});assert.match(failed.message,/里程碑未解锁/);assert.equal(f.p.coins,100000);
  await assert.rejects(f.action('buildMachine',{coord:'1,1',type:'smelter',recipe:'iron_gear'}),/配方/);
  await assert.rejects(f.action('expandLand',{coord:'31,1'}),/坐标/);assert.equal(f.p.coins,100000);
});
test('公开矿脉、配方和设施来自原规则；自然空地不会显示旧矿脉',async t=>{
  const f=fixture(t),result=await f.engine.run(f.p.id),r=createRulesRuntime({now:f.time()});assert.equal(result.state.catalogue.industryRecipes.length,25);assert.equal(result.state.catalogue.industryMachines.length,12);
  for(let y=1;y<=30;y++)for(let x=1;x<=30;x++)assert.deepEqual(result.profile.estate.industry.veins[`${x},${y}`],clone(r.api.getIndustryVeinAt(f.p,x,y)));
  assert.equal(result.state.industry.nextPrice,r.api.industryTilePrice(100));
});
test('传送线、加工、终端入仓和离线结算与原插件相同，不直接生成金币',async t=>{
  const f=fixture(t);f.p.estate.industry.veinOverrides['1,1']={type:'iron_ore',name:'铁矿石',richness:50000,icon:'⛏️'};
  for(const args of [['建造','miner','A1','>'],['建造','conveyor','B1','>'],['建造','smelter','C1','>'],['配方','C1','iron_plate'],['建造','exporter','D1'],['建造','solar_panel','A3'],['建造','solar_panel','B3']])await f.run(args);
  const balance=f.p.coins;let expected=clone(f.p);
  for(let i=0;i<8;i++){f.advance(60000);expected=await reference(expected,f.time(),['查看']);const result=await f.run(['查看']);sameFactory(result.profile,expected);}
  assert.ok(f.p.estate.warehouse['铁板']>0);assert.equal(f.p.coins,balance);assert.ok(f.p.estate.industry.stats.totalProduced.iron_plate>0);
  const stock=clone(f.p.estate.warehouse);await f.run(['查看']);assert.deepEqual(f.p.estate.warehouse,stock);
  f.advance(36*3600000);expected=await reference(expected,f.time(),['查看']);sameFactory((await f.run(['查看'])).profile,expected);
});
test('持久化重启保留缓存、累计投入和燃料，不重结算同一时间',async t=>{
  const f=fixture(t);await f.run(['建造','generator','A1']);await f.action('fuelMachine',{coord:'1,1',qty:5});await f.run(['升级','A1']);f.advance(60000);await f.run(['查看']);
  const stored=clone(f.p);const profiles=new Map(JSON.parse(fs.readFileSync(path.join(f.dir,'profiles.json'),'utf8')));const restarted=createEstateEngine({...f.options,profiles});const result=await restarted.run(f.p.id,'industry',['查看']);sameFactory(result.profile,stored);
  assert.equal(result.profile.estate.industry.machines['1,1'].totalCost,2000);assert.ok(result.profile.estate.industry.machines['1,1'].buffer.coal>0);
});
test('旧网页大型组装机转成原2x2类型，保留配方与缓存',()=>{
  const p={coins:1000,estate:{industry:{machines:{'1,1':{type:'adv_assembler',size:'2x2',recipe:'iron_gear',buffer:{iron_plate:4},level:3,totalCost:14000}}}}};normalize(p);const m=p.estate.industry.machines['1,1'];assert.equal(m.type,'assembler');assert.equal(m.size,'2x2');assert.equal(m.buffer.iron_plate,4);assert.equal(m.totalCost,14000);
});
test('并发建造同地块只扣款一次；复合建造失败不替换已有配方',async t=>{
  const f=fixture(t),payload={coord:'1,1',type:'smelter',recipe:'iron_plate'};await Promise.all([f.action('buildMachine',payload),f.action('buildMachine',{...payload,recipe:'copper_plate'})]);
  assert.equal(f.p.coins,99200);assert.equal(f.p.estate.industry.machines['1,1'].recipe,'iron_plate');
});

test('蓝图保存导出导入部署跨账号专利，设备等级按完整升级投入扣款并持久化矿脉',async t=>{
  const f=fixture(t),r=createRulesRuntime({now:f.time()}),author=clone(r.seedProfile({id:'blueprint-author',name:'原作者'},{coins:20000,syncVersion:1}));f.profiles.set(author.id,author);
  await f.engine.run(author.id,'industry',['建造','smelter','A1']);await f.engine.run(author.id,'industry',['升级','A1']);
  author.estate.industry.veinOverrides['1,1']={type:'iron_ore',name:'铁矿石',richness:70000,icon:'⛏️'};
  await f.engine.run(author.id,'industry',['蓝图','保存','合作线','A1','A1']);
  const exported=await f.engine.run(author.id,'industry',['蓝图','导出','合作线']);const code=exported.message.match(/BP:[A-Za-z0-9+/=]+/)[0];
  assert.equal((await f.run(['蓝图','导入',code])).rejected,false);
  assert.equal(f.p.estate.industry.blueprints['合作线'].veins.length,1);
  f.p.estate.industry.veinOverrides['3,1']=null;const before=f.p.coins,authorBefore=author.coins;
  const result=await f.run(['蓝图','部署','合作线','C1']);assert.equal(result.rejected,false);
  assert.equal(f.p.coins,before-1600-12000);assert.equal(author.coins,authorBefore+160+360);
  assert.equal(f.p.estate.industry.machines['3,1'].level,2);assert.equal(f.p.estate.industry.machines['3,1'].totalCost,1600);assert.equal(f.p.estate.industry.veinOverrides['3,1'].type,'iron_ore');
  await f.run(['拆除','C1']);assert.equal(f.p.coins,before-12000);
  const profiles=new Map(JSON.parse(fs.readFileSync(path.join(f.dir,'profiles.json'),'utf8'))),restarted=createEstateEngine({...f.options,profiles});const loaded=await restarted.run(f.p.id);
  assert.equal(loaded.profile.estate.industry.blueprints['合作线'].veins.length,1);assert.equal(profiles.get(author.id).coins,authorBefore+520);
});

test('蓝图不能覆盖缓存、复制终端或截断2x2设备，失败不扣钱',async t=>{
  const f=fixture(t);await f.run(['建造','assembler','A1','>','2x2']);
  const partial=await f.run(['蓝图','保存','残缺','A1','A1']);assert.equal(partial.rejected,true);assert.equal(f.p.estate.industry.blueprints['残缺'],undefined);
  await f.run(['蓝图','保存','模组','A1','B2']);f.p.estate.industry.machines['1,1'].buffer.iron_plate=9;
  let balance=f.p.coins;const occupied=await f.run(['蓝图','部署','模组','A1']);assert.equal(occupied.rejected,true);assert.match(occupied.message,/占用/);assert.equal(f.p.coins,balance);assert.equal(f.p.estate.industry.machines['1,1'].buffer.iron_plate,9);
  await f.run(['建造','exporter','C1']);await f.run(['蓝图','保存','终端','C1','D2']);balance=f.p.coins;const duplicate=await f.run(['蓝图','部署','终端','E1']);assert.equal(duplicate.rejected,true);assert.match(duplicate.message,/唯一/);assert.equal(f.p.coins,balance);assert.equal(f.p.estate.industry.machines['5,1'],undefined);
});

test('恶意空蓝图、未知设备、越界形状和超限等级不能导入或发放奖励',async t=>{
  const f=fixture(t),base={n:'无效',w:1,h:1,aId:'forged-author',m:[],v:[]};
  for(const payload of [base,{...base,m:[{rx:0,ry:0,type:'unknown'}]},{...base,m:[{rx:0,ry:0,type:'miner',level:99}]},{...base,m:[{rx:1,ry:0,type:'miner'}]},{...base,n:'__proto__'},{...base,m:[],v:[{rx:0,ry:0,type:'dyson_sphere_component',richness:10000}]}]){
    const code='BP:'+Buffer.from(JSON.stringify(payload)).toString('base64'),result=await f.run(['蓝图','导入',code]);assert.equal(result.rejected,true);assert.equal(f.p.coins,100000);assert.equal(f.profiles.has('forged-author'),false);
  }
  assert.deepEqual(f.p.estate.industry.blueprints,{});
});

test('原工业别名联动与目标产物诊断保持原规则',async t=>{
  const f=fixture(t);assert.equal((await f.run(['安放','assembler','A1','>','2x2'])).rejected,false);await f.run(['设配方','A1','dyson_sphere_component']);
  const result=await f.engine.run(f.p.id,null,[],{diagnosticTarget:'dyson_sphere_component'}),r=createRulesRuntime({now:f.time()});
  assert.deepEqual(result.state.industryAnalysis,clone(r.api.analyzeIndustryFlow(f.p.estate.industry,f.p,'dyson_sphere_component')));assert.equal(result.state.industryAnalysis.targetDiagnosis.isBlocked,true);
});

test('空工厂反复查询不提升档案版本，首次建厂不补发空闲期间产物，已有机器继续结算',async t=>{
 const f=fixture(t);await f.run(['查看']);const version=f.p.syncVersion;
 for(let i=0;i<3;i++){f.advance(3600000);await f.run(['查看']);assert.equal(f.p.syncVersion,version);}
 const built=await f.run(['建造','miner','A1']);assert.equal(built.rejected,false);
 assert.equal(f.p.estate.industry.lastTick,f.time());
 assert.equal(f.p.estate.industry.stats.totalProduced.iron_ore||0,0);
 const buildVersion=f.p.syncVersion;
 f.advance(120000);await f.run(['查看']);assert.ok(f.p.syncVersion>buildVersion);
 const produced=Object.values(f.p.estate.industry.stats.totalProduced).reduce((sum,n)=>sum+n,0);assert.ok(produced>0);
 const snapshot=JSON.stringify(f.p.estate.industry);await f.run(['查看']);assert.equal(JSON.stringify(f.p.estate.industry),snapshot);
});
