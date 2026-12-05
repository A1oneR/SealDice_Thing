'use strict';
const { createRulesRuntime, sourceHash }=require('./source_rules_runtime');
const contexts=new WeakMap(),singleGames=new Map(),clone=v=>JSON.parse(JSON.stringify(v));
function createDmdGame(cfg={}) {
  const seats=cfg.players || [];
  if(seats.length<2 || seats.length>6 || new Set(seats.map(p=>p.id)).size!==seats.length) throw new Error('亡命神抽需要2至6个不同席位');
  const runtime=createRulesRuntime({random:cfg.random,botIds:seats.filter(p=>p.isBot).map(p=>p.id),affection:cfg.affConfig});
  const owner=seats.find(p=>p.id===cfg.ownerId)||seats[0];
  const room=runtime.api.createDmdRoom(owner.id,owner.name,owner.paid!==false);
  room.players=seats.map(p=>runtime.api.dmdPlayer(p.id,p.name,p.isBot,p.paid!==false));
  Object.assign(room,{id:cfg.id || cfg.roomId || 'dmd_'+owner.id,isSingle:!!cfg.isSingle,sourceHash,ownerId:owner.id,modeKey:'经典'});
  Object.defineProperties(room,{state:{get:()=>room.status},entryFee:{get:()=>room.entry}});
  for(const p of room.players.filter(p=>!p.isBot))runtime.seedProfile(p);
  contexts.set(room,runtime);const error=runtime.api.dmdStart(room);if(error)throw new Error(error);
  return room;
}
function stepGame(room,id,action,body={}) {
  const api=contexts.get(room).api;
  if(!room.players.some(p=>p.id===id&&!p.isBot))return {ok:false,error:'你不在有效席位中'};
  let error;
  if(action==='draw')error=api.dmdDraw(room,id);
  else if(action==='bank'||action==='collect')error=api.dmdBank(room,id);
  else if(action==='skip_effect')error=api.dmdSkipEffect(room,id);
  else if(action==='use_effect'||action==='use_item'){
    const index=body.optionIndex;
    if(!Number.isInteger(index)||!room.pending?.options[index])return {ok:false,error:'请选择当前强制效果的合法目标'};
    if(room.players[room.current].id!==id)return {ok:false,error:'还没轮到你'};
    const option=room.pending.options[index],card=option.card || option;
    error=api.dmdUseEffect(room,id,room.pending.name,api.dmdCardCode(card),option.playerId || '');
  }else return {ok:false,error:'未知亡命神抽操作'};
  return error ? {ok:false,error} : {ok:true};
}
function stepBots(room){if(room.status==='playing'&&room.players[room.current].isBot)contexts.get(room).api.dmdRunBots(room);}
function sanitizeForClient(room,id){
  const api=contexts.get(room).api,view=clone(api.dmdView(room).dmdTable),current=room.players[room.current];
  view.players.forEach((p,i)=>{p.id=room.players[i].id;p.isSelf=p.id===id;});
  return {...view,id:room.id,state:room.status,isSingle:room.isSingle,sourceHash,ownerId:room.ownerId,entryFee:room.isSingle?0:room.entry,
    currentPlayerId:current?.id,isMyTurn:room.status==='playing'&&current?.id===id,turnPlayer:current?.name,
    winner:room.ranking?.[0]?.name || '',logs:room.logs.slice(-80),suits:clone(api.DMD_SUITS)};
}
function settleGame(room){
  const runtime=contexts.get(room),result={coins:{},affection:{},profileStats:{}};
  for(const p of room.players.filter(p=>!p.isBot&&p.paid)){
    result.coins[p.id]=p.coinReward||0;result.affection[p.id]=p.affectionDelta||0;result.profileStats[p.id]=runtime.profile(p.id).stats.dmd;
  }
  return result;
}
function getOrCreateSingleGame(id,name,botNames=[],affConfig={}){
  if(!singleGames.has(id))singleGames.set(id,createDmdGame({id:'dmd_single_'+id,ownerId:id,isSingle:true,affConfig,
    players:[{id,name,isBot:false},...Array.from({length:1},(_,i)=>({id:'dmd_bot_'+i,name:botNames[i]||'寻宝者'+i,isBot:true}))]}));
  return singleGames.get(id);
}
const stateTools=require('./tabletop_runtime_state');
function exportState(game){const runtime=contexts.get(game);return stateTools.clone({game,runtime:stateTools.captureRuntime(runtime)});}
function restoreState(snapshot){const game=stateTools.clone(snapshot.game),runtime=stateTools.restoreRuntime(snapshot.runtime,game);contexts.set(game,runtime);return stateTools.attachRoomAliases(game);}
function getRulesRuntime(game){return contexts.get(game);}
module.exports={exportState,restoreState,getRulesRuntime,createDmdGame,getOrCreateSingleGame,stepGame,stepBots,sanitizeForClient,settleGame,singleGames};
