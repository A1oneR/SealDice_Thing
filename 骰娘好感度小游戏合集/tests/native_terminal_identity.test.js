'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createRulesRuntime}=require('../renderer/source_rules_runtime'),{createEstateEngine}=require('../renderer/estate_source_engine');
const rng=seed=>()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296;
function setup(t,seed=2848){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'native-terminal-id-')),rt=createRulesRuntime({random:()=>.4}),profiles=new Map();let random=rng(seed),now=1791817400000,seq=0;
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));for(const id of ['a','b','c'])profiles.set(id,structuredClone(rt.seedProfile({id,name:id},{coins:100000,affection:200,syncVersion:1})));
  const options={profiles,dataDir:dir,random:()=>random(),clock:()=>now,save(){}};let engine=createEstateEngine(options);
  return {profiles,get engine(){return engine;},restart(){engine=createEstateEngine(options);},resetShuffle(){random=rng(seed);},tick(){now+=1000;},qq:(id,game,args,gid,requestId='terminal-id-'+(++seq))=>engine.run(id,'qqGame',[game,...args],{trustedPlugin:true,requestId,qqContext:{groupId:gid}})};
}

test('原四只刀真实洗牌起手四条立即清房：相同时间同群连续两局仍有独立终局及幂等结算',async t=>{
  const h=setup(t),gid='QQ-Group:instant-terminal',results=[];
  for(let i=0;i<2;i++){
    h.resetShuffle();const response=await h.qq('a','fourKnife',['人机'],gid,'instant-terminal-'+i);
    assert.equal(response.view.fourKnifeTable.status,'finished','The original seeded shuffle must genuinely deal four of a kind');assert.equal(h.engine.inspect('a').state.nativeGames.length,0);
    const history=h.engine.inspect('a').state.nativeGameResults;assert.equal(history.length,i+1);results.push(history[0].id);
    assert.equal(h.profiles.get('a').stats.fourKnife.plays,i+1);assert.equal(h.profiles.get('a').stats.fourKnife.fourKnifeFourOfAKind,i+1);
    const assets=structuredClone(h.profiles.get('a'));const retry=await h.qq('a','fourKnife',['人机'],gid,'instant-terminal-'+i);assert.equal(retry.duplicate,true);assert.deepEqual(h.profiles.get('a'),assets);
  }
  assert.notEqual(results[0],results[1]);h.restart();assert.equal(h.engine.inspect('a').state.nativeGameResults.length,2);
});

test('迁移复制原收据不能把旧终局排到最新终局之前，最近六场与真实完成时间一致',async t=>{
  const h=setup(t,1),ids=[];
  for(let i=0;i<7;i++){
    const gid='QQ-Group:history-'+i;h.tick();await h.qq('a','demon',['开房'],gid);await h.qq('b','demon',['加入'],gid);await h.qq('a','demon',['开始'],gid);
    const id=h.engine.inspect('a').state.nativeGames.find(row=>row.game==='demon').id;await h.qq(i===6?'b':'a','demon',['认输'],gid);ids.push(id);
  }
  assert.deepEqual(h.engine.inspect('a').state.nativeGameResults.map(row=>row.id),ids.slice(-6).reverse());
  h.tick();await h.engine.run('b','account',['admin','迁移','a','c'],{trustedPlugin:true,qqContext:{privilegeLevel:100},requestId:'history-migrate01'});
  assert.deepEqual(h.engine.inspect('c').state.nativeGameResults.map(row=>row.id),ids.slice(-6).reverse());
  const assets=structuredClone(h.profiles.get('c'));h.restart();assert.deepEqual(h.engine.inspect('c').state.nativeGameResults.map(row=>row.id),ids.slice(-6).reverse());assert.deepEqual(h.profiles.get('c'),assets);
});

test('同群保留的已完成四只刀房转为起手四条人机，仍保存新终局而非沿用旧终局',async t=>{
  const h=setup(t),gid='QQ-Group:finished-to-instant';await h.qq('a','fourKnife',['开房'],gid);await h.qq('b','fourKnife',['加入'],gid);h.resetShuffle();
  await h.qq('a','fourKnife',['开始'],gid);const old=h.engine.inspect('a').state.nativeGames[0];assert.equal(old.status,'finished');
  h.resetShuffle();const result=await h.qq('a','fourKnife',['人机'],gid);assert.equal(result.view.fourKnifeTable.status,'finished');
  const rows=h.engine.inspect('a').state.nativeGameResults;assert.equal(rows.length,2);assert.notEqual(rows[0].id,old.id);assert.equal(h.engine.inspect('b').state.nativeGameResults.length,1);assert.equal(h.profiles.get('a').stats.fourKnife.plays,2);
});
