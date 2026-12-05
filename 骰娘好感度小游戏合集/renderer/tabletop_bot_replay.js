'use strict';
// Observe trusted native rule actions; every frame goes through the same viewer
// sanitizer as the final state, so replay cannot reveal an opponent's hand/fog.
function beginBotReplay(engine,game,viewerId,viewers=[]){
 const runtime=engine.getRulesRuntime?.(game),frames=[],peerFrames={};
 let previous='';
 function capture(actor,action){
  if(frames.length>=80)return;
  const state=engine.sanitizeForClient(game,viewerId);
  const fingerprint=JSON.stringify(state);if(previous===fingerprint)return;previous=fingerprint;
  frames.push({actorName:actor.name,action,state:JSON.parse(fingerprint)});
  for(const id of new Set(viewers)){
    if(id===viewerId)continue;
    (peerFrames[id] ||= []).push({actorName:actor.name,action,state:engine.sanitizeForClient(game,id)});
    peerFrames[id][peerFrames[id].length-1]=JSON.parse(JSON.stringify(peerFrames[id][peerFrames[id].length-1]));
  }
 }
 if(engine.observeActions){
  const detach=engine.observeActions(game,capture);
  return {frames,peerFrames,finish:detach};
 }
 if(!runtime)return {frames,peerFrames,finish:()=>{}};
 runtime.observeActions((name,args,invoke)=>{
  if(args[0]!==game)return invoke();
  const actor=typeof args[1]==='object'?args[1]:game.players.find(p=>p.id===args[1]);
  if(!actor?.isBot)return invoke();
  if(['dmdBust','dmdBank','alchemyFinishTurn'].includes(name))capture(actor,name);
  const count=frames.length,result=invoke();
  if(frames.length===count && !(typeof result==='string'&&result) && result?.ok!==false)capture(actor,name);
  return result;
 });
 return {frames,peerFrames,finish:()=>runtime.observeActions(null)};
}
module.exports={beginBotReplay};
