'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'estate-trade-browser-'));
const {chromium}=require('C:/Users/11209/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const {server,estateProfiles}=require('../renderer/server');
const {createRulesRuntime}=require('../renderer/source_rules_runtime');
const output=path.join(__dirname,'../tmp/市场看板修复-20261010/trade-regression');fs.mkdirSync(output,{recursive:true});
async function main() {
  let browser;const errors=[],report={};await new Promise(r=>server.listen(0,'127.0.0.1',r));
  try {
    const base='http://127.0.0.1:'+server.address().port,r=createRulesRuntime(),p=r.seedProfile({id:'estate-trade-ui',name:'市场仓库测试员'},{coins:500000,syncVersion:1});
    for(const d of [...r.api.CROPS_DEF,...r.api.ANIMALS_DEF]) {
      p.estate.warehouse[d.productName]=24;
      p.estate.warehouseLots[d.productName]=['self','market'].map(source=>({source,count:12,cost:d.baseProductPrice,storedAt:Date.now()-3*3600000,protected:source==='self'}));
    }
    await fetch(base+'/api/estate/ticket',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({playerId:p.id,playerName:p.name,code:'246810',profile:p})});
    browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage({viewport:{width:1440,height:1000}});page.on('pageerror',e=>errors.push(e.message));
    await page.goto(base+'/estate/');await page.locator('#login-name').fill(p.name);await page.locator('#login-code').fill('246810');await page.locator('#btn-login-submit').click();await page.waitForFunction(()=>currentSession?.playerId==='estate-trade-ui');
    await page.evaluate(()=>{switchConsoleTab('view-warehouse');return estateConsole.refresh(true);});await page.waitForFunction(()=>estateConsole.getState()?.warehouse.length===80);
    assert.equal(await page.locator('#estate-stock-panel').isVisible(),false);report.stockIndependentFromMarket=true;
    await page.waitForFunction(()=>!document.querySelector('.toast'));await page.screenshot({path:path.join(output,'market-desktop.png')});
    await page.evaluate(()=>{estateConsole.getState().market.isFog=true;estateConsole.getState().market.isMist=false;estateConsole.renderWarehouse();});
    assert.equal(await page.locator('.estate-board-table tr[data-item-key]').first().locator('td').nth(3).textContent(),'???');assert.doesNotMatch(await page.locator('.estate-board-table .estate-trend').first().textContent(),/%/);
    await page.evaluate(()=>{estateConsole.getState().market.isMist=true;estateConsole.renderWarehouse();});assert.equal(await page.locator('.estate-board-table .estate-trend').first().textContent(),'迷雾遮蔽');
    await page.evaluate(()=>estateConsole.refresh(true));report.fogAndMistDisplayMask=true;
    const available=await page.evaluate(()=>estateConsole.getState().market.products.find(d=>d.category==='农产'&&!d.suspended));
    // Select by the stable item ID, not its index after filtering or paging.
    await page.locator(`.estate-market-board[data-category="农产"] tr[data-item-key="${available.id}"] button`).click();
    const marketRow=page.locator('#estate-market-desk'),name=available.name;
    await marketRow.locator('input').fill('2');await page.locator('#view-warehouse').evaluate(e=>e.scrollTop=300);
    const marketBefore=await page.locator('#view-warehouse').evaluate(e=>e.scrollTop),heldBefore=estateProfiles.get(p.id).estate.warehouse[name];
    await marketRow.getByRole('button',{name:'买入',exact:true}).click();await page.waitForFunction(({name,held})=>estateConsole.getState().market.products.find(d=>d.name===name).held===held+2,{name,held:heldBefore});
    await page.waitForFunction(()=>!document.getElementById('estate-tab-stock').disabled);
    assert.ok(Math.abs(await page.locator('#view-warehouse').evaluate(e=>e.scrollTop)-marketBefore)<3);assert.equal(await marketRow.locator('input').inputValue(),'2');report.buyKeptScrollAndQuantity=true;
    await page.locator('#estate-tab-stock').click();assert.equal(await page.locator('#estate-market-panel').isVisible(),false);
    await page.locator('#estate-stock-source').selectOption('market');await page.locator('#estate-stock-pager').getByRole('button',{name:'下一页'}).click();assert.match(await page.locator('#estate-stock-pager').textContent(),/第 2 \/ 3 页/);
    await page.locator('#view-warehouse').evaluate(e=>e.scrollTop=650);
    const row=page.locator('#warehouse-tbody tr').nth(4),key=await row.getAttribute('data-item-key'),stockName=key.slice('market:'.length),old=estateProfiles.get(p.id).estate.warehouse[stockName];
    await row.locator('input').fill('2');const before=await page.locator('#view-warehouse').evaluate(e=>e.scrollTop);assert.ok(before>100);
    await row.getByRole('button',{name:'卖出',exact:true}).click();await page.waitForFunction(({name,old})=>estateConsole.getState().warehouse.find(d=>d.name===name&&d.source==='market')?.count===old-12-2,{name:stockName,old});
    await page.waitForFunction(()=>!document.getElementById('estate-tab-stock').disabled);
    assert.equal(await page.locator('#estate-stock-source').inputValue(),'market');assert.match(await page.locator('#estate-stock-pager').textContent(),/第 2 \/ 3 页/);
    assert.ok(Math.abs(await page.locator('#view-warehouse').evaluate(e=>e.scrollTop)-before)<3);assert.equal(await row.locator('input').inputValue(),'2');report.partialSaleKeptTabFilterPageScrollAndQuantity=true;
    const fullName=await row.locator('.estate-product span').last().textContent();await row.getByRole('button',{name:'出售此来源库存',exact:true}).click();await page.waitForFunction(name=>!estateConsole.getState().warehouse.some(d=>d.name===name&&d.source==='market'),fullName);await page.waitForFunction(()=>!document.getElementById('estate-tab-stock').disabled);
    assert.match(await page.locator('#estate-stock-pager').textContent(),/第 2 \/ 3 页/);assert.ok(Math.abs(await page.locator('#view-warehouse').evaluate(e=>e.scrollTop)-before)<3);report.fullSaleKeptPageAndScroll=true;
    await page.evaluate(()=>estateConsole.refresh(true));assert.ok(Math.abs(await page.locator('#view-warehouse').evaluate(e=>e.scrollTop)-before)<3);report.refreshKeptScroll=true;
    await page.locator('#estate-tab-market').click();await page.locator('#estate-tab-stock').click();assert.ok(Math.abs(await page.locator('#view-warehouse').evaluate(e=>e.scrollTop)-before)<3);report.tabsRememberScroll=true;
    await page.locator('#estate-stock-pager').getByRole('button',{name:'下一页'}).click();assert.match(await page.locator('#estate-stock-pager').textContent(),/第 3 \/ 3 页/);
    for(let i=0;i<3;i++) {
      const last=page.locator('#warehouse-tbody tr').first(),lastName=await last.locator('.estate-product span').last().textContent();
      await last.getByRole('button',{name:'出售此来源库存',exact:true}).click();await page.waitForFunction(name=>!estateConsole.getState().warehouse.some(d=>d.name===name&&d.source==='market'),lastName);await page.waitForFunction(()=>!document.getElementById('estate-tab-stock').disabled);
    }
    assert.match(await page.locator('#estate-stock-pager').textContent(),/第 2 \/ 2 页/);report.removedLastPageClampsToPreviousPage=true;
    await page.locator('#estate-stock-pager').getByRole('button',{name:'上一页'}).click();await page.locator('#view-warehouse').evaluate(e=>e.scrollTop=0);await page.waitForFunction(()=>!document.querySelector('.toast'));await page.screenshot({path:path.join(output,'warehouse-desktop.png')});
    for(const tab of ['market','stock']) {
      await page.setViewportSize({width:390,height:844});await page.evaluate(tab=>estateConsole.showTradeTab(tab),tab);await page.locator('#view-warehouse').evaluate(e=>e.scrollTop=0);
      await page.screenshot({path:path.join(output,tab+'-mobile.png')});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      await page.locator(tab==='market'?'#estate-market-boards':'#warehouse-table').evaluate(e=>{const pane=document.getElementById('view-warehouse');pane.scrollTop=e.getBoundingClientRect().top-pane.getBoundingClientRect().top+pane.scrollTop-200;});await page.screenshot({path:path.join(output,tab+'-mobile-cards.png')});
    }
    report.mobileBothPanelsNoOverflow=true;
    // Simulate an unavailable backend, then ensure failed sale does not strand disabled controls.
    await page.route('**/api/estate/command',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({ok:false,error:'测试：服务暂不可用'})}));
    await page.locator('#warehouse-tbody tr').first().getByRole('button',{name:'卖出',exact:true}).click();await page.waitForFunction(()=>document.getElementById('estate-trade-receipt').textContent.includes('测试：服务暂不可用'));await page.waitForFunction(()=>!document.getElementById('estate-tab-stock').disabled);report.failedSaleRestoredControls=true;
    assert.deepEqual(errors,[]);report.pageErrors=errors;fs.writeFileSync(path.join(output,'trade-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
  }finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
