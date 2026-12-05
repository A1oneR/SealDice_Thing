'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'estate-media-browser-'));process.env.AFF_ESTATE_DATA_DIR=dataDir;
const {chromium}=require('C:/Users/11209/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const {server}=require('../renderer/server'),{createRulesRuntime}=require('../renderer/source_rules_runtime');
const output=path.join(__dirname,'../tmp/德州斗地主与本地绘制-20261010');fs.mkdirSync(output,{recursive:true});
async function main(){let browser;const errors=[],requests=[],report={};await new Promise(r=>server.listen(0,'127.0.0.1',r));try{
 const base='http://127.0.0.1:'+server.address().port,r=createRulesRuntime(),p=r.seedProfile({id:'media-browser',name:'动图测试员'},{coins:10000000,syncVersion:1});
 await fetch(base+'/api/estate/ticket',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({playerId:p.id,playerName:p.name,code:'654321',profile:p})});
 browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage({viewport:{width:1440,height:1080}});page.on('pageerror',e=>errors.push(e.message));page.on('request',q=>{if(/\/api\/(render|tabletop\/card)/.test(q.url()))requests.push(q.url());});
 await page.goto(base+'/estate/');await page.locator('#login-name').fill(p.name);await page.locator('#login-code').fill('654321');await page.locator('#btn-login-submit').click();await page.waitForFunction(()=>estateConsole.getState()?.arcade);await page.locator('[data-view="view-lobby"]').click();
 const tab=async name=>page.locator('[data-arcade-tab="'+name+'"]').click();
 const picture=()=>page.waitForFunction(()=>{const c=document.getElementById('arcade-image');return !c.hidden&&c.width>0&&!document.getElementById('arcade-image-status').textContent;});
 const pixels=()=>page.evaluate(()=>document.getElementById('arcade-image').toDataURL());
 await tab('slot');await picture();assert.equal(await page.locator('#arcade-image').evaluate(c=>c.tagName),'CANVAS');report.localCanvas=true;
 await page.locator('#arcade-slot-bet').fill('20000');await page.locator('#arcade-order button').first().click();await page.waitForFunction(()=>!document.querySelector('#arcade-order button:disabled'));await picture();
 const first=await pixels();await page.evaluate(()=>estateConsole.refresh(true));await page.waitForTimeout(400);const moving=await pixels();assert.notEqual(first,moving);await page.waitForTimeout(1800);const final=await pixels();await page.waitForTimeout(400);assert.equal(await pixels(),final);report.animationChangesThenStops=true;
 await tab('lottery');await picture();await tab('slot');await picture();assert.equal(await pixels(),final);await page.waitForTimeout(400);assert.equal(await pixels(),final);report.cachedTabDoesNotReplay=true;
 await page.locator('#btn-logout').click();await page.waitForFunction(()=>estateConsole.getState()===null);await page.waitForTimeout(300);
 assert.equal(await page.locator('#arcade-image').evaluate(c=>{const a=c.getContext('2d').getImageData(0,0,c.width,c.height).data;return c.hidden&&a.every(v=>v===0);}),true);report.logoutClearsPrivateCanvas=true;
 assert.deepEqual(requests,[]);report.noRenderOrCardImageRequests=true;assert.deepEqual(errors,[]);report.pageErrors=errors;fs.writeFileSync(path.join(output,'media-browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
 }finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));const abs=path.resolve(dataDir);assert.ok(abs.startsWith(path.resolve(os.tmpdir())+path.sep));fs.rmSync(abs,{recursive:true,force:true});}}
main().catch(e=>{console.error(e);process.exitCode=1;});
