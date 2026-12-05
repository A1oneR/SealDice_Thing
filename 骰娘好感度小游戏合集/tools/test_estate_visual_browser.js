'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'estate-visual-browser-'));
const {chromium}=require('C:/Users/11209/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const {server,estateProfiles}=require('../renderer/server');
const {createRulesRuntime}=require('../renderer/source_rules_runtime');
const output=path.join(__dirname,'../tmp/设备租赁前端-20261010/visual-regression');fs.mkdirSync(output,{recursive:true});
async function main() {
  let browser;const errors=[],failedAssets=[],report={};await new Promise(r=>server.listen(0,'127.0.0.1',r));
  try {
    const base='http://127.0.0.1:'+server.address().port,r=createRulesRuntime(),now=Date.now();
    const p=r.seedProfile({id:'estate-visual',name:'庄园测试员'},{coins:158260,syncVersion:1});
    // Isolated fixture covers every visual state without waiting for crop growth.
    p.estate.farm.unlockedPlots=5;
    p.estate.farm.plots=['wheat','strawberry','carrot','corn',''].map((cropId,i)=>({id:i+1,cropId,plantTime:now-60000,matureTime:now+(i===1?-1000:60000),yield:8,stolen:0,harvestType:i===1?'bumper':'normal'}));
    p.estate.ranch.unlockedPens=5;
    p.estate.ranch.pens=['chicken','dairy_cow','sheep','rabbit',''].map((animalId,i)=>({id:i+1,animalId,raiseTime:now-60000,matureTime:now+(i===0?-1000:120000),yield:6,stolen:0}));
    p.estate.estate.unlockedPlots=7;
    p.estate.estate.plots=['apt','shop','office','villa','finance','landmark',''].map((buildingId,i)=>({id:i+1,buildingId,stars:i%3,lastCollectTime:now-2*3600000,rentStolen:0}));
    await fetch(base+'/api/estate/ticket',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({playerId:p.id,playerName:p.name,code:'654321',profile:p})});
    browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage({viewport:{width:1440,height:1080}});
    page.on('pageerror',e=>errors.push(e.message));page.on('response',res=>{if(res.url().includes('/estate/art/')&&!res.ok())failedAssets.push(res.url());});
    await page.goto(base+'/estate/');await page.locator('#login-name').fill(p.name);await page.locator('#login-code').fill('654321');await page.locator('#btn-login-submit').click();
    await page.waitForFunction(()=>currentSession?.playerId==='estate-visual');await page.evaluate(()=>estateConsole.refresh(true));
    await page.waitForFunction(()=>!document.querySelector('.toast'));
    for(const [tab,name] of [['view-farm','farm'],['view-realestate','housing'],['view-warehouse','warehouse']]) {
      await page.evaluate(tab=>switchConsoleTab(tab),tab);
      await page.evaluate(()=>Promise.all(['/estate/art/icons.png','/estate/art/yard.png','/estate/art/table.png'].map(src=>new Promise((resolve,reject)=>{const img=new Image();img.onload=resolve;img.onerror=reject;img.src=src;}))));
      await page.screenshot({path:path.join(output,name+'-desktop.png')});
      report[name+'DesktopOverflow']=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);assert.equal(report[name+'DesktopOverflow'],false);
      if(name==='farm') {
        const progress=await page.locator('#farm-cards-container progress').first().getAttribute('value');assert.ok(Number(progress)>40&&Number(progress)<90);report.fractionProgressConverted=true;
        const first=page.locator('#farm-cards-container .estate-card').first();await first.locator('summary').click();await page.evaluate(()=>estateConsole.refresh(true));assert.equal(await first.locator('details').getAttribute('open'),'');report.accelerationExpandedAfterRefresh=true;
        await page.locator('#ranch-cards-container').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(output,'ranch-desktop.png')});
        await page.evaluate(()=>switchConsoleTab('view-equipment'));await page.evaluate(()=>estateConsole.refresh(true));await page.screenshot({path:path.join(output,'equipment-desktop.png')});await page.evaluate(()=>switchConsoleTab('view-farm'));
      }
      await page.setViewportSize({width:390,height:844});await page.evaluate(tab=>{document.getElementById(tab).scrollTop=0;},tab);
      await page.screenshot({path:path.join(output,name+'-mobile.png')});
      report[name+'MobileOverflow']=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);assert.equal(report[name+'MobileOverflow'],false);
      if(name==='warehouse') {
        assert.equal(await page.locator('.estate-board-table').first().evaluate(e=>getComputedStyle(e).display),'table');report.mobileMarketBoards=true;
        await page.locator('#estate-tab-stock').click();await page.screenshot({path:path.join(output,'stock-mobile.png')});
      }
      await page.setViewportSize({width:1440,height:1080});
    }
    assert.deepEqual(errors,[]);assert.deepEqual(failedAssets,[]);report.pageErrors=errors;report.failedAssets=failedAssets;
    assert.equal(estateProfiles.get(p.id).coins,p.coins);report.viewingDidNotSpendCoins=true;
    fs.writeFileSync(path.join(output,'visual-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
  }finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
