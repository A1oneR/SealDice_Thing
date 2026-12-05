'use strict';
const {createRulesRuntime,sourceHash}=require('./source_rules_runtime');const contexts=new WeakMap(),singleGames=new Map(),clone=v=>JSON.parse(JSON.stringify(v));
function log(g){if(g.lastAction&&g.logs.at(-1)!==g.lastAction)g.logs.push(g.lastAction);g.logs=g.logs.slice(-80);}
function createTombGame(cfg={}){
  const seats=cfg.players||[];if(seats.length!==4||new Set(seats.map(p=>p.id)).size!==4)throw new Error('古墓夺宝需要四个不同席位');
  const runtime=createRulesRuntime({random:cfg.random,botIds:seats.filter(p=>p.isBot).map(p=>p.id),affection:cfg.affConfig}),owner=seats.find(p=>p.id===cfg.ownerId)||seats[0];
  const g=runtime.api.createTombRoom(owner.id,owner.name,owner.paid!==false,cfg.modeKey||cfg.mode);g.players=seats.map(p=>runtime.api.tombPlayer(p.id,p.name,p.isBot,p.paid!==false));
  Object.assign(g,{id:cfg.id||cfg.roomId||'tomb_'+owner.id,isSingle:!!cfg.isSingle,ownerId:owner.id,sourceHash,modeKey:g.mode,logs:[]});
  Object.defineProperties(g,{state:{get:()=>g.status},entryFee:{get:()=>g.entry}});contexts.set(g,runtime);for(const p of seats.filter(p=>!p.isBot))runtime.seedProfile(p);
  const error=runtime.api.tombStart(g);if(error)throw new Error(error);log(g);stepBots(g);return g;
}
function stepGame(g,id,action,body={}){
  const api=contexts.get(g).api,p=g.players.find(p=>p.id===id&&!p.isBot);if(!p)return {ok:false,error:'你不在有效古墓席位中'};
  let error;
  if(['pick','take','pick_treasure'].includes(action))error=api.tombPick(g,id,body.slot ?? body.index,'');
  else if(action==='skip')error=api.tombSkip(g,id,p.name);
  else if(['next_expedition','next_game'].includes(action)){
    if(g.status!=='between_games')return {ok:false,error:'尚未到下一墓阶段'};
    api.tombStartExpedition(g);
  }else return {ok:false,error:'未知古墓操作'};
  if(error)return {ok:false,error};log(g);return {ok:true};
}
function stepBots(g){const api=contexts.get(g).api;for(let i=0;i<100&&g.status==='playing';i++){
  const p=api.tombCurrentPlayer(g);if(!p?.isBot)break;const treasure=api.tombChooseBotTreasure(g,p);if(!treasure)break;
  const error=api.tombPick(g,p.id,treasure.slot,'');if(error)throw new Error(error);log(g);
}}
function sanitizeForClient(g,id){const api=contexts.get(g).api,scene=clone(api.tombView(g).tombScene),current=g.status==='playing'?api.tombCurrentPlayer(g):null;
  scene.players.forEach((p,i)=>{p.id=g.players[i].id;p.isSelf=p.id===id;});return {...scene,id:g.id,status:g.status,state:g.status,isSingle:g.isSingle,sourceHash,ownerId:g.ownerId,modeKey:g.mode,entryFee:g.isSingle?0:g.entry,
    currentPlayerId:current?.id,isMyTurn:!!current&&current.id===id,winner:g.ranking?.[0]?.name||'',logs:g.logs};}
function settleGame(g){const runtime=contexts.get(g),out={coins:{},affection:{},profileStats:{}};for(const p of g.players.filter(p=>!p.isBot&&p.paid)){out.coins[p.id]=p.coinReward||0;out.affection[p.id]=p.affectionDelta||0;out.profileStats[p.id]=runtime.profile(p.id).stats.tomb;}return out;}
function getOrCreateSingleGame(id,name,botNames=[],affConfig={},mode){if(!singleGames.has(id))singleGames.set(id,createTombGame({id:'tomb_single_'+id,ownerId:id,isSingle:true,affConfig,mode,players:[{id,name,isBot:false},...Array.from({length:3},(_,i)=>({id:'tomb_bot_'+i,name:botNames[i]||'摸金者'+i,isBot:true}))]}));return singleGames.get(id);}
const stateTools=require('./tabletop_runtime_state');
function exportState(game){const runtime=contexts.get(game);return stateTools.clone({game,runtime:stateTools.captureRuntime(runtime)});}
function restoreState(snapshot){const game=stateTools.clone(snapshot.game),runtime=stateTools.restoreRuntime(snapshot.runtime,game);contexts.set(game,runtime);return stateTools.attachRoomAliases(game);}
function getRulesRuntime(game){return contexts.get(game);}
module.exports={exportState,restoreState,getRulesRuntime,createTombGame,getOrCreateSingleGame,stepGame,stepBots,sanitizeForClient,settleGame,singleGames};
