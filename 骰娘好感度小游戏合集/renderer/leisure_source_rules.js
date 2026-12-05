'use strict';
const crypto=require('node:crypto');
const domains=['fishing','work','farkle','cthulhudle','sign','gift','store','buy','poker','landlord'];
const isSessionKey=key=>/^aff\.(?:fishing\.v1:|work\.session\.v1:|store\.page\.v1:|room\.v1:(?:farkle|cthulhudle|poker|landlord):)/.test(key);
const isCatalogueKey=key=>['aff.logai.models.v1','aff.logai.prompt_cfg.v1'].includes(key);
const personalGroup=(id,game)=>'web-leisure:'+game+':'+id;
function getGroup(p,game){return p.webLeisureRooms?.[game]||personalGroup(p.id,game);}
function decorateFarkle(api,p,view,room){if(!view?.farkleTable)return view;const table=view.farkleTable;table.viewerTurn=room?.players?.[room.current]?.id===p.id;table.owner=room?.ownerId===p.id;table.seated=room?.players?.some(x=>x.id===p.id)||false;table.selections=[];
 if(table.phase==='rolled'&&!table.diceReview)for(let mask=1;mask<(1<<table.dice.length);mask++){const indexes=table.dice.map((_,i)=>i).filter(i=>mask&(1<<i)),score=api.farkleScore(indexes.map(i=>table.dice[i]),table.ruleSet);if(score)table.selections.push({indexes,score});}
 return view;
}
function roomView(runtime,p,game){if(['poker','landlord'].includes(game))return require('./cards_source_rules').view(runtime,p,game);const api=runtime.api,gid=getGroup(p,game),key=api.roomKey(game,gid),room=api.jsonGet(key,null);
 if(game==='farkle')return decorateFarkle(api,p,room?api.farkleView(room):api.farkleMenuView(),room);
 const multi=api.jsonGet(api.roomKey(game,gid),null),single=api.jsonGet(api.roomKey(game,'single:'+p.id),null),active=p.webLeisureRooms?.[game]?multi:single;
 return active?api.cthulhudleView(active,p.id):api.cthulhudleTutorialView(1);
}
function state(runtime,p){const api=runtime.api,fish=api.jsonGet(api.fishingKey(p.id),null),work=api.jsonGet(api.workSessionKey(p.id),null),ctx={isPrivate:true,player:{userId:p.id,name:p.name}};
 const today=api.dateKey(),reward=p.lastSignReward||{},rel=api.relation(p.affection);
 const daily={kind:'daily',title:'每日签到',subtitle:today,lines:[p.lastSign===today?'今日已领取签到补给':'今日尚未签到'],dailyScene:{status:p.lastSign===today?'already':'menu',name:p.name,date:today,tier:reward.date===today?reward.tier:'basic',tierName:reward.date===today?reward.tierName:'今日待遇待揭晓',coins:p.coins,affection:p.affection,relation:rel.name,relationProgress:api.relationProgress(p),coinsReward:reward.date===today?reward.coins:0,affectionReward:reward.date===today?reward.affection:0}};
 const rooms=[];for(const [key,value] of runtime.storage){if(!value||!/^aff\.room\.v1:(farkle|cthulhudle|poker|landlord):web-room-/.test(key))continue;const r=JSON.parse(value);if(!r||r.status==='finished')continue;const gid=decodeURIComponent(key.split(':').slice(2).join(':'));rooms.push({code:gid.slice(9),game:r.game||key.split(':')[1],status:r.status,owner:r.ownerName||r.players?.[0]?.name||runtime.profile(r.ownerId)?.name||'玩家',players:r.players?.length||Object.keys(r.participants||{}).length});}
 return {fishing:fish?api.fishingView(fish):api.fishingMenuView(),dex:api.fishingDexView(p,1),work:api.workView(p,work),workTypes:api.WORK_TYPES,ponds:api.PONDS,
  poker:roomView(runtime,p,'poker'),landlord:roomView(runtime,p,'landlord'),farkle:roomView(runtime,p,'farkle'),cthulhudle:roomView(runtime,p,'cthulhudle'),entities:api.CTHULHU_ENTITIES.map(e=>({name:e.name_cn,english:e.name_en})),rooms,
  dexPages:Array.from({length:Math.ceil(api.fishCatalog().length/16)},(_,i)=>api.fishingDexView(p,i+1)),activeRooms:p.webLeisureRooms||{},sign:daily,gift:{kind:'gift',title:'骰娘的礼物架',giftScene:{mode:'menu',name:p.name,coins:p.coins,affection:p.affection,relation:rel.name,relationProgress:api.relationProgress(p),gifts:api.giftList()},lines:[]},store:api.storeView(ctx,p,api.jsonGet(api.storePageKey(p.id),1))};
}
async function command(runtime,p,game,args,options={}){
 if(['poker','landlord'].includes(game))return require('./cards_source_rules').command(runtime,p,game,args,options);
 if(!['farkle','cthulhudle'].includes(game))return runtime.estateCommand(game,p,args);
 const api=runtime.api;let actual=args,groupId=getGroup(p,game),isPrivate=game==='cthulhudle'&&!p.webLeisureRooms?.cthulhudle;
 if(options.qqContext){groupId=options.qqContext.bindingExit?options.qqContext.groupId:(p.webLeisureRooms?.[game]||(options.qqContext.isPrivate?groupId:options.qqContext.groupId));isPrivate=game==='cthulhudle'&&options.qqContext.isPrivate&&!p.webLeisureRooms?.[game];if(!isPrivate){p.webLeisureRooms={...(p.webLeisureRooms||{}),[game]:groupId};api.saveProfile(p);}}
 else if(['联机开房','联机加入','返回单人'].includes(args[0])){
  const old=api.jsonGet(api.roomKey(game,game==='cthulhudle'&&isPrivate?'single:'+p.id:groupId),null),participating=game==='farkle'?old?.players?.some(x=>x.id===p.id):old?.participants&&Object.hasOwn(old.participants,p.id)||old?.ownerId===p.id;
  if(old&&old.status!=='finished'&&participating)throw Error('请先完成当前牌局，再更换房间');
  if(args[0]==='返回单人'){p.webLeisureRooms=p.webLeisureRooms||{};delete p.webLeisureRooms[game];api.saveProfile(p);return {messages:['已返回个人模式'],view:roomView(runtime,p,game)};}
  let code;if(args[0]==='联机开房'){do{code=String(crypto.randomInt(100000,1000000));}while(api.jsonGet(api.roomKey(game,'web-room-'+code),null));}
  else {code=args[1];if(!/^\d{6}$/.test(code||''))throw Error('请输入六位房间码');const target=api.jsonGet(api.roomKey(game,'web-room-'+code),null);if(!target||target.status==='finished')throw Error('房间不存在或已结束');if(game==='farkle'&&(target.status!=='waiting'||target.players.length>=2))throw Error('牌桌已经开始或席位已满');}
  groupId='web-room-'+code;isPrivate=false;p.webLeisureRooms={...(p.webLeisureRooms||{}),[game]:groupId};api.saveProfile(p);actual=[args[0]==='联机开房'?'开房':game==='farkle'?'加入':'状态',...(game==='farkle'&&args[0]==='联机开房'?[args[1]||'1']:[])];
 }
 if(game==='cthulhudle'&&p.webLeisureRooms?.cthulhudle&&args[0]==='单人')throw Error('请先结束接力房间，再返回单人模式');
 const existing=api.jsonGet(api.roomKey(game,groupId),null);
 if(game==='cthulhudle'&&!isPrivate&&existing?.status==='finished'&&!['开房','多人','组队','create','pvp','教程','规则','help','帮助'].includes(actual[0]))return {messages:['本局已经结束，请新建接力房间或返回单人'],view:api.cthulhudleView(existing,p.id)};
 const receipt=await runtime.estateCommand(game,p,actual,{groupId,isPrivate});
 if(game==='farkle'&&existing?.players?.some(player=>player.id===p.id)&&!api.jsonGet(api.roomKey(game,groupId),null)?.players?.some(player=>player.id===p.id))receipt.view=api.farkleMenuView(receipt.view?.quote||'已离开快艇房间。');
 if(options.qqContext?.bindingExit){api.clearExitedRoomReferences(game,p.id,groupId);Object.assign(p,api.loadProfile(p.id,p.name));}
 if(game==='farkle')decorateFarkle(api,p,receipt.view,api.jsonGet(api.roomKey(game,groupId),null));
 if(game==='cthulhudle'&&groupId.startsWith('web-room-')){const room=api.jsonGet(api.roomKey(game,groupId),null);if(room){room.game=game;room.participants=room.participants||{};if(room.status==='playing'&&!Object.hasOwn(room.participants,p.id))room.participants[p.id]=0;api.jsonSet(api.roomKey(game,groupId),room);}}
 return receipt;
}
module.exports={domains,isSessionKey,isCatalogueKey,state,command,decorateFarkle};
