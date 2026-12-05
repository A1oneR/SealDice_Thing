'use strict';
const {createRulesRuntime,sourceHash}=require('./source_rules_runtime');
const contexts=new WeakMap(),singleGames=new Map(),clone=v=>JSON.parse(JSON.stringify(v));
function createLoveGame(cfg={}){
  const seats=cfg.players||[];if(seats.length!==2||seats[0].id===seats[1].id)throw new Error('爱赢一切需要两个不同席位');
  const runtime=createRulesRuntime({random:cfg.random,botIds:seats.filter(p=>p.isBot).map(p=>p.id),affection:cfg.affConfig});
  const owner=seats.find(p=>p.id===cfg.ownerId)||seats[0],g=runtime.api.createLoveRoom(owner.id,owner.name,owner.paid!==false,cfg.isSingle?'pve':'pvp');
  g.players=seats.map(p=>runtime.api.lovePlayer(p.id,p.name,p.isBot,p.paid!==false));
  Object.assign(g,{id:cfg.id||cfg.roomId||'love_'+owner.id,isSingle:!!cfg.isSingle,ownerId:owner.id,sourceHash,modeKey:'经典'});
  Object.defineProperties(g,{state:{get:()=>g.status},entryFee:{get:()=>g.entry}});
  contexts.set(g,runtime);for(const p of seats.filter(p=>!p.isBot))runtime.seedProfile(p);
  const error=runtime.api.loveStart(g);if(error)throw new Error(error);stepBots(g);return g;
}
function revealOptions(g,id){
  const p=g.players.find(p=>p.id===id),api=contexts.get(g).api,options=[];
  if(g.phase!=='reveal'||!p||p.revealLocked)return options;
  for(let cardNumber=1;cardNumber<=p.hand.length;cardNumber++)for(const def of Object.values(api.LOVE_HANDS))for(const publicAs of g.common.type==='C'?['剪刀','石头','布','爱']:['']){
    const result=api.loveValidateReveal(g,id,cardNumber,def.name,publicAs);
    if(!result.error)options.push({cardNumber,declaration:def.name,publicAs});
  }
  return options;
}
function stepGame(g,id,action,body={}){
  const api=contexts.get(g).api;if(!g.players.some(p=>p.id===id&&!p.isBot))return {ok:false,error:'你不在有效牌桌席位中'};
  let error;
  if(['check','call','raise','allin','fold','all-in'].includes(action))error=api.loveBetAction(g,id,action,body.amount);
  else if(action==='bet')error=api.loveBetAction(g,id,'raise',body.amount);
  else if(action==='reveal'||action==='declare'){
    let choice=body;
    if(body.optionIndex!==undefined){choice=Number.isInteger(body.optionIndex)?revealOptions(g,id)[body.optionIndex]:null;if(!choice)return {ok:false,error:'请选择当前合法的公开牌与宣告'};}
    error=api.loveLockReveal(g,id,choice.cardNumber,choice.declaration,choice.publicAs);
  }else if(action==='confirm_reveal')error=api.loveConfirmReveals(g,id);
  else if(action==='next_round')error=api.loveNextRound(g);
  else return {ok:false,error:'未知爱赢一切操作'};
  return error?{ok:false,error}:{ok:true};
}
function stepBots(g){if(g.status==='playing')contexts.get(g).api.loveRunBots(g);}
function sanitizeForClient(g,id){
  const api=contexts.get(g).api,table=clone(api.loveView(g,id,true).loveTable),resultVisible=g.status==='finished'||g.phase==='round_result';
  table.players.forEach((p,i)=>{
    const native=g.players[i];p.id=native.id;p.isSelf=native.id===id;
    p.cards=native.hand.map((c,ci)=>clone(api.loveCardView(c,!(resultVisible||native.id===id||native.revealedIndex===ci))));
  });
  const own=g.players.find(p=>p.id===id&&!p.isBot),canAct=g.status==='playing'&&(['reveal','reveal_confirm','round_result'].includes(g.phase)||g.players[g.turn]?.id===id);
  return {...table,id:g.id,state:g.status,isSingle:g.isSingle,sourceHash,ownerId:g.ownerId,entryFee:g.isSingle?0:g.entry,
    isMyTurn:!!own&&canAct,ownLocked:!!own?.revealLocked,revealOptions:revealOptions(g,id),
    ownLockedSelection:own?.revealLocked?{cardNumber:own.pendingRevealIndex+1,declaration:own.pendingDeclarationName,publicAs:own.pendingPublicAs}:null,
    currentPlayerId:g.players[g.turn]?.id,winner:g.winnerId?g.players.find(p=>p.id===g.winnerId)?.name:'平局',logs:g.logs.slice(-80)};
}
function settleGame(g){const runtime=contexts.get(g),out={coins:{},affection:{},profileStats:{}};for(const p of g.players.filter(p=>!p.isBot&&p.paid)){out.coins[p.id]=p.coinReward||0;out.affection[p.id]=p.affectionDelta||0;out.profileStats[p.id]=runtime.profile(p.id).stats.love;}return out;}
function getOrCreateSingleGame(id,name,botNames=[],affConfig={}){if(!singleGames.has(id))singleGames.set(id,createLoveGame({id:'love_single_'+id,isSingle:true,ownerId:id,affConfig,players:[{id,name,isBot:false},{id:'love_bot_'+id,name:botNames[0]||'骰娘',isBot:true}]}));return singleGames.get(id);}
const stateTools=require('./tabletop_runtime_state');
function exportState(game){const runtime=contexts.get(game);return stateTools.clone({game,runtime:stateTools.captureRuntime(runtime)});}
function restoreState(snapshot){const game=stateTools.clone(snapshot.game),runtime=stateTools.restoreRuntime(snapshot.runtime,game);contexts.set(game,runtime);return stateTools.attachRoomAliases(game);}
function getRulesRuntime(game){return contexts.get(game);}
module.exports={exportState,restoreState,getRulesRuntime,createLoveGame,getOrCreateSingleGame,stepGame,stepBots,sanitizeForClient,settleGame,revealOptions,singleGames};
