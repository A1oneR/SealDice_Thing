'use strict';

// The authoritative rules remain in the SealDice plugin. This adapter runs that
// local, trusted source in an isolated context without network, timers or disks.
// Each table has its own extension storage; no QQ or live player data is loaded.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const {hasValidSeats}=require('./qq_game_rules');
const sourcePath = path.join(__dirname, '..', '骰娘好感度小游戏合集2.js');
const source = fs.readFileSync(sourcePath, 'utf8');
const names = [...source.matchAll(/^  (?:(?:async )?function|class|const) ([A-Za-z_$][\w$]*)/gm)]
  .map(m => m[1]).filter(n => /^(?:[Dd]emon|DEMON_|fishCard|FISH_CARD|auction|AUCTION_|dmd|DMD_|love|LOVE_|alchemy|ALCHEMY_|tomb|TOMB_|bounty|BOUNTY_|poker|POKER_|landlord|LANDLORD_)/.test(n));
names.push('handlePoker','handleLandlord','createPokerRoom','createLandlordRoom');
names.push('handleBlackjack','handleDemon','handleDmd','handleLove','handleAlchemy','handleTomb','handleFishingCard','handleFourKnife','handleAuction');
names.push('blackjackView','fourKnifeView','officialKeyboard');
names.push('TRUMPS', 'handleBounty', 'createAlchemyRoom', 'createAuctionRoom', 'createDmdRoom', 'createLoveRoom', 'createTombRoom', 'loadProfile', 'saveProfile', 'profileKey', 'emptyGameStats', 'affectionRules', 'rankedAffection', 'charge', 'addRoomBot', 'roomKey', 'jsonGet', 'jsonSet');
names.push('SCRATCH_TYPES','SCRATCH_DENOMS','handleScratch','scratchTicketKey','scratchView','scratchMenuView');
names.push('handleSlot','slotRulesView','handleVideoPoker','videoPokerView','videoPokerSessionKey','handleLottery','lotterySceneView','handleDeathDice','deathDiceView','handleLoan','loanView');
names.push('getMilestoneProgress','isMilestoneUnlocked','MILESTONE_DEFINITIONS','rentalRent','warehouseLotPrice','rentalAdvance');
names.push('consumeModelQuota','refundModelQuota','consumePromptQuota','refundPromptQuota','consumeComicGeneration','refundComicGeneration','getQuotaReceipt','getStoreData','changeAffection');
names.push('quotaRecord','migratedExternalAccess','replayExternalConsumption','rewardExternalRecord');
names.push('handleRename','syncRoomPlayerName','mergeProfiles','migrateUserIdentity','normalizeLotteryData','normalizeLoanData');
names.push('handleRegister','handleAccountRecovery','handleAccountRecoveryConfirm','handleAccountAdmin','recoverySessionKey','identityAdjusted','recoverIdentityTransaction');
names.push('handleIdentityBinding','handleGroupIdentityBinding','accountIdentityState','resolvedGroupIdentity','clearExitedRoomReferences');
names.push('estateEntries','profileEstateInventory','switchEstateHolding','handleEstateHolding','getAllPlayersInventory');
names.push('adjustEstateIdentityReferences');
names.push('recordGame','GAME_NAMES','PROFILE_PAGE_SIZE','profileView','gameStatsView','cricketStatsView');
names.push('handleFishing','fishingKey','fishingView','fishingMenuView','fishingDexView','fishCatalog','PONDS','FISH_RARITIES',
  'handleWork','workSessionKey','workView','workMenuView','WORK_TYPES',
  'handleFarkle','farkleView','farkleMenuView','farkleBestSelection','farkleScore',
  'handleCthulhudle','cthulhudleView','cthulhudleTutorialView','CTHULHU_ENTITIES',
  'handleSign','handleFeed','handleStore','handleBuy','giftList','storeView','storePageKey','dateKey','relation','relationProgress','getLogaiModels','getPromptQuotaConfig');
names.push('CROPS_DEF', 'ANIMALS_DEF', 'BUILDINGS_DEF', 'RENTAL_DEF', 'INDUSTRY_ITEMS',
  'INDUSTRY_MACHINES', 'INDUSTRY_RECIPES', 'handleIndustry', 'industryView', 'industryPreviewView', 'analyzeIndustryFlow', 'getIndustryVeinAt',
  'findIndustryMachine', 'findIndustryRecipe', 'findIndustryItem', 'industryTilePrice', 'industryBatchCost', 'deductWarehouseStock',
  'SECURITY_DEF', 'handleSecurity', 'handleSteal', 'securityView', 'stealRadarView',
  'EXCHANGE_PAIRS','EXCHANGE_INITIAL_STOCKS','EXCHANGE_STATE_KEY','EXCHANGE_ACTIVE_TRADERS_KEY','handleExchange','getExchangeState','tickExchangeBackground','evaluatePositions','normalizeExchangeData','getKurumiSanity',
  'normalizeEstateData', 'handleFarm', 'handleRanch', 'handleEstate', 'handleMarket', 'handleWarehouse', 'handleRental',
  'farmView', 'ranchView', 'estateView', 'marketView', 'rentalView', 'warehouseSourceRows', 'getMarketState', 'getIndustryMarketState',
  'getRealtimeSeedPrice', 'getRealtimeCubPrice', 'farmPlotUnlockCost', 'ranchPenUnlockCost', 'estatePlotUnlockCost', 'estateSellFeeRate', 'grandJackpot');
const injection = `
  webArcadeMode = Boolean(globalThis.__webArcadeMode);
  const originalWebBotCheck = isBotId;
  isBotId = id => globalThis.__webBotIds.has(String(id)) || originalWebBotCheck(id);
  function webObservedAction(name, original) {
    return function(...args) { return globalThis.__webActionObserver ? globalThis.__webActionObserver(name,args,()=>original.apply(this,args)) : original.apply(this,args); };
  }
  dmdDraw = webObservedAction("dmdDraw",dmdDraw);
  dmdBank = webObservedAction("dmdBank",dmdBank);
  dmdBust = webObservedAction("dmdBust",dmdBust);
  dmdUseEffect = webObservedAction("dmdUseEffect",dmdUseEffect);
  fishCardPlay = webObservedAction("fishCardPlay",fishCardPlay);
  fishCardDraw = webObservedAction("fishCardDraw",fishCardDraw);
  fishCardDealerDraw = webObservedAction("fishCardDealerDraw",fishCardDealerDraw);
  fishCardFinishDeal = webObservedAction("fishCardFinishDeal",fishCardFinishDeal);
  loveBetAction = webObservedAction("loveBetAction",loveBetAction);
  loveLockReveal = webObservedAction("loveLockReveal",loveLockReveal);
  alchemyCollect = webObservedAction("alchemyCollect",alchemyCollect);
  alchemyUseMagic = webObservedAction("alchemyUseMagic",alchemyUseMagic);
  alchemyFinishTurn = webObservedAction("alchemyFinishTurn",alchemyFinishTurn);
  bjDraw = webObservedAction("bjDraw",bjDraw);
  bjPlayTrump = webObservedAction("bjPlayTrump",bjPlayTrump);
  bjAdvance = webObservedAction("bjAdvance",bjAdvance);
  fourKnifeBet = webObservedAction("fourKnifeBet",fourKnifeBet);
  fourKnifeArrange = webObservedAction("fourKnifeArrange",fourKnifeArrange);
  tombPick = webObservedAction("tombPick",tombPick);
  pokerAct = webObservedAction("pokerAct",pokerAct);
  landlordBid = webObservedAction("landlordBid",landlordBid);
  landlordPlay = webObservedAction("landlordPlay",landlordPlay);
  landlordContinueAfterReveal = webObservedAction("landlordContinueAfterReveal",landlordContinueAfterReveal);
  landlordReportDecision = webObservedAction("landlordReportDecision",landlordReportDecision);
  farkleRoll = webObservedAction("farkleRoll",farkleRoll);
  farkleKeep = webObservedAction("farkleKeep",farkleKeep);
  farkleBank = webObservedAction("farkleBank",farkleBank);
  auctionBotDecision = webObservedAction("auctionBotDecision",auctionBotDecision);
  bountyResolveAction = webObservedAction("bountyResolveAction",bountyResolveAction);
  for(const method of ['shoot','use']) {
    const original=DemonGame.prototype[method];
    DemonGame.prototype[method]=function(...args) {
      return globalThis.__webActionObserver ? globalThis.__webActionObserver('demon'+method,[this,this.current().id,...args],()=>original.apply(this,args)) : original.apply(this,args);
    };
  }
  replyView = async (ctx, msg, view, privateReply=false) => { if(privateReply)view={...view,privateView:true};globalThis.__webLastView = view; if(globalThis.__webEstateViews)globalThis.__webEstateViews.push(view); };
  syncProfileFromWebServer = async () => false;
  forwardEstateToWeb = async () => false;
  // A browser selects an authorized native table, never a caller-supplied QQ
  // group or admin context. Private handlers must stay on that selected table
  // even when the user's last QQ private-chat pointer refers to another table.
  const originalNativeGroupId=groupId, originalNativeActiveRoom=resolvePrivateActiveRoom, originalNativeJsonGet=jsonGet;
  groupId=(ctx,msg)=>globalThis.__webNativeSelection?.gid || originalNativeGroupId(ctx,msg);
  resolvePrivateActiveRoom=(game,id,fallback)=>globalThis.__webNativeSelection?.game===game && globalThis.__webNativeSelection?.id===id ? globalThis.__webNativeSelection.gid : originalNativeActiveRoom(game,id,fallback);
  jsonGet=(key,fallback)=>{
    const selected=globalThis.__webNativeSelection;
    return selected && key===privateActiveRoomKey(selected.game,selected.id) ? {gid:selected.gid} : originalNativeJsonGet(key,fallback);
  };
  function webFinalRoomView(game,original){
    return function(room,...args){
      const view=original.call(this,room,...args);
      if(room?.status==='finished' && globalThis.__webNativeFinalRooms)globalThis.__webNativeFinalRooms.push({game,room:JSON.parse(JSON.stringify(room))});
      return view;
    };
  }
  blackjackView=webFinalRoomView('blackjack',blackjackView);
  demonView=webFinalRoomView('demon',demonView);
  dmdView=webFinalRoomView('dmd',dmdView);
  loveView=webFinalRoomView('love',loveView);
  alchemyView=webFinalRoomView('alchemy',alchemyView);
  tombView=webFinalRoomView('tomb',tombView);
  bountyView=webFinalRoomView('bounty',bountyView);
  fishCardView=webFinalRoomView('fishingCard',fishCardView);
  fourKnifeView=webFinalRoomView('fourKnife',fourKnifeView);
  auctionRoomView=webFinalRoomView('auction',auctionRoomView);
  const originalAccountMigration = migrateUserIdentity;
  migrateUserIdentity = (sourceId,targetId,...rest) => {
    if(globalThis.__webMigrationCheck)globalThis.__webMigrationCheck(sourceId,targetId);
    const moved=originalAccountMigration(sourceId,targetId,...rest);
    if(moved&&globalThis.__webMigrations)globalThis.__webMigrations.push({sourceId,targetId});
    return moved;
  };
  const originalInventoryForWeb = getAllPlayersInventory;
  const originalBoundGroupMigration=applyBoundGroupIdentity;
  applyBoundGroupIdentity=(sourceId,targetId)=>{
    const source=resolvedGroupIdentity(sourceId),moved=originalBoundGroupMigration(sourceId,targetId);
    if(moved&&globalThis.__webGroupMigrations)globalThis.__webGroupMigrations.push({sourceId:source,targetId});
    return moved;
  };
  getAllPlayersInventory = () => globalThis.__webGlobalInventory || originalInventoryForWeb();
  globalThis.__sourceRules = { ${[...new Set(names)].join(',')} };
})();`;
if (!/\}\)\(\);\s*$/.test(source)) throw new Error('原插件闭包结构发生变化，请更新网页规则适配层');
const script = new vm.Script(source.replace(/\}\)\(\);\s*$/, injection), { filename: sourcePath });
const sourceHash = crypto.createHash('sha256').update(source).digest('hex');

function createRulesRuntime({ random, botIds = [], affection = {}, now, globalInventory, webArcade = false, arcadeConfig = {}, presentation = {} } = {}) {
  const storage = new Map(), configs = new Map(), extensions = new Map();
  const extApi = {
    find: name => extensions.get(name),
    new: (name, author, version) => ({ name, author, version, cmdMap: {},
      storageGet: key => storage.get(key) || '',
      storageSet: (key, value) => storage.set(key, String(value)) }),
    register: ext => extensions.set(ext.name, ext),
    newCmdItemInfo: () => ({}), newCmdExecuteResult: solved => ({ solved }),
    registerTask: () => {}
  };
  for (const kind of ['Int', 'String', 'Bool', 'Option', 'Template', 'Float']) {
    extApi['register' + kind + 'Config'] = (ext, key, value) => { if (!configs.has(key)) configs.set(key, value); };
    extApi['get' + kind + 'Config'] = (ext, key) => configs.get(key);
  }
  const math = Object.create(Math);
  if (random) math.random = random;
  const messages = [];
  const context = vm.createContext({
    seal: { ext: extApi, format: (ctx, text) => text, replyToSender: (ctx,msg,text) => messages.push(String(text)), replyPerson: () => {} },
    console, Math: math, __webBotIds: new Set(botIds.map(String)), __webArcadeMode: webArcade,
    __webGlobalInventory: globalInventory,
    fetch: async () => { throw new Error('规则上下文不允许网络请求'); }
  });
  if (now != null) context.Date = class extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  };
  script.runInContext(context, { timeout: 10000 });
  const api = context.__sourceRules;
  api.getComicGenerationStatus = context.SealAffectionBridge.getComicGenerationStatus;
  configs.set('启用图片输出', false);
  for(const [key,value] of Object.entries(presentation.templates||{}))if(key.startsWith('文案_')&&configs.has(key))configs.set(key,value);
  if(typeof presentation.diceName==='string'&&presentation.diceName.trim())configs.set('骰娘称呼',presentation.diceName);
  for(const key of ['双色球单注价格','借款首次好感损失','借款叠加好感损失','每日签到游戏币','每日签到好感','提示词配额购买价格','提示词配额好感加持'])if(Number.isSafeInteger(arcadeConfig[key]))configs.set(key,arcadeConfig[key]);
  if(typeof arcadeConfig['老虎机跳过免费轮转盘']==='boolean')configs.set('老虎机跳过免费轮转盘',arcadeConfig['老虎机跳过免费轮转盘']);
  if(webArcade)configs.set('老虎机跳过免费轮转盘',false);
  configs.set('对决胜利好感', Number(affection.win ?? affection.duelWinAffection ?? 5));
  configs.set('对决失败好感', Number(affection.loss ?? affection.duelLossAffection ?? -10));
  configs.set('对决第二名好感', Number(affection.second ?? 2));
  configs.set('亡命神抽大满贯奖励', Number(affection.grandSlam ?? 60));
  configs.set('赏金对决撤离奖励', Number(affection.bountyReward ?? 300));
  const roomHandlers={handleBlackjack:'blackjack',handleDemon:'demon',handleDmd:'dmd',handleLove:'love',handleAlchemy:'alchemy',handleTomb:'tomb',handleBounty:'bounty',handleFishingCard:'fishingCard',handleFourKnife:'fourKnife',handleAuction:'auction'};
  const roomDomains=new Set([...Object.values(roomHandlers),'poker','landlord','farkle','cthulhudle']);
  function captureRoomReferences(game,gid){
    const rooms=new Map([[gid,api.jsonGet(api.roomKey(game,gid),null)]]),prefix='aff.room.v1:'+game+':';
    for(const [key,value] of storage)if(key.startsWith(prefix)&&value){
      let group;try{group=decodeURIComponent(key.slice(prefix.length));}catch{continue;}
      let room;try{room=JSON.parse(value);}catch{continue;}
      rooms.set(group,room);
    }
    return rooms;
  }
  function reconcileRoomReferences(game,rooms,profile){
    for(const [gid,room] of rooms){
      if(room&&!hasValidSeats(room))continue;
      // Relay participants are registered by the leisure adapter after a status
      // command. Only reconcile its existing members here, or joining would
      // erase the new participant's pointer before that registration happens.
      const ids=new Set([game==='cthulhudle'?null:profile.id,room?.ownerId,...(Array.isArray(room?.players)?room.players:[]).map(player=>player?.id),...Object.keys(room?.participants||{})].filter(Boolean));
      for(const id of ids)api.clearExitedRoomReferences(game,id,gid);
    }
    Object.assign(profile,api.loadProfile(profile.id,profile.name));
  }
  return { api, storage, configs, sourceHash, bridge:context.SealAffectionBridge,
    async accountCommand(profile,args,qqContext,operation='rename',migrationCheck){
      messages.length=0;context.__webLastView=null;context.__webEstateViews=[];
      context.__webMigrations=[];context.__webGroupMigrations=[];context.__webMigrationCheck=migrationCheck;
      const gid=String(qqContext.groupId||'private:'+profile.id),ctx={isPrivate:!!qqContext.isPrivate,privilegeLevel:Number(qqContext.privilegeLevel)||0,player:{userId:profile.id,name:profile.name},group:{groupId:gid}},msg={sender:{userId:profile.id,nickname:profile.name},groupId:gid};
      const handlers={rename:'handleRename',register:'handleRegister',recover:'handleAccountRecovery',confirm:'handleAccountRecoveryConfirm',admin:'handleAccountAdmin',bind:'handleIdentityBinding','group-bind':'handleGroupIdentityBinding'};
      const handler=handlers[operation];if(!handler)throw Error('未知账户操作');
      try{await api[handler](ctx,msg,args,operation==='admin'?{at:qqContext.at||[]}:profile);}
      finally{context.__webMigrationCheck=null;}
      // Recovery saves a newly loaded profile. Do not overwrite it with the
      // object that existed before merging, or recreate a deleted admin actor.
      const updated=JSON.parse(storage.get(api.profileKey(profile.id))||'null');
      if(updated){for(const key of Object.keys(profile))delete profile[key];Object.assign(profile,updated);}
      const views=context.__webEstateViews;context.__webEstateViews=null;
      return {messages:messages.slice(),view:context.__webLastView,views,migrations:context.__webMigrations.slice(),groupMigrations:context.__webGroupMigrations.slice(),actorRemoved:!updated};
    },
    async nativeGameCommand(profile,game,handler,args,gid,isPrivate) {
      if(context.__webNativeSelection)throw Error('原牌局操作不能重入');
      const pointerKey='aff.'+game+'.active.v1:'+encodeURIComponent(profile.id),previousPointer=storage.get(pointerKey);
      let previousGroup=null;try{previousGroup=previousPointer?JSON.parse(previousPointer)?.gid:null;}catch{}
      context.__webNativeSelection={game,id:profile.id,gid};
      try{return await this.qqGameCommand(profile,handler,args,{groupId:gid,isPrivate});}
      finally{
        context.__webNativeSelection=null;
        if(previousGroup!==gid){if(previousPointer)storage.set(pointerKey,previousPointer);else storage.delete(pointerKey);}
      }
    },
    async qqGameCommand(profile,handler,args,qqContext) {
      messages.length=0;context.__webLastView=null;context.__webEstateViews=[];
      const gid=String(qqContext.groupId||'private:'+profile.id);
      const ctx={isPrivate:!!qqContext.isPrivate,player:{userId:profile.id,name:profile.name},group:{groupId:gid},privilegeLevel:Number(qqContext.privilegeLevel)||0,...(qqContext.bindingExit?{affectionBindingExit:true,affectionRecoveryIdentity:true,affectionRecoveryUserId:profile.id,affectionRecoveryGroupId:gid}:{})};
      const msg={sender:{userId:profile.id,nickname:profile.name},groupId:gid};
      const cmdArgs={at:Array.isArray(qqContext.at)?qqContext.at:[],getArgN:index=>args[index-1]||'',getKwarg:()=>null};
      const game=roomHandlers[handler],rooms=captureRoomReferences(game,gid);
      const actualGroup=context.__webNativeSelection?.gid||(!ctx.isPrivate?gid:api.jsonGet('aff.'+game+'.active.v1:'+encodeURIComponent(profile.id),null)?.gid||gid);
      context.__webNativeFinalRooms=[];
      try{await api[handler](ctx,msg,args,cmdArgs);}catch(error){context.__webNativeFinalRooms=null;throw error;}
      const finalRooms=context.__webNativeFinalRooms;context.__webNativeFinalRooms=null;
      reconcileRoomReferences(game,rooms,profile);
      const views=context.__webEstateViews;context.__webEstateViews=null;
      // This raw terminal state stays on the server. It preserves results when
      // the original handler intentionally clears the live QQ room.
      const terminal=finalRooms.filter(row=>row.game===game&&(rooms.get(actualGroup)?.status!=='finished'||rooms.get(actualGroup)?._nativeWebId!==row.room._nativeWebId)).slice(-1).map(row=>({...row,gid:actualGroup}));
      return {messages:messages.slice(),view:context.__webLastView,views,nativeFinalRooms:terminal};
    },
    async estateCommand(domain, profile, args, options={}) {
      messages.length = 0; context.__webLastView = null; context.__webEstateViews=[];
      const gid=options.groupId||'web-estate',ctx={isPrivate:options.isPrivate!==false,player:{userId:profile.id,name:profile.name},group:{groupId:gid}},msg={sender:{userId:profile.id,nickname:profile.name},groupId:gid};
      if(domain==='finance')ctx.affectionWebFinanceIntent=true;
      const rooms=roomDomains.has(domain)?captureRoomReferences(domain,gid):null;
      if(domain==='sdk'){
        const op=args[0],amount=Number(args[1]);
        if(op==='pay'||op==='transfer'){
          if(!Number.isSafeInteger(amount)||amount<1||amount>100000000)throw Error('金额必须为1至100000000的整数');
          let target;
          if(op==='transfer'){const id=args[2];target=JSON.parse(storage.get(api.profileKey(id))||'null');if(!target?.registered||id===profile.id)throw Error('收款人不存在或与付款人相同');target=api.loadProfile(id,target.name);if(target.coins+amount>2000000000)throw Error('收款账户将超过游戏币上限');}
          if(!api.charge(profile,amount))throw Error('余额不足');
          if(target){target.coins+=amount;api.saveProfile(target);}
          messages.push(`${op==='transfer'?'转账':'支付'}成功：${amount}币${target?' → '+target.name:''}。`);
        }else if(op==='consume'){
          const item=api.INDUSTRY_ITEMS.find(d=>[d.id,d.name].includes(args[1]))||api.CROPS_DEF.find(d=>[d.id,d.productName].includes(args[1]))||api.ANIMALS_DEF.find(d=>[d.id,d.productName].includes(args[1]));
          const name=item?.productName||item?.name||args[1],qty=Number(args[2]);
          if(!Number.isSafeInteger(qty)||qty<1||qty>1000000)throw Error('数量必须为正整数');
          const held=(profile.estate.warehouse[name]||0)+(item&&item.id!==name?profile.estate.warehouse[item.id]||0:0);
          if(held<qty)throw Error('库存不足');
          if(api.deductWarehouseStock(profile.estate,name,qty)!==qty)throw Error('库存批次不一致');api.saveProfile(profile);messages.push(`已消耗 ${name} ×${qty}。`);
        }else if(op==='refund'){
          if(profile.coins+Number(args[1])>2000000000)throw Error('退款将超过游戏币上限，请先处理余额');
          profile.coins+=Number(args[1]);api.saveProfile(profile);messages.push(`支付退款已结算：${args[1]}币。`);
        }
      }
      else if(domain==='holdings')await api.handleEstateHolding(ctx,msg,args,profile);
      else if(domain==='profile'){context.__webLastView=args[0]==='统计'?api.gameStatsView(ctx,profile,args[1]):api.profileView(profile,'',Number(args[0])||1);}
      else if(domain==='scratch'){await api.handleScratch(ctx,msg,args);Object.assign(profile,api.loadProfile(profile.id,profile.name));}
      else if(['slot','videoPoker','lottery','deathDice','loan'].includes(domain)){
        await api[{slot:'handleSlot',videoPoker:'handleVideoPoker',lottery:'handleLottery',deathDice:'handleDeathDice',loan:'handleLoan'}[domain]](ctx,msg,args);
        const current=api.loadProfile(profile.id,profile.name);if(!current.slotFreeSpin)delete profile.slotFreeSpin;Object.assign(profile,current);
      }
      else if(['fishing','work','farkle','cthulhudle','sign','gift','store','buy','poker','landlord'].includes(domain)){
        await api[{poker:'handlePoker',landlord:'handleLandlord',fishing:'handleFishing',work:'handleWork',farkle:'handleFarkle',cthulhudle:'handleCthulhudle',sign:'handleSign',gift:'handleFeed',store:'handleStore',buy:'handleBuy'}[domain]](ctx,msg,args);
        Object.assign(profile,api.loadProfile(profile.id,profile.name));
      }
      else if(domain==='steal')await api.handleSteal(ctx,msg,args.slice(1),profile,args[0]);
      else await api[{farm:'handleFarm', ranch:'handleRanch', housing:'handleEstate', market:'handleMarket', warehouse:'handleWarehouse', equipment:'handleRental', industry:'handleIndustry',security:'handleSecurity',finance:'handleExchange'}[domain]](ctx,msg,args,profile);
      if(rooms)reconcileRoomReferences(domain,rooms,profile);
      const views=context.__webEstateViews;context.__webEstateViews=null;
      return {messages:messages.slice(), view:context.__webLastView,views};
    },
    seedProfile(player, values = {}) {
      const profile = api.loadProfile(player.id, player.name);
      Object.assign(profile, { registered: true, name: player.name, coins: 1000000, affection: 0 }, values);
      api.saveProfile(profile);
      return profile;
    },
    observeActions(listener) { context.__webActionObserver = listener; },
    async bountyLobbyCommand(id,name,args) {
      context.__webLastView = null;
      await api.handleBounty({isPrivate:false,player:{userId:id,name},group:{groupId:'web-lobby:'+id}}, {sender:{userId:id,nickname:name},groupId:'web-lobby:'+id}, args);
      return context.__webLastView;
    },
    profile(id) { return JSON.parse(storage.get(api.profileKey(id)) || 'null'); }
  };
}

module.exports = { createRulesRuntime, sourceHash };
