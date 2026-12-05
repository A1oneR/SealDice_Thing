'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'estate-market-board-'));
const {chromium}=require('C:/Users/11209/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const {server}=require('../renderer/server');
const {createRulesRuntime}=require('../renderer/source_rules_runtime');
const output=path.join(__dirname,'../tmp/市场看板修复-20261010');fs.mkdirSync(output,{recursive:true});
async function main() {
  let browser;const errors=[],report={};await new Promise(r=>server.listen(0,'127.0.0.1',r));
  try {
    const base='http://127.0.0.1:'+server.address().port,r=createRulesRuntime(),p=r.seedProfile({id:'market-board-test',name:'行情看板测试员'},{coins:500000,syncVersion:1});
    await fetch(base+'/api/estate/ticket',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({playerId:p.id,playerName:p.name,code:'567890',profile:p})});
    browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage({viewport:{width:1440,height:1080}});page.on('pageerror',e=>errors.push(e.message));
    await page.goto(base+'/estate/');await page.locator('#login-name').fill(p.name);await page.locator('#login-code').fill('567890');await page.locator('#btn-login-submit').click();await page.waitForFunction(()=>currentSession?.playerId==='market-board-test');
    await page.evaluate(()=>{switchConsoleTab('view-warehouse');return estateConsole.refresh(true);});
    await page.waitForFunction(()=>!document.querySelector('.toast'));
    const rows=page.locator('#estate-market-boards tr[data-item-key]');
    async function assertCategories(categories) {
      const ids=await rows.evaluateAll(items=>items.map(r=>r.dataset.category+':'+r.dataset.itemKey));
      const expected=await page.evaluate(categories=>estateConsole.getState().market.products.filter(d=>categories.includes(d.category)).map(d=>d.category+':'+d.id),categories);
      assert.deepEqual(ids,expected);
    }
    await assertCategories(['农产','畜牧','工业']);report.initialAllCategories=true;
    const crop=await page.locator('.estate-market-board[data-category="农产"]').boundingBox(),animal=await page.locator('.estate-market-board[data-category="畜牧"]').boundingBox();
    assert.ok(animal.x>crop.x+crop.width-1);assert.ok(Math.abs(crop.y-animal.y)<2);report.desktopSourceParallelBoards=true;
    await page.screenshot({path:path.join(output,'market-boards-desktop.png')});
    for(const category of ['农产','畜牧','工业']) {
      for(const option of ['农产','畜牧','工业'])await page.locator(`#estate-market-category input[value="${option}"]`).setChecked(option===category);
      await assertCategories([category]);await page.evaluate(()=>estateConsole.refresh(true));await assertCategories([category]);report[category+'OnlyAfterRefresh']=true;
    }
    await page.locator('#estate-market-category input[value="工业"]').uncheck();assert.equal(await rows.count(),0);assert.match(await page.locator('#estate-market-boards').textContent(),/尚未勾选/);report.noneMeansNoProducts=true;
    await page.locator('#estate-market-category input[value="农产"]').check();await page.locator('#estate-market-category input[value="畜牧"]').check();await assertCategories(['农产','畜牧']);report.multiCategorySelection=true;
    await page.locator('#estate-market-search').fill('小麦');assert.equal(await rows.count(),1);assert.equal(await rows.first().getAttribute('data-category'),'农产');
    await page.locator('#estate-market-search').fill('不存在的物产');assert.equal(await rows.count(),0);assert.equal(await page.locator('#estate-market-desk button').count(),0);report.searchAndNoResults=true;
    await page.locator('#estate-market-search').fill('');await page.locator('#estate-market-category input[value="农产"]').uncheck();
    const item=await page.evaluate(()=>estateConsole.getState().market.products.find(d=>d.category==='畜牧'&&!d.suspended));
    await page.locator(`.estate-market-board[data-category="畜牧"] tr[data-item-key="${item.id}"] button`).click();assert.equal(await page.locator('#estate-market-desk').getAttribute('data-item-key'),'畜牧:'+item.id);
    await page.locator('#estate-market-desk input').fill('2');await page.locator('#estate-market-desk').getByRole('button',{name:'买入',exact:true}).click();
    await page.waitForFunction(({id,held})=>estateConsole.getState().market.products.find(d=>d.category==='畜牧'&&d.id===id).held===held+2,{id:item.id,held:item.held});await page.waitForFunction(()=>!document.getElementById('estate-tab-stock').disabled);
    await assertCategories(['畜牧']);assert.equal(await page.locator('#estate-market-desk input').inputValue(),'2');report.actualBuyKeepsCategoryAndQuantity=true;
    await page.evaluate(()=>{estateConsole.getState().market.isFog=true;estateConsole.getState().market.isMist=false;estateConsole.renderWarehouse();});
    assert.equal(await rows.first().locator('td').nth(3).textContent(),'???');assert.doesNotMatch(await rows.first().locator('td').nth(4).textContent(),/%/);
    await page.evaluate(()=>{estateConsole.getState().market.isMist=true;estateConsole.renderWarehouse();});assert.equal(await rows.first().locator('td').nth(4).textContent(),'迷雾遮蔽');await page.evaluate(()=>estateConsole.refresh(true));report.fogDisplayMask=true;
    for(const option of ['农产','畜牧','工业'])await page.locator(`#estate-market-category input[value="${option}"]`).check();
    await page.waitForFunction(()=>!document.querySelector('.toast'));
    for(const width of [980,390]) {
      await page.setViewportSize({width,height:width===390?844:1080});await page.locator('#view-warehouse').evaluate(e=>e.scrollTop=0);
      await page.screenshot({path:path.join(output,'market-'+width+'-check.png')});
      const layout=await page.evaluate(()=>({viewport:innerWidth,width:document.documentElement.scrollWidth,over:[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1&&e.getBoundingClientRect().width>0).slice(0,12).map(e=>({tag:e.tagName,id:e.id,cls:e.className,right:e.getBoundingClientRect().right}))}));
      assert.equal(layout.width>layout.viewport,false,JSON.stringify(layout));
      const metrics=await page.locator('.estate-board-table').evaluateAll(tables=>tables.map(t=>({category:t.closest('article').dataset.category,width:t.clientWidth,scroll:t.scrollWidth})));await page.screenshot({path:path.join(output,'market-'+width+'-check.png')});
      assert.equal(metrics.some(t=>t.scroll>t.width+1),false,JSON.stringify({viewport:width,metrics}));
      if(width===390){await page.screenshot({path:path.join(output,'market-boards-mobile.png')});await page.locator('.estate-market-boards').evaluate(e=>{const pane=document.getElementById('view-warehouse');pane.scrollTop=e.getBoundingClientRect().top-pane.getBoundingClientRect().top+pane.scrollTop-200;});await page.screenshot({path:path.join(output,'market-boards-mobile-details.png')});}
    }
    report.tabletAndMobileNoOverflow=true;
    await page.setViewportSize({width:390,height:844});await page.locator('#estate-market-category input[value="农产"]').uncheck();await page.locator('#estate-market-category input[value="工业"]').uncheck();await assertCategories(['畜牧']);report.mobileCategorySelection=true;
    assert.deepEqual(errors,[]);report.pageErrors=errors;fs.writeFileSync(path.join(output,'market-board-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
  }finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
