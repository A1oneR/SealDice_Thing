'use strict';
const crypto=require('node:crypto');
const {isPrivateGameRoute}=require('./web_guest_identity');
// This wrapper accepts only the subject installed by credential verification.
// No caller-supplied player/host/actor identifier chooses a ledger account.
function createWebGameHttp({engine,scope,handle,after,send,roomState}){
 return async function webGameHttp(req,res){
  const url=new URL(req.url,'http://localhost');if(!isPrivateGameRoute(url.pathname))return false;
  const subject=req.webGameSubject;if(!subject){send(res,401,{ok:false,error:'缺少已验证的游戏身份'});return true;}
  try{
   const body=req.webGameBody||{},mutate=req.method==='POST',requestId=mutate?(body.requestId||crypto.randomUUID()):undefined;
   const intent={...body};delete intent.requestId;delete intent.token;delete intent.sessionToken;
   const fingerprint=JSON.stringify({route:url.pathname,body:intent});
   const response=await engine.transactWeb({id:subject.playerId,requestId,fingerprint,mutate,work:async()=>{
    const buffered={statusCode:200,headers:{},once(){},setHeader(k,v){this.headers[k]=v;},getHeader(k){return this.headers[k];},writeHead(status,headers){this.statusCode=status;Object.assign(this.headers,headers);},end(){this.ended=true;}};
    await scope.run(true,()=>handle(req,buffered));
    if(!buffered.ended||!buffered.estateEventPayload)throw Error('网页游戏未返回结果');
    if(buffered.statusCode<400&&buffered.estateEventPayload.ok!==false)after();
    return {status:buffered.statusCode,body:buffered.estateEventPayload,realtimeReplay:buffered.realtimeReplay};
   }});
   if(response.duplicate&&response.body.room){
    const current=roomState(response.body.room.id,subject.playerId);
    response.body=current?{...current,duplicate:true}:{ok:true,duplicate:true,roomClosed:true};
   }else if(response.duplicate)response.body={...response.body,duplicate:true};
   res.realtimeReplay=response.realtimeReplay;
   send(res,response.status,response.body);
  }catch(error){send(res,error.status||500,{ok:false,error:error.message});}
  return true;
 };
}
module.exports={createWebGameHttp};
