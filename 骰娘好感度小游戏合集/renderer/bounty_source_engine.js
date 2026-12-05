'use strict';
const { createRulesRuntime } = require('./source_rules_runtime');
const contexts = new WeakMap(), singleGames = new Map();
const clone = v => JSON.parse(JSON.stringify(v));
const catalogue = createRulesRuntime().api;
function createBountyGame(cfg = {}) {
  const seats = cfg.players || [{ id:cfg.ownerId || cfg.p1Id || 'human',name:cfg.ownerName || cfg.p1Name || '玩家',isBot:false }];
  const humans = seats.filter(p=>!p.isBot), owner=humans.find(p=>p.id===cfg.ownerId)||humans[0];
  const mode=cfg.isSingle?'solo':cfg.modeKey||cfg.mode||'pvpve';
  if(!owner || new Set(seats.map(p=>p.id)).size!==seats.length || seats.length>6) throw new Error('赏金需要真人房主，最多六个不同席位');
  if(!['solo','duo','pvpve'].includes(mode)) throw new Error('请选择单排、双人PvE或多人猎场');
  if(mode==='solo' && humans.length!==1 || mode==='duo' && humans.length!==2) throw new Error('单排需要一位真人，双人PvE需要两位真人');
  const runtime=createRulesRuntime({random:cfg.random,affection:cfg.affConfig}),api=runtime.api,eligible=new Set(),before=new Map();
  for(const p of humans){
    const live=cfg.profileValues?.[p.id];
    if(!cfg.isSingle && p.paid && live) {eligible.add(p.id);before.set(p.id,snapshot(live));}
    runtime.seedProfile(p,live ? {coins:live.coins,affection:live.affection,stats:clone(live.stats||{}),...(live.bounty?{bounty:clone(live.bounty)}:{})}:{});
    const shadow=runtime.profile(p.id);api.bountyProfileNormalize(shadow);api.saveProfile(shadow);
  }
  const game=api.bountyCreateRoom(owner.id,owner.name,eligible.has(owner.id),mode);
  game.players=humans.map((p,i)=>{
    const hunter=api.bountySelectedHunter(runtime.profile(p.id));
    if(!hunter || hunter.dead) throw new Error('当前猎人已死亡，请先在大厅免费新建并选择猎人');
    return api.bountyApplyHunterToPlayer(api.bountyRoomPlayer(p.id,p.name,false,eligible.has(p.id),hunter.id,mode==='duo'?1:Math.floor(i/2)+1),hunter);
  });
  // The original rule owns Bot equipment, team assignment and six-seat filling.
  if(seats.some(p=>p.isBot)) api.bountyAddBots(game,seats.filter(p=>p.isBot).length);
  game.id=cfg.id||cfg.roomId||'bounty_'+owner.id;game.isSingle=!!cfg.isSingle;game.entryFee=0;game.modeKey=mode;game.sourceHash=runtime.sourceHash;
  Object.defineProperty(game,'state',{get:()=>game.status});
  contexts.set(game,{runtime,eligible,before:cfg.isSingle?null:before});
  const error=api.bountyStart(game);if(error)throw new Error(error);
  enforceEligibility(game);return game;
}
function enforceEligibility(game){const c=contexts.get(game);for(const p of game.players.filter(p=>!p.isBot)){p.paid=game.isSingle||c.eligible.has(p.id);p.guest=!p.paid;}}
function getOrCreateSingleGame(id,name,botNames,affConfig,modeKey,profileValues){if(!singleGames.has(id))singleGames.set(id,createBountyGame({id:'bounty_single_'+id,ownerId:id,ownerName:name,isSingle:true,affConfig,profileValues}));return singleGames.get(id);}
function stepGame(game,id,action,body={}){
  const c=contexts.get(game),p=game.players.find(p=>p.id===id&&!p.isBot);
  if(!c||!p)return {ok:false,error:'你不在有效猎人席位中'};
  if(game.status!=='playing'||p.dead||p.extracted)return {ok:false,error:'当前猎人不能行动'};
  if(!['submit','edit','lock'].includes(action))return {ok:false,error:'请填写并提交本回合的两个行动'};
  if(p.locked)return {ok:false,error:'本回合已锁定，等待其他真人提交'};
  let actions=p.actions;
  if(action!=='lock'){
    const parsed=c.runtime.api.bountyParseActionSubmission(p,body.commands||body.command||'');
    if(parsed.error)return {ok:false,error:parsed.error};actions=parsed.actions;
  }else if(!actions?.length)actions=[{type:'wait'},{type:'wait'}];
  const error=c.runtime.api.bountyValidateActionSubmission(game,p,actions);
  if(error)return {ok:false,error};
  p.actions=actions;p.locked=action!=='edit';enforceEligibility(game);
  if(p.locked)c.runtime.api.bountyAdvance(game);
  return {ok:true};
}
function stepBots(game,autonomous=false){if(game.status==='playing'){
  if(!autonomous && !game.players.some(p=>!p.isBot&&!p.dead&&!p.extracted)) return;
  enforceEligibility(game);contexts.get(game).runtime.api.bountyAdvance(game);
}}
function sanitizeForClient(game,id){
  const c=contexts.get(game),viewer=game.players.find(p=>p.id===id&&!p.isBot);
  const scene=clone(c.runtime.api.bountyView(game,viewer?.id||'',!!viewer,'').bountyScene);
  scene.players=game.players.map(p=>{
    const own=!!viewer&&(p.id===viewer.id||p.teamId===viewer.teamId);
    const row=clone(c.runtime.api.bountyPublicPlayer(p,own));row.id=p.id;
    if(own)Object.assign(row,{pos:p.pos,hp:p.hp,maxHp:p.maxHp,stamina:p.stamina,kills:p.kills,clues:p.clues,bleed:p.bleed,burn:p.burn,poison:p.poison});
    else if(viewer?.lastKnown?.[p.id]){row.pos=viewer.lastKnown[p.id];row.status=viewer.lastKnownStates?.[p.id]==='downed'?'倒地目击':'上次目击';row.lastSighting=true;}
    return row;
  });
  // Native publicEvents contains movement and combat coordinates. Private logs
  // preserve the source result without disclosing other hunters' fog positions.
  scene.publicEvents=[];scene.ownActions=viewer?clone(viewer.actions):[];
  const logs=viewer?clone(viewer.lastRoundLogs||[]):[];
  return {...scene,id:game.id,status:game.status,state:game.status,isSingle:game.isSingle,modeKey:game.modeKey,sourceHash:game.sourceHash,
    entryFee:0,ownerId:game.ownerId,ownId:viewer?.id||'',ownLocked:!!viewer?.locked,canAct:!!viewer&&!viewer.dead&&!viewer.extracted&&game.status==='playing'&&!viewer.locked,
    waitingFor:game.players.filter(p=>!p.isBot&&!p.dead&&!p.extracted&&!p.locked).map(p=>p.name),ranking:game.status==='finished'?clone(game.ranking||[]):[],logs};
}
function snapshot(p){return {coins:Number(p.coins)||0,affection:Number(p.affection)||0,stats:clone(p.stats?.bounty||{}),bounty:p.bounty?clone(p.bounty):null};}
function syncExternalProfiles(game,profiles){
  if(game.isSingle)return;const c=contexts.get(game);c.before=new Map();
  for(const id of c.eligible){
    const live=profiles.get?profiles.get(id):profiles[id];if(!live)throw new Error('猎人档案缺失');
    c.before.set(id,snapshot(live));const shadow=c.runtime.profile(id);shadow.coins=Number(live.coins)||0;shadow.affection=Number(live.affection)||0;
    shadow.stats.bounty=Object.assign(c.runtime.api.emptyGameStats(),clone(live.stats?.bounty||{}));
    if(live.bounty)shadow.bounty=clone(live.bounty);c.runtime.api.saveProfile(shadow);
  }
  enforceEligibility(game);
}
function collectProfileEffects(game){
  const c=contexts.get(game),effects=[];if(!c.before)return effects;
  for(const [id,before] of c.before){const after=snapshot(c.runtime.profile(id));effects.push({id,coins:after.coins-before.coins,affection:after.affection-before.affection,
    stats:JSON.stringify(before.stats)!==JSON.stringify(after.stats)?after.stats:null,profileBounty:JSON.stringify(before.bounty)!==JSON.stringify(after.bounty)?after.bounty:null});}
  c.before=null;return effects;
}
function settleGame(){return {coins:{},affection:{},profileStats:{},alreadyApplied:true};}
const stateTools=require('./tabletop_runtime_state');
function exportState(game){const ctx=contexts.get(game);return stateTools.clone({game,runtime:stateTools.captureRuntime(ctx.runtime),before:ctx.before?[...ctx.before]:null,eligible:[...ctx.eligible]});}
function restoreState(snapshot){const game=stateTools.clone(snapshot.game),runtime=stateTools.restoreRuntime(snapshot.runtime,game);contexts.set(game,{runtime,before:snapshot.before?new Map(snapshot.before):null,eligible:new Set(snapshot.eligible||[])});Object.defineProperty(game,'state',{get:()=>game.status});return game;}
function getRulesRuntime(game){return contexts.get(game)?.runtime;}
module.exports={exportState,restoreState,getRulesRuntime,createBountyGame,getOrCreateSingleGame,stepGame,stepBots,sanitizeForClient,syncExternalProfiles,collectProfileEffects,settleGame,singleGames,
  weapons:clone(catalogue.BOUNTY_WEAPONS),items:clone(catalogue.BOUNTY_ITEMS),traits:clone(catalogue.BOUNTY_TRAITS)};
