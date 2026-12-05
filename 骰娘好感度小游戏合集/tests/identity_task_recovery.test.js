'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createRulesRuntime}=require('../renderer/source_rules_runtime'),{createEstateEngine}=require('../renderer/estate_source_engine');
const clone=v=>JSON.parse(JSON.stringify(v)),now=1791700000000;
function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'identity-tasks-'));t.after(()=>{assert.equal(path.dirname(dir),os.tmpdir());fs.rmSync(dir,{recursive:true,force:true});});
 const rt=createRulesRuntime({now,random:()=>.5}),profiles=new Map();let fail=false;
 for(const [id,coins] of [['QQ:origin',10000],['QQ:target',1000],['QQ:final',500],['QQ:other',1000]])profiles.set(id,clone(rt.seedProfile({id,name:id},{coins,logaiModelQuotas:{deepseek:4},logaiPromptQuota:4,syncVersion:1})));
 const options={profiles,dataDir:dir,clock:()=>now,random:()=>.5,save(){if(fail)throw Error('injected identity task save');fs.writeFileSync(path.join(dir,'profiles.json'),JSON.stringify([...profiles]));}};
 let engine=createEstateEngine(options),sequence=0;
 const run=(id,args,requestId,extra={})=>engine.run(id,'external',args,{trustedPlugin:true,requestId,...extra});
 const move=(sourceId,targetId)=>engine.run('QQ:other','account',['admin','迁移',sourceId,targetId],{trustedPlugin:true,requestId:'identity-move-'+(++sequence),qqContext:{privilegeLevel:100}});
 return {rt,profiles,dir,run,move,engine:()=>engine,fail:v=>fail=v,restart(){engine=createEstateEngine(options);}};
}
test('在途模型/提示词/漫画收据跨两次迁移仍可重试和退款，旧身份不能新消费或退他人收据',async t=>{
 const f=fixture(t),source='QQ:origin',target='QQ:target',final='QQ:final';
 const model=await f.run(source,['model-consume','deepseek'],'task-old-model'),prompt=await f.run(source,['prompt-consume'],'task-old-prompt'),free=await f.run(source,['comic-consume'],'task-old-comic-free'),paid=await f.run(source,['comic-consume'],'task-old-comic-paid');
 const targetOnly=await f.run(target,['model-consume','deepseek'],'target-own-model'),stale=clone(f.profiles.get(source));
 await f.move(source,target);await f.move(target,final);const initial=clone(f.profiles.get(final));
 const replay=await f.run(source,['model-consume','deepseek'],'task-old-model',{incoming:{...stale,syncVersion:999999,logaiModelQuotas:{deepseek:999}}});assert.equal(replay.duplicate,true);assert.equal(replay.profile.id,final);assert.equal(f.profiles.get(final).logaiModelQuotas.deepseek,initial.logaiModelQuotas.deepseek);
 assert.equal((await f.run(source,['model-consume','deepseek'],'task-old-never-consumed')).result.reason,'identity_migrated');assert.equal(f.profiles.has(source),false);
 assert.equal((await f.run(source,['model-refund',targetOnly.result.receipt],'task-wrong-original-owner')).result.ok,false);
 assert.equal((await f.run(source,['comic-refund',model.result.receipt],'task-wrong-quota-type')).result.reason,'receipt_type_mismatch');
 await f.run(source,['model-refund',model.result.receipt],'task-return-model');await f.run(source,['prompt-refund',prompt.result.receipt],'task-return-prompt');await f.run(source,['comic-refund',paid.result.receipt],'task-return-comic');
 assert.equal(f.profiles.get(final).logaiModelQuotas.deepseek,initial.logaiModelQuotas.deepseek+1);assert.equal(f.profiles.get(final).logaiPromptQuota,initial.logaiPromptQuota+1);assert.equal(f.profiles.get(final).coins,initial.coins+1000);
 assert.equal((await f.run(source,['comic-refund',paid.result.receipt],'task-return-comic')).duplicate,true);assert.equal((await f.run(source,['comic-refund',paid.result.receipt],'task-second-comic-return')).result.ok,false);
 assert.equal((await f.run(source,['receipt-status',model.result.receipt],'task-model-status')).result.refunded,true);
 assert.equal((await f.run(source,['model-consume','deepseek'],'task-old-model')).result.refunded,true,'cached consume must report the current refund tombstone');
 await f.run(source,['comic-refund',free.result.receipt],'task-return-free-comic');assert.equal((await f.run(final,['comic-consume'],'task-current-free-comic')).result.cost,0);
});
test('退款持久化故障和重启后旧调用重放：目标只收回一次额度',async t=>{
 const f=fixture(t),used=await f.run('QQ:origin',['model-consume','deepseek'],'task-durable-consume');await f.move('QQ:origin','QQ:target');
 const before=f.profiles.get('QQ:target').logaiModelQuotas.deepseek;f.fail(true);await assert.rejects(f.run('QQ:origin',['model-refund',used.result.receipt],'task-durable-return'),/injected/);
 f.fail(false);f.restart();const result=await f.run('QQ:origin',['model-refund',used.result.receipt],'task-durable-return');assert.equal(result.duplicate,true);assert.equal(result.result.ok,true);assert.equal(f.profiles.get('QQ:target').logaiModelQuotas.deepseek,before+1);
 assert.equal((await f.run('QQ:target',['model-refund',used.result.receipt],'task-durable-return')).duplicate,true);assert.equal(f.profiles.get('QQ:target').logaiModelQuotas.deepseek,before+1);
});
test('纯QQ已消费的稳定操作导入服务器后，原调用不再扣费，目标别名同样去重',async t=>{
 const f=fixture(t),rt=f.rt,source=f.profiles.get('QQ:origin');rt.api.saveProfile(source);
 const ctx={isPrivate:true,player:{userId:source.id,name:source.name}},msg={sender:{userId:source.id}};
 const used=rt.api.consumeModelQuota(ctx,msg,'deepseek','pure-before-web-model');f.profiles.set(source.id,clone(rt.api.loadProfile(source.id)));
 await f.move(source.id,'QQ:target');const before=f.profiles.get('QQ:target').logaiModelQuotas.deepseek;
 const replay=await f.run(source.id,['model-consume','deepseek'],'pure-before-web-model');assert.equal(replay.result.receipt,used.receipt);assert.equal(f.profiles.get('QQ:target').logaiModelQuotas.deepseek,before);
 assert.equal((await f.run('QQ:target',['model-consume','deepseek'],'pure-before-web-model')).duplicate,true);assert.equal(f.profiles.get('QQ:target').logaiModelQuotas.deepseek,before);
 const legacy={id:source.id,type:'model',code:'deepseek',costQuota:1,refunded:false};
 const result=await f.run(source.id,['model-refund','legacy-known-receipt'],'pure-legacy-refund',{snapshot:{storage:{'aff.logai.receipt:legacy-known-receipt':JSON.stringify(legacy)}}});assert.equal(result.result.ok,true);assert.equal(f.profiles.get('QQ:target').logaiModelQuotas.deepseek,before+1);
 const twice=await f.run(source.id,['model-refund','legacy-known-receipt'],'pure-legacy-second',{snapshot:{storage:{'aff.logai.receipt:legacy-known-receipt':JSON.stringify(legacy)}}});assert.equal(twice.result.ok,false);assert.equal(f.profiles.get('QQ:target').logaiModelQuotas.deepseek,before+1);
});
test('外部奖励收据和来源归属随迁移保存，原FUT重复回调不重复派奖',async t=>{
 const f=fixture(t);await f.run('QQ:origin',['reward','200','5','原比赛'],'task-fut-reward-once');await f.move('QQ:origin','QQ:target');
 const before=clone(f.profiles.get('QQ:target'));assert.ok(before.externalRewardTransactions['task-fut-reward-once'].identityOwners.includes('identity:QQ:origin'));
 const replay=await f.run('QQ:origin',['reward','200','5','原比赛'],'task-fut-reward-once');assert.equal(replay.duplicate,true);assert.equal(f.profiles.get('QQ:target').coins,before.coins);assert.equal(f.profiles.get('QQ:target').affection,before.affection);
 assert.equal((await f.run('QQ:origin',['reward','200','5','新比赛'],'task-fut-not-recorded')).result.ok,false,'unregistered old-identity rewards need upstream task proof');
 await assert.rejects(f.run('QQ:origin',['reward','201','5','原比赛'],'task-fut-reward-once'),/不同操作/);
});
test('纯QQ异步桥接可找回原收据和退款，奖励同档案原子去重，不新建旧身份',async()=>{
 const rt=createRulesRuntime({now,random:()=>.5}),a=clone(rt.seedProfile({id:'QQ:pure-a',name:'旧用户'},{coins:10000,logaiModelQuotas:{deepseek:3},logaiPromptQuota:3})),b=clone(rt.seedProfile({id:'QQ:pure-b',name:'新用户'},{coins:1000,logaiModelQuotas:{deepseek:1},logaiPromptQuota:1}));rt.api.saveProfile(a);rt.api.saveProfile(b);
 const ctx={isPrivate:true,player:{userId:a.id,name:a.name}},msg={sender:{userId:a.id}},model=await rt.bridge.consumeModelQuotaAsync(ctx,msg,'deepseek','pure-model-before-move'),prompt=await rt.bridge.consumePromptQuotaAsync(ctx,msg,'pure-prompt-before-move');
 await rt.bridge.rewardAsync(ctx,msg,200,5,'原比赛','pure-fut-before-move');const snapshot=rt.api.loadProfile(a.id);await rt.bridge.rewardAsync(ctx,msg,200,5,'原比赛','pure-fut-before-move');assert.equal(rt.api.loadProfile(a.id).coins,snapshot.coins);
 assert.equal(rt.api.migrateUserIdentity(a.id,b.id),true);const before=clone(rt.api.loadProfile(b.id));
 assert.equal((await rt.bridge.consumeModelQuotaAsync(ctx,msg,'deepseek','pure-model-before-move')).receipt,model.receipt);assert.equal((await rt.bridge.consumeModelQuotaAsync(ctx,msg,'deepseek','pure-new-model-on-deleted-id')).reason,'identity_migrated');
 assert.equal(await rt.bridge.refundModelQuotaAsync(ctx,msg,model.receipt,'pure-model-return'),true);assert.equal(await rt.bridge.refundModelQuotaAsync(ctx,msg,model.receipt,'pure-model-return-2'),false);assert.equal((await rt.bridge.getQuotaReceiptAsync(ctx,msg,model.receipt)).refunded,true);
 assert.equal(await rt.bridge.refundPromptQuotaAsync(ctx,msg,prompt.receipt,'pure-prompt-return'),true);assert.equal(rt.api.loadProfile(b.id).logaiModelQuotas.deepseek,before.logaiModelQuotas.deepseek+1);assert.equal(rt.api.loadProfile(b.id).logaiPromptQuota,before.logaiPromptQuota+1);
 assert.equal((await rt.bridge.consumeModelQuotaAsync(ctx,msg,'deepseek','pure-model-before-move')).refunded,true);await rt.bridge.rewardAsync(ctx,msg,200,5,'原比赛','pure-fut-before-move');assert.equal(rt.api.loadProfile(b.id).coins,before.coins);assert.equal(rt.api.jsonGet(rt.api.profileKey(a.id),null),null);
});
