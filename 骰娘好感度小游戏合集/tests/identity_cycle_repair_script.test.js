'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const pairs=[['QQ:111','OpenQQ:401-test-one'],['QQ:222','OpenQQ:401-test-two'],['QQ:333','OpenQQ:401-test-three']];
const script=fs.readFileSync(path.join(__dirname,'../tools/身份迁移循环-安全修复模板.txt'),'utf8').replace('const pairs=[];', 'const pairs='+JSON.stringify(pairs)+';');
const marker=id=>'aff.identity.migrated.v1:'+encodeURIComponent(id),profile=id=>'aff.profile.v1:'+encodeURIComponent(id),backup='aff.identity.cycleRepair.v1:20261013.qq-openqq';
function fixture(){
 const storage=new Map([['aff.estate.webSecret.v1','private-test-key'],['aff.registry.v1',JSON.stringify({ids:pairs.map(row=>row[0]),names:{}})]]),backend=new Map(),writes=[],messages=[];
 for(const [qq,official] of pairs){const p={id:qq,registered:true,name:qq,coins:12500,affection:85,estate:{plots:[{owner:qq,crop:'wheat',paid:500}]},lastSign:'2026-10-08'};storage.set(profile(qq),JSON.stringify(p));storage.set(marker(qq),official);storage.set(marker(official),qq);backend.set(qq,{ok:true,updated:true,profile:p});backend.set(official,{ok:true,updated:false});}
 backend.set(pairs[1][1],{ok:true,updated:true,profile:{...structuredClone(backend.get(pairs[1][0]).profile),id:pairs[1][1],updatedAt:1791700000000}});
 let failAfter=null,onRead=null,badBinding=false;
 const ext={version:'1.48.8',storageGet:k=>storage.get(k)||'',storageSet:(k,value)=>{if(failAfter!==null&&writes.length===failAfter){failAfter=null;throw Error('injected storage write failure');}storage.set(k,value);writes.push([k,value]);}};
 const context={seal:{ext:{find:n=>n==='骰娘好感度（小游戏合集）'?ext:null,getStringConfig:()=> 'http://127.0.0.1:3891'}},SealOfficialQQIdentityBridge:{resolveUserId:id=>badBinding?'QQ:unknown':pairs.find(row=>row[1]===id)?.[0]||id},console:{log:(tag,json)=>messages.push(JSON.parse(json))},setTimeout,clearTimeout,fetch:async(url,options)=>{
   assert.equal(options.headers['x-estate-plugin-key'],'private-test-key');assert.ok(!options.method&&!options.body,'only GET reads permitted');if(onRead){const callback=onRead;onRead=null;callback();}
   const parsed=new URL(url);return {ok:true,json:async()=>parsed.pathname==='/api/estate/world'?{ok:true,world:{revision:32675,identities:{},storage:{}}}:structuredClone(backend.get(parsed.searchParams.get('playerId')))};
 }};
 return {storage,backend,writes,messages,fail:n=>failAfter=n,onRead:f=>onRead=f,badBinding:()=>badBinding=true,async run(){await vm.runInNewContext(script,context);return messages.at(-1);}};
}
test('三组旧反向标记清除一次，先备份完整样本，资产字节与后端记录不变',async()=>{
 const f=fixture(),profiles=pairs.map(([qq,old])=>[f.storage.get(profile(qq)),f.storage.get(profile(old))]),backend=JSON.stringify([...f.backend]);const result=await f.run();
 assert.equal(result.ok,true);assert.equal(result.changed.length,3);assert.equal(result.profilesUnchanged,true);assert.equal(result.backendAliases.length,1);assert.equal(result.backendAliases[0].businessEqual,true);
 assert.equal(f.writes[0][0],backup);assert.equal(JSON.parse(f.storage.get(backup)).snapshots.length,3);assert.equal(f.writes.length,4);
 for(let n=0;n<pairs.length;n++){const [qq,old]=pairs[n];assert.equal(f.storage.get(marker(qq)),'');assert.equal(f.storage.get(marker(old)),qq);assert.equal(f.storage.get(profile(qq)),profiles[n][0]);assert.equal(f.storage.get(profile(old)),profiles[n][1]);}
 assert.equal(JSON.stringify([...f.backend]),backend);assert.ok(!JSON.stringify(result).includes('private-test-key'));
 const saved=f.storage.get(backup),replay=await f.run();assert.equal(replay.ok,true);assert.equal(replay.changed.length,0);assert.equal(replay.alreadyCorrect.length,3);assert.equal(f.writes.length,4);assert.equal(f.storage.get(backup),saved);
});
test('绑定、有效档案、墓碑或迁移日志前提改变时拒绝，零写入',async()=>{
 for(const mutate of [f=>f.badBinding(),f=>f.storage.set(profile(pairs[0][1]),'{}'),f=>f.storage.set('aff.identity.pending.v1','pending'),f=>f.backend.set(pairs[0][0],{ok:true,deleted:true,identity:{targetId:'QQ:elsewhere'}}),f=>f.storage.set(marker(pairs[0][1]),'QQ:unknown')]){
  const f=fixture();mutate(f);assert.equal((await f.run()).ok,false);assert.equal(f.writes.length,0);
 }
});
test('读取后端时资产变化会在备份或修复前拒绝，不覆盖玩家的新余额',async()=>{
 const f=fixture(),id=pairs[0][0];f.onRead(()=>{const p=JSON.parse(f.storage.get(profile(id)));p.coins=99999;f.storage.set(profile(id),JSON.stringify(p));});const result=await f.run();assert.equal(result.ok,false);assert.match(result.error,/state changed/);assert.equal(f.writes.length,0);assert.equal(JSON.parse(f.storage.get(profile(id))).coins,99999);
});
test('持久写入边界失败可重新执行，保留备份，已清除的边不回滚也不改资产',async()=>{
 for(const boundary of [0,1,2,3]){const f=fixture(),before=pairs.map(([id])=>f.storage.get(profile(id)));f.fail(boundary);assert.equal((await f.run()).ok,false);const result=await f.run();assert.equal(result.ok,true);assert.equal(f.writes.filter(([key])=>key===backup).length,1);for(let n=0;n<pairs.length;n++)assert.equal(f.storage.get(profile(pairs[n][0])),before[n]);}
});
test('后端别名资产有差异时报告具体路径，既不合并也不写后端',async()=>{
 const f=fixture(),alias=f.backend.get(pairs[1][1]);alias.profile.estate.plots[0].paid=800;const before=JSON.stringify(alias);const result=await f.run();assert.equal(result.ok,true);assert.equal(result.backendAliases[0].businessEqual,false);assert.deepEqual(result.backendAliases[0].differentPaths,['estate.plots.0.paid']);assert.equal(JSON.stringify(f.backend.get(pairs[1][1])),before);
});
