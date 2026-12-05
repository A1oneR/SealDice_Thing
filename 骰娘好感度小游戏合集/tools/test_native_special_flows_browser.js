'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'native-special-browser-'));process.env.AFF_ESTATE_DATA_DIR=dataDir;
const {chromium}=require('C:/Users/11209/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const {server,estateEngine,realtimeEvents}=require('../renderer/server'),{createRulesRuntime}=require('../renderer/source_rules_runtime');
const out=path.join(__dirname,'../tmp/特殊流程补齐-20261013');
async function main(){let browser;const errors=[],requests=[],report={};await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  fs.mkdirSync(out,{recursive:true});const base='http://127.0.0.1:'+server.address().port,id='special-browser',runtime=createRulesRuntime();
  const profile=structuredClone(runtime.seedProfile({id,name:id},{coins:100000,affection:200,syncVersion:1}));
  const ticket=await fetch(base+'/api/estate/ticket',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({playerId:id,playerName:id,code:'841226',profile})});assert.equal(ticket.status,200);
  await estateEngine.run(id,'qqGame',['fourKnife','人机'],{trustedPlugin:true,qqContext:{groupId:'QQ-Group:special-browser'},requestId:'special-browser-start01'});
  const initial=estateEngine.inspect(id).state,table=initial.nativeGames[0];
  browser=await chromium.launch({channel:'msedge',headless:true});const page=await(await browser.newContext({viewport:{width:1366,height:768}})).newPage();page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()));
  await page.goto(base+'/estate/');await page.locator('#login-name').fill(id);await page.locator('#login-code').fill('841226');await page.locator('#btn-login-submit').click();await page.waitForFunction(()=>estateRealtime.connected('estate'));await page.locator('[data-view="view-lobby"]').click();
  await page.waitForFunction(()=>nativeGamesConsole.getSelected()?.game==='fourKnife');await page.evaluate(()=>estateRealtime.unsubscribe('estate'));
  let arranged=await estateEngine.run(id,'nativeGame',['fourKnife',table.id,'刁牌','智能'],{requestId:'special-browser-arrange01'});
  if(!arranged.nativeReplay.length)arranged=await estateEngine.run(id,'nativeGame',['fourKnife',table.id,'过牌'],{requestId:'special-browser-check01'});
  assert.ok(arranged.nativeReplay.length>0,'Real bot action frames required');
  let closed;
  if(arranged.state.nativeGames.some(row=>row.id===table.id&&row.status==='betting'))closed=await estateEngine.run(id,'nativeGame',['fourKnife',table.id,'弃牌'],{requestId:'special-browser-fold01'});
  else{await estateEngine.run(id,'qqGame',['fourKnife','清理'],{trustedPlugin:true,qqContext:{groupId:'QQ-Group:special-browser'},requestId:'special-browser-clear01'});closed={state:estateEngine.inspect(id).state};}
  assert.equal(closed.state.nativeGameResults[0].closed,true);assert.ok(closed.state.nativeGamesRevision>arranged.state.nativeGamesRevision);
  await page.evaluate(({initial,id,arranged,closed})=>{
   nativeGamesConsole.update(initial,id);
   window.__specialReplay=nativeGamesConsole.replayRealtime(arranged.state,id,arranged.nativeReplay,()=>true);
   nativeGamesConsole.replayRealtime(arranged.state,id,arranged.nativeReplay,()=>true);
   nativeGamesConsole.update(closed.state,id);
  },{initial,id,arranged,closed});
  await page.evaluate(()=>window.__specialReplay);await page.waitForFunction(()=>nativeGamesConsole.getSelected()?.closed===true);
  const terminal=closed.state.nativeGameResults[0];assert.deepEqual(await page.evaluate(()=>nativeGamesConsole.getSelected()),terminal);assert.ok(await page.getByRole('button',{name:'执行操作',exact:true}).isDisabled());assert.equal(await page.getByLabel('原牌局操作',{exact:true}).locator('option').count(),0);
  report.newerTerminalWinsQueuedReplay=true;report.realBotFrames=arranged.nativeReplay.length;
  await page.screenshot({path:path.join(out,'special-terminal-pc.png')});
  await page.setViewportSize({width:390,height:844});const layout=await page.evaluate(()=>{const p=document.querySelector('.native-qq-panel'),r=p.querySelector('canvas').getBoundingClientRect();return {overflow:p.scrollWidth>p.clientWidth+1,right:r.right,viewport:innerWidth};});assert.ok(!layout.overflow&&layout.right<=layout.viewport+1);report.mobile=layout;await page.screenshot({path:path.join(out,'special-terminal-mobile.png')});
  // A fresh browser scope replays a real earlier operation, then leaves the account.
  await page.evaluate(({id,initial,arranged})=>{nativeGamesConsole.update(null,null);nativeGamesConsole.update(initial,id);window.__logoutReplay=nativeGamesConsole.replayRealtime(arranged.state,id,arranged.nativeReplay,()=>true);document.querySelector('#btn-logout').click();},{id,initial,arranged});
  await page.evaluate(()=>window.__logoutReplay);assert.equal(await page.evaluate(()=>nativeGamesConsole.getSelected()),undefined);assert.ok(await page.locator('.native-qq-panel').isHidden());assert.equal(await page.locator('.native-qq-stage canvas').evaluate(c=>c.width),1);report.logoutCancelsOldFrames=true;
  assert.deepEqual(errors,[]);assert.ok(requests.every(url=>!url.includes('/render')&&!url.includes('/api/blackjack/render')));report.noRendererRoundTrip=true;report.pageErrors=errors;
  fs.writeFileSync(path.join(out,'special-browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
 }finally{await browser?.close();realtimeEvents.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));fs.rmSync(dataDir,{recursive:true,force:true});}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
