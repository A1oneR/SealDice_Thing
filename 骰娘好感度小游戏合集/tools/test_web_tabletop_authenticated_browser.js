'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'codex-signed-browser-'));
const {chromium}=require('C:/Users/11209/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'),{server}=require('../renderer/server'),{createRulesRuntime}=require('../renderer/source_rules_runtime');const output=path.join(__dirname,'../tmp/web-tabletop-validation-20261009');fs.mkdirSync(output,{recursive:true});
async function main(){let browser;const errors=[];await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;try{
 browser=await chromium.launch({channel:'msedge',headless:true});const pages=[];
 for(let i=0;i<2;i++){
  const id='signed_browser_'+i,name='验收猎人'+i,rt=createRulesRuntime();rt.seedProfile({id,name},{coins:500});
  const ticket=await fetch(base+'/api/estate/ticket',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({playerId:id,playerName:name,code:'123456',profile:rt.profile(id)})});assert.equal(ticket.status,200);
  const page=await browser.newPage({viewport:{width:1440,height:1000}});pages.push(page);page.on('pageerror',e=>errors.push(e.message));await page.goto(base+'/estate/');
 // Turn/action coverage runs without display delays; the feedback browser suite measures the real 1500ms replay separately.
 await page.evaluate(()=>{showBotReplay=async()=>{};});await page.locator('#login-name').fill(name);await page.locator('#login-code').fill('123456');const [login]=await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/estate/login')),page.locator('#btn-login-submit').click()]);assert.equal((await login.json()).ok,true);await page.locator('[data-view="view-lobby"]').click();
 }
 const [host,ally]=pages;await host.getByRole('button',{name:'➕ 创建新房间',exact:true}).click();await host.locator('#cr-game').selectOption('bounty');await host.locator('#cr-mode').selectOption('duo');await host.waitForFunction(()=>document.getElementById('cr-fee').value==='0');
 let [response]=await Promise.all([host.waitForResponse(r=>r.url().includes('/api/room/create')),host.getByRole('button',{name:'🚀 立即创建房间',exact:true}).click()]);const room=(await response.json()).room;assert.equal(room.entryFee,0);assert.equal(room.maxPlayers,6);
 await ally.evaluate(()=>loadLobbyRooms());await ally.locator('.btn-join-room').first().click();await ally.waitForFunction(()=>activeStageRoom?.id);
 [response]=await Promise.all([host.waitForResponse(r=>r.url().includes('/api/room/action')),host.getByRole('button',{name:'开启猎场并补齐Bot',exact:true}).click()]);const started=await response.json();assert.equal(started.ok,true);assert.equal(started.state.players.length,6);
 const poll=await ally.waitForResponse(async r=>r.url().includes('/api/room/state')&&(await r.json()).bountyState?.ownId==='signed_browser_1');assert.ok(poll.request().headers().authorization.startsWith('Bearer '));await ally.locator('#bounty-submit').waitFor();
 [response]=await Promise.all([host.waitForResponse(r=>r.url().includes('/api/room/action')),host.locator('#bounty-submit').click()]);const locked=await response.json();assert.equal(locked.state.round,1);assert.equal(locked.state.ownLocked,true);
 [response]=await Promise.all([ally.waitForResponse(r=>r.url().includes('/api/room/action')),ally.locator('#bounty-submit').click()]);const advanced=await response.json();assert.equal(advanced.state.round,2);assert.equal(advanced.state.ownLocked,false);
 await host.waitForFunction(()=>activeStageRoom?.bountyState?.round===2);assert.equal(await host.locator('#bounty-submit').isEnabled(),true);assert.equal(await ally.locator('#bounty-submit').isEnabled(),true);
 const privateGet=await(await fetch(base+'/api/room/state?roomId='+room.id+'&playerId=signed_browser_0')).json();assert.equal(privateGet.bountyState.ownId,'');assert.deepEqual(privateGet.bountyState.logs,[]);
 await host.screenshot({path:path.join(output,'bounty-authenticated-duo.png'),fullPage:true});assert.deepEqual(errors,[]);const report={login:'two isolated real browser sessions with fixture profiles',mode:'duo',players:6,round:2,pollAuthorization:true,simultaneousLock:true,anonymousPrivateViewDenied:true,pageErrors:errors};fs.writeFileSync(path.join(output,'authenticated-browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
 }finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));}}
main().catch(e=>{console.error(e);process.exitCode=1;});
