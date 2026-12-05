'use strict';
const crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
// Guests have a server-issued namespace and can never become wallet accounts.
function createGuestIdentity(dataDir,{now=Date.now,lifetime=30*86400000}={}){
 const file=path.join(dataDir,'web_guest_signing.key');fs.mkdirSync(dataDir,{recursive:true});
 try{fs.writeFileSync(file,crypto.randomBytes(32),{flag:'wx',mode:0o600});}catch(error){if(error.code!=='EEXIST')throw error;}
 const key=fs.readFileSync(file);if(key.length!==32)throw Error('游客签名密钥损坏，请保留原文件并检查');
 function sign(payload){return crypto.createHmac('sha256',key).update(payload).digest('base64url');}
 function verify(token){
  if(typeof token!=='string'||token.length>1024)return null;
  const parts=token.split('.');if(parts.length!==3||parts[0]!=='guest1')return null;
  const expected=Buffer.from(sign(parts[1])),actual=Buffer.from(parts[2]);
  if(actual.length!==expected.length||!crypto.timingSafeEqual(actual,expected))return null;
  try{const p=JSON.parse(Buffer.from(parts[1],'base64url').toString('utf8'));
   if(p.v!==1||!/^guest:[0-9a-f-]{36}$/.test(p.id)||typeof p.name!=='string'||p.name.length>40||!Number.isSafeInteger(p.exp)||p.exp<=now())return null;
   return {playerId:p.id,playerName:p.name,expiresAt:p.exp,guest:true};
  }catch{return null;}
 }
 function issue(name){const id='guest:'+crypto.randomUUID(),playerName=String(name||'探险家').trim().slice(0,40)||'探险家',expiresAt=now()+lifetime;
  const payload=Buffer.from(JSON.stringify({v:1,id,name:playerName,exp:expiresAt})).toString('base64url');
  return {token:'guest1.'+payload+'.'+sign(payload),playerId:id,playerName,expiresAt};
 }
 return {issue,verify};
}
function isPrivateGameRoute(route){return /^\/api\/room\/(?:create|join|state|action|leave|close)$/.test(route)||/^\/api\/(?:blackjack|fourknife|demon|fishingCard|auction|dmd|love|alchemy|tomb|bounty)\/(?:single|lobby)\/(?:state|action)$/.test(route);}
// Identity supplied by a caller is ignored. Only verified session credentials
// choose the actor/observer; existing handlers keep guest practice semantics.
async function prepareGameIdentity(req,{guests,getSession,readJson}){
 const url=new URL(req.url,'http://localhost');if(!isPrivateGameRoute(url.pathname))return null;
 const body=req.method==='POST'?await readJson(req):{};
 const session=getSession(req,body),accountCredential=req.headers.authorization||req.headers['x-session-token']||body.token||body.sessionToken||url.searchParams.get('token');
 if(accountCredential&&!session)throw Object.assign(Error('登录已过期，请重新登录'),{status:401});
 const subject=session||guests.verify(req.headers['x-guest-token']);
 if(!subject)throw Object.assign(Error('请先取得游客凭证或登录'),{status:401});
 req.webGameSubject=subject;
 for(const field of ['playerId','actorId','hostId']){body[field]=subject.playerId;url.searchParams.set(field,subject.playerId);}
 for(const field of ['playerName','actorName','hostName']){body[field]=subject.playerName;url.searchParams.set(field,subject.playerName||'探险家');}
 req.webGameBody=body;req.url=url.pathname+url.search;return subject;
}
module.exports={createGuestIdentity,isPrivateGameRoute,prepareGameIdentity};
