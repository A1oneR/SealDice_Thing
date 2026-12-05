'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createRulesRuntime}=require('../renderer/source_rules_runtime');
const {createEstateEngine}=require('../renderer/estate_source_engine');
function setup(){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'qq-games-economy-')),profiles=new Map(),runtime=createRulesRuntime();const p=runtime.seedProfile({id:'QQ:qq-games',name:'原规则牌手'},{coins:10000,syncVersion:1});profiles.set(p.id,structuredClone(p));const save=()=>fs.writeFileSync(path.join(dir,'profiles.json'),JSON.stringify([...profiles]));const engine=createEstateEngine({profiles,save,dataDir:dir,random:()=>0.4});return {dir,profiles,p,engine,save,runtime};}
test('原QQ21点与网页购买共享余额：重试不重复入场，投降按原规则结算并持久化',async()=>{
  const h=setup(),options={trustedPlugin:true,qqContext:{groupId:'QQ-Group:qq-games',isPrivate:false}};
  await assert.rejects(h.engine.run(h.p.id,'qqGame',['blackjack','人机'],{requestId:'qq-game-untrusted01'}),/可信插件/);
  const start=await h.engine.run(h.p.id,'qqGame',['blackjack','人机'],{...options,requestId:'qq-game-start001'});
  assert.equal(start.profile.coins,9900);assert.equal(start.view.kind,'blackjack');assert.ok(start.views.length);
  await Promise.all([h.engine.run(h.p.id,'qqGame',['blackjack','人机'],{...options,requestId:'qq-game-start001'}),h.engine.run(h.p.id,'buy',['deepseek','2'],{requestId:'web-parallel-buy001'})]);
  assert.equal(h.profiles.get(h.p.id).coins,9700);assert.equal(h.profiles.get(h.p.id).logaiModelQuotas.deepseek,2);
  const end=await h.engine.run(h.p.id,'qqGame',['blackjack','放弃'],{...options,requestId:'qq-game-surrender01'});
  assert.equal(end.profile.stats.blackjack.plays,1);assert.equal(end.profile.stats.blackjack.losses,1);assert.equal(end.profile.coins,9700);
  const stored=h.engine.shared().storage[h.runtime.api.roomKey('blackjack','QQ-Group:qq-games')];assert.equal(JSON.parse(stored).status,'finished');
  const restarted=createEstateEngine({profiles:h.profiles,save:h.save,dataDir:h.dir});
  await restarted.run(h.p.id,'qqGame',['blackjack','放弃'],{...options,requestId:'qq-game-surrender01'});
  assert.equal(h.profiles.get(h.p.id).stats.blackjack.plays,1);assert.equal(h.profiles.get(h.p.id).coins,9700);
  await assert.rejects(restarted.run(h.p.id,'qqGame',['blackjack','放弃'],{...options,qqContext:{...options.qqContext,groupId:'other'},requestId:'qq-game-surrender01'}),/不同操作/);
});
test('剩余QQ桌游入场都调用原规则，房间与资产不被旧快照复活',async()=>{
  for(const [game,op,fee] of [['dmd','人机',100],['love','人机',100],['alchemy','人机',100],['tomb','人机',100],['fishingCard','人机',100],['fourKnife','人机',100],['demon','人机',100]]){
    const h=setup(),options={trustedPlugin:true,qqContext:{groupId:'QQ-Group:original-'+game,isPrivate:false}};
    const result=await h.engine.run(h.p.id,'qqGame',[game,op],{...options,requestId:'qq-original-start01'});
    assert.equal(result.profile.coins,10000-fee,game+': original entry');
    assert.ok(Object.keys(h.engine.shared().storage).some(k=>k.startsWith('aff.room.v1:'+game+':')),game+': persisted native room');
    await h.engine.run(h.p.id,'sdk',['pay','200'],{requestId:'qq-original-webpay01'});
    await h.engine.run(h.p.id,'qqGame',[game,'状态'],{...options,incoming:h.p,requestId:'qq-original-state01'});
    assert.equal(h.profiles.get(h.p.id).coins,10000-fee-200,game+': stale QQ snapshot cannot overwrite web payment');
  }
});
