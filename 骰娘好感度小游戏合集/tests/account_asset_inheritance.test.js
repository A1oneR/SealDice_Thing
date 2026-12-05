'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createRulesRuntime}=require('../renderer/source_rules_runtime');
const now=1791700000000,clone=value=>JSON.parse(JSON.stringify(value));
function fixture(){
 const runtime=createRulesRuntime({now}),api=runtime.api;
 function profile(id,name,registered=true){const p=api.loadProfile(id);Object.assign(p,{registered,name:registered?name:'',coins:2000});return p;}
 function seed(...profiles){for(const p of profiles)api.jsonSet(api.profileKey(p.id),p);api.jsonSet('aff.registry.v1',{ids:profiles.filter(p=>p.registered).map(p=>p.id),names:Object.fromEntries(profiles.filter(p=>p.registered).map(p=>[p.id,p.name]))});}
 return {runtime,api,profile,seed};
}

test('空目标继承完整原资产，不用默认庄园/金融/额度覆盖来源；嵌套归属改为目标',()=>{
 const h=fixture(),a=h.profile('QQ:asset-new','',false),b=h.profile('OpenQQ:asset-old','旧档案');
 b.coins=3800;b.affection=260;b.estate.farm.plots[0]={id:1,cropId:'potato',plantTime:now-100,matureTime:now+3600000,yield:6,seedCost:90};
 b.estate.industry.machines['1,1']={type:'smelter',dir:'>',recipe:'iron',size:'1x1',level:3,buffer:{iron_ore:7},outBuffer:{iron_ingot:2},accumSec:9,totalCost:600};
 b.estate.rental.inventory.fridge=2;b.estate.rental.buffs.fridge=now+3600000;b.estate.rental.windows.fridge=[[now-1000,now+3600000]];
 b.estate.warehouse={'土豆':5};b.exchange.stocks.X={shares:4,avgCost:12,name:'原股票'};b.exchange.ipoSubs.Y=1500;
 b.exchange.positions=[{id:'open-position',ownerId:b.id,margin:200,pair:'USD/CNY'}];b.logaiModelQuotas={deepseek:8};b.logaiPromptQuota=3;
 b.logaiGenerationTransactions={'old-refund':{id:b.id,type:'model',code:'deepseek',refunded:true}};
 b.slotFreeSpin={remaining:2,lockedBet:100};b.demon={rating:1234,kills:5};b.webAuctionEscrow={room:{id:b.id,amount:500}};
 const merged=h.api.mergeProfiles(a,b,b.id,a.id);
 assert.equal(merged.coins,3800);assert.equal(merged.affection,260);assert.equal(merged.name,b.name);
 assert.deepEqual(clone(merged.estate),{...clone(b.estate),veinSeed:'seed:'+b.id});assert.equal(merged.exchange.stocks.X.shares,4);assert.equal(merged.exchange.positions[0].ownerId,a.id);
 assert.equal(merged.exchange.ipoSubs.Y,1500);assert.deepEqual(clone(merged.logaiModelQuotas),{deepseek:8});assert.equal(merged.logaiPromptQuota,3);
 assert.equal(merged.logaiGenerationTransactions['old-refund'].id,a.id);assert.equal(merged.logaiGenerationTransactions['old-refund'].refunded,true);
 assert.equal(merged.slotFreeSpin.remaining,2);assert.equal(merged.demon.kills,5);assert.equal(merged.webAuctionEscrow.room.id,a.id);
});

test('两份已注册档案合并仓库批次、自产保护、成本、购买限额与累计经营统计',()=>{
 const h=fixture(),a=h.profile('QQ:warehouse-target','新档案'),b=h.profile('QQ:warehouse-source','旧档案');
 a.estate.warehouse={'土豆':2};a.estate.warehouseProduced={'土豆':2};a.estate.warehouseLots={'土豆':[{count:2,cost:5,source:'self',protected:true,storedAt:now-2000}]};
 b.estate.warehouse={'土豆':3};b.estate.warehouseProduced={'土豆':0};b.estate.warehouseLots={'土豆':[{count:3,cost:10,source:'market',protected:false,storedAt:now-1000}]};
 b.estate.farm.plots[0]={id:1,cropId:'potato',plantTime:now,matureTime:now+100000,yield:5};
 a.estate.farm.totalHarvests=4;b.estate.farm.totalHarvests=8;a.estate.industry.stats.totalProduced={iron:2};b.estate.industry.stats.totalProduced={iron:3,copper:1};
 a.estate.marketBuyLimits={epoch:10,items:{'土豆':5}};b.estate.marketBuyLimits={epoch:10,items:{'土豆':7}};
 a.estate.lastStealRent={'QQ:third':now-5000};b.estate.lastStealRent={'QQ:third':now-1000};
 const result=h.api.mergeProfiles(a,b,b.id,a.id).estate;
 assert.equal(result.warehouse['土豆'],5);assert.equal(result.warehouseProduced['土豆'],2);assert.equal(result.warehouseCosts['土豆'],8);assert.equal(result.warehouseStoredTime['土豆'],now-2000);
 assert.equal(result.warehouseLots['土豆'].length,2);assert.equal(result.warehouseLots['土豆'][0].protected,true);assert.equal(result.warehouseLots['土豆'][1].source,'market');
 assert.equal(result.farm.plots[0].cropId,'potato');assert.equal(result.farm.totalHarvests,12);assert.deepEqual(clone(result.industry.stats.totalProduced),{iron:5,copper:1});
 assert.equal(result.marketBuyLimits.items['土豆'],12);assert.equal(result.lastStealRent['QQ:third'],now-1000);
});

test('金融本金/冻结资金、独立仓位、额度和退款墓碑都保留，不截断待清算通知',()=>{
 const h=fixture(),a=h.profile('QQ:finance-target','新档案'),b=h.profile('QQ:finance-source','旧档案');
 a.exchange.stocks.X={shares:2,avgCost:5,name:'X'};b.exchange.stocks.X={shares:3,avgCost:10,name:'X'};
 a.exchange.positions=[{id:'same',margin:100}];b.exchange.positions=[{id:'same',margin:200}];a.exchange.ipoSubs.X=500;b.exchange.ipoSubs.X=1000;
 a.exchange.debt=10;b.exchange.debt=20;a.exchange.pendingLiquidationNotices=['a'];b.exchange.pendingLiquidationNotices=['b'];
 a.logaiModelQuotas={deepseek:2};b.logaiModelQuotas={deepseek:3,other:1};a.logaiPromptQuota=1;b.logaiPromptQuota=4;
 a.logaiGenerationTransactions={a:{id:a.id,type:'model',refunded:true}};b.logaiGenerationTransactions={b:{id:b.id,type:'comic',refunded:false}};
 a.logaiComicState={freeWeek:'2026-10-05',freeReceipt:'a'};b.logaiComicState={freeWeek:'2026-09-28',freeReceipt:'b'};
 a.demon={rating:1200,kills:2,modeStats:{classic:{wins:2}}};b.demon={rating:1100,kills:4,modeStats:{classic:{wins:3}}};
 const result=h.api.mergeProfiles(a,b,b.id,a.id);
 assert.equal(result.exchange.stocks.X.shares,5);assert.equal(result.exchange.stocks.X.avgCost,8);assert.equal(result.exchange.positions.length,2);assert.notEqual(result.exchange.positions[0].id,result.exchange.positions[1].id);
 assert.equal(result.exchange.ipoSubs.X,1500);assert.equal(result.exchange.debt,30);assert.deepEqual(clone(result.exchange.pendingLiquidationNotices),['a','b']);
 assert.deepEqual(clone(result.logaiModelQuotas),{deepseek:5,other:1});assert.equal(result.logaiPromptQuota,5);assert.equal(result.logaiGenerationTransactions.a.refunded,true);assert.equal(result.logaiGenerationTransactions.b.id,a.id);
 assert.equal(result.logaiComicState.freeWeek,'2026-10-05');assert.equal(result.demon.rating,1300);assert.equal(result.demon.kills,6);assert.equal(result.demon.modeStats.classic.wins,5);
});

test('合并后的待兑奖彩票与借款不被40/5000展示兼容上限截掉，同编号独立资产都保留',()=>{
 const h=fixture(),a=h.profile('QQ:large-target','新档案'),b=h.profile('QQ:large-source','旧档案');
 const ticket=index=>({id:'ticket-'+index,issue:'future',red:[1,2,3,4,5],blue:6,cost:10,count:1,boughtAt:now});
 a.lottery.tickets=Array.from({length:40},(_,i)=>ticket(i));b.lottery.tickets=Array.from({length:40},(_,i)=>ticket(i));
 const loan=index=>({id:'loan-'+index,borrowedAt:now,principal:150,due:195,affectionLost:2,origin:'证券穿仓'});
 a.loan.loans=Array.from({length:5000},(_,i)=>loan(i));b.loan.loans=Array.from({length:5000},(_,i)=>loan(i));
 const result=h.api.mergeProfiles(a,b,b.id,a.id),tickets=h.api.normalizeLotteryData(result.lottery).tickets,loans=h.api.normalizeLoanData(result.loan).loans;
 assert.equal(tickets.length,80);assert.equal(new Set(tickets.map(t=>t.id)).size,80);assert.equal(tickets.reduce((total,t)=>total+t.cost,0),800);
 assert.equal(loans.length,10000);assert.equal(new Set(loans.map(l=>l.id)).size,10000);assert.equal(loans.reduce((total,l)=>total+l.due,0),1950000);
});

test('同类未结算票券及不同消费同编号冲突在写入前阻止，两个原档案保持完整',()=>{
 for(const type of ['tickets','receipts']){
  const h=fixture(),a=h.profile('QQ:conflict-target','新档案'),b=h.profile('QQ:conflict-source','旧档案');
  if(type==='receipts'){a.logaiGenerationTransactions={same:{id:a.id,type:'model',code:'a'}};b.logaiGenerationTransactions={same:{id:b.id,type:'model',code:'b'}};}
  h.seed(a,b);
  if(type==='tickets'){h.api.jsonSet(h.api.scratchTicketKey(a.id),{id:'a',prize:100});h.api.jsonSet(h.api.scratchTicketKey(b.id),{id:'b',prize:200});}
  const before=JSON.stringify([...h.runtime.storage]);assert.equal(h.api.migrateUserIdentity(b.id,a.id),false);assert.equal(JSON.stringify([...h.runtime.storage]),before,type+' must not partially migrate');
 }
});

test('迁移继承旧漫画周缓存、证券活跃登记及恶魔房间归属，消费退款仍归新账户',()=>{
 const h=fixture(),a=h.profile('QQ:inherit-target','',false),b=h.profile('QQ:inherit-source','旧档案');b.logaiModelQuotas={deepseek:5};
 b.logaiGenerationTransactions={receipt:{id:b.id,type:'model',code:'deepseek',costQuota:1,refunded:false}};h.seed(a,b);
 h.api.jsonSet('aff.logai.comic.v1:'+encodeURIComponent(b.id),{freeWeek:'2026-10-05',freeReceipt:'free'});
 h.api.jsonSet('aff.exchange.active_traders.v1',[{userId:b.id,lastActive:now},{userId:a.id,lastActive:now-1000}]);
 h.api.jsonSet(h.api.roomKey('demon','private:'+b.id),{ownerId:b.id,players:[{id:b.id,name:b.name,items:['香烟']}],status:'playing'});
 assert.equal(h.api.migrateUserIdentity(b.id,a.id),true);
 const p=h.api.loadProfile(a.id),ctx={player:{userId:a.id,name:p.name}},msg={sender:{userId:a.id,nickname:p.name}};
 assert.equal(p.logaiComicState.freeWeek,'2026-10-05');assert.equal(h.api.jsonGet('aff.logai.comic.v1:'+encodeURIComponent(b.id),null),null);
 assert.equal(h.api.jsonGet('aff.exchange.active_traders.v1',[]).length,1);assert.equal(h.api.jsonGet('aff.exchange.active_traders.v1',[])[0].userId,a.id);
 const room=h.api.jsonGet(h.api.roomKey('demon','private:'+a.id),null);assert.equal(room.ownerId,a.id);assert.equal(room.players[0].id,a.id);assert.deepEqual(clone(room.players[0].items),['香烟']);
 assert.equal(h.api.refundModelQuota(ctx,msg,'receipt'),true);assert.equal(h.api.loadProfile(a.id).logaiModelQuotas.deepseek,6);assert.equal(h.api.refundModelQuota(ctx,msg,'receipt'),false);
});
