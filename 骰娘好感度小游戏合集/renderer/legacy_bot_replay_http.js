'use strict';
const {beginBotReplay}=require('./tabletop_bot_replay');
// Runs inside the existing wallet transaction. Duplicate requests bypass work
// and return the durable receipt without replaying bot actions a second time.
function withLegacyBotReplay({handle,select}){
  return async function(req,res){
    const selected=req.method==='POST'?select(req):null;
    if(!selected?.game)return handle(req,res);
    const {engine,game,actorId,gameType,viewers=[]}=selected;
    const replay=beginBotReplay(engine,game,actorId,viewers);
    try{
      await handle(req,res);
      if(res.statusCode<400&&res.estateEventPayload?.ok){
        res.estateEventPayload.botReplay=replay.frames;
        res.realtimeReplay={actorId,gameType,byViewer:replay.peerFrames};
      }
    }finally{replay.finish();}
  };
}
module.exports={withLegacyBotReplay};
