'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'estate-browser-'));
const {chromium}=require('C:/Users/11209/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const {server,estateProfiles}=require('../renderer/server');
const {createRulesRuntime}=require('../renderer/source_rules_runtime');
const output=path.join(__dirname,'../tmp/设备租赁前端-20261010/source-regression');fs.mkdirSync(output,{recursive:true});
async function main() {
  let browser;const errors=[],report={};await new Promise(r=>server.listen(0,'127.0.0.1',r));
  try {
    const base='http://127.0.0.1:'+server.address().port;
    const runtime=createRulesRuntime(),p=runtime.seedProfile({id:'estate-browser',name:'庄园联动测试员'},{coins:100000,syncVersion:1});
    await fetch(base+'/api/estate/ticket',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({playerId:p.id,playerName:p.name,code:'123456',profile:p})});
    browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage({viewport:{width:1440,height:1000}});page.on('pageerror',e=>errors.push(e.message));
    await page.goto(base+'/estate/');await page.locator('#login-name').fill(p.name);await page.locator('#login-code').fill('123456');await page.locator('#btn-login-submit').click();
    await page.waitForFunction(()=>currentSession?.playerId==='estate-browser');
    await page.evaluate(()=>{switchConsoleTab('view-farm');return estateConsole.refresh(true);});
    await page.waitForFunction(()=>estateConsole.getState()?.farm.plots.length===20);
    const first=page.locator('#farm-cards-container .estate-card').first();assert.match(await first.textContent(),/空闲土地/);
    await first.getByRole('button',{name:'播种',exact:true}).click();await page.waitForFunction(()=>estateConsole.getState()?.farm.plots[0].status==='growing');
    assert.equal(await first.getByRole('button',{name:'收获归仓',exact:true}).isDisabled(),true);report.immatureHarvestDisabled=true;
    const end=estateProfiles.get(p.id).estate.farm.plots[0].matureTime;
    await page.evaluate(()=>switchConsoleTab('view-equipment'));await page.locator('#estate-equipment-search').fill('6');
    const feedCard=page.locator('[data-device="fertilizer"]');
    await feedCard.locator('[data-equipment-rent]').click();await page.waitForFunction(()=>estateConsole.getState().catalogue.equipment.find(d=>d.id==='fertilizer').stock===1);
    await page.waitForFunction(()=>!document.querySelector('[data-equipment-rent]').disabled);await page.evaluate(()=>switchConsoleTab('view-farm'));
    await first.locator('summary').click();
    await first.getByRole('button',{name:/使用常规化肥/}).click();await page.waitForFunction(()=>estateConsole.getState().catalogue.equipment.find(d=>d.id==='fertilizer').stock===0);
    assert.ok(estateProfiles.get(p.id).estate.farm.plots[0].matureTime<end);report.fertilizerReducedRealMaturity=true;
    const live=estateProfiles.get(p.id);live.estate.farm.plots[0].matureTime=Date.now()-1;await page.evaluate(()=>estateConsole.refresh(true));
    await first.getByRole('button',{name:'收获归仓',exact:true}).click();await page.waitForFunction(()=>estateConsole.getState().farm.plots[0].status==='empty');assert.ok(estateProfiles.get(p.id).estate.warehouse['优质小麦']>0);report.harvestStoredCanonicalProduct=true;
    await page.waitForFunction(()=>!document.querySelector('.toast'));await page.screenshot({path:path.join(output,'estate-farm-desktop.png')});
    await page.evaluate(()=>switchConsoleTab('view-realestate'));const plot=page.locator('#houses-container .estate-card').first();await plot.getByRole('button',{name:'建造房产',exact:true}).click();await page.waitForFunction(()=>estateConsole.getState().housing.plots[0].status==='built');assert.equal(estateConsoleRent(await page.evaluate(()=>estateConsole.getState())),0);report.noGiftRent=true;
    live.estate.estate.plots[0].lastCollectTime=Date.now()-2*3600000;await page.evaluate(()=>estateConsole.refresh(true));await page.locator('#btn-collect-rent').click();await page.waitForFunction(()=>estateConsole.getState().housing.totalAccruedRent===0);report.collectRentCleared=true;
    await page.waitForFunction(()=>!document.querySelector('.toast'));await page.screenshot({path:path.join(output,'estate-housing-desktop.png')});
    await page.evaluate(()=>switchConsoleTab('view-warehouse'));assert.match(await page.locator('#warehouse-tbody').textContent(),/自产/);assert.match(await page.locator('#warehouse-tbody').textContent(),/成本|币/);await page.screenshot({path:path.join(output,'estate-warehouse-desktop.png')});report.warehouseSourcesVisible=true;
    await page.setViewportSize({width:390,height:844});await page.evaluate(()=>switchConsoleTab('view-farm'));await page.screenshot({path:path.join(output,'estate-farm-mobile.png')});
    report.mobileHorizontalOverflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);assert.equal(report.mobileHorizontalOverflow,false);
    assert.deepEqual(errors,[]);report.pageErrors=errors;fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
  }finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
}
function estateConsoleRent(s){return s.housing.totalAccruedRent;}
main().catch(e=>{console.error(e);process.exitCode=1;});
