'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'estate-header-browser-'));
const {chromium}=require('C:/Users/11209/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const {server,estateProfiles}=require('../renderer/server');
const {createRulesRuntime}=require('../renderer/source_rules_runtime');
const output=path.join(__dirname,'../tmp/统一导航头栏-20261010');fs.mkdirSync(output,{recursive:true});
async function main(){
  let browser;const errors=[],report={};await new Promise(r=>server.listen(0,'127.0.0.1',r));
  try{
    const base='http://127.0.0.1:'+server.address().port,r=createRulesRuntime(),p=r.seedProfile({id:'header-browser',name:'导航测试员'},{coins:500000,syncVersion:1});
    await fetch(base+'/api/estate/ticket',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({playerId:p.id,playerName:p.name,code:'654321',profile:p})});
    browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage({viewport:{width:1440,height:1080}});page.on('pageerror',e=>errors.push(e.message));
    await page.goto(base+'/estate/');await page.locator('#login-name').fill(p.name);await page.locator('#login-code').fill('654321');await page.locator('#btn-login-submit').click();await page.waitForFunction(()=>currentSession?.playerId==='header-browser');await page.evaluate(()=>estateConsole.refresh(true));
    assert.equal(await page.locator('#console-header').getAttribute('data-nav-layout'),'expanded');report.desktopDefaultExpanded=true;
    const views=await page.locator('.nav-tab-btn').evaluateAll(buttons=>buttons.map(b=>b.dataset.view));
    for(const width of [1440,980,390,320]){
      await page.setViewportSize({width,height:width>1000?1080:844});
      for(const mode of ['expanded','collapsed']){
        await page.evaluate(mode=>consoleNavigation.setLayout(mode),mode);
        for(const view of views){
          await page.evaluate(view=>switchConsoleTab(view),view);
          const layout=await page.evaluate(()=>{const h=document.getElementById('console-header'),nav=document.getElementById('console-main-nav'),b=nav.querySelector('.active'),box=nav.getBoundingClientRect(),tab=b.getBoundingClientRect();return {mode:h.dataset.navLayout,wrap:getComputedStyle(nav).flexWrap,overflow:getComputedStyle(nav).overflowX,width:h.getBoundingClientRect().right,viewport:innerWidth,buttonSingleLines:[...nav.children].every(b=>getComputedStyle(b).whiteSpace==='nowrap'),visible:tab.left>=box.left-1&&tab.right<=box.right+1,rows:new Set([...nav.children].map(b=>Math.round(b.getBoundingClientRect().top))).size};});
          assert.equal(layout.mode,mode);assert.equal(layout.buttonSingleLines,true);assert.ok(layout.width<=layout.viewport+1,JSON.stringify({width,mode,view,layout}));
          assert.equal(layout.wrap,mode==='expanded'?'wrap':'nowrap');
          if(mode==='collapsed'){assert.equal(layout.rows,1);assert.equal(layout.overflow,'auto');assert.equal(layout.visible,true,JSON.stringify({width,mode,view,layout}));}
          else if(width<=980)assert.ok(layout.rows>1);
        }
        report[width+'-'+mode+'-allViews']=true;
        await page.evaluate(()=>switchConsoleTab('view-equipment'));await page.waitForFunction(()=>!document.querySelector('.toast'));
        await page.screenshot({path:path.join(output,'header-'+width+'-'+mode+'.png')});
      }
    }
    await page.reload();await page.waitForFunction(()=>window.consoleNavigation);assert.equal(await page.locator('#console-header').getAttribute('data-nav-layout'),'collapsed');report.explicitChoicePersistsOnReload=true;
    await page.locator('#console-nav-toggle').focus();await page.keyboard.press('Enter');assert.equal(await page.locator('#console-nav-toggle').getAttribute('aria-expanded'),'true');await page.reload();await page.waitForFunction(()=>window.consoleNavigation);assert.equal(await page.locator('#console-header').getAttribute('data-nav-layout'),'expanded');report.keyboardToggleAndExpandedPersists=true;
    const phone=await browser.newPage({viewport:{width:390,height:844}});await phone.goto(base+'/estate/');await phone.waitForFunction(()=>window.consoleNavigation);assert.equal(await phone.locator('#console-header').getAttribute('data-nav-layout'),'collapsed');await phone.close();report.mobileFirstVisitCollapsed=true;
    await page.setViewportSize({width:980,height:844});await page.evaluate(()=>switchConsoleTab('view-industry'));await page.evaluate(()=>consoleNavigation.setLayout('expanded'));await page.waitForFunction(()=>{const c=document.getElementById('canvas-container'),s=document.getElementById('factory-canvas');return c.clientWidth===s.width&&c.clientHeight===s.height;});
    await page.locator('#console-nav-toggle').click();await page.waitForFunction(()=>{const c=document.getElementById('canvas-container'),s=document.getElementById('factory-canvas');return c.clientWidth===s.width&&c.clientHeight===s.height;});report.factoryCanvasResizesAfterToggle=true;
    assert.equal(estateProfiles.get(p.id).coins,p.coins);report.navigationDidNotSpendCoins=true;assert.deepEqual(errors,[]);report.pageErrors=errors;
    fs.writeFileSync(path.join(output,'browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
  }finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
