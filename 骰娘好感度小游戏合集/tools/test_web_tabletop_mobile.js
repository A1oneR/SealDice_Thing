'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'codex-mobile-browser-'));
const {chromium}=require('C:/Users/11209/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'),{server}=require('../renderer/server');const output=path.join(__dirname,'../tmp/web-tabletop-validation-20261009');fs.mkdirSync(output,{recursive:true});
async function main(){let browser;const errors=[],reports=[];await new Promise(r=>server.listen(0,'127.0.0.1',r));try{
 browser=await chromium.launch({channel:'msedge',headless:true});
 for(const width of [360,390]){const page=await browser.newPage({viewport:{width,height:844},isMobile:true,hasTouch:true});page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+server.address().port+'/estate/');
 // Turn/action coverage runs without display delays; the feedback browser suite measures the real 1500ms replay separately.
 await page.evaluate(()=>{showBotReplay=async()=>{};});
 await page.getByRole('button',{name:'🎮 暂不登录，直接以访客身份畅玩桌游',exact:true}).click();await page.locator('[data-view="view-lobby"]').click();
 for(const game of ['demon','fishingCard','auction','dmd','love','alchemy','tomb','bounty']){
  await page.locator('[data-view="view-lobby"]').click();const r=page.waitForResponse(r=>r.url().includes('/api/'+game+'/single/state'));await page.locator('#quick-single-game-select').selectOption(game);if(game==='bounty'){await page.waitForFunction(()=>!!bountyLobbyState&&!bountyLobbyPending);await page.getByRole('button',{name:'进入单排练习猎场',exact:true}).click();}await r;await page.locator('#view-stage').waitFor({state:'visible'});await page.waitForFunction(g=>!!activeStageRoom?.[g+'State']?.sourceHash,game);
  const bounds=await page.evaluate(()=>{const surface=document.getElementById('stage-game-surface'),dock=document.querySelector('.action-hud-dock'),arena=document.querySelector('.stage-main-arena');const rect=surface.getBoundingClientRect();return {viewport:innerWidth,left:rect.left,right:rect.right,width:rect.width,surfaceWidth:surface.clientWidth,surfaceScrollWidth:surface.scrollWidth,dockWidth:dock.clientWidth,dockScrollWidth:dock.scrollWidth,arenaWidth:arena.clientWidth,arenaScrollWidth:arena.scrollWidth};});
  reports.push({game,width,bounds});assert.ok(bounds.left>=-1&&bounds.right<=width+1,JSON.stringify(reports.at(-1)));assert.ok(bounds.surfaceScrollWidth<=bounds.surfaceWidth+2,JSON.stringify(reports.at(-1)));assert.ok(bounds.dockScrollWidth<=bounds.dockWidth+2,JSON.stringify(reports.at(-1)));
  if(game==='bounty'){assert.equal(await page.locator('[data-bounty-cell]').count(),169);await page.locator('#bounty-action-1').selectOption('侦查');const [actionResponse]=await Promise.all([page.waitForResponse(r=>r.url().includes('/api/bounty/single/action')),page.locator('#bounty-submit').click()]);assert.equal((await actionResponse.json()).ok,true);}
  await page.waitForFunction(()=>!document.querySelector('#toast-container .toast'));
  await page.screenshot({path:path.join(output,'mobile-'+width+'-'+game+'.png'),fullPage:true});
 }await page.close();}
 assert.deepEqual(errors,[]);const report={reports,pageErrors:errors};fs.writeFileSync(path.join(output,'mobile-browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
 }finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));}}
main().catch(e=>{console.error(e);process.exitCode=1;});
