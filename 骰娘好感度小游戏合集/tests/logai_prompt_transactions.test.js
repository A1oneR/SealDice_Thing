'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'logai-prompt-http-'));
const {server,estateProfiles,realtimeEvents}=require('../renderer/server');
const nativeSource=fs.readFileSync(path.join(__dirname,'../骰娘好感度小游戏合集2.js'),'utf8').replace(/\}\)\(\);\s*$/,'globalThis.promptTest={loadProfile,saveProfile,handleEstateWebLogin,reconcileExternalEconomy};})();');
const logaiSource=fs.readFileSync(path.join(__dirname,'../../人工智障Log分析器2_7.js'),'utf8');
function fixture({remote='',quota=3}={}) {
 const stores=new Map(),configs=new Map(),extensions=new Map(),replies=[],tasks=[],lostOperations=[];let context,lose=0,loseOp=null,hook=null;
 const storage=(name)=>{if(!stores.has(name))stores.set(name,new Map());return stores.get(name);};
 const ext={find:n=>extensions.get(n),new:name=>({name,cmdMap:{},storageGet:k=>storage(name).get(k)||'',storageSet(k,v){if(hook)hook(name,k,v);storage(name).set(k,String(v));}}),register:e=>extensions.set(e.name,e),newCmdItemInfo:()=>({}),newCmdExecuteResult:()=>({solved:true}),registerTask(e,type,schedule,fn,id){tasks.push({name:e.name,id,fn});}};
 for(const type of ['Int','String','Bool','Option','Template','Float']){ext['register'+type+'Config']=(e,k,v)=>{if(!configs.has(e.name+':'+k))configs.set(e.name+':'+k,v);};ext['get'+type+'Config']=(e,k)=>configs.get(e.name+':'+k);}
 const reload=()=>{
  context=vm.createContext({seal:{ext,replyToSender(c,m,text){replies.push(text);},replyPerson(){},format:(c,t)=>t},console:{...console,warn(){}},setTimeout,clearTimeout,fetch:async(url,opts)=>{
   const res=await fetch(url,opts);
   if(lose&&url.endsWith('/plugin-economy')){
    const op=JSON.parse(opts.body).args[0];let matches=!loseOp||op===loseOp;
    // Lose both the refund response and the current refund tombstone used by
    // recovery to confirm it; successful confirmation must end the intent.
    if(loseOp==='refund-confirmation')matches=op==='prompt-refund'||op==='prompt-consume'&&(await res.clone().json()).result?.refunded===true;
    if(matches){lose--;lostOperations.push(op);await res.arrayBuffer();throw Error('response lost after commit');}
   }
   return res;
  }});
  new vm.Script(nativeSource).runInContext(context);new vm.Script(logaiSource).runInContext(context);
 };
 reload();configs.set('骰娘好感度（小游戏合集）:启用图片输出',false);
 const ctx={isPrivate:true,privilegeLevel:0,player:{userId:'QQ:prompt-user',name:'配置测试员'}},msg={sender:{userId:'QQ:prompt-user',nickname:'配置测试员'}};
 const p=context.promptTest.loadProfile(ctx.player.userId,ctx.player.name);Object.assign(p,{name:ctx.player.name,registered:true,coins:10000,logaiPromptQuota:quota,syncVersion:1});context.promptTest.saveProfile(p);
 const call=(args,c=ctx)=>extensions.get('log-analyzer').cmdMap.logai.solve(c,msg,{args,rawArgs:args.join(' '),getArgN:i=>args[i-1]||''});
 const create=name=>call(['配置','添加',name,'按原角色和事件分析\n保留表格']);
 const configStore=storage('log-analyzer'),nativeStore=storage('骰娘好感度（小游戏合集）');
 const dailyKey=()=>{const d=new Date(Date.now()+8*3600000);return `logai_config_create_${d.getUTCFullYear()}-${d.getUTCMonth()+1}-${d.getUTCDate()}_QQ:prompt-user`;};
 return {ctx,msg,configStore,nativeStore,replies,create,call,dailyKey,reload,lostOperations,lose(n,op){lose=n;loseOp=op;},hook:fn=>hook=fn,get api(){return context.promptTest;},get bridge(){return context.SealAffectionBridge;},get quota(){return remote?estateProfiles.get(ctx.player.userId).logaiPromptQuota:context.promptTest.loadProfile(ctx.player.userId,ctx.player.name).logaiPromptQuota;},async recover(){await context.withPromptConfigLock(context.recoverPromptConfiguration);},async connect(){configs.set('骰娘好感度（小游戏合集）:图片服务地址',remote);await context.promptTest.handleEstateWebLogin(ctx,msg,['网页','654321'],p);}};
}
const intentKey='logai_prompt_config_intent_v1',catalog=h=>JSON.parse(h.configStore.get('logai_custom_prompts')||'{}');
test('配置创建串行化共享目录：同人并发只用一次免费额度，修改/删除不丢其他配置',async()=>{
 const h=fixture();await Promise.all([h.create('甲'),h.create('乙'),h.create('丙')]);
 assert.deepEqual(Object.keys(catalog(h)).sort(),['丙','乙','甲'].sort());assert.equal(h.quota,1);assert.equal(h.configStore.get(h.dailyKey()),'3');
 const other={...h.ctx,player:{userId:'QQ:other-prompt-user',name:'另一位'}};
 await Promise.all([h.create('丁'),h.call(['配置','添加','他人','保留独立配置'],other),h.call(['配置','删除','甲'])]);
 assert.equal(h.quota,0);assert.equal(catalog(h).甲,undefined);assert.ok(catalog(h).丁);assert.ok(catalog(h).他人);
 await h.call(['配置','添加','他人','非法覆盖']);assert.equal(catalog(h).他人.content,'保留独立配置');
 await h.call(['配置','添加','乙','修改文本']);assert.equal(h.quota,0);assert.equal(catalog(h).乙.content,'修改文本');
 assert.equal(h.configStore.get(intentKey),'');
});
test('配置目录写入失败退还额外额度；免费额度只在目录成功写入后计数',async()=>{
 const h=fixture();let failure=true;h.hook((ext,key)=>{if(failure&&ext==='log-analyzer'&&key==='logai_custom_prompts'){failure=false;throw Error('catalog disk failure');}});
 await h.create('免费失败');assert.equal(h.configStore.get(h.dailyKey()),undefined);assert.equal(h.quota,3);assert.equal(catalog(h).免费失败,undefined);
 await h.create('免费成功');failure=true;await h.create('付费失败');assert.equal(h.quota,3);assert.equal(h.configStore.get(h.dailyKey()),'1');assert.equal(catalog(h).付费失败,undefined);assert.equal(h.configStore.get(intentKey),'');
});
test('重启恢复：已保存目录补齐每日次数；未保存的付费意图只退款且不创建配置',async()=>{
 const h=fixture();h.hook((ext,key)=>{if(ext==='log-analyzer'&&key===h.dailyKey())throw Error('daily disk failure');});
 await h.create('目录已保存');assert.ok(catalog(h).目录已保存);assert.ok(h.configStore.get(intentKey));
 h.hook(null);h.reload();await h.recover();assert.equal(h.configStore.get(h.dailyKey()),'1');assert.equal(h.quota,3);
 const requestId='promptcfg-restart-001',used=await h.bridge.consumePromptQuotaAsync(h.ctx,h.msg,requestId,{recoverByCaller:true});assert.ok(used.ok);assert.equal(h.quota,2);
 h.configStore.set(intentKey,JSON.stringify({schema:1,operationId:requestId,identity:h.ctx.player.userId,userName:h.ctx.player.name,name:'未保存配置',value:{content:'x',owner:h.ctx.player.userId,quotaOperation:requestId},paid:true,dailyKey:h.dailyKey(),dailyCount:2}));
 h.reload();await h.recover();assert.equal(h.quota,3);assert.equal(catalog(h).未保存配置,undefined);assert.equal(h.configStore.get(intentKey),'');await h.recover();assert.equal(h.quota,3);
});
test('纯QQ收据辅助写入故障：消费/退款与档案记录一起保存，重试不能重复扣返',async()=>{
 const h=fixture();let fail=true;h.hook((ext,key)=>{if(fail&&ext==='骰娘好感度（小游戏合集）'&&key.startsWith('aff.logai.receipt:')){fail=false;throw Error('receipt cache failure');}});
 await assert.rejects(h.bridge.consumePromptQuotaAsync(h.ctx,h.msg,'prompt-local-once'),/receipt cache failure/);assert.equal(h.quota,2);
 h.reload();const used=await h.bridge.consumePromptQuotaAsync(h.ctx,h.msg,'prompt-local-once');assert.ok(used.ok);assert.equal(h.quota,2);
 fail=true;await assert.rejects(h.bridge.refundPromptQuotaAsync(h.ctx,h.msg,used.receipt),/receipt cache failure/);assert.equal(h.quota,3);
 h.reload();assert.equal(await h.bridge.refundPromptQuotaAsync(h.ctx,h.msg,used.receipt),false);assert.equal(h.quota,3);
 assert.equal((await h.bridge.consumePromptQuotaAsync(h.ctx,h.msg,'prompt-local-once')).refunded,true);
});
test('消费确认后配置收据保存失败：从先前持久化意图找到同一消费并退款',async()=>{
 const h=fixture();await h.create('基础配置');let fail=true;
 h.hook((ext,key,value)=>{if(fail&&ext==='log-analyzer'&&key===intentKey&&String(value).includes('"receipt"')){fail=false;throw Error('intent receipt write failure');}});
 await h.create('收据保存失败');assert.equal(h.quota,3);assert.equal(catalog(h).收据保存失败,undefined);assert.equal(h.configStore.get(intentKey),'');assert.equal(h.configStore.get(h.dailyKey()),'1');
});
test('配置原文保留换行和表格，配置名与添加子指令相同也不会误截内容',async()=>{
 const h=fixture();const text='人物对照\n|人物|行为|\n|甲|行动|';
 await h.call(['配置','添加','添加',text]);assert.equal(catalog(h).添加.content,text);
 const second={...h.ctx,player:{userId:'QQ:plain-key',name:'兼容键'}};await h.call(['配置','添加','__proto__','独立内容'],second);
 assert.equal(catalog(h).__proto__.content,'独立内容');assert.equal(catalog(h).添加.content,text);
});
test('真实后端：调用方持久化消费结果、丢回复与退款丢回复恢复，不被后台擅自补偿',async t=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(async()=>{realtimeEvents?.close();server.closeAllConnections();await new Promise(r=>server.close(r));});
 const h=fixture({remote:'http://127.0.0.1:'+server.address().port});await h.connect();await h.create('免费配置');
 // Identity preparation now correctly reads the authoritative backend first.
 // Lose committed consume replies, not those earlier read-only status replies.
 h.lose(2,'prompt-consume');await h.create('网络不明配置');assert.deepEqual(h.lostOperations,['prompt-consume','prompt-consume']);assert.equal(h.quota,2);assert.ok(h.configStore.get(intentKey));assert.equal(catalog(h).网络不明配置,undefined);
 await h.api.reconcileExternalEconomy();assert.equal(h.quota,2,'Generic recovery must leave durable caller reservations alone');
 h.reload();h.lose(Infinity,'refund-confirmation');await assert.rejects(h.recover(),/退款尚未确认/);assert.equal(h.quota,3);assert.ok(h.configStore.get(intentKey));
 h.lose(0);h.reload();await h.recover();assert.equal(h.quota,3);assert.equal(h.configStore.get(intentKey),'');assert.equal(JSON.parse(h.nativeStore.get('aff.estate.economy.pending.v1')).length,0);
 await h.create('确认付费配置');assert.equal(h.quota,2);assert.ok(catalog(h).确认付费配置);assert.equal(h.configStore.get(intentKey),'');
 await h.api.reconcileExternalEconomy();assert.equal(h.quota,2);assert.equal(JSON.parse(h.nativeStore.get('aff.estate.economy.pending.v1')).length,0);
 const createsBefore=h.configStore.get(h.dailyKey());
 h.lose(2,'status');await h.create('身份未确认配置');
 assert.deepEqual(h.lostOperations.slice(-2),['status','status']);assert.equal(h.quota,2,'Identity read failures cannot consume or refund quota');
 assert.equal(catalog(h).身份未确认配置,undefined);assert.equal(h.configStore.get(intentKey),'');assert.equal(h.configStore.get(h.dailyKey()),createsBefore);
 h.lose(0);await h.api.reconcileExternalEconomy();assert.equal(h.quota,2);assert.equal(JSON.parse(h.nativeStore.get('aff.estate.economy.pending.v1')).length,0);
 await h.create('身份恢复配置');assert.equal(h.quota,1);assert.ok(catalog(h).身份恢复配置);
});
