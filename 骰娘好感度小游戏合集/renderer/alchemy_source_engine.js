'use strict';
const {createRulesRuntime,sourceHash}=require('./source_rules_runtime');const contexts=new WeakMap(),singleGames=new Map(),clone=v=>JSON.parse(JSON.stringify(v));
function createAlchemyGame(cfg={}){
  const seats=cfg.players||[];if(seats.length!==4||new Set(seats.map(p=>p.id)).size!==4)throw new Error('炼金术师需要四个不同席位');
  const runtime=createRulesRuntime({random:cfg.random,botIds:seats.filter(p=>p.isBot).map(p=>p.id),affection:cfg.affConfig});
  const owner=seats.find(p=>p.id===cfg.ownerId)||seats[0],g=runtime.api.createAlchemyRoom(owner.id,owner.name,owner.paid!==false,cfg.isSingle?'pve':'pvp');
  g.players=seats.map(p=>runtime.api.alchemyPlayer(p.id,p.name,p.isBot,p.paid!==false));Object.assign(g,{id:cfg.id||cfg.roomId||'alchemy_'+owner.id,isSingle:!!cfg.isSingle,ownerId:owner.id,sourceHash,modeKey:'经典'});
  Object.defineProperties(g,{state:{get:()=>g.status},entryFee:{get:()=>g.entry}});contexts.set(g,runtime);
  for(const p of seats.filter(p=>!p.isBot))runtime.seedProfile(p);const error=runtime.api.alchemyStart(g);if(error)throw new Error(error);stepBots(g);return g;
}
function stepGame(g,id,action,body={}){
  const p=g.players.find(p=>p.id===id&&!p.isBot),api=contexts.get(g).api;if(!p)return {ok:false,error:'你不在有效炼金席位中'};
  if(g.status!=='playing')return {ok:false,error:'本场已结束或尚未开始'};
  let error;
  if(['collect','play','play_element'].includes(action)){
    const indexes=body.indexes;
    if(!Array.isArray(indexes)||!indexes.length||new Set(indexes).size!==indexes.length||indexes.some(i=>!Number.isInteger(i)||i<1||i>p.hand.length))return {ok:false,error:'请选择有效且不重复的手牌序号'};
    error=api.alchemyCollect(g,p,indexes);
  }else if(['use_magic','magic'].includes(action))error=api.alchemyUseMagic(g,p,body.cardIndex ?? body.magic ?? body.item);
  else if(['end_turn','end'].includes(action))error=api.alchemyEndAction(g,id);
  else return {ok:false,error:'未知炼金操作'};
  return error?{ok:false,error}:{ok:true};
}
function stepBots(g){if(g.status==='playing'&&g.players[g.turn]?.isBot)contexts.get(g).api.alchemyRunBots(g);}
function sanitizeForClient(g,id){
  const api=contexts.get(g).api,table=clone(api.alchemyView(g,id).alchemyTable);table.players.forEach((p,i)=>{p.id=g.players[i].id;p.isSelf=p.id===id;p.actionsLeft=g.players[i].actionsLeft;});
  return {...table,id:g.id,state:g.status,isSingle:g.isSingle,sourceHash,ownerId:g.ownerId,entryFee:g.isSingle?0:g.entry,labels:clone(api.ALCHEMY_LABELS),colors:clone(api.ALCHEMY_COLORS),
    isMyTurn:g.status==='playing'&&g.players[g.turn]?.id===id,currentPlayerId:g.players[g.turn]?.id,winner:g.winner,logs:g.logs.slice(-80)};
}
function settleGame(g){const runtime=contexts.get(g),out={coins:{},affection:{},profileStats:{}};for(const p of g.players.filter(p=>!p.isBot&&p.paid)){const row=g.ranking?.find(r=>r.id===p.id);out.coins[p.id]=row?.coinReward||0;out.affection[p.id]=row?.affectionDelta||0;out.profileStats[p.id]=runtime.profile(p.id).stats.alchemy;}return out;}
function getOrCreateSingleGame(id,name,botNames=[],affConfig={}){if(!singleGames.has(id))singleGames.set(id,createAlchemyGame({id:'alchemy_single_'+id,isSingle:true,ownerId:id,affConfig,players:[{id,name,isBot:false},...Array.from({length:3},(_,i)=>({id:'alchemy_bot_'+i,name:botNames[i]||'炼金术师'+i,isBot:true}))]}));return singleGames.get(id);}
const stateTools=require('./tabletop_runtime_state');
function exportState(game){const runtime=contexts.get(game);return stateTools.clone({game,runtime:stateTools.captureRuntime(runtime)});}
function restoreState(snapshot){const game=stateTools.clone(snapshot.game),runtime=stateTools.restoreRuntime(snapshot.runtime,game);contexts.set(game,runtime);return stateTools.attachRoomAliases(game);}
function getRulesRuntime(game){return contexts.get(game);}
module.exports={exportState,restoreState,getRulesRuntime,createAlchemyGame,getOrCreateSingleGame,stepGame,stepBots,sanitizeForClient,settleGame,singleGames};
