'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createRulesRuntime}=require('../renderer/source_rules_runtime'),{createEstateEngine}=require('../renderer/estate_source_engine');
function setup(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'native-legacy-boundaries-')),rt=createRulesRuntime(),profiles=new Map();
 for(const id of ['a','b'])profiles.set(id,structuredClone(rt.seedProfile({id,name:id},{coins:100000,affection:200,syncVersion:1})));
 const options={dataDir:dir,profiles,save(){}};let engine=createEstateEngine(options),seq=0;
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 return {dir,rt,profiles,get engine(){return engine;},restart(){engine=createEstateEngine(options);},qq:(args)=>engine.run('a','qqGame',['fourKnife',...args],{trustedPlugin:true,qqContext:{groupId:'QQ-Group:healthy'},requestId:'legacy-boundary-'+(++seq)})};
}
test('异常编码旧房间键不阻断同类正常QQ房间，原值保持不变',async t=>{
 const h=setup(t),key='aff.room.v1:fourKnife:%E0%A4%A',raw=JSON.stringify({players:[{id:'a',name:'a'}],status:'waiting'});
 h.engine.adopt({storage:{[key]:raw}});await h.qq(['开房']);await h.qq(['状态']);h.restart();
 assert.equal(h.engine.inspect('a').state.nativeGames.length,1);assert.equal(h.engine.shared().storage[key],raw);assert.equal(h.profiles.get('a').coins,99900);
});
test('空席位旧房间不阻断另一群开局，不被补写房间身份或修改原指向',async t=>{
 const h=setup(t),key=h.rt.api.roomKey('fourKnife','QQ-Group:damaged'),pointer='aff.fourKnife.active.v1:b';
 const raw=JSON.stringify({players:[null,{id:'b',name:'b'}],status:'waiting'}),pointerRaw=JSON.stringify({gid:'QQ-Group:damaged'});
 h.engine.adopt({storage:{[key]:raw,[pointer]:pointerRaw}});await h.qq(['开房']);h.restart();
 assert.equal(h.engine.shared().storage[key],raw);assert.equal(h.engine.shared().storage[pointer],pointerRaw);assert.equal(h.profiles.get('b').coins,100000);
 const row=h.engine.inspect('b').state.nativeGames[0];assert.equal(row.needsRepair,true);
 await assert.rejects(h.engine.run('b','nativeGame',['fourKnife',row.id,'开始'],{requestId:'damaged-room-start'}),/旧牌局/);
 assert.equal(h.engine.shared().storage[key],raw);assert.equal(h.profiles.get('b').coins,100000);
});
test('历史终局凭据中的异常条目被隔离，正常终局、钱包、退款及重启保持可用',async t=>{
 const h=setup(t);let seq=0;
 const demon=(id,args)=>h.engine.run(id,'qqGame',['demon',...args],{trustedPlugin:true,qqContext:{groupId:'QQ-Group:terminal'},requestId:'history-demon-'+(++seq)});
 await demon('a',['开房']);await demon('b',['加入']);await demon('a',['开始']);await demon('a',['认输']);
 const file=path.join(h.dir,'estate_rules_world.json'),world=JSON.parse(fs.readFileSync(file,'utf8'));
 const final=Object.values(world.receipts).flatMap(row=>row.receipt?.nativeFinalRooms||[]).find(row=>row.game==='demon');assert.ok(final);
 world.receipts['damaged-history']={time:Date.now()+1000,receipt:{nativeFinalRooms:[null,{game:'fourKnife',gid:'bad',room:null},{game:'unknown',gid:'bad',room:{players:[{id:'a'}]}},final]}};
 world.receipts['damaged-history-list']={receipt:{nativeFinalRooms:'not-an-array'}};
 fs.writeFileSync(file,JSON.stringify(world));h.restart();
 const before=h.profiles.get('a').coins;assert.ok(h.engine.inspect('a').state.nativeGameResults.some(row=>row.game==='demon'&&!row.needsRepair));
 await h.engine.run('a','sdk',['pay','200'],{requestId:'damaged-history-pay'});await h.engine.run('a','sdk',['refund','damaged-history-pay'],{requestId:'damaged-history-refund'});
 assert.equal(h.profiles.get('a').coins,before);h.restart();assert.deepEqual(JSON.parse(fs.readFileSync(file,'utf8')).receipts['damaged-history'],world.receipts['damaged-history']);
});
