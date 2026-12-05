'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createRulesRuntime}=require('../renderer/source_rules_runtime');
function fixture(){
 let now=Date.UTC(2026,9,11,4),runtime=createRulesRuntime({now,random:()=>0.5}),fault=null;
 const id='QQ:generation-ledger',ctx={isPrivate:true,player:{userId:id,name:'额度事务'}},msg={sender:{userId:id,nickname:'额度事务'}};
 runtime.seedProfile({id,name:ctx.player.name},{coins:10000,registered:true,logaiModelQuotas:{deepseek:4,claude:2}});
 function arm(){const set=runtime.storage.set.bind(runtime.storage);runtime.storage.set=(key,value)=>{if(fault&&fault(key,value)){fault=null;throw Error('injected storage failure');}return set(key,value);};}
 arm();
 return {ctx,msg,id,get api(){return runtime.api;},get storage(){return runtime.storage;},get profile(){return runtime.profile(id);},fail:fn=>fault=fn,reload(advance=0){const saved=[...runtime.storage];now+=advance;runtime=createRulesRuntime({now,random:()=>0.5});for(const [key,value]of saved)runtime.storage.set(key,value);arm();}};
}
test('模型扣除与收据原子保存：辅助写失败和重载后同一请求不多扣、不多退',()=>{
 const h=fixture(),op='model-operation-once';h.fail(k=>k.startsWith('aff.logai.receipt:'));
 assert.throws(()=>h.api.consumeModelQuota(h.ctx,h.msg,'deepseek',op),/storage failure/);assert.equal(h.profile.logaiModelQuotas.deepseek,3);
 h.reload();const result=h.api.consumeModelQuota(h.ctx,h.msg,'deepseek',op);assert.ok(result.ok);assert.equal(h.profile.logaiModelQuotas.deepseek,3);
 assert.equal(h.api.consumeModelQuota(h.ctx,h.msg,'claude',op).reason,'request_mismatch');assert.equal(h.profile.logaiModelQuotas.claude,2);
 h.fail(k=>k.startsWith('aff.logai.receipt:'));assert.throws(()=>h.api.refundModelQuota(h.ctx,h.msg,result.receipt),/storage failure/);assert.equal(h.profile.logaiModelQuotas.deepseek,4);
 h.reload();assert.equal(h.api.refundModelQuota(h.ctx,h.msg,result.receipt),false);assert.equal(h.api.consumeModelQuota(h.ctx,h.msg,'deepseek',op).refunded,true);assert.equal(h.profile.logaiModelQuotas.deepseek,4);
});
test('漫画免费权益与付费币在单档案保存：收据或周缓存写失败可恢复且不重复退款',()=>{
 const h=fixture();h.fail(k=>k.startsWith('aff.logai.receipt:'));
 assert.throws(()=>h.api.consumeComicGeneration(h.ctx,h.msg,'comic-free-once'),/storage failure/);h.reload();const free=h.api.consumeComicGeneration(h.ctx,h.msg,'comic-free-once');assert.equal(free.cost,0);assert.equal(h.api.getComicGenerationStatus(h.ctx,h.msg).used,true);
 h.fail(k=>k.startsWith('aff.logai.comic.v1:'));assert.throws(()=>h.api.consumeComicGeneration(h.ctx,h.msg,'comic-paid-once'),/storage failure/);assert.equal(h.profile.coins,9000);
 h.reload();const paid=h.api.consumeComicGeneration(h.ctx,h.msg,'comic-paid-once');assert.equal(paid.cost,1000);assert.equal(h.profile.coins,9000);
 h.fail(k=>k.startsWith('aff.logai.receipt:'));assert.throws(()=>h.api.refundComicGeneration(h.ctx,h.msg,paid.receipt),/storage failure/);assert.equal(h.profile.coins,10000);
 h.reload();assert.equal(h.api.refundComicGeneration(h.ctx,h.msg,paid.receipt),false);assert.equal(h.api.consumeComicGeneration(h.ctx,h.msg,'comic-paid-once').refunded,true);assert.equal(h.profile.coins,10000);
 h.fail(k=>k.startsWith('aff.logai.receipt:'));assert.throws(()=>h.api.refundComicGeneration(h.ctx,h.msg,free.receipt),/storage failure/);h.reload();assert.equal(h.api.getComicGenerationStatus(h.ctx,h.msg).used,false);assert.equal(h.api.consumeComicGeneration(h.ctx,h.msg,'comic-free-once').refunded,true);
 assert.equal(h.api.consumeComicGeneration(h.ctx,h.msg,'comic-new-free-once').cost,0);
});
test('档案主写失败不消费；固定时钟/随机数下多笔模型与漫画收据独立',()=>{
 const h=fixture();h.fail(k=>k===h.api.profileKey(h.id));assert.throws(()=>h.api.consumeModelQuota(h.ctx,h.msg,'deepseek','model-main-failure'),/storage failure/);assert.equal(h.profile.logaiModelQuotas.deepseek,4);
 h.fail(k=>k===h.api.profileKey(h.id));assert.throws(()=>h.api.consumeComicGeneration(h.ctx,h.msg,'comic-main-failure'),/storage failure/);assert.equal(h.api.getComicGenerationStatus(h.ctx,h.msg).used,false);assert.equal(h.profile.coins,10000);
 const models=[h.api.consumeModelQuota(h.ctx,h.msg,'deepseek'),h.api.consumeModelQuota(h.ctx,h.msg,'deepseek')],comics=[h.api.consumeComicGeneration(h.ctx,h.msg),h.api.consumeComicGeneration(h.ctx,h.msg),h.api.consumeComicGeneration(h.ctx,h.msg)];
 assert.equal(new Set([...models,...comics].map(x=>x.receipt)).size,5);assert.equal(h.profile.coins,8000);assert.equal(h.profile.logaiModelQuotas.deepseek,2);
 for(const x of models)assert.equal(h.api.refundModelQuota(h.ctx,h.msg,x.receipt),true);for(const x of comics)assert.equal(h.api.refundComicGeneration(h.ctx,h.msg,x.receipt),true);
 assert.equal(h.profile.coins,10000);assert.equal(h.profile.logaiModelQuotas.deepseek,4);
});
test('旧收据与旧周权益兼容，退款归属/类型隔离，跨周不清新权益',()=>{
 const h=fixture(),comicKey='aff.logai.comic.v1:'+encodeURIComponent(h.id);
 h.storage.set(comicKey,JSON.stringify({freeWeek:'2026-10-05',receipt:'legacy-comic',cost:1000}));
 h.storage.set('aff.logai.receipt:legacy-model',JSON.stringify({id:h.id,code:'deepseek',costQuota:1}));
 assert.equal(h.api.refundModelQuota(h.ctx,h.msg,'legacy-model'),true);assert.equal(h.profile.logaiModelQuotas.deepseek,5);
 assert.equal(h.api.refundComicGeneration(h.ctx,h.msg,'legacy-comic'),true);assert.equal(h.profile.coins,11000);
 const free=h.api.consumeComicGeneration(h.ctx,h.msg,'legacy-new-free');h.reload(7*86400000);const next=h.api.consumeComicGeneration(h.ctx,h.msg,'next-week-free');assert.equal(next.cost,0);
 assert.equal(h.api.refundComicGeneration(h.ctx,h.msg,free.receipt),true);assert.equal(h.api.getComicGenerationStatus(h.ctx,h.msg).used,true);
 assert.equal(h.api.refundModelQuota(h.ctx,h.msg,next.receipt),false);const other={...h.ctx,player:{userId:'QQ:other',name:'他人'}};assert.equal(h.api.refundComicGeneration(other,{sender:other.player},next.receipt),false);
 assert.equal(h.api.consumeModelQuota(h.ctx,h.msg,'deepseek','bad').reason,'invalid_request_id');assert.equal(h.api.consumeComicGeneration(h.ctx,h.msg,'bad').reason,'invalid_request_id');
});
