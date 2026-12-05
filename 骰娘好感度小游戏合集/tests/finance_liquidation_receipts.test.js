'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createRulesRuntime}=require('../renderer/source_rules_runtime'),{createEstateEngine}=require('../renderer/estate_source_engine');
async function setup(t,factor){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fx-receipt-')),rt=createRulesRuntime(),profiles=new Map();let now=Date.UTC(2026,9,13,12);
 for(const id of ['a','b'])profiles.set(id,structuredClone(rt.seedProfile({id,name:id},{coins:1000000,affection:200,syncVersion:1})));
 const options={profiles,dataDir:dir,clock:()=>now,random:()=>.5,save(){fs.writeFileSync(path.join(dir,'profiles.json'),JSON.stringify([...profiles]));}};
 let engine=createEstateEngine(options);t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 await engine.run('a','finance',['开仓','MUC/ARK','做多','10000','1000'],{requestId:'fx-receipt-open'});
 const file=path.join(dir,'estate_rules_world.json'),world=JSON.parse(fs.readFileSync(file,'utf8')),market=JSON.parse(world.storage['aff.exchange.global.v1']);
 market.pairs['MUC/ARK'].currentPrice*=factor;world.storage['aff.exchange.global.v1']=JSON.stringify(market);fs.writeFileSync(file,JSON.stringify(world));engine=createEstateEngine(options);
 return {profiles,options,advance(ms){now+=ms;},get engine(){return engine;},restart(){engine=createEstateEngine(options);}};
}
test('行情读取快照不提前展示未提交的强平，提交后钱包、仓位与战报同一版本',async t=>{
 const f=await setup(t,.7),before=structuredClone(f.profiles.get('a')),read=f.engine.inspect('a');
 assert.equal(read.state.finance.account.positions.length,read.profile.exchange.positions.length);
 assert.equal(read.state.coins,read.profile.coins);assert.equal(read.state.finance.account.debt,read.profile.exchange.debt);
 assert.deepEqual(f.profiles.get('a'),before);await f.engine.tickFinance();const settled=f.engine.inspect('a');
 assert.equal(settled.state.finance.account.positions.length,0);assert.equal(settled.profile.exchange.positions.length,0);
 assert.ok(settled.state.finance.account.recentTrades.some(row=>row.type==='FX_LIQUIDATION'));
});
for(const direction of ['做多','做空'])test('穿仓待读通知不吞掉网页首次'+direction+'，重试与重启不重复扣费',async t=>{
 const f=await setup(t,.7);await f.engine.tickFinance();const p=f.profiles.get('a'),before=structuredClone(p);
 assert.ok(p.exchange.pendingLiquidationNotices.length);const args=['开仓','MUC/ARK',direction,'10','1000'],requestId='fx-first-trade-'+(direction==='做多'?'long':'short');
 const result=await f.engine.run('a','finance',args,{requestId});assert.match(result.view.title,/开仓成功/);assert.equal(result.view.exchangeScene.mode,'position_hud');assert.equal(p.exchange.positions.length,1);assert.equal(p.exchange.positions[0].direction,direction==='做多'?'long':'short');
 assert.equal(p.coins,before.coins-1000);assert.equal(p.exchange.debt,before.exchange.debt);assert.equal(p.affection,before.affection);assert.equal(p.exchange.liquidations,1);
 assert.deepEqual(p.exchange.pendingLiquidationNotices,before.exchange.pendingLiquidationNotices);const after=structuredClone(p);f.restart();assert.equal((await f.engine.run('a','finance',args,{requestId})).duplicate,true);
 // A retry may mark the existing position to market; it cannot create or
 // charge a second contract, replay the liquidation, or consume the notice.
 assert.deepEqual([p.coins,p.affection,p.exchange.debt,p.exchange.totalRealizedPnL,p.exchange.liquidations],[after.coins,after.affection,after.exchange.debt,after.exchange.totalRealizedPnL,after.exchange.liquidations]);assert.deepEqual(p.loan,after.loan);assert.deepEqual(p.exchange.recentTrades,after.exchange.recentTrades);assert.deepEqual(p.exchange.pendingLiquidationNotices,after.exchange.pendingLiquidationNotices);
 const contracts=profile=>profile.exchange.positions.map(pos=>[pos.id,pos.pair,pos.direction,pos.leverage,pos.margin,pos.openPrice,pos.lotSize]);assert.deepEqual(contracts(p),contracts(after));
 const notice=await f.engine.run('a','finance',[]);assert.equal(notice.view.exchangeScene.tradeType,'fx_liquidation');assert.equal(p.exchange.positions.length,1);assert.equal(p.exchange.pendingLiquidationNotices.length,0);
});
for(const repay of [false,true])test('重新开仓后30秒行情心率跟随现有仓位'+(repay?'（已还清）':'（仍有穿仓负债）'),async t=>{
 const f=await setup(t,.7);await f.engine.tickFinance();const p=f.profiles.get('a');
 if(repay){p.coins=10000000;await f.engine.run('a','finance',[]);await f.engine.run('a','finance',['还款','全部']);assert.equal(p.exchange.debt,0);}
 else await f.engine.run('a','finance',[]);
 await f.engine.run('a','finance',['开仓','MUC/ARK','做多','10','1000']);assert.equal(p.exchange.positions.length,1);
 const spot=f.engine.inspect('a').state.finance.pairs.find(r=>r.code==='MUC/ARK').currentPrice;p.exchange.positions[0].openPrice=spot*.6;
 const tick=f.engine.inspect('a').state.finance.lastTick;f.advance(30000);await f.engine.tickFinance();const winning=f.engine.inspect('a').state.finance;
 assert.equal(winning.lastTick,tick+1);assert.equal(winning.account.positions.length,1);assert.equal(winning.sanity.bpm,95);assert.match(winning.sanity.status,/狂喜/);
 const pos=p.exchange.positions[0];pos.openPrice=winning.pairs.find(r=>r.code==='MUC/ARK').currentPrice+200/pos.lotSize;
 f.advance(30000);await f.engine.tickFinance();const losing=f.engine.inspect('a').state.finance;assert.equal(losing.lastTick,winning.lastTick+1);assert.equal(losing.account.positions.length,1);assert.ok(losing.sanity.bpm>95&&losing.sanity.bpm!==195);assert.notEqual(losing.sanity.status,winning.sanity.status);
});
test('待读通知存在时非法开仓正常拒绝，原负债、通知和清算记录不重复变化',async t=>{
 const f=await setup(t,.7);await f.engine.tickFinance();const p=f.profiles.get('a'),before=structuredClone(p);
 const result=await f.engine.run('a','finance',['开仓','MUC/ARK','做多','10','100000000'],{requestId:'fx-rejected-after-liquidation'});assert.match(result.view.title,/余额不足/);assert.equal(p.exchange.positions.length,0);
 for(const key of ['coins','affection'])assert.equal(p[key],before[key]);assert.deepEqual(p.exchange,before.exchange);assert.deepEqual(p.loan,before.loan);
});
test('定时器首账户空仓时，其他玩家行情与心率仍发送更新事件',async t=>{
 const f=await setup(t,.7);await f.engine.tickFinance();await f.engine.run('b','finance',['开仓','MUC/ARK','做多','10','1000']);
 const p=f.profiles.get('b'),spot=f.engine.inspect('b').state.finance.pairs.find(pair=>pair.code==='MUC/ARK').currentPrice;p.exchange.positions[0].openPrice=spot*.6;
 const events=[],off=f.engine.subscribe(event=>events.push(event));t.after(off);const initial=f.engine.inspect('b').state.finance.lastTick;
 // The timer's first account has already had its unrelated industry timestamp
 // advanced by another request. Its own rule record need not change this tick.
 f.profiles.get('a').estate.industry.lastTick=f.options.clock()+30000;f.advance(30000);await f.engine.tickFinance();
 assert.ok(events.length>0);const state=f.engine.inspect('b').state.finance;assert.equal(state.lastTick,initial+1);assert.equal(state.sanity.bpm,95);assert.equal(f.profiles.get('a').exchange.positions.length,0);
});
test('空仓强平后的五分钟心率恢复也推送，不要求钱包或仓位变化',async t=>{
 const f=await setup(t,.99993);await f.engine.tickFinance();assert.equal(f.engine.inspect('a').state.finance.sanity.bpm,0);
 const events=[],off=f.engine.subscribe(event=>events.push(event));t.after(off);const before=f.profiles.get('a').coins;f.profiles.get('a').estate.industry.lastTick=f.options.clock()+300001;f.advance(300001);await f.engine.tickFinance();
 assert.ok(events.length>0);assert.equal(f.engine.inspect('a').state.finance.sanity.bpm,62);assert.equal(f.profiles.get('a').coins,before);
});
for(const [name,factor,deficit] of [['穿仓',.7,true],['正残值强平',.99993,false]])test(name+'生成持久清算记录，通知消费、刷新和重启不丢结果或重复结算',async t=>{
 const f=await setup(t,factor),before=structuredClone(f.profiles.get('a'));await f.engine.tickFinance();const p=f.profiles.get('a');
 const record=p.exchange.recentTrades.find(row=>row.type==='FX_LIQUIDATION');assert.ok(record);
 assert.equal(p.exchange.positions.length,0);assert.equal(p.exchange.liquidations,1);assert.equal(record.realized,record.equity-record.margin);
 assert.equal(p.exchange.totalRealizedPnL,record.realized);assert.equal(p.coins,before.coins+record.returned);assert.equal(record.affectionDelta,p.affection-before.affection);
 if(deficit){assert.ok(record.deficit>0);assert.equal(record.due,Math.ceil(record.deficit*1.3));assert.equal(p.exchange.debt,record.due);assert.ok(record.affectionDelta<0);}
 else{assert.ok(record.returned>0);assert.equal(record.deficit,0);assert.equal(record.due,0);assert.equal(p.exchange.debt,0);assert.equal(p.coins,1000000+record.realized);}
 const balance=p.coins,debt=p.exchange.debt,affection=p.affection,realized=p.exchange.totalRealizedPnL;
 const notice=await f.engine.run('a','finance',[]);assert.equal(notice.view.exchangeScene.tradeType,'fx_liquidation');assert.equal(p.exchange.pendingLiquidationNotices.length,0);
 await f.engine.run('a','finance',['外汇']);f.restart();await f.engine.tickFinance();
 assert.deepEqual([p.coins,p.exchange.debt,p.affection,p.exchange.totalRealizedPnL],[balance,debt,affection,realized]);
 assert.deepEqual(f.engine.inspect('a').state.finance.account.recentTrades.find(row=>row.type==='FX_LIQUIDATION'),record);
 assert.ok(!f.engine.inspect('b').state.finance.account.recentTrades.some(row=>row.type==='FX_LIQUIDATION'));
});
