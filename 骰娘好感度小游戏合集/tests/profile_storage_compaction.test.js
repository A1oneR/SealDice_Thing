'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {createRulesRuntime}=require('../renderer/source_rules_runtime');
const clone=value=>JSON.parse(JSON.stringify(value)),now=Date.UTC(2026,9,21,4);
function fixture(){
 const rt=createRulesRuntime({now,random:()=>.5}),p=rt.seedProfile({id:'QQ:compact-profile',name:'完整资料'},{coins:10000000,registered:true,affection:123,syncVersion:9});
 return {rt,p};
}
function veins(api,p){const out={};for(let y=1;y<=30;y++)for(let x=1;x<=30;x++)out[`${x},${y}`]=clone(api.getIndustryVeinAt(p,x,y));return out;}
test('601-machine checkpoint is compact; full stats and dynamic factory state round-trip without losing assets',t=>{
 const {rt,p}=fixture();p.estate.industry.unlockedCols=30;p.estate.industry.unlockedRows=30;p.estate.industry.unlockedTiles=900;
 for(let y=1;y<=30;y++)for(let x=1;x<=30;x++)p.estate.industry.unlockedMap[`${x},${y}`]=true;
 for(let i=0;i<601;i++){const coord=`${i%30+1},${Math.floor(i/30)+1}`;p.estate.industry.machines[coord]={type:i===0?'miner':'conveyor',dir:i%3===0?'v':'>',anchor:coord,accumSec:i%7+.25,buffer:i%11===0?{iron_ore:3}:{},outBuffer:i%13===0?{copper_ore:2}:{},level:i%5+1,totalCost:1000,lastUnknownField:'preserved'};}
 p.estate.industry.lastTick=now;p.estate.industry.veinOverrides['1,1']={type:'iron_ore',name:'铁矿石',richness:50000,icon:'⛏️'};
 p.stats.fishing.fishDex={'特殊鱼':{count:3,bestWeight:12.5}};p.stats.work.workSolved=17;p.stats.auction.auctionVenueStats={'特殊地点':{plays:1,wins:1,profit:30,items:2}};
 p.stats.fishing.unknownCounter=99;p.logaiModelQuotas={deepseek:3};p.logaiGenerationTransactions={receipt:{refunded:false,costQuota:1}};
 rt.api.saveProfile(p);const expanded=rt.api.loadProfile(p.id);expanded.estate.industry.veins=veins(rt.api,expanded);
 const originalBytes=Buffer.byteLength(JSON.stringify(expanded)),expected={stats:clone(expanded.stats),machines:clone(expanded.estate.industry.machines),overrides:clone(expanded.estate.industry.veinOverrides),veins:clone(expanded.estate.industry.veins)};
 rt.api.saveProfile(expanded);const raw=rt.storage.get(rt.api.profileKey(p.id)),stored=JSON.parse(raw),restored=rt.api.loadProfile(p.id);
 assert.deepEqual(clone(restored.stats),expected.stats);assert.deepEqual(clone(restored.estate.industry.machines),expected.machines);assert.deepEqual(clone(restored.estate.industry.veinOverrides),expected.overrides);
 assert.deepEqual(veins(rt.api,restored),expected.veins);assert.equal(stored.estate.industry.veins,undefined);
 assert.equal(restored.coins,10000000);assert.equal(restored.affection,123);assert.equal(restored.logaiModelQuotas.deepseek,3);assert.equal(restored.logaiGenerationTransactions.receipt.refunded,false);
 assert.ok(Buffer.byteLength(raw)<originalBytes*.5,'Target a substantial reduction with the same factory state');
 t.diagnostic(JSON.stringify({machines:601,expandedBytes:originalBytes,storedBytes:Buffer.byteLength(raw),reductionPercent:Math.round(100*(1-Buffer.byteLength(raw)/originalBytes))}));
});
test('frozen 1.48.11 reader functions expand compact JSON; nondefault values and unknown fields stay durable',()=>{
 const {rt,p}=fixture();p.stats.blackjack.plays=2;p.stats.blackjack.losses=1;p.stats.work.workWrong=4;p.stats.work.unknownDefault=0;
 p.estate.industry.machines['1,1']={type:'generator',anchor:'1,1',dir:'<',buffer:{coal:2},burnRemainSec:123.5,level:4,totalCost:3456,customData:{a:1}};
 p.estate.industry.lastTick=now;rt.api.saveProfile(p);const saved=new Map(rt.storage);
 // Freeze the original reader/normalizers, using unchanged rule helpers from
 // the current plugin. This needs neither a live save nor a temporary backup.
 const readers=require('./fixtures/profile_reader_1.48.11.json');
 const old=fs.readFileSync(path.join(__dirname,'../骰娘好感度小游戏合集2.js'),'utf8').replace(/\}\)\(\);\s*$/,Object.values(readers.functions).join('\n')+'\nglobalThis.readApi={loadProfile};})();');
 const configs=new Map(),extensions=new Map(),ext={find:n=>extensions.get(n),new:(name)=>({name,cmdMap:{},storageGet:k=>saved.get(k)||'',storageSet:(k,v)=>saved.set(k,String(v))}),register:e=>extensions.set(e.name,e),newCmdItemInfo:()=>({}),newCmdExecuteResult:()=>({}),registerTask(){}};
 for(const type of ['Int','String','Bool','Option','Template','Float']){ext['register'+type+'Config']=(e,k,v)=>configs.set(k,v);ext['get'+type+'Config']=(e,k)=>configs.get(k);}
 const FakeDate=class extends Date{constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}};
 const context=vm.createContext({seal:{ext,format:(c,t)=>t,replyToSender(){},replyPerson(){}},Date:FakeDate,console});new vm.Script(old).runInContext(context);
 const restored=context.readApi.loadProfile(p.id);assert.equal(restored.stats.blackjack.losses,1);assert.equal(restored.stats.work.workWrong,4);assert.equal(restored.stats.work.workSolved,0);assert.equal(restored.stats.work.unknownDefault,0);
 assert.equal(restored.estate.industry.machines['1,1'].burnRemainSec,123.5);assert.equal(restored.estate.industry.machines['1,1'].buffer.coal,2);assert.equal(restored.estate.industry.machines['1,1'].outPortIdx,0);
 const raw=JSON.parse(rt.storage.get(rt.api.profileKey(p.id)));assert.deepEqual(raw.estate.industry.machines['1,1'].customData,{a:1});
});
test('only provable vein display cache is omitted; custom maps, overrides, blueprint deposits and unrelated game data are retained',()=>{
 const {rt,p}=fixture();p.estate.veinSeed='seed:legacy-owner';p.estate.industry.veinOverrides['1,1']=null;
 p.estate.industry.blueprints={saved:{name:'专利蓝图',w:1,h:1,authorId:p.id,authorName:p.name,createdAt:now,usedCount:2,machines:[],veins:[{x:1,y:1,vein:{type:'uranium_ore',richness:88888}}]}};
 p.estate.industry.veins=veins(rt.api,p);p.unrelatedGame={machines:{},lastTick:123,veins:{private:'keep'}};
 rt.api.saveProfile(p);let raw=JSON.parse(rt.storage.get(rt.api.profileKey(p.id)));
 assert.equal(raw.estate.industry.veins,undefined);assert.equal(raw.estate.veinSeed,'seed:legacy-owner');assert.equal(raw.estate.industry.veinOverrides['1,1'],null);assert.equal(raw.estate.industry.blueprints.saved.veins[0].vein.richness,88888);assert.deepEqual(raw.unrelatedGame,p.unrelatedGame);
 p.estate.industry.veins={'1,1':{type:'custom-vein',richness:123}};rt.api.saveProfile(p);raw=JSON.parse(rt.storage.get(rt.api.profileKey(p.id)));assert.deepEqual(raw.estate.industry.veins,p.estate.industry.veins);
});
test('compact writes are stable across reloads and changes to one machine do not force default fields back into storage',()=>{
 const {rt,p}=fixture();p.estate.industry.machines['1,1']={type:'conveyor',buffer:{},dir:'>',level:1};p.estate.industry.lastTick=now;rt.api.saveProfile(p);
 const key=rt.api.profileKey(p.id),first=rt.storage.get(key),reloaded=rt.api.loadProfile(p.id);rt.api.saveProfile(reloaded);assert.equal(rt.storage.get(key),first);
 reloaded.estate.industry.machines['1,1'].buffer={iron_ore:2};rt.api.saveProfile(reloaded);const saved=JSON.parse(rt.storage.get(key));assert.deepEqual(saved.estate.industry.machines['1,1'].buffer,{iron_ore:2});assert.equal(saved.estate.industry.machines['1,1'].level,undefined);
});

test('fresh wrappers for nested objects cannot bypass omission, and cache property order does not force full saves',()=>{
 const {rt,p}=fixture();p.estate.industry.machines['1,1']={type:'conveyor',dir:'>',level:1,buffer:{},anchor:'1,1'};
 p.estate.industry.veins=veins(rt.api,p);
 for(const [coord,vein] of Object.entries(p.estate.industry.veins))if(vein)p.estate.industry.veins[coord]=Object.fromEntries(Object.entries(vein).reverse());
 p.unknownData={untouched:{a:5},array:[3,2,1]};const original=JSON.stringify(p);
 function wrapped(value){return value&&typeof value==='object'?new Proxy(value,{get:(object,key)=>wrapped(Reflect.get(object,key))}):value;}
 rt.api.jsonSet(rt.api.profileKey(p.id),p);const native=rt.storage.get(rt.api.profileKey(p.id));
 rt.api.jsonSet(rt.api.profileKey(p.id),wrapped(p));const foreign=rt.storage.get(rt.api.profileKey(p.id)),parsed=JSON.parse(foreign);
 assert.equal(foreign,native);assert.equal(parsed.estate.industry.veins,undefined);assert.equal(parsed.estate.industry.machines['1,1'].dir,undefined);
 assert.ok(Buffer.byteLength(foreign)<Buffer.byteLength(original)*.5);assert.deepEqual(parsed.unknownData,p.unknownData);assert.equal(JSON.stringify(p),original,'Serialization must not mutate the caller');
});

test('30-second checkpoints and a 36-hour offline restart match full JSON production without double production',async t=>{
 const {rt,p}=fixture();p.estate.industry.veinOverrides['1,1']={type:'iron_ore',name:'铁矿石',richness:50000,icon:'⛏️'};
 for(const args of [['建造','miner','A1','>'],['建造','conveyor','B1','>'],['建造','smelter','C1','>'],['配方','C1','iron_plate'],['建造','exporter','D1'],['建造','solar_panel','A3'],['建造','solar_panel','B3']])await rt.estateCommand('industry',p,args);
 rt.api.saveProfile(p);const key=rt.api.profileKey(p.id);let compact=rt.storage.get(key),full=JSON.stringify(p),compactBytes=0,fullBytes=0,last;
 const times=Array.from({length:20},(_,i)=>now+(i+1)*30000);times.push(times.at(-1)+36*3600000);
 for(const time of times){
   const a=createRulesRuntime({now:time,random:()=>.5}),b=createRulesRuntime({now:time,random:()=>.5});a.storage.set(key,compact);b.storage.set(key,full);
   const actual=a.api.loadProfile(p.id),expected=b.api.loadProfile(p.id);
   assert.deepEqual(clone(actual),clone(expected),'Restarted production must match full JSON at '+time);
   a.api.saveProfile(actual);compact=a.storage.get(key);full=JSON.stringify(expected);compactBytes+=Buffer.byteLength(compact);fullBytes+=Buffer.byteLength(full);
   const before=JSON.stringify(actual.estate.industry);assert.equal(JSON.stringify(a.api.loadProfile(p.id).estate.industry),before,'Same-time read must not produce twice');last=actual;
 }
 assert.ok(last.estate.warehouse['铁板']>0);assert.ok(compactBytes<fullBytes*.5);
 t.diagnostic(JSON.stringify({checkpoints:times.length,fullBytes,compactBytes,reductionPercent:Math.round(100*(1-compactBytes/fullBytes))}));
});
