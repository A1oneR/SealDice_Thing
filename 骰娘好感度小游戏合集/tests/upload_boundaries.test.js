'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createRulesRuntime}=require('../renderer/source_rules_runtime'),{createEstateEngine}=require('../renderer/estate_source_engine');
function setup(t,random=()=>.9){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'upload-boundary-')),rt=createRulesRuntime(),profiles=new Map();
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));for(const id of ['a','b','c'])profiles.set(id,structuredClone(rt.seedProfile({id,name:id},{coins:100000,affection:200,syncVersion:1})));
  const options={profiles,dataDir:dir,random,save(){}};let engine=createEstateEngine(options),seq=0;
  return {profiles,rt,get engine(){return engine;},restart(){engine=createEstateEngine(options);},qq:(id,game,args,gid='QQ-Group:upload-boundary',requestId='upload-boundary-'+(++seq),snapshot)=>engine.run(id,'qqGame',[game,...args],{trustedPlugin:true,qqContext:{groupId:gid},requestId,snapshot})};
}
test('原炼金混合房随机Bot先手：开局推进到真人，保留原洗牌、牌数和幂等收据',async t=>{
  const h=setup(t);await h.qq('a','alchemy',['开房']);await h.qq('b','alchemy',['加入']);
  const result=await h.qq('a','alchemy',['开始'],undefined,'upload-alchemy-start01');
  const key=h.rt.api.roomKey('alchemy','QQ-Group:upload-boundary'),room=JSON.parse(h.engine.shared().storage[key]);
  assert.equal(room.players[room.starter].isBot,true,'The original random starter must actually be a bot');
  assert.equal(room.players[room.turn].isBot,false);assert.ok(room.logs.length>1);
  const cards=[...room.deck,...room.discard,...room.players.flatMap(p=>[...p.hand,...p.pool])];assert.equal(cards.length,80);assert.equal(new Set(cards.map(c=>c.id)).size,80);
  const saved=JSON.stringify(h.engine.shared().storage[key]),assets=structuredClone([...h.profiles]);
  const retry=await h.qq('a','alchemy',['开始'],undefined,'upload-alchemy-start01');assert.equal(retry.duplicate,true);assert.equal(JSON.stringify(h.engine.shared().storage[key]),saved);assert.deepEqual([...h.profiles],assets);
  assert.ok(result.state.nativeGames.some(row=>row.game==='alchemy'));h.restart();assert.equal(JSON.stringify(h.engine.shared().storage[key]),saved);
});
test('恶魔真实终局排行榜持久化、重试不多结算、改名和合并只保留合并档案一行',async t=>{
  const h=setup(t,()=>.4);await h.qq('a','demon',['开房']);await h.qq('b','demon',['加入']);await h.qq('a','demon',['开始']);
  await h.qq('a','demon',['认输'],undefined,'upload-demon-finish01');
  const board=()=>JSON.parse(h.engine.shared().storage['aff.demon.board.v1']||'[]');assert.equal(board().length,2);
  const before=structuredClone([...h.profiles]);assert.equal((await h.qq('a','demon',['认输'],undefined,'upload-demon-finish01')).duplicate,true);assert.deepEqual([...h.profiles],before);
  h.restart();assert.equal(board().length,2);const rank=await h.qq('a','demon',['排行']);assert.ok(rank.view.quote.includes('评分'));assert.ok(!rank.view.quote.includes('暂无排行'));
  await h.engine.run('a','account',['rename','新名字'],{trustedPlugin:true,requestId:'upload-board-rename01'});assert.equal(board().find(row=>row.id==='a').name,'新名字');
  await h.engine.run('c','account',['admin','迁移','a','b'],{trustedPlugin:true,qqContext:{privilegeLevel:100},requestId:'upload-board-migrate01'});
  assert.equal(board().length,1);const p=h.profiles.get('b');assert.deepEqual(board()[0],{id:'b',name:p.name,rating:p.demon.rating,wins:p.demon.wins,losses:p.demon.losses});assert.equal(p.demon.wins+p.demon.losses,2);
  const merged=structuredClone(board());h.restart();assert.deepEqual(board(),merged);
  await h.qq('b','demon',['排行'],undefined,undefined,{storage:{'aff.demon.board.v1':JSON.stringify([{id:'a',name:'stale',rating:9999,wins:900,losses:0}])}});assert.deepEqual(board(),merged);
});
