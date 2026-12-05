'use strict';

// Economic rules execute only in the original plugin. The server owns persistence
// and serializes commands; the browser supplies intents, never prices or yields.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {createRulesRuntime, sourceHash} = require('./source_rules_runtime');
const leisure=require('./leisure_source_rules');
const external=require('./external_economy_rules');
const qqGames=require('./qq_game_rules');
const nativeGames=require('./native_games');
const accounts=require('./account_rules');
const identity=require('./account_identity');
const clone = value => JSON.parse(JSON.stringify(value));
const isArcadeKey = key => /^aff\.videoPoker\.session\.v1:/.test(key) || /^aff\.lottery\.draw[.:]/.test(key) || ['aff.grandJackpot.v1','aff.videoPoker.jackpot.v1'].includes(key);
const isWorldKey = key => accounts.isStorageKey(key) || qqGames.isStorageKey(key) || external.isStorageKey(key) || /^aff\.estate\.(market_state\.v[23]|rentalForecast\.v1|oracleDossiers\.v3)$/.test(key) || /^aff\.exchange\.(global|active_traders)\.v1$/.test(key) || /^aff\.scratch\.ticket\.v1:/.test(key) || isArcadeKey(key) || leisure.isSessionKey(key) || leisure.isCatalogueKey(key);
const arcadeDomains=['slot','videoPoker','lottery','deathDice','loan'];
const normalizer = createRulesRuntime();
function normalize(profile) {
  if (!profile) return;
  profile.coins = Number.isFinite(profile.coins) ? profile.coins : 0;
  profile.affection = Number.isFinite(profile.affection) ? profile.affection : 0;
  const old = profile.estate || {};
  // Earlier web builds used a separate type for the source's 2x2 assembler.
  for(const m of Object.values(old.industry?.machines||{}))if(m?.type==='adv_assembler'){m.type='assembler';m.size='2x2';m.w=2;m.h=2;}
  const veins = old.industry?.veins;
  if (!profile.estateWebLegacy && ['farms','ranches','houses','pendingRent'].some(key => old[key] && (!Array.isArray(old[key]) || old[key].length))) {
    profile.estateWebLegacy = Object.fromEntries(['farms','ranches','houses','pendingRent'].filter(key => old[key] != null).map(key => [key,clone(old[key])]));
  }
  profile.estate = clone(normalizer.api.normalizeEstateData(old));
  if(Array.isArray(profile.estateHoldings))profile.estateHoldings=profile.estateHoldings.map(row=>({...row,estate:clone(normalizer.api.normalizeEstateData(row.estate))}));
  profile.exchange = clone(normalizer.api.normalizeExchangeData(profile.exchange));
  if (veins) profile.estate.industry.veins = veins;
}
const allowed = {
  holdings: new Set(['','查看','列表','切换']),
  farm: new Set(['','查看','状态','大厅','总览','开垦','解锁','种子','商店','播种','种植','收获','收割']),
  ranch: new Set(['','查看','状态','大厅','总览','扩建','解锁','幼崽','商店','养殖','购买','收获','收取']),
  housing: new Set(['','查看','状态','大厅','总览','楼盘','购地','买地','解锁','建筑','图鉴','商店','房产','建造','建房','升级','升星','批量升级','拆迁','拆除','收租','收取']),
  market: new Set(['','查看','大盘','行情','买入','购买','进货','批量买入','批量购买','出售','卖','卖出','批量出售','批量卖出','一键出售','清仓','全卖']),
  warehouse: new Set(['','查看','状态','出售','卖出','卖','批量出售','批量卖出','清仓','一键出售','全卖']),
  equipment: new Set(['','商店','列表','库存','仓库','设备库','租用','租赁','购买','使用','情报','预报','教程','帮助','雷达']),
  industry: new Set(['','查看','面板','大厅','总览','工厂','预览','诊断','分析','教程','帮助','建筑库','配方库','里程碑',
    '扩建','建造','铺设','配方','拆除','框选拆除','升级','过滤','筛选','反向筛选','仓库','终端','补充燃料','搬迁矿脉','创生矿脉','市场','蓝图','图纸',
    '动图','模拟','产线预览','走向','preview','gif','simulate','溯源','排查','卡点','找卡点','指南','说明','help','milestone','科技里程碑','成就','科技',
    '设施库','机器库','建筑列表','设备库','设施图鉴','建筑图鉴','建筑','设施','机器','放置','安放','所有配方','图鉴','设配方','生产','开拓','购买土地','开地',
    '铺传送带','连线','铺','传送带','清理','回收','demolish','remove','del','批量拆除','强化','改造','upgrade','分拣','filter','反向分拣','排除筛选',
    '工业仓库','存货','库存','出口','入库','物流','直运','出货','终端机','terminal','exporter','燃料','加燃料','加煤','供煤','加料','fuel',
    '移动矿脉','地质重塑','矿脉迁移','迁移矿脉','重塑矿脉','relocate','勘探矿脉','创建矿脉','生成矿脉','创生','探矿','genesis','createvein','大宗','交易所','行情']),
  security:new Set(['','查看','状态','雇佣','签约','购买','自定义','专属','配置']),
  finance:new Set(['','查看','状态','总览','教程','指南','帮助','help','tutorial','持仓','账户','资产','portfolio','仓位','positions','货币','currency','股票','股市','stocks','stock','外汇','fx','forex','开仓','做多','做空','买外汇','买入外汇','平仓','平','close','还款','还债','repay','打新','申购','ipo','买入','买股票','buy','卖出','卖股票','sell']),
  steal:new Set(['crop','animal','rent']),
  external:external.operations, qqGame:qqGames.games,nativeGame:qqGames.games,account:accounts.operations,
  sdk:new Set(['pay','consume','transfer','refund']),
  scratch:new Set(['','帮助','help','菜单','买','购买','buy','刮','刮开','scratch']),
  slot:new Set(['','帮助','help','规则','教程','免费','旋转','spin']),
  videoPoker:new Set(['','帮助','help','菜单','统计','记录','stats','保留','留','hold','换','更换','draw','翻牌','比大','比小','大','小','high','low','收下','领取','collect','cashout','复活','revive','放弃','quit']),
  lottery:new Set(['','帮助','help','菜单','状态','status','历史','记录','history','兑奖结果','结果','result','兑奖','领取','claim','买','购买','buy','随机','机选','random','批量','多注','batch','网页批量','机选倍投']),
  deathDice:new Set(['','帮助','help','菜单','简单','困难','easy','hard']),
  loan:new Set(['','状态','帮助','help','还','还款','repay','申请','借','借款','borrow']),
  profile:new Set(['','首页','总览','1','2','3','4','5','6','7','8','9','10','统计']),
  fishing:new Set(['','帮助','开始','小鱼塘','江水','大海','继续','收杆','图鉴','鱼鉴','dex','stop','bank','continue','start','博弈','止损']),
  work:new Set(['','开始','新题','专家数独','结束','下班','跳过','放弃','答案','提交','按','操作','统计','教程','规则','help','start','new','skip','answer','press','stats','end']),
  farkle:new Set(['','人机','单人','投掷','投','选择','保留','存分','收手','状态','教程','规则','开房','创建','加入','开始','机器人','退出','清理','联机开房','联机加入','返回单人','roll','keep','bank','status','bot','create','join','start','leave','clear','rule','help']),
  cthulhudle:new Set(['','单人','猜','是','否','放弃','认输','清理','重置','状态','教程','规则','开房','多人','联机开房','联机加入','返回单人','solo','pve','pvp','组队','create','surrender','giveup','reset','clear','help','帮助']),
  poker:new Set(['','状态','教程','规则','人机','单人','开房','加入','机器人','开始','看牌','过牌','跟注','加注','全押','弃牌','下一手','继续','发牌','下一局','再来','退出','清理','联机开房','联机加入','返回单人']),
  landlord:new Set(['','状态','教程','规则','人机','单人','锦标赛','开房','加入','机器人','开始','看牌','叫','叫地主','不叫','明牌','不明牌','摊打','不摊打','报到','不报到','报到打','报到不打','出牌','不出','推进','解卡','下一局','再来一局','退出','清理','联机开房','联机加入','返回单人']),
  sign:new Set(['']),gift:new Set(['','菜单','列表','帮助','help']),store:new Set(['','首页','上一页','下一页']),buy:new Set([''])
};
function validate(domain,args) {
  if (!allowed[domain] || !Array.isArray(args) || args.length > (domain==='lottery'?4000:['work','qqGame','landlord'].includes(domain)?64:12) || !args.every((a,i) => typeof a === 'string' && a.length <= (domain==='lottery'&&args[0]==='网页批量'&&i===1?20000:domain==='industry'&&['蓝图','图纸'].includes(args[0])&&i===2?200000:domain==='work'?2048:domain==='security'&&i>=2?200:120)) || !(allowed[domain].has(args[0] || '') || ['warehouse','equipment','slot','videoPoker','lottery','cthulhudle','gift','buy','store'].includes(domain) && (['cthulhudle','gift','buy'].includes(domain)||/^\d+$/.test(args[0]||'')))) throw Error('无效的庄园操作');
  if(domain==='store'&&args.length>1)throw Error('网页商店只允许查看商品');
  if(domain==='buy'&&args.length>2)throw Error('无效购买参数');
  if(domain==='buy'&&args[1]!=null&&(!Number.isSafeInteger(Number(args[1]))||Number(args[1])<1||Number(args[1])>1000))throw Error('购买数量必须在1到1000之间');
}
function createEstateEngine({profiles, save, dataDir, clock=Date.now, random}) {
  const file = path.join(dataDir,'estate_rules_world.json'),journal=path.join(dataDir,'estate_transaction_pending.json');
  const listeners=new Set();
  let webStore=null;
  let world = {revision:0,storage:{},inventory:{},inventoryBaseline:{},fees:[],financeActive:false,receipts:{}}, queue=Promise.resolve();
  if (fs.existsSync(file)) world=Object.assign(world,JSON.parse(fs.readFileSync(file,'utf8')));
  function recoverPending(){if(fs.existsSync(journal)){
    const pending=JSON.parse(fs.readFileSync(journal,'utf8'));
    if(pending.schema!==1||!pending.world||!Array.isArray(pending.profiles))throw Error('庄园事务恢复记录损坏，请保留原文件排查');
    const restoredRooms=webStore&&listeners.size?[...new Set([...(webStore.capture().rooms||[]),...(pending.world.webGames?.rooms||[])].map(([id])=>id))]:[];
    const revokedOwners=Object.keys(pending.world.sessionEpochs||{}).filter(id=>(Number(pending.world.sessionEpochs[id])||0)!==sessionEpoch(id));
    world=pending.world;
    const ids=new Set(pending.profiles.map(([id])=>id));for(const id of profiles.keys())if(!ids.has(id))profiles.delete(id);
    for(const [id,p] of pending.profiles){const live=profiles.get(id);if(live){for(const key of Object.keys(live))delete live[key];Object.assign(live,p);}else profiles.set(id,p);}
    if(webStore&&world.webGames)webStore.restore(world.webGames);
    persist();save();fs.unlinkSync(journal);
    // A durable commit can finish without its original HTTP reply or event.
    // Re-publish recovered state after persistence; never replay the mutation.
    for(const listener of listeners){try{listener({domain:'recovery',restoredRooms,revokedOwners});}catch(error){console.warn('[Estate recovery events]',error.message);}}
  }}
  recoverPending();
  function persist() {
    fs.mkdirSync(dataDir,{recursive:true});
    fs.writeFileSync(file+'.tmp',JSON.stringify(world,null,2)); fs.renameSync(file+'.tmp',file);
  }
  function commit(){
    fs.mkdirSync(dataDir,{recursive:true});fs.writeFileSync(journal+'.tmp',JSON.stringify({schema:1,world,profiles:[...profiles]}));fs.renameSync(journal+'.tmp',journal);
    persist();save();fs.unlinkSync(journal);
  }
  function restoreProfiles(snapshot){
    const ids=new Set(snapshot.map(([id])=>id));for(const id of profiles.keys())if(!ids.has(id))profiles.delete(id);
    for(const [id,p] of snapshot){const live=profiles.get(id);if(live){for(const key of Object.keys(live))delete live[key];Object.assign(live,p);}else profiles.set(id,p);}
  }
  function registerWebStore(adapter,migrate){
    webStore=adapter;if(world.webGames)adapter.restore(world.webGames);
    if(migrate?.()){world.webGames=adapter.capture();world.revision++;commit();}
  }
  async function transactWeb({id,requestId,fingerprint,mutate,work}){
    if(!webStore)throw Error('网页桌游事务尚未初始化');
    if(requestId!=null&&(typeof requestId!=='string'||!/^[A-Za-z0-9_-]{8,100}$/.test(requestId)))throw Object.assign(Error('无效的操作凭据'),{status:400});
    const previous=queue;let release;queue=new Promise(r=>release=r);await previous;
    let beforeWorld,beforeProfiles,beforeWeb;
    try{
      recoverPending();beforeWorld=clone(world);beforeProfiles=clone([...profiles]);beforeWeb=webStore.capture();
      const key=mutate&&requestId?`web:${id}:${requestId}`:null,seen=key&&world.receipts[key];
      if(seen){if(seen.fingerprint!==fingerprint)throw Object.assign(Error('同一操作凭据不能用于不同操作'),{status:409});return {...clone(seen.response),duplicate:true};}
      const response=await work();
      if(response.status>=400||response.body?.ok===false){world=beforeWorld;restoreProfiles(beforeProfiles);webStore.restore(beforeWeb);return response;}
      const changedIds=[];
      for(const [playerId,p] of profiles){
        const old=beforeProfiles.find(([pid])=>pid===playerId)?.[1];
        if(JSON.stringify(p)!==JSON.stringify(old)){
          if(!Number.isSafeInteger(p.coins)||p.coins<0)throw Error('游戏币结算金额无效');
          p.coins=Math.min(2000000000,p.coins);
          if(!Number.isFinite(p.affection))throw Error('好感度结算无效');
          p.affection=Math.max(-1000000000,Math.min(1000000000,p.affection));
          p.syncVersion=Math.max(Number(p.syncVersion)||0,(Number(old?.syncVersion)||0)+1);p.updatedAt=clock();p._dirty=true;changedIds.push(playerId);
        }
      }
      const afterWeb=webStore.capture(),changed=changedIds.length||JSON.stringify(beforeWeb)!==JSON.stringify(afterWeb);
      if(key){const durable={status:response.status,body:clone(response.body)};delete durable.body.botReplay;world.receipts[key]={fingerprint,response:durable,time:clock(),domain:'webGame'};}
      if(changed||key){world.webGames=afterWeb;world.revision++;commit();}
      for(const playerId of changedIds)for(const listener of listeners){try{listener({id:playerId,domain:'webGame',requestId:playerId===id?requestId:undefined});}catch(error){console.warn('[Estate events]',error.message);}}
      return response;
    }catch(error){
      if(beforeWorld&&!fs.existsSync(journal)){world=beforeWorld;restoreProfiles(beforeProfiles);webStore.restore(beforeWeb);}
      throw error;
    }finally{release();}
  }
  function adopt(snapshot,persistNow=true) {
    if (!snapshot) return;
    snapshot=clone(snapshot);
    const economyConfigOnly=snapshot.economyConfigOnly==='v1';
    if(economyConfigOnly){
      if(!world.revision)throw Error('庄园后端尚未初始化，请通过 .庄园 网页 重新同步后再使用额度联动');
      if(Object.keys(snapshot).some(key=>!['economyConfigOnly','storage','arcadeConfig'].includes(key))||Object.keys(snapshot.storage||{}).some(key=>!['aff.logai.models.v1','aff.logai.prompt_cfg.v1'].includes(key)&&!external.isStorageKey(key)))throw Error('精简额度快照包含不允许的数据');
    }
    // A late QQ snapshot cannot reopen a table under a migrated group. Move
    // profile references to the final group without reimporting old rooms.
    for(const source of Object.keys(world.groupIdentities||{})){
      const seen=new Set();let target=source;
      while(world.groupIdentities?.[target]){if(seen.has(target))throw Error('群身份迁移记录循环');seen.add(target);target=world.groupIdentities[target].targetId;}
      for(const key of Object.keys(snapshot.storage||{}))if(/^aff\.room\.v1:/.test(key)&&decodeURIComponent(key.slice(key.lastIndexOf(':')+1))===source)delete snapshot.storage[key];
      for(const [key,value] of Object.entries(snapshot.storage||{}))if(/^aff\.\w+\.active\.v1:/.test(key)&&value)snapshot.storage[key]=JSON.stringify(normalizer.api.identityAdjusted(JSON.parse(value),source,target));
      snapshot.profiles=(snapshot.profiles||[]).map(profile=>normalizer.api.identityAdjusted(profile,source,target));
    }
    snapshot.profiles=(snapshot.profiles||[]).map(canonicalEstateReferences);
    for(const [sourceId,{targetId}] of Object.entries(world.identities||{})){
      for(const key of Object.keys(snapshot.storage||{})){
        if(identity.storageKey(key,sourceId,targetId)!==key){delete snapshot.storage[key];continue;}
        // A delayed group-room snapshot must not restore an old participant.
        if(/^aff\.room\.v1:/.test(key)&&typeof snapshot.storage[key]==='string'){
          const room=JSON.parse(snapshot.storage[key]);
          if(room.players?.some(p=>p.id===sourceId))delete snapshot.storage[key];
        }
      }
      for(const [name,count] of Object.entries(snapshot.inventoryBaseline?.[sourceId]||{}))if(snapshot.inventory)snapshot.inventory[name]=Math.max(0,(snapshot.inventory[name]||0)-count);
      if(snapshot.inventoryBaseline)delete snapshot.inventoryBaseline[sourceId];
    }
    if (!world.revision) for (const [key,value] of Object.entries(snapshot.storage||{})) if (isWorldKey(key) && typeof value === 'string') world.storage[key]=value;
    if(snapshot.storage?.['aff.exchange.global.v1']&&!world.storage['aff.exchange.global.v1']){
      for(const key of ['aff.exchange.global.v1','aff.exchange.active_traders.v1'])if(typeof snapshot.storage[key]==='string')world.storage[key]=snapshot.storage[key];
    }
    if(world.storage['aff.exchange.global.v1'])world.financeActive=true;
    world.arcadeConfig=world.arcadeConfig||{};
    if(snapshot.presentation){
      const incoming=snapshot.presentation,templates={};let size=0;
      for(const [key,value] of Object.entries(incoming.templates||{})){
        if(!key.startsWith('文案_')||!normalizer.configs.has(key))continue;
        const rows=typeof value==='string'?[value]:Array.isArray(value)?value:null;
        if(!rows||rows.length>128||rows.some(row=>typeof row!=='string'||row.length>10000))throw Error('自定义文案配置格式或长度无效');
        size+=JSON.stringify(rows).length;if(size>262144)throw Error('自定义文案总长度超过限制');
        templates[key]=clone(value);
      }
      world.presentation={templates,diceName:typeof incoming.diceName==='string'?incoming.diceName.slice(0,100):'骰娘'};
    }
    for(const key of ['双色球单注价格','借款首次好感损失','借款叠加好感损失'])if(Number.isSafeInteger(snapshot.arcadeConfig?.[key]))world.arcadeConfig[key]=snapshot.arcadeConfig[key];
    if(typeof snapshot.arcadeConfig?.['老虎机跳过免费轮转盘']==='boolean')world.arcadeConfig['老虎机跳过免费轮转盘']=snapshot.arcadeConfig['老虎机跳过免费轮转盘'];
    for(const key of ['每日签到游戏币','每日签到好感','提示词配额购买价格','提示词配额好感加持'])if(Number.isSafeInteger(snapshot.arcadeConfig?.[key]))world.arcadeConfig[key]=snapshot.arcadeConfig[key];
    for(const [key,value] of Object.entries(snapshot.storage||{}))if(leisure.isCatalogueKey(key)&&typeof value==='string')world.storage[key]=value;
    world.leisureAuthority=world.leisureAuthority||{};
    for(const [key,value] of Object.entries(snapshot.storage||{}))if(leisure.isSessionKey(key)&&typeof value==='string'&&!world.leisureAuthority[key]&&!Object.hasOwn(world.storage,key))world.storage[key]=value;
    world.scratchAuthority=world.scratchAuthority||{};
    for(const [key,value] of Object.entries(snapshot.storage||{}))if(/^aff\.scratch\.ticket\.v1:/.test(key)&&typeof value==='string'&&!world.scratchAuthority[key])world.storage[key]=value;
    world.arcadeAuthority=world.arcadeAuthority||{};
    for(const [key,value] of Object.entries(snapshot.storage||{}))if(isArcadeKey(key)&&typeof value==='string'&&!world.arcadeAuthority[key]&&!Object.hasOwn(world.storage,key))world.storage[key]=value;
    if(!world.poolSeeded&&snapshot.storage?.['aff.grandJackpot.v1']){
      const initial=Number(JSON.parse(snapshot.storage['aff.grandJackpot.v1']));
      if(!Number.isFinite(initial)||initial<0)throw Error('旧大奖池记录无效');
      const applied=new Set(snapshot.jackpotReceipts||[]),pending=world.fees.filter(f=>!applied.has(f.id)).reduce((sum,f)=>sum+f.amount,0);
      const value=Math.round(Math.max(0,initial+pending)*100)/100;
      for(const key of ['aff.grandJackpot.v1','aff.videoPoker.jackpot.v1'])world.storage[key]=JSON.stringify(value);
      world.poolSeeded=true;
    }
    for(const [key,value] of Object.entries(snapshot.storage||{}))if(qqGames.isStorageKey(key)&&typeof value==='string'&&!world.leisureAuthority?.[key]&&!Object.hasOwn(world.storage,key))world.storage[key]=value;
    for(const [key,value] of Object.entries(snapshot.storage||{}))if(external.isStorageKey(key)&&typeof value==='string'&&!Object.hasOwn(world.storage,key))world.storage[key]=value;
    // Config-only quota calls must preserve inventory, estate baselines and
    // all profiles/rooms, including contributions from QQ-only players.
    if(economyConfigOnly){if(persistNow)persist();return;}
    world.inventory=clone(snapshot.inventory||{});
    world.inventoryBaseline=clone(snapshot.inventoryBaseline||{});
    // Only trusted plugin snapshots reach adopt; private records never enter public state.
    for(const incoming of snapshot.profiles||[]){
      if(!incoming?.registered||typeof incoming.id!=='string')continue;
      if(world.identities?.[incoming.id])continue;
      const live=profiles.get(incoming.id);
      if(!live||Number(incoming.syncVersion||0)>Number(live.syncVersion||0))profiles.set(incoming.id,clone(incoming));
    }
    world.revision=Math.max(1,world.revision);if(persistNow)persist();
  }
  function shared() { return clone({revision:world.revision,storage:Object.fromEntries(Object.entries(world.storage).filter(([key])=>!/^aff\.recovery\.session\./.test(key))),fees:world.fees,identities:world.identities||{},groupIdentities:world.groupIdentities||{},financeAuthority:world.financeActive?'source-v1':null}); }
  function identityStatus(id){return world.identities?.[id]?clone(world.identities[id]):null;}
  function currentIdentity(id){const seen=new Set();let current=id;while(world.identities?.[current]){if(seen.has(current))throw Error('账户身份迁移记录循环');seen.add(current);current=world.identities[current].targetId;}return current;}
  function canonicalEstateReferences(profile){for(const sourceId of Object.keys(world.identities||{}))normalizer.api.adjustEstateIdentityReferences(profile,sourceId,currentIdentity(sourceId));return profile;}
  function canonicalNativeFinal(saved){
    // Historical receipts remain immutable. Resolve membership on a display
    // copy, including results recorded by another member before a migration.
    let final=clone(saved);
    for(const sourceId of Object.keys(world.identities||{}))final=normalizer.api.identityAdjusted(final,sourceId,currentIdentity(sourceId));
    const seen=new Set();while(world.groupIdentities?.[final.gid]){
      if(seen.has(final.gid))throw Error('群身份迁移记录循环');seen.add(final.gid);
      final.gid=world.groupIdentities[final.gid].targetId;
    }
    return final;
  }
  function sessionEpoch(id){return Number(world.sessionEpochs?.[id])||0;}
  function bindingExitRooms(id){
    // Trusted conflict recovery needs only this actor's table locations. Never
    // return shared storage, cards, spectators or another profile here.
    const rooms={},profile=profiles.get(id);
    for(const game of ['poker','blackjack','demon','dmd','farkle','love','tomb','bounty','auction','landlord','alchemy','fishingCard','fourKnife','cthulhudle']){
      let active;try{active=JSON.parse(world.storage[`aff.${game}.active.v1:${encodeURIComponent(id)}`]||'null');}catch{continue;}
      let gid=active?.gid||profile?.webLeisureRooms?.[game];if(typeof gid!=='string')continue;
      const seen=new Set();while(world.groupIdentities?.[gid]){if(seen.has(gid)){gid='';break;}seen.add(gid);gid=world.groupIdentities[gid].targetId;}
      let room;try{room=JSON.parse(world.storage[normalizer.api.roomKey(game,gid)]||'null');}catch{continue;}
      if(room&&(room.players?.some(row=>row.id===id)||room.spectators?.some(row=>row.id===id)||Object.hasOwn(room.participants||{},id)||room.ownerId===id))rooms[game]=gid;
    }
    return {owner:id,rooms};
  }
  function ackFees(ids) { const set=new Set(ids||[]);world.fees=world.fees.filter(f=>!set.has(f.id));persist(); }
  function prepare(profile,webArcade=true,advanceFinance=true) {
    const globalInventory=clone(world.inventory);
    // The first QQ snapshot covers players who have never logged into the web.
    // Replace each known player's contribution without discarding those others.
    for (const [id, p] of profiles) {
      for (const [name,count] of Object.entries(world.inventoryBaseline[id]||{})) globalInventory[name]=Math.max(0,(globalInventory[name]||0)-count);
      for (const [name,count] of Object.entries(normalizer.api.profileEstateInventory(p))) globalInventory[name]=(globalInventory[name]||0)+count;
    }
    const runtime=createRulesRuntime({now:clock(),random,globalInventory,webArcade,arcadeConfig:world.arcadeConfig,presentation:world.presentation});
    for (const [key,value] of Object.entries(world.storage)) runtime.storage.set(key,value);
    // Recovery codes are private server state, never part of shared().
    for(const [key,value] of Object.entries(world.accountSessions||{}))runtime.storage.set(key,value);
    const registry={ids:[],names:{}};
    for(const [id,record] of profiles){runtime.storage.set(runtime.api.profileKey(id),JSON.stringify(record));if(record.registered&&record.name){registry.ids.push(id);registry.names[id]=record.name;}}
    runtime.storage.set('aff.registry.v1',JSON.stringify(registry));
    if(world.financeActive&&advanceFinance)runtime.api.tickExchangeBackground(clock());
    const p=runtime.api.loadProfile(profile.id,profile.name);
    return {runtime,p};
  }
  function publicState(runtime,p,diagnosticTarget='') {
    const api=runtime.api, now=clock(), market=api.getMarketState(now);
    const rentalScene=api.rentalView(p,'shop',1).rentalScene;
    const rentals=[];for(let page=1;page<=rentalScene.pages;page++) rentals.push(...api.rentalView(p,'shop',page).rentalScene.items);
    const crops=api.CROPS_DEF.map(c=>({...c,price:api.getRealtimeSeedPrice(c,market.cropPrices)}));
    const animals=api.ANIMALS_DEF.map(c=>({...c,price:api.getRealtimeCubPrice(c,market.animalPrices)}));
    const buildings=api.BUILDINGS_DEF.map(b=>({...b,price:Math.max(10,Math.round(b.basePrice*market.estateIndex))}));
    const industrial=api.getIndustryMarketState(now);
    const board=api.marketView({},p).marketScene;
    const products=[...api.CROPS_DEF.map(c=>({id:c.id,name:c.productName,category:'农产',price:market.cropPrices[c.id]})),
      ...api.ANIMALS_DEF.map(c=>({id:c.id,name:c.productName,category:'畜牧',price:market.animalPrices[c.id]})),
      ...api.INDUSTRY_ITEMS.map(c=>({id:c.id,name:c.name,category:'工业',price:industrial.itemMap?.[c.id]?.price||c.basePrice}))]
      .map(item=>{
        const def=(item.category==='农产'?crops:item.category==='畜牧'?animals:[]).find(d=>d.id===item.id);
        const previous=(item.category==='农产'?market.prevCropPrices:item.category==='畜牧'?market.prevAnimalPrices:null)?.[item.id]||def?.baseProductPrice;
        return {...item,entryCost:def?.price??null,growMinutes:def?.growMinutes??null,
          changePct:previous>0?Math.round((item.price/previous-1)*100):null,
          suspended:(board.suspendedNames||[]).some(name=>[item.id,item.name,def?.name].includes(name)),
          held:p.estate.warehouse[item.name]||0,remaining:Math.max(0,(p.estate.rental.bulkEpoch===market.epoch?100:30)-(p.estate.marketBuyLimits.epoch===market.epoch?p.estate.marketBuyLimits.items[item.name]||0:0))};
      });
    const industry=api.industryView({},p).industryScene;
    let finance=null;
    if(world.financeActive){const exchange=api.getExchangeState(now);finance={lastTick:exchange.lastTick,lastTickTime:exchange.lastTickTime,news:exchange.recentNews,pairs:Object.values(exchange.pairs),stocks:Object.values(exchange.stocks).map(({subs,...stock})=>stock),account:p.exchange,sanity:api.getKurumiSanity(p,p.exchange.positions,p.exchange.lastLiquidationTime,now)};}
    const veins={};for(let y=1;y<=30;y++)for(let x=1;x<=30;x++)veins[`${x},${y}`]=api.getIndustryVeinAt(p,x,y);
    p.estate.industry.veins=veins;
    const cricketStats=webStore?.cricketStatsFor?.(p.id);
    const games=Object.keys(api.GAME_NAMES);
    const details=Object.fromEntries(games.map(game=>[game,api.gameStatsView({isPrivate:true,player:{userId:p.id,name:p.name}},p,game)]));
    details.cricket=api.cricketStatsView(p.name,cricketStats);
    const personal={relation:api.relation(p.affection),
      pages:Array.from({length:Math.ceil((games.length+1)/api.PROFILE_PAGE_SIZE)},(_,i)=>api.profileView(p,'',i+1,cricketStats)),details};
    const estateEntries=api.estateEntries(p),housing=api.estateView({},p).estateScene;
    const holdings=estateEntries.map(row=>{
      const scene=row.estate===p.estate?housing:api.estateView({},{...p,estate:row.estate,estateHoldingId:row.id,estateHoldings:estateEntries.filter(other=>other!==row)}).estateScene;
      return {id:row.id,name:row.name,active:row.estate===p.estate,farm:row.estate.farm.unlockedPlots,ranch:row.estate.ranch.unlockedPens,land:row.estate.estate.unlockedPlots,stock:Object.values(row.estate.warehouse).reduce((sum,count)=>sum+count,0),propertyValue:scene.plots.reduce((sum,plot)=>sum+(plot.demoCompensation||0),0)};
    });
    return clone({now,sourceHash,version:p.syncVersion||0,coins:p.coins,holdings,personal,leisure:leisure.state(runtime,p),nativeGames:nativeGames.state(runtime,p),nativeGameResults:nativeGames.results(runtime,p,Object.values(world.receipts||{}),canonicalNativeFinal),nativeGamesRevision:world.revision,legacyNotice:!!p.estateWebLegacy,industry,industryAnalysis:api.analyzeIndustryFlow(p.estate.industry,p,diagnosticTarget),finance,security:api.securityView({},p).securityScene,
      farm:api.farmView({},p).farmScene,ranch:api.ranchView({},p).ranchScene,housing,
      nextFarmCost:p.estate.farm.unlockedPlots<20?api.farmPlotUnlockCost(p.estate.farm.unlockedPlots+1):null,
      nextRanchCost:p.estate.ranch.unlockedPens<20?api.ranchPenUnlockCost(p.estate.ranch.unlockedPens+1):null,
      nextLandCost:p.estate.estate.unlockedPlots<20?api.estatePlotUnlockCost(p.estate.estate.unlockedPlots+1):null,
      scratch:{types:api.SCRATCH_TYPES,denoms:api.SCRATCH_DENOMS,view:api.jsonGet(api.scratchTicketKey(p.id),null)?api.scratchView(api.jsonGet(api.scratchTicketKey(p.id),null),false):world.scratchResults?.[p.id]||null},
      arcade:{jackpot:api.grandJackpot(),freeSpins:p.slotFreeSpin||null,slot:world.arcadeResults?.[p.id]?.slot||api.slotRulesView(1,p),
        videoPoker:api.jsonGet(api.videoPokerSessionKey(p.id),null)?api.videoPokerView(p,api.jsonGet(api.videoPokerSessionKey(p.id),null)):world.arcadeResults?.[p.id]?.videoPoker||api.videoPokerView(p,null),lottery:api.lotterySceneView('status',p),
        deathDice:world.arcadeResults?.[p.id]?.deathDice||api.deathDiceView('menu','简单',null,p),loan:api.loanView('status',p)},
      catalogue:{crops,animals,buildings,industryMachines:api.INDUSTRY_MACHINES,industryRecipes:api.INDUSTRY_RECIPES,industryItems:api.INDUSTRY_ITEMS,equipment:rentals.map(d=>({...d,webSupported:true,expiresAt:p.estate.rental.buffs[d.id]||0}))},
      equipment:{spent:rentalScene.spent,uses:rentalScene.uses,rebates:rentalScene.rebates,isRainDoubled:rentalScene.isRainDoubled,notice:rentalScene.notice},
      warehouse:api.warehouseSourceRows(p.estate,market,now,p),
      market:{epoch:market.epoch,estateIndex:market.estateIndex,weather:market.weather,minutesLeft:market.minutesLeft,secondsLeft:market.secondsLeft,news:market.breakingNews,
        sentiment:board.marketSentiment,isFog:!!board.isFog,isMist:!!board.isMist,products,baseFeeRate:api.estateSellFeeRate(p.affection)}});
  }
  function migrationReceiptCopies(sourceId,targetId){
    const copies=[];
    for(const [key,row] of Object.entries(world.receipts||{})){
      const prefix=key.startsWith(sourceId+':')?sourceId+':':key.startsWith('web:'+sourceId+':')?'web:'+sourceId+':':null;
      if(!prefix)continue;
      const nextKey=(prefix.startsWith('web:')?'web:':'')+targetId+':'+key.slice(prefix.length);
      if(world.receipts[nextKey]&&JSON.stringify(world.receipts[nextKey])!==JSON.stringify(row))throw Error('两份档案存在冲突的交易凭据，请先核查；原档案保持不变');
      copies.push([nextKey,clone(row)]);
    }
    return copies;
  }
  async function accountTransaction(id,args,options,runtime,p,receiptKey,fingerprint){
    let receipt;try{receipt=await accounts.command(runtime,p,args,{...options,migrationCheck(sourceId,targetId){
      if(identityStatus(sourceId)||identityStatus(targetId))throw Error('来源或目标身份已经迁移，请使用当前身份');
      identity.preflightStorage(runtime,sourceId,targetId);migrationReceiptCopies(sourceId,targetId);
      if(webStore)webStore.previewMigration(sourceId,targetId,runtime.api.identityAdjusted);
    }});}catch(error){
      // This flag means validation rejected the migration before any commit.
      // Transport errors and failures after journal creation never qualify.
      if(['bind','group-bind'].includes(args[0])&&/同类.*(?:牌局|房间)|同一(?:牌局|房间)|进行中休闲房间存在同编号/.test(error.message))error.bindingConflict=true;
      throw error;
    }
    const migrations=receipt.migrations||[],groupMigrations=receipt.groupMigrations||[],changedIds=[],changedRooms=[];
    for(const {sourceId,targetId} of groupMigrations){world.groupIdentities=world.groupIdentities||{};world.groupIdentities[sourceId]={targetId,at:clock()};}
    for(const {sourceId,targetId} of migrations){
      identity.migrateStorage(runtime,sourceId,targetId);
      for(const [key,row] of migrationReceiptCopies(sourceId,targetId))world.receipts[key]=row;
      world.identities=world.identities||{};world.sessionEpochs=world.sessionEpochs||{};
      world.identities[sourceId]={targetId,at:clock()};
      for(const owner of [sourceId,targetId])world.sessionEpochs[owner]=sessionEpoch(owner)+1;
      if(webStore)changedRooms.push(...webStore.migrate(sourceId,targetId,runtime.api.identityAdjusted));
      for(const bucket of ['scratchResults','arcadeResults'])if(world[bucket]?.[sourceId]){
        if(!world[bucket][targetId])world[bucket][targetId]=runtime.api.identityAdjusted(world[bucket][sourceId],sourceId,targetId);
        delete world[bucket][sourceId];
      }
      for(const [name,count] of Object.entries(world.inventoryBaseline[sourceId]||{}))world.inventory[name]=Math.max(0,(world.inventory[name]||0)-count);
      delete world.inventoryBaseline[sourceId];
      for(const [key,value] of runtime.storage)if(/^aff\.recovery\.session\.v1:/.test(key)&&value){const staged=JSON.parse(value);if(staged.sourceId===sourceId)runtime.storage.set(key,'');}
    }
    // Enumerate the authoritative original-handler output, including newly
    // created targets and deleted sources. Never save the stale actor object.
    for(const [owner,live] of [...profiles]){
      const next=runtime.profile(owner);
      if(!next){if(migrations.some(row=>row.sourceId===owner)){profiles.delete(owner);changedIds.push(owner);}continue;}
      if(JSON.stringify(next)!==JSON.stringify(live)){
        const version=Math.max(Number(live.syncVersion)||0,Number(next.syncVersion)||0)+1;
        for(const key of Object.keys(live))delete live[key];Object.assign(live,clone(next),{syncVersion:version,updatedAt:clock(),_dirty:true});changedIds.push(owner);
      }
    }
    for(const {targetId} of migrations)if(!profiles.has(targetId)){
      const next=runtime.profile(targetId);if(!next)throw Error('迁移后的目标档案缺失');
      profiles.set(targetId,{...clone(next),syncVersion:(Number(next.syncVersion)||0)+1,updatedAt:clock(),_dirty:true});changedIds.push(targetId);
    }
    for(const owner of changedIds){const live=profiles.get(owner);if(live){if(!Number.isSafeInteger(live.coins)||live.coins<0||live.coins>2000000000)throw Error('账户余额超出可保存范围');if(webStore)changedRooms.push(...webStore.rename(owner,live.name));}}
    for(const [key,value] of runtime.storage)if(isWorldKey(key)){
      // Persist empty values too: the tombstone prevents a subsequent QQ
      // snapshot from importing an old personal session again.
      world.storage[key]=value;
      if(leisure.isSessionKey(key)||qqGames.isStorageKey(key)){world.leisureAuthority=world.leisureAuthority||{};world.leisureAuthority[key]=true;}
    }
    world.accountSessions=Object.fromEntries([...runtime.storage].filter(([key,value])=>/^aff\.recovery\.session\.v1:/.test(key)&&value));
    if(webStore)world.webGames=webStore.capture();
    const live=profiles.get(id),state=live?publicState(runtime,live):null;
    const response={ok:true,changed:changedIds.length>0||groupMigrations.length>0,rejected:!migrations.length&&/失败|权限不足|未生效|不匹配|过期/.test(receipt.view?.title||''),duplicate:false,requestId:options.requestId,profile:live?clone(live):null,state,actorRemoved:!live,migrations:clone(migrations),groupMigrations:clone(groupMigrations),message:receipt.messages.join('\n')||receipt.view?.lines?.join('\n')||'',view:receipt.view?clone(receipt.view):null};
    world.receipts[receiptKey]={fingerprint,domain:'account',args:clone(args),receipt:clone(receipt),accountResponse:clone(response),time:clock()};
    world.revision++;commit();
    for(const listener of listeners){try{listener({id,domain:'account',requestId:options.requestId,changedIds,migrations,groupMigrations,renamedRooms:[...new Set(changedRooms)]});}catch(error){console.warn('[Account events]',error.message);}}
    return response;
  }
  async function run(id,domain,args,options={}) {
    const originId=id;
    if(options.diagnosticTarget!=null&&(typeof options.diagnosticTarget!=='string'||options.diagnosticTarget.length>120))throw Error('无效诊断目标');
    if (domain) validate(domain,args);
    if(options.requestId!=null&&(typeof options.requestId!=='string'||!/^[A-Za-z0-9_-]{8,100}$/.test(options.requestId)))throw Error('无效的操作凭据');
    if(['external','qqGame','account'].includes(domain)&&!options.trustedPlugin)throw Error('外部结算仅允许可信插件调用');
    if(['external','qqGame','account'].includes(domain)&&!options.requestId)throw Error('外部结算必须携带凭据');
    if(domain==='sdk'&&!options.requestId)throw Error('SDK操作必须携带凭据');
    if(domain==='nativeGame'&&!options.requestId)throw Error('原牌局操作必须携带凭据');
    if(options.followup)validate(domain,options.followup);
    if (options.incoming && !domain) throw Error('缺少庄园指令类型');
    const previous=queue;let release;queue=new Promise(r=>release=r);await previous;
    let beforeWorld,beforeProfiles,beforeWeb;
    try {
      // A prior commit may have reached its durable journal but failed while
      // writing profiles. Finish it before any next command can mutate state.
      recoverPending();beforeWorld=clone(world);beforeProfiles=clone([...profiles]);if(domain==='account'&&webStore)beforeWeb=webStore.capture();
      const queryOnly=domain==='external'&&['status','receipt-status'].includes(args[0]);
      const receiptKey=options.requestId?`${id}:${options.requestId}`:null;
      const fingerprint=crypto.createHash('sha256').update(JSON.stringify({domain,args,followup:options.followup,...(domain==='external'?{diceMaster:!!options.diceMaster}:['qqGame','account'].includes(domain)?{qqContext:options.qqContext||{}}: {})})).digest('hex');
      const recorded=receiptKey&&world.receipts?.[receiptKey];
      if(recorded&&recorded.fingerprint!==fingerprint)throw Error('同一操作凭据不能用于不同操作');
      const seen=queryOnly?null:recorded;
      if(seen?.accountResponse)return {...clone(seen.accountResponse),duplicate:true};
      let migratedAccess=null;
      if(identityStatus(id)){
        if(domain!=='external')throw Error('该身份已迁移，请使用新的账户身份');
        id=currentIdentity(id);const current=profiles.get(id);
        if(!current)throw Error('迁移后的账户档案缺失');
        if(!seen){
          const legacyRaw=options.snapshot?.storage?.['aff.logai.receipt:'+args[1]],legacy=legacyRaw?JSON.parse(legacyRaw):null;
          migratedAccess=normalizer.api.migratedExternalAccess(current,originId,args,options.requestId,legacy);
          if(!migratedAccess.allowed)return {ok:true,changed:false,rejected:true,duplicate:false,requestId:options.requestId,profile:null,state:null,result:clone(migratedAccess.result)};
        }
        // Historical jobs retain their original IDs. They cannot import an
        // old wallet or buy fresh entitlement after the identity was deleted.
        options={...options,incoming:undefined,snapshot:undefined};
      }
      if (options.snapshot&&!seen) adopt(options.snapshot,false);
      let live=profiles.get(id);
      if (options.incoming&&!seen) {
        const incoming=options.incoming;
        if (incoming.id!==id) throw Error('档案身份不匹配');
        canonicalEstateReferences(incoming);
        // The explicit actor profile accompanies the snapshot. Apply the same
        // group reference mapping before its version comparison as well.
        for(const source of Object.keys(world.groupIdentities||{})){let target=source;const seen=new Set();while(world.groupIdentities?.[target]){if(seen.has(target))throw Error('群身份迁移记录循环');seen.add(target);target=world.groupIdentities[target].targetId;}Object.assign(incoming,normalizer.api.identityAdjusted(incoming,source,target));}
        if (!live || Number(incoming.syncVersion||0)>=Number(live.syncVersion||0)) {live=clone(incoming);profiles.set(id,live);}
      }
      if (!live) throw Error('未找到庄园档案，请使用 QQ 生成登录凭证');
      if(domain==='finance')world.financeActive=true;
      const ruleKeys=['name','registered','accountIdentityHistory','coins','affection','estate','estateHoldings','estateHoldingId','estateHoldingName','loan','exchange','stats','lottery','slotFreeSpin','lastSign','lastSignReward','logaiModelQuotas','logaiPromptQuota','logaiPromptTransactions','logaiGenerationTransactions','logaiComicState','externalRewardTransactions','webLeisureRooms','demon','bounty','auctionAssistant'];
      const ruleRecord=record=>{
        const value=Object.fromEntries(ruleKeys.map(key=>[key,key==='estate'?normalizer.api.normalizeEstateData(record.estate):record[key]]));
        // Compact JSON omits only known defaults. Compare expanded statistics
        // so source-runtime serialization is not mistaken for game progress.
        value.stats={...record.stats};for(const game of Object.keys(normalizer.api.GAME_NAMES))value.stats[game]={...normalizer.api.emptyGameStats(),...record.stats?.[game]};
        delete value.estate.industry.veins;
        if(!Object.keys(value.estate.industry.machines||{}).length)delete value.estate.industry.lastTick;
        return value;
      };
      const {runtime,p}=prepare(live,!options.incoming&&!options.externalLean), before=JSON.stringify(ruleRecord(live));
      if(domain==='account')return await accountTransaction(id,args,options,runtime,p,receiptKey,fingerprint);
      if(migratedAccess?.record&&!normalizer.api.quotaRecord(p,migratedAccess.receipt)){
        const field=migratedAccess.record.type==='prompt'?'logaiPromptTransactions':'logaiGenerationTransactions';p[field]=p[field]||{};p[field][migratedAccess.receipt]=clone(migratedAccess.record);runtime.api.saveProfile(p);
      }
      const poolBefore=runtime.api.grandJackpot();
      let refundPayment=null,commandArgs=args;
      if(domain==='sdk'&&args[0]==='refund'&&!seen){
        const original=world.receipts?.[`${id}:${args[1]}`];
        if(!original||original.domain!=='sdk'||original.args[0]!=='pay'||original.refunded||original.rejected)throw Error('该支付不能再次退款');
        refundPayment=original;commandArgs=['refund',original.args[1]];
      }
      const replayRooms=[];
      const nativeReplayRooms=[];
      if(['nativeGame','qqGame'].includes(domain)&&!seen)nativeGames.observe(runtime,p,args[0],domain==='nativeGame'?args[1]:null,nativeReplayRooms,options.qqContext);
      const replay=[];if(domain==='farkle')runtime.observeActions((name,actionArgs,execute)=>{const result=execute();if(actionArgs[0]?.players?.some(x=>x.id===actionArgs[1]&&x.isBot)){replay.push(clone(runtime.api.farkleView(actionArgs[0])));replayRooms.push(clone(actionArgs[0]));};return result;});
      if(['poker','landlord'].includes(domain))runtime.observeActions((name,actionArgs,execute)=>{const room=actionArgs[0];if(room?.players?.some(x=>x.id===actionArgs[1]&&x.isBot)){const frame=clone(require('./cards_source_rules').fromRoom(runtime,p,domain,room));if(JSON.stringify(frame)!==JSON.stringify(replay[replay.length-1])){replay.push(frame);replayRooms.push(clone(room));}}return execute();});
      const receipt=seen&&!(domain==='external'&&args[0]==='receipt-status')?clone(seen.receipt):migratedAccess?.result?{messages:[],view:null,result:clone(migratedAccess.result)}:domain==='external'?await external.command(runtime,p,args,options):domain==='qqGame'?await qqGames.command(runtime,p,args,options):domain==='nativeGame'?await nativeGames.command(runtime,p,args):domain==='account'?await accounts.command(runtime,p,args,options):domain?leisure.domains.includes(domain)?await leisure.command(runtime,p,domain,commandArgs,options):await runtime.estateCommand(domain,p,commandArgs):{messages:[],view:null};
      if(domain==='external'&&seen&&/-consume$/.test(args[0])&&receipt.result?.receipt){const record=runtime.api.quotaRecord(p,receipt.result.receipt);if(record?.refunded)receipt.result={ok:false,reason:'receipt_refunded',receipt:receipt.result.receipt,refunded:true};}
      if(options.followup&&!seen&&!receipt.messages.some(m=>/^(?:❌|🔒)/.test(m))){
        const next=await runtime.estateCommand(domain,p,options.followup);receipt.messages.push(...next.messages);receipt.view=next.view||receipt.view;
      }
      // Normalization and time effects (e.g. one-shot robot harvest) also persist.
      runtime.api.saveProfile(p);
      if(!Number.isSafeInteger(p.coins)||p.coins<0||!Number.isFinite(runtime.api.grandJackpot())||runtime.api.grandJackpot()>Number.MAX_SAFE_INTEGER)throw Error('该金额超出可精确结算的数值范围，操作未扣款');
      const pokerSession=runtime.api.jsonGet(runtime.api.videoPokerSessionKey(id),null);
      if(pokerSession&&[pokerSession.totalPayout,pokerSession.pendingPrize,pokerSession.reviveCost].some(n=>!Number.isFinite(n)||Math.abs(n)>Number.MAX_SAFE_INTEGER))throw Error('该奖金超出可精确结算的数值范围，操作未扣款');
      const changed=before!==JSON.stringify(ruleRecord(p));
      if(changed) {for(const key of ruleKeys){if(p[key]!==undefined)live[key]=clone(p[key]);else delete live[key];}live.syncVersion=(live.syncVersion||0)+1;live._dirty=true;live.updatedAt=clock();}
      for(const [otherId,other] of profiles){
        if(otherId===id)continue;const next=runtime.profile(otherId);if(!next)continue;
        if(JSON.stringify(ruleRecord(next))!==JSON.stringify(ruleRecord(other))){
          for(const key of ruleKeys){if(next[key]!==undefined)other[key]=clone(next[key]);else delete other[key];}
          other.syncVersion=(other.syncVersion||0)+1;other._dirty=true;other.updatedAt=clock();
        }
      }
      let renamedRooms=[];if(domain==='account'&&changed&&webStore){renamedRooms=webStore.rename(live.id,live.name);world.webGames=webStore.capture();}
      p.syncVersion=live.syncVersion;
      if(domain==='scratch'&&!seen){world.scratchAuthority=world.scratchAuthority||{};world.scratchAuthority[runtime.api.scratchTicketKey(id)]=true;if(receipt.view?.scratchTicket?.revealed){world.scratchResults=world.scratchResults||{};world.scratchResults[id]=clone(receipt.view);}}
      if(arcadeDomains.includes(domain)&&!seen){world.arcadeResults=world.arcadeResults||{};world.arcadeResults[id]=world.arcadeResults[id]||{};if(receipt.view)world.arcadeResults[id][domain]=clone(receipt.view);}
      const state=publicState(runtime,p,options.diagnosticTarget||'');
      if(!seen&&receipt.nativeFinalRooms?.length)state.nativeGameResults=nativeGames.results(runtime,p,[...Object.values(world.receipts||{}),{receipt,time:clock()}],canonicalNativeFinal);
      live.estate.industry.veins=clone(p.estate.industry.veins);
      for(const key of Object.keys(world.storage))if((leisure.isSessionKey(key)||qqGames.isStorageKey(key))&&!runtime.storage.has(key)){delete world.storage[key];world.leisureAuthority=world.leisureAuthority||{};world.leisureAuthority[key]=true;}
      for(const [key,value] of runtime.storage) if(isWorldKey(key)){world.storage[key]=value;if(isArcadeKey(key)){world.arcadeAuthority=world.arcadeAuthority||{};world.arcadeAuthority[key]=true;}if(leisure.isSessionKey(key)||qqGames.isStorageKey(key)){world.leisureAuthority=world.leisureAuthority||{};world.leisureAuthority[key]=true;}}
      const fee=runtime.api.grandJackpot()-poolBefore;
      if (Math.abs(fee)>0.0001) world.fees.push({id:crypto.randomUUID(),amount:Math.round(fee*100)/100});
      const rejected=receipt.result?.ok===false || receipt.messages.some(m=>/^(?:❌|🔒)/.test(m))||['market','warehouse'].includes(domain)&&receipt.messages.some(m=>/^交易未完成：/.test(m))||['finance','scratch','gift','buy','fishing'].includes(domain)&&/失败|不足|无效|不存在|冻结|未持有|过低|没有未刮/.test(receipt.view?.title||'');
      if(refundPayment)refundPayment.refunded=true;
      if(receiptKey&&!seen&&!queryOnly){world.receipts=world.receipts||{};world.receipts[receiptKey]={fingerprint,domain,args:clone(args),receipt:clone(receipt),rejected,time:clock()};}
      if(originId!==id&&world.receipts[receiptKey]){
        const alias=id+':'+options.requestId,existing=world.receipts[alias];
        if(existing&&existing.fingerprint!==fingerprint)throw Error('迁移后的操作凭据与目标原记录冲突');
        if(!existing)world.receipts[alias]=clone(world.receipts[receiptKey]);
      }
      world.revision++;state.nativeGamesRevision=world.revision;commit();
      if(!options.silentEvents&&((domain&&!seen)||changed||options.financeTick))for(const listener of listeners){try{listener({id,domain,requestId:options.requestId,renamedRooms,replayRooms:replayRooms.slice(-32),nativeReplayRooms:nativeReplayRooms.slice(-32)});}catch(error){console.warn('[Estate events]',error.message);}}
      const message=receipt.messages.join('\n') || receipt.view?.rentalScene?.notice || (domain==='security'?receipt.view?.quote:'') || receipt.view?.lines?.join('\n') || '';
      return {ok:true,changed,rejected,duplicate:!!seen,requestId:options.requestId,profile:clone(live),state,message,...(domain==='external'?{result:clone(receipt.result)}:{}),view:receipt.view?clone(receipt.view):null,...(domain==='nativeGame'?{nativeReplay:seen?[]:nativeGames.replay(runtime,p,nativeReplayRooms),detail:receipt.detail?clone(receipt.detail):null}:{}),...(['farkle','poker','landlord'].includes(domain)?{replay:seen?[]:replay.slice(-32)}:{}),...(['equipment','qqGame'].includes(domain)?{views:clone(receipt.views||[])}:{})};
    } catch(error){
      if(beforeWorld&&!fs.existsSync(journal)){
        world=beforeWorld;for(const [key,p] of beforeProfiles){const live=profiles.get(key);if(live){for(const k of Object.keys(live))delete live[k];Object.assign(live,p);}else profiles.set(key,p);}for(const key of [...profiles.keys()])if(!beforeProfiles.some(([id])=>id===key))profiles.delete(key);if(beforeWeb)webStore.restore(beforeWeb);
      }
      throw error;
    } finally {release();}
  }
  function legacy(action,payload={},profile) {
    const slot=()=>{if(!Number.isInteger(payload.slot)||payload.slot<0||payload.slot>=20)throw Error('无效地块编号');return String(payload.slot+1);};
    const qty=()=>{if(!Number.isSafeInteger(payload.qty)||payload.qty<1||payload.qty>100)throw Error('数量必须为 1～100 的整数');return String(payload.qty);};
    const coord=()=>{
      const raw=String(payload.coord||'');if(/^[A-Z]{1,2}\d{1,2}$/i.test(raw))return raw.toUpperCase();
      const parts=raw.split(',').map(Number);if(parts.length!==2||parts.some(n=>!Number.isInteger(n)||n<1||n>30))throw Error('无效的工业坐标');
      const [x,y]=parts;return (x<=26?String.fromCharCode(64+x):'A'+String.fromCharCode(64+x-26))+y;
    };
    switch(action) {
      case 'buyStock':case 'sellStock':
        if(!Number.isSafeInteger(payload.shares)||payload.shares<1||payload.shares>10000000)throw Error('股数必须为正整数');
        return ['finance',['股票',action==='buyStock'?'买入':'卖出',String(payload.symbol||''),String(payload.shares)]];
      case 'openForex':{
        const leverage=payload.leverage??20;
        if(!Number.isSafeInteger(payload.margin)||payload.margin<100||payload.margin>100000000||!Number.isSafeInteger(leverage)||leverage<1||leverage>10000||!['long','short'].includes(payload.direction))throw Error('无效的外汇订单');
        return ['finance',['开仓',String(payload.pair||''),payload.direction==='long'?'做多':'做空',String(leverage),String(payload.margin)]];
      }
      case 'closeForex':return ['finance',['平仓',String(payload.id||payload.positionId||'')]];
      case 'buildMachine':{
        const type=payload.type==='adv_assembler'?'assembler':String(payload.type||'');
        const machine=normalizer.api.findIndustryMachine(type);if(!machine)throw Error('未知工业设施');
        const args=['建造',type,coord(),String(payload.dir||'>'),payload.type==='adv_assembler'?'2x2':String(payload.size||'1x1')];
        const recipe=['smelter','assembler'].includes(type)&&payload.recipe&&normalizer.api.findIndustryRecipe(String(payload.recipe));
        if(['smelter','assembler'].includes(type)&&payload.recipe&&(!recipe||recipe.machine!==type))throw Error('该配方不适用于所选设施');
        return ['industry',args,recipe?{followup:['配方',coord(),recipe.id]}:{}];
      }
      case 'demolishMachine':return ['industry',['拆除',coord()]];
      case 'upgradeMachine':return ['industry',['升级',coord()]];
      case 'setRecipe':return ['industry',['配方',coord(),String(payload.recipe||'')]];
      case 'setFilter':return ['industry',[payload.inverse?'反向筛选':'筛选',coord(),String(payload.filter||'清除'),String(payload.filterTarget||'侧')]];
      case 'createVein':return ['industry',['创生矿脉',coord(),String(payload.type||'')]];
      case 'relocateVein':return ['industry',['搬迁矿脉',coord(),String(payload.target||'')]];
      case 'expandLand':return ['industry',['扩建',payload.mode==='batch5x5'?'5x5':coord()]];
      case 'fuelMachine':return ['industry',['补充燃料',coord(),qty()]];
      case 'cultivateFarm':return ['farm',['开垦']];
      case 'plantCrop':return ['farm',['播种',slot(),String(payload.crop||'')]];
      case 'harvestAllFarm':return ['farm',['收获']];
      case 'harvestFarmSlot':return ['farm',['收获',slot()]];
      case 'buildRanch':return ['ranch',['扩建']];
      case 'buyLivestock':return ['ranch',['养殖',slot(),String(payload.type||'')]];
      case 'harvestRanchSlot':return ['ranch',['收获',slot()]];
      case 'harvestAllRanch':return ['ranch',['收获']];
      case 'fertilizeFarm':return ['equipment',['使用','fertilizer','农场',slot()]];
      case 'feedLivestock':return ['equipment',['使用','feed','牧场',slot()]];
      case 'buyLand':return ['housing',['购地']];
      case 'buyHouse':return ['housing',['建造',payload.slot!=null?slot():String(profile.estate?.estate?.plots?.find(p=>!p.buildingId)?.id||0),String(payload.type||'')]];
      case 'upgradeHouse':return ['housing',['升级',slot()]];
      case 'sellHouse':return ['housing',['拆迁',slot()]];
      case 'collectRent':return ['housing',['收租']];
      case 'marketBuy':return ['market',['买入',String(payload.item||''),qty()]];
      case 'marketSell':return ['market',['出售',String(payload.item||''),qty()]];
      default:return null;
    }
  }
  function inspect(id){const live=profiles.get(id);if(!live)throw Error('档案不存在');const {runtime,p}=prepare(live,true,false);return {ok:true,profile:clone(live),state:publicState(runtime,p)};}
  function replayFor(id,event){const live=profiles.get(id);if(!live||!(event.nativeReplayRooms?.length||event.replayRooms?.length))return [];const {runtime,p}=prepare(live,true,false);if(event.nativeReplayRooms?.length)return nativeGames.replay(runtime,p,event.nativeReplayRooms);return event.replayRooms.filter(room=>room.players?.some(player=>player.id===id)).map(room=>event.domain==='farkle'?leisure.decorateFarkle(runtime.api,p,runtime.api.farkleView(room),room):require('./cards_source_rules').fromRoom(runtime,p,event.domain,room));}
  async function tickFinance(){if(!world.financeActive||!profiles.size)return;const id=profiles.keys().next().value;return run(id,null,[],{financeTick:true});}
  return {identityStatus,sessionEpoch,canonicalEstateReferences,bindingExitRooms,inspect,replayFor,subscribe(listener){listeners.add(listener);return ()=>listeners.delete(listener);},run,transactWeb,registerWebStore,normalize,adopt,shared,ackFees,legacy,tickFinance};
}
module.exports={createEstateEngine,normalize,validate,sourceHash,warehouseBatchPolicy:normalizer.bridge.warehouseBatchPolicy,veinAt:(profile,x,y)=>normalizer.api.getIndustryVeinAt(profile,x,y)};
