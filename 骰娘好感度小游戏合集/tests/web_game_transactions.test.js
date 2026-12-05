'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'web-game-ledger-'));
const app=require('../renderer/server'),{server,estateProfiles,estateSessions,webRooms,webGameStore}=app;
const {createRulesRuntime}=require('../renderer/source_rules_runtime'),router=require('../renderer/web_games_router');
test('网页桌游统一事务：真实扣款、并发去重、不足回滚、原统计与重启续局',async t=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});
 const runtime=createRulesRuntime();for(const id of ['ledger-a','ledger-b','ledger-c']){estateProfiles.set(id,JSON.parse(JSON.stringify(runtime.seedProfile({id,name:id},{coins:1000,affection:0}))));estateSessions.set(id+'-token',{playerId:id,playerName:id,expiresAt:Date.now()+600000});}
 let sequence=0;async function post(id,route,body){const response=await fetch(base+route,{method:'POST',headers:{'Content-Type':'application/json','x-session-token':id+'-token'},body:JSON.stringify({requestId:'ledger-operation-'+(++sequence),...body})});return {status:response.status,data:await response.json()};}
 const created=await post('ledger-a','/api/room/create',{gameType:'blackjack',entryFee:100}),roomId=created.data.room.id;
 const joinBody={roomId,requestId:'ledger-join-stable-1'};
 const joins=await Promise.all([post('ledger-b','/api/room/join',joinBody),post('ledger-b','/api/room/join',joinBody)]);
 assert.ok(joins.every(r=>r.status===200));assert.equal(joins.filter(r=>r.data.duplicate).length,1);
 assert.equal(estateProfiles.get('ledger-a').coins,900);assert.equal(estateProfiles.get('ledger-b').coins,900);
 const nonmember=await post('ledger-c','/api/room/action',{roomId,actorId:'ledger-a',action:'stand'});assert.equal(nonmember.status,403);
 const unauthorized=await post('ledger-b','/api/room/action',{roomId,action:'restart'});assert.equal(unauthorized.status,403);
 const game=webRooms.get(roomId).bjGame;game.p1.hand=[10,11];game.p2.hand=[10,5];game.p2.hp=1;game.p1.trumps=[];game.p2.trumps=[];game.buffs=[];
 assert.equal((await post('ledger-a','/api/room/action',{roomId,action:'stand'})).status,200);
 const finishBody={roomId,action:'stand',requestId:'ledger-finish-stable'};
 assert.equal((await post('ledger-b','/api/room/action',finishBody)).status,200);
 assert.equal(estateProfiles.get('ledger-a').coins,1100);assert.equal(estateProfiles.get('ledger-b').coins,900);
 assert.equal(estateProfiles.get('ledger-a').stats.blackjack.profit,100);assert.equal(estateProfiles.get('ledger-b').stats.blackjack.profit,-100);
 assert.equal(estateProfiles.get('ledger-a').stats.blackjack.plays,1);
 assert.equal((await post('ledger-b','/api/room/action',finishBody)).data.duplicate,true);assert.equal(estateProfiles.get('ledger-a').coins,1100);
 assert.equal((await post('ledger-b','/api/room/action',{...finishBody,action:'draw'})).status,409);
 // A failed admission rolls the joining seat and game back along with wallets.
 estateProfiles.get('ledger-c').coins=10;
 const low=await post('ledger-a','/api/room/create',{gameType:'blackjack',entryFee:100});
 assert.equal((await post('ledger-c','/api/room/join',{roomId:low.data.room.id})).status,400);
 assert.equal(webRooms.get(low.data.room.id).players.length,1);assert.equal(webRooms.get(low.data.room.id).bjGame,undefined);assert.equal(estateProfiles.get('ledger-c').coins,10);
 // Bounty purchases and SDK transfers share the same wallet queue.
 const before=estateProfiles.get('ledger-a').coins;
 const purchase={args:['配装','1','colt-saa'],practice:false,requestId:'ledger-bounty-stable'};
 const replies=await Promise.all([post('ledger-a','/api/bounty/lobby/action',purchase),post('ledger-a','/api/bounty/lobby/action',purchase),post('ledger-a','/api/estate/command',{domain:'sdk',args:['transfer','50','ledger-b']})]);
 assert.ok(replies.every(r=>r.status===200));assert.equal(estateProfiles.get('ledger-a').coins,before-35-50);
 // Every source table rebuilds its closures from local code and retains private state.
 const sourceRooms=[];
 for(const type of Object.keys(router.ENGINES)){const r=await post('ledger-a','/api/room/create',{gameType:type});assert.equal(r.status,200,type);sourceRooms.push([type,r.data.room.id]);assert.equal((await post('ledger-a','/api/room/action',{roomId:r.data.room.id,action:'add_bot'})).status,200,type);}
 const auctionId=sourceRooms.find(([type])=>type==='auction')[1];
 assert.equal((await post('ledger-a','/api/room/action',{roomId:auctionId,action:'bid',amount:100000})).status,200);
 assert.equal(estateProfiles.get('ledger-a').webAuctionEscrow[auctionId],10);
 const snapshot=webGameStore.capture(),originalNow=Date.now,snapshotNow=Date.now();
 // Compare the restored private state at the same instant: the client view
 // includes countdowns and can cross a second boundary during hydration.
 Date.now=()=>snapshotNow;
 try{
  const beforeViews=sourceRooms.map(([type,id])=>router.sanitizeRoomGame(webRooms.get(id),'ledger-a'));
  webGameStore.restore(snapshot);
  const restoredViews=sourceRooms.map(([type,id])=>router.sanitizeRoomGame(webRooms.get(id),'ledger-a'));
  for(let index=0;index<sourceRooms.length;index++)assert.deepEqual(JSON.parse(JSON.stringify(restoredViews[index])),JSON.parse(JSON.stringify(beforeViews[index])),sourceRooms[index][0]);
 }finally{Date.now=originalNow;}
 const serverFile=path.resolve(__dirname,'../renderer/server');
 const code='const a=require('+JSON.stringify(serverFile)+');const r=a.webRooms.get('+JSON.stringify(roomId)+'),auction=a.webRooms.get('+JSON.stringify(auctionId)+'),router=require('+JSON.stringify(path.resolve(__dirname,'../renderer/web_games_router'))+');const coins=a.estateProfiles.get("ledger-a").coins,bid=router.sanitizeRoomGame(auction,"ledger-a").auctionState.ownBid;const passed=router.handleRoomAction(auction,"ledger-a","ledger-a","pass",{},()=>"骰娘",()=>({win:5,loss:-10}),a.estateProfiles,()=>{});console.log("RESTORED="+JSON.stringify({coins,phase:r.bjGame.phase,rooms:a.webRooms.size,bid,passed:passed.ok,after:a.estateProfiles.get("ledger-a").coins}));';
 const output=execFileSync(process.execPath,['-e',code],{env:{...process.env},encoding:'utf8'});
 const restored=JSON.parse(output.match(/RESTORED=(.*)/)[1]);assert.equal(restored.coins,estateProfiles.get('ledger-a').coins);assert.equal(restored.phase,'finished');assert.ok(restored.rooms>=sourceRooms.length);assert.equal(restored.bid,100000);assert.equal(restored.passed,true);assert.equal(restored.after,restored.coins+10);
});
test('网页事务持久化失败：同凭据恢复且不重复扣入场费',async t=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});
 const runtime=createRulesRuntime(),id='journal-player';estateProfiles.set(id,JSON.parse(JSON.stringify(runtime.seedProfile({id,name:id},{coins:1000}))));estateSessions.set(id+'-token',{playerId:id,playerName:id,expiresAt:Date.now()+600000});
 async function post(body,route='/api/room/action'){const response=await fetch(base+route,{method:'POST',headers:{'Content-Type':'application/json','x-session-token':id+'-token'},body:JSON.stringify(body)});return {status:response.status,data:await response.json()};}
 const room=(await post({gameType:'blackjack',entryFee:100,requestId:'journal-create-room'},'/api/room/create')).data.room;
 const body={roomId:room.id,action:'add_bot',requestId:'journal-start-stable'};
 const rename=fs.renameSync;let failed=false;fs.renameSync=function(from,to){if(!failed&&String(to).endsWith('estate_profiles.json')){failed=true;throw Error('injected profile save failure');}return rename.apply(this,arguments);};
 let result;try{result=await post(body);}finally{fs.renameSync=rename;}
 assert.equal(result.status,500);assert.equal(failed,true);assert.equal(fs.existsSync(path.join(process.env.AFF_ESTATE_DATA_DIR,'estate_transaction_pending.json')),true);
 result=await post(body);assert.equal(result.status,200);assert.equal(result.data.duplicate,true);assert.equal(estateProfiles.get(id).coins,900);assert.equal(fs.existsSync(path.join(process.env.AFF_ESTATE_DATA_DIR,'estate_transaction_pending.json')),false);
 assert.equal(webRooms.get(room.id).players.length,2);assert.equal(webRooms.get(room.id).bjGame.p2.isBot,true);
});
test('四只刀：真实资金支持下注，不足时还原牌桌和钱包，成功重试仅扣一次',async t=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});
 const runtime=createRulesRuntime(),id='knife-ledger';estateProfiles.set(id,JSON.parse(JSON.stringify(runtime.seedProfile({id,name:id},{coins:1000}))));estateSessions.set(id+'-token',{playerId:id,playerName:id,expiresAt:Date.now()+600000});
 let sequence=0;async function post(route,body){const res=await fetch(base+route,{method:'POST',headers:{'Content-Type':'application/json','x-session-token':id+'-token'},body:JSON.stringify({requestId:'knife-ledger-operation-'+(++sequence),...body})});return {status:res.status,data:await res.json()};}
 const created=await post('/api/room/create',{gameType:'fourKnife',entryFee:100}),roomId=created.data.room.id;
 assert.equal((await post('/api/room/action',{roomId,action:'auto_arrange'})).status,400);assert.equal(estateProfiles.get(id).coins,1000);
 assert.equal((await post('/api/room/action',{roomId,action:'add_bot'})).status,200);assert.equal(estateProfiles.get(id).coins,900);
 let game=webRooms.get(roomId).fkGame;
 // Use original hand splitting so every seat has real front/back evaluations.
 const knife=require('../renderer/fourknife_engine');game.stepBots=true;
 for(const player of game.players.filter(p=>!p.arranged)){assert.equal(knife.arrangeHand(game,player.id,'智能').ok,true);}
 assert.equal(game.status,'betting');assert.equal(game.currentTurn,0);
 assert.equal((await post('/api/estate/command',{domain:'sdk',args:['pay','880']})).status,200);
 const before=JSON.stringify(webGameStore.capture()),bet={roomId,action:'raise',amount:50,requestId:'knife-stable-raise'};
 const refused=await post('/api/room/action',bet);assert.equal(refused.status,400,JSON.stringify(refused.data));assert.equal(estateProfiles.get(id).coins,20);assert.equal(JSON.stringify(webGameStore.capture()),before);
 assert.equal((await post('/api/estate/command',{domain:'sdk',args:['refund','not-a-payment']})).status,400);
 // Another account transfers real funds rather than replacing the wallet in a fixture.
 const donor='knife-donor';estateProfiles.set(donor,JSON.parse(JSON.stringify(runtime.seedProfile({id:donor,name:donor},{coins:1000}))));estateSessions.set(donor+'-token',{playerId:donor,playerName:donor,expiresAt:Date.now()+600000});
 const transfer=await fetch(base+'/api/estate/command',{method:'POST',headers:{'Content-Type':'application/json','x-session-token':donor+'-token'},body:JSON.stringify({domain:'sdk',args:['transfer','100',id],requestId:'knife-donor-transfer'})});assert.equal(transfer.status,200);
 const succeeded=await post('/api/room/action',bet);assert.equal(succeeded.status,200,JSON.stringify(succeeded.data));assert.equal(estateProfiles.get(id).coins,70);
 assert.equal((await post('/api/room/action',bet)).data.duplicate,true);assert.equal(estateProfiles.get(id).coins,70);assert.equal(webRooms.get(roomId).fkGame.webFunding[id].invested,150);
});
