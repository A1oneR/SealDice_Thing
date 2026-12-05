'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createRulesRuntime}=require('../renderer/source_rules_runtime'),{createEstateEngine}=require('../renderer/estate_source_engine');
function setup(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'native-results-')),runtime=createRulesRuntime({random:()=>.4}),profiles=new Map();t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));for(const id of ['a','b','c'])profiles.set(id,structuredClone(runtime.seedProfile({id,name:id},{coins:10000,affection:200,syncVersion:1})));const options={profiles,save(){},dataDir:dir,random:()=>.4};let engine=createEstateEngine(options),seq=0;return {profiles,runtime,get engine(){return engine;},restart(){engine=createEstateEngine(options);},qq:(id,game,args,gid='QQ-Group:closed',isPrivate=false)=>engine.run(id,'qqGame',[game,...args],{trustedPlugin:true,qqContext:{groupId:gid,isPrivate},requestId:'native-result-qq-'+(++seq)}),room:game=>JSON.parse(engine.shared().storage[runtime.api.roomKey(game,'QQ-Group:closed')]||'null')};}
test('四只刀原人机弃牌清房：网页保留只读终局，原房间不复活，重启/重复请求不多结算',async t=>{
  const h=setup(t);await h.qq('a','fourKnife',['人机']);const id=h.engine.inspect('a').state.nativeGames[0].id;
  await h.engine.run('a','nativeGame',['fourKnife',id,'刁牌','智能'],{requestId:'native-result-arrange01'});assert.equal(h.room('fourKnife').status,'betting');
  const result=await h.engine.run('a','nativeGame',['fourKnife',id,'弃牌'],{requestId:'native-result-fold01'});assert.equal(h.room('fourKnife'),null);assert.equal(result.view.fourKnifeTable.status,'finished');
  const terminal=result.state.nativeGameResults.find(row=>row.id===id);assert.equal(terminal.closed,true);assert.deepEqual(terminal.operations,[]);assert.deepEqual(terminal.buttons,[]);assert.ok(!Object.hasOwn(result,'nativeFinalRooms'));
  assert.deepEqual(h.engine.inspect('c').state.nativeGameResults,[]);const stats=structuredClone(h.profiles.get('a').stats.fourKnife),coins=h.profiles.get('a').coins,affection=h.profiles.get('a').affection;
  assert.equal(coins,10000+stats.profit);assert.equal(affection,200+stats.affection);
  h.restart();assert.deepEqual(h.engine.inspect('a').state.nativeGameResults[0],terminal);const retry=await h.engine.run('a','nativeGame',['fourKnife',id,'弃牌'],{requestId:'native-result-fold01'});assert.equal(retry.duplicate,true);
  assert.deepEqual({coins:h.profiles.get('a').coins,affection:h.profiles.get('a').affection,stats:h.profiles.get('a').stats.fourKnife},{coins,affection,stats});
  await assert.rejects(h.engine.run('a','nativeGame',['fourKnife',id,'跟注'],{requestId:'native-result-closed01'}),/参与的QQ牌局/);
});
test('QQ原恶魔认输清房：双方分别看到终局，无关玩家不可见，原私聊指向可清理',async t=>{
  const h=setup(t);await h.qq('a','demon',['开房']);await h.qq('b','demon',['加入']);await h.qq('a','demon',['开始']);const id=h.engine.inspect('a').state.nativeGames[0].id;
  await h.qq('a','demon',['认输']);assert.equal(h.room('demon'),null);
  for(const owner of ['a','b']){const table=h.engine.inspect(owner).state.nativeGameResults[0];assert.equal(table.id,id);assert.equal(table.status,'finished');assert.equal(table.closed,true);assert.deepEqual(table.operations,[]);}
  assert.deepEqual(h.engine.inspect('c').state.nativeGameResults,[]);
  h.restart();assert.equal(h.engine.inspect('b').state.nativeGameResults[0].id,id);assert.equal(h.room('demon'),null);
});

test('清理后的原牌局终局跟随连续账户及群迁移，旧身份不再访问，不改变结算资产',async t=>{
  const h=setup(t);await h.qq('a','demon',['开房']);await h.qq('b','demon',['加入']);await h.qq('a','demon',['开始']);await h.qq('a','demon',['认输']);
  const terminal=h.engine.inspect('a').state.nativeGameResults[0],peer=h.engine.inspect('b').state.nativeGameResults[0];
  const peerAssets=structuredClone({coins:h.profiles.get('b').coins,affection:h.profiles.get('b').affection,stats:h.profiles.get('b').stats});
  const account=(id,args,requestId,qqContext={privilegeLevel:100})=>h.engine.run(id,'account',args,{trustedPlugin:true,requestId,qqContext});
  await account('b',['admin','迁移','a','c'],'native-result-migrate01');
  assert.equal(h.engine.inspect('c').state.nativeGameResults[0]?.id,terminal.id);
  assert.equal(h.engine.inspect('b').state.nativeGameResults[0]?.id,peer.id);
  await account('b',['admin','迁移','c','d'],'native-result-migrate02');
  assert.equal(h.engine.inspect('d').state.nativeGameResults[0]?.id,terminal.id);
  await assert.rejects(h.engine.run('a','market',[''],{requestId:'native-result-oldid01'}),/已迁移/);
  await account('b',['group-bind','QQ-Group:closed','QQ-Group:closed-new'],'native-result-group01',{binding:{mode:'group',targetId:'b',sourceGroupId:'QQ-Group:closed',targetGroupId:'QQ-Group:closed-new'}});
  for(const owner of ['b','d']){const rows=h.engine.inspect(owner).state.nativeGameResults;assert.equal(rows.length,1);assert.equal(rows[0].status,'finished');assert.equal(rows[0].closed,true);assert.deepEqual(rows[0].operations,[]);}
  assert.deepEqual({coins:h.profiles.get('b').coins,affection:h.profiles.get('b').affection,stats:h.profiles.get('b').stats},peerAssets);
  h.restart();assert.equal(h.engine.inspect('d').state.nativeGameResults.length,1);assert.equal(h.engine.inspect('d').state.nativeGames.length,0);
});
