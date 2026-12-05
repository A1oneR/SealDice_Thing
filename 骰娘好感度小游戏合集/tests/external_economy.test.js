'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createRulesRuntime}=require('../renderer/source_rules_runtime');
const {createEstateEngine}=require('../renderer/estate_source_engine');

function fixture(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'external-economy-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  let now=Date.UTC(2026,9,11,4),fail=false;
  const runtime=createRulesRuntime({now,random:()=>0.5});
  const profiles=new Map(['a','b'].map(id=>[id,JSON.parse(JSON.stringify(runtime.seedProfile({id,name:id},{coins:10000,syncVersion:1,logaiModelQuotas:{deepseek:2},logaiPromptQuota:2})))]));
  const options={profiles,dataDir:dir,clock:()=>now,save(){if(fail){fail=false;throw Error('disk unavailable');}fs.writeFileSync(path.join(dir,'profiles.json'),JSON.stringify([...profiles]));}};
  let engine=createEstateEngine(options);
  return {profiles,dir,run:(id,args,requestId,extra={})=>engine.run(id,'external',args,{trustedPlugin:true,requestId,...extra}),engine:()=>engine,advance:()=>now+=7*86400000,fail:()=>fail=true,restart(){engine=createEstateEngine(options);}};
}
test('外部额度与网页购买共用账本：并发去重、旧QQ快照与退款',async t=>{
  const f=fixture(t),old=structuredClone(f.profiles.get('a'));
  const results=await Promise.all(Array.from({length:4},()=>f.run('a',['model-consume','deepseek'],'model-call-0001',{incoming:old})));
  assert.equal(f.profiles.get('a').logaiModelQuotas.deepseek,1);
  assert.equal(new Set(results.map(r=>r.result.receipt)).size,1);
  await f.engine().run('a','buy',['deepseek','3'],{requestId:'web-buy-00001'});
  await f.run('a',['model-consume','DeepSeek-V3'],'model-call-0002',{incoming:old});
  assert.equal(f.profiles.get('a').logaiModelQuotas.deepseek,3);
  await f.run('a',['model-refund',results[0].result.receipt],'model-refund-001');
  assert.equal(f.profiles.get('a').logaiModelQuotas.deepseek,4);
  const twice=await f.run('a',['model-refund',results[0].result.receipt],'model-refund-002');
  assert.equal(twice.result.ok,false);assert.equal(f.profiles.get('a').logaiModelQuotas.deepseek,4);
  f.restart();await f.run('a',['model-consume','deepseek'],'model-call-0001');
  assert.equal(f.profiles.get('a').logaiModelQuotas.deepseek,4);
});
test('退款须为本人且类型相符；骰主豁免只允许可信调用',async t=>{
  const f=fixture(t),r=await f.run('a',['prompt-consume'],'prompt-call-001');
  assert.equal(f.profiles.get('a').logaiPromptQuota,1);
  assert.equal((await f.run('b',['prompt-refund',r.result.receipt],'wrong-owner-001')).result.ok,false);
  assert.equal((await f.run('a',['model-refund',r.result.receipt],'wrong-type-0001')).result.ok,false);
  await f.run('a',['prompt-refund',r.result.receipt],'prompt-refund-01');
  assert.equal(f.profiles.get('a').logaiPromptQuota,2);
  const master=await f.run('a',['model-consume','deepseek'],'master-call-0001',{diceMaster:true});
  assert.equal(master.result.diceMaster,true);assert.equal(f.profiles.get('a').logaiModelQuotas.deepseek,2);
  await assert.rejects(f.engine().run('a','external',['reward','100','1'],{requestId:'browser-grant-01'}),/可信插件/);
  await assert.rejects(f.run('a',['model-consume','deepseek'],'master-call-0001',{diceMaster:false}),/不同操作/);
});

test('同一时刻不同提示词消费凭据彼此独立，最长操作ID的短收据也能各自退款',async t=>{
 const f=fixture(t),first=await f.run('a',['prompt-consume'],'a'.repeat(100)),second=await f.run('a',['prompt-consume'],'b'.repeat(100));
 assert.equal(f.profiles.get('a').logaiPromptQuota,0);assert.notEqual(first.result.receipt,second.result.receipt);
 assert.ok(first.result.receipt.length<=120);assert.ok(second.result.receipt.length<=120);
 await f.run('a',['prompt-refund',first.result.receipt],'distinct-refund-01');
 await f.run('a',['prompt-refund',second.result.receipt],'distinct-refund-02');
 assert.equal(f.profiles.get('a').logaiPromptQuota,2);
});
test('漫画每周一次免费，多个付费任务各自退款，跨周不删除新免费权益',async t=>{
  const f=fixture(t),free=await f.run('a',['comic-consume'],'comic-free-0001');
  const first=await f.run('a',['comic-consume'],'comic-paid-0001'),second=await f.run('a',['comic-consume'],'comic-paid-0002');
  assert.equal(free.result.cost,0);assert.equal(first.result.cost,1000);assert.equal(second.result.cost,1000);
  assert.equal(f.profiles.get('a').coins,8000);
  await f.run('a',['comic-refund',first.result.receipt],'comic-refund-001');
  await f.run('a',['comic-refund',second.result.receipt],'comic-refund-002');
  assert.equal(f.profiles.get('a').coins,10000);
  f.advance();const next=await f.run('a',['comic-consume'],'comic-next-0001');assert.equal(next.result.cost,0);
  await f.run('a',['comic-refund',free.result.receipt],'comic-old-free-01');
  assert.equal((await f.run('a',['comic-consume'],'comic-next-0002')).result.cost,1000);
  await f.run('a',['comic-refund',next.result.receipt],'comic-next-refund');
  assert.equal((await f.run('a',['comic-consume'],'comic-new-free-01')).result.cost,0);
});
test('奖励币与好感同一事务，重启和写入故障不会重复派奖',async t=>{
  const f=fixture(t);f.fail();
  await assert.rejects(f.run('a',['reward','200','5','FUT 单场'],'fut-match-000001'),/disk unavailable/);
  assert.equal(fs.existsSync(path.join(f.dir,'estate_transaction_pending.json')),true);
  f.restart();assert.equal(f.profiles.get('a').coins,10200);assert.equal(f.profiles.get('a').affection,5);
  await f.run('a',['reward','200','5','FUT 单场'],'fut-match-000001');
  assert.equal(f.profiles.get('a').coins,10200);assert.equal(f.profiles.get('a').affection,5);
  for(const args of [['reward','-1','0'],['reward','1.5','0'],['reward','1','NaN']])await assert.rejects(f.run('a',args,'invalid-'+args[1].replace('.','x')));
});

test('模型/漫画档案收据与周权益进入统一提交，重启及旧快照不能覆盖退款墓碑',async t=>{
 const f=fixture(t),old=structuredClone(f.profiles.get('a'));
 const model=await f.run('a',['model-consume','deepseek'],'model-ledger-once'),free=await f.run('a',['comic-consume'],'comic-ledger-free');
 const paid=await f.run('a',['comic-consume'],'comic-ledger-paid');
 const profile=f.profiles.get('a');assert.equal(profile.logaiGenerationTransactions[model.result.receipt].type,'model');assert.equal(profile.logaiGenerationTransactions[paid.result.receipt].cost,1000);assert.equal(profile.logaiComicState.freeReceipt,free.result.receipt);
 f.fail();await assert.rejects(f.run('a',['comic-refund',paid.result.receipt],'comic-ledger-return'),/disk unavailable/);
 f.restart();assert.equal(f.profiles.get('a').coins,10000);assert.equal(f.profiles.get('a').logaiGenerationTransactions[paid.result.receipt].refunded,true);
 await f.run('a',['comic-refund',paid.result.receipt],'comic-ledger-return',{incoming:old});assert.equal(f.profiles.get('a').coins,10000);
 await f.run('a',['model-refund',model.result.receipt],'model-ledger-return',{incoming:old});assert.equal(f.profiles.get('a').logaiModelQuotas.deepseek,2);
 f.restart();assert.equal(f.profiles.get('a').logaiGenerationTransactions[model.result.receipt].refunded,true);
 assert.equal((await f.run('a',['comic-consume'],'comic-ledger-still-used')).result.cost,1000);
});
