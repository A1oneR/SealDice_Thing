'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'codex-bounty-browser-'));
const {chromium}=require('C:/Users/11209/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'),{server}=require('../renderer/server'),engine=require('../renderer/bounty_engine');const output=path.join(__dirname,'../tmp/web-tabletop-validation-20261009');fs.mkdirSync(output,{recursive:true});
async function main(){let browser;const errors=[];await new Promise(r=>server.listen(0,'127.0.0.1',r));try{
 browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage({viewport:{width:1440,height:1000}});page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+server.address().port+'/estate/');
 // Turn/action coverage runs without display delays; the feedback browser suite measures the real 1500ms replay separately.
 await page.evaluate(()=>{showBotReplay=async()=>{};});
 await page.getByRole('button',{name:'🎮 暂不登录，直接以访客身份畅玩桌游',exact:true}).click();await page.locator('[data-view="view-lobby"]').click();let response=page.waitForResponse(r=>r.url().includes('/api/bounty/single/state'));
 await page.locator('select').filter({has:page.locator('option[value="bounty"]')}).first().selectOption('bounty');await page.waitForFunction(()=>!!bountyLobbyState&&!bountyLobbyPending);await page.getByRole('button',{name:'进入单排练习猎场',exact:true}).click();await response;const g=[...engine.singleGames.values()][0];await page.locator('[data-bounty-cell]').first().waitFor();assert.equal(await page.locator('[data-bounty-cell]').count(),169);
 await page.locator('#bounty-command-1').fill('无效操作');const before=g.round;
 let [r]=await Promise.all([page.waitForResponse(r=>r.url().includes('/api/bounty/single/action')),page.locator('#bounty-submit').click()]);assert.equal(r.status(),400);assert.equal(g.round,before);assert.equal(await page.locator('#bounty-submit').isEnabled(),true);
 await page.locator('#bounty-action-1').selectOption('侦查');await page.locator('#bounty-action-2').selectOption('等待');
 [r]=await Promise.all([page.waitForResponse(r=>r.url().includes('/api/bounty/single/action')),page.locator('#bounty-submit').click()]);assert.equal((await r.json()).ok,true);assert.equal(g.round,2);assert.ok(g.players[0].scoutCells.length);
 await page.screenshot({path:path.join(output,'bounty-map-and-actions.png'),fullPage:true});
 let steps=1;while(g.status==='playing'&&steps<45){const canAct=!g.players[0].dead&&!g.players[0].extracted;const button=canAct?page.locator('#bounty-submit'):page.getByRole('button',{name:'推进剩余猎人',exact:true});
 [r]=await Promise.all([page.waitForResponse(r=>r.url().includes('/api/bounty/single/action')),button.click()]);assert.equal((await r.json()).ok,true);steps++;}
 assert.equal(g.status,'finished');assert.equal(g.round,41);await page.screenshot({path:path.join(output,'bounty-complete-game.png'),fullPage:true});assert.deepEqual(errors,[]);
 const report={steps,finalRound:g.round,players:g.players.length,pageErrors:errors};fs.writeFileSync(path.join(output,'bounty-browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
 }finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));}}
main().catch(e=>{console.error(e);process.exitCode=1;});
