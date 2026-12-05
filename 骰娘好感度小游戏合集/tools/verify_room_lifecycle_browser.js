'use strict';
// Local isolated Edge QA. Supply AFF_PLAYWRIGHT_MODULE if Playwright is bundled
// outside this project. This script never loads a production ledger or QQ bot.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),out=path.join(root,'tmp/经济WS与FUT-20261011');fs.mkdirSync(out,{recursive:true});
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'estate-room-browser-'));
const {chromium}=require(process.env.AFF_PLAYWRIGHT_MODULE||'playwright'),app=require('../renderer/server'),{createRulesRuntime}=require('../renderer/source_rules_runtime');
(async()=>{
 let browser;const report={checks:{},errors:[]};
 try{
  const runtime=createRulesRuntime(),tokens={};
  for(const [id,name] of [['QQ:browser-owner','浏览器房主'],['QQ:browser-peer','浏览器玩家']]){app.estateProfiles.set(id,structuredClone(runtime.seedProfile({id,name},{coins:10000,syncVersion:1})));tokens[id]=crypto.randomUUID();app.estateSessions.set(tokens[id],{playerId:id,playerName:name,expiresAt:Date.now()+600000});}
  await new Promise(r=>app.server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+app.server.address().port;
  browser=await chromium.launch({channel:'msedge',headless:true});
  const ca=await browser.newContext({viewport:{width:1366,height:768}}),cb=await browser.newContext({viewport:{width:390,height:844}});
  await ca.addInitScript(token=>localStorage.setItem('sealdice_estate_token',token),tokens['QQ:browser-owner']);
  const a=await ca.newPage(),b=await cb.newPage();for(const page of [a,b])page.on('pageerror',error=>report.errors.push(error.message));
  await Promise.all([a.goto(base+'/estate/'),b.goto(base+'/estate/')]);await b.evaluate(()=>hideLoginModal());
  await a.waitForFunction(()=>window.estateRealtime?.connected('estate'));await b.waitForFunction(()=>window.estateRealtime?.connected('lobby'));
  const create=async(type,entry=100)=>a.evaluate(async({type,entry})=>{const response=await webGameFetch('/api/room/create',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({gameType:type,entryFee:entry})});return response.json();},{type,entry});
  const waiting=await create('blackjack');assert.ok(waiting.ok);const waitingId=waiting.room.id;
  await a.evaluate(id=>enterRoom(id),waitingId);await b.evaluate(id=>enterRoom(id,'spectator'),waitingId);
  await b.waitForFunction(id=>window.estateRealtime?.connected('room:'+id),waitingId);
  await app.estateEngine.run('QQ:browser-owner','account',['rename','网页新名'],{trustedPlugin:true,qqContext:{groupId:'QQ-Group:browser-test',isPrivate:false},requestId:'browser-rename-transaction'});
  await a.waitForFunction(()=>document.getElementById('hud-name').textContent==='网页新名'&&getEffectiveUser().name==='网页新名');
  await b.waitForFunction(()=>document.getElementById('view-stage').textContent.includes('网页新名'));report.checks.renameProfileAndPeerWS=true;
  await a.locator('#stage-close-room').click();await b.waitForFunction(()=>activeStageRoom===null&&document.getElementById('view-lobby').style.display!=='none');
  assert.equal(await b.locator('#stage-game-surface canvas,#stage-game-surface img,#stage-action-btns button').count(),0);report.checks.closeClearsPeerAndPrivateSurface=true;
  assert.equal(app.webRooms.has(waitingId),false);report.checks.waitingClosePersists=true;
  // Log the second page into its isolated real account, then exercise actual
  // paid game return/resume and end-of-game close controls in both browsers.
  await b.evaluate(token=>localStorage.setItem('sealdice_estate_token',token),tokens['QQ:browser-peer']);await b.reload();await b.waitForFunction(()=>window.estateRealtime?.connected('estate'));
  const paid=await create('blackjack'),paidId=paid.room.id;
  await a.evaluate(id=>enterRoom(id),paidId);await b.evaluate(id=>enterRoom(id),paidId);
  await a.waitForFunction(()=>activeStageRoom?.bjState?.phase==='playing');await b.waitForFunction(()=>activeStageRoom?.bjState?.phase==='playing');
  assert.equal(await a.locator('#stage-close-room').isVisible(),false);
  await a.locator('.stage-header-bar [onclick="leaveCurrentRoom()"]').click();await a.waitForFunction(()=>activeStageRoom===null);
  assert.equal(app.webRooms.get(paidId).players.length,2);assert.equal(app.estateProfiles.get('QQ:browser-owner').coins,9900);report.checks.activeReturnPreservesSeatAndFunds=true;
  assert.equal(await a.locator('#stage-game-surface canvas,#stage-game-surface img,#stage-action-btns button').count(),0);
  await a.evaluate(id=>enterRoom(id),paidId);await a.waitForFunction(id=>window.estateRealtime?.connected('room:'+id)&&activeStageRoom?.bjState?.phase==='playing',paidId);report.checks.returnAndResume=true;
  const layout=await b.evaluate(()=>({width:document.documentElement.scrollWidth,viewport:innerWidth}));assert.ok(layout.width<=layout.viewport);report.checks.mobileNoOverflow=true;
  await b.screenshot({path:path.join(out,'room-lifecycle-mobile.png'),fullPage:false});
  const game=app.webRooms.get(paidId).bjGame;game.p1.hand=[10,11];game.p2.hand=[10,5];game.p2.hp=1;game.p1.trumps=[];game.p2.trumps=[];game.buffs=[];
  await a.evaluate(()=>execBlackjackAction('stand'));await b.evaluate(()=>execBlackjackAction('stand'));
  await a.locator('#stage-close-room').waitFor({state:'visible'});assert.equal(app.estateProfiles.get('QQ:browser-owner').coins,10100);
  await a.locator('#stage-close-room').click();await b.waitForFunction(()=>activeStageRoom===null);
  assert.equal(app.estateProfiles.get('QQ:browser-owner').coins,10100);assert.equal(app.webRooms.has(paidId),false);report.checks.finishedCloseNoDuplicateSettlement=true;
  assert.equal(report.errors.length,0);report.checks.noPageErrors=true;
 }catch(error){report.failure=error.stack;process.exitCode=1;}
 finally{
  fs.writeFileSync(path.join(out,'room-lifecycle-browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
  if(browser)await browser.close();app.realtimeEvents.close();app.server.closeAllConnections();if(app.server.listening)await new Promise(r=>app.server.close(r));
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
