'use strict';
const crypto=require('node:crypto');
const {isPrivateGameRoute}=require('../../renderer/web_guest_identity');
// Older rule-flow fixtures address fixed test players. Install an explicit
// authenticated session in the test server; production never accepts these IDs.
function authenticateFixture(options,body,app){
 const url=new URL(options.path,'http://localhost');if(!isPrivateGameRoute(url.pathname))return;
 options.headers={...options.headers};
 if(options.headers.Authorization||options.headers.authorization||options.headers['x-session-token']||options.headers['x-guest-token'])return;
 const id=body?.actorId||body?.playerId||body?.hostId||url.searchParams.get('playerId');
 if(!id)throw Error('Game fixture must provide a player ID or an explicit session');
 const name=body?.actorName||body?.playerName||body?.hostName||url.searchParams.get('playerName')||app.estateProfiles.get(id)?.name||'测试玩家';
 const token='fixture-'+crypto.createHash('sha256').update(id).digest('hex');
 app.estateSessions.set(token,{playerId:id,playerName:name,expiresAt:Date.now()+600000});options.headers['x-session-token']=token;
}
module.exports={authenticateFixture};
