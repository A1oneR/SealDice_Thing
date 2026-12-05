'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'scratch-fx-browser-'));process.env.AFF_ESTATE_DATA_DIR=dataDir;
const {chromium}=require('C:/Users/11209/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const {server,estateProfiles,estateEngine,realtimeEvents}=require('../renderer/server'),{createRulesRuntime}=require('../renderer/source_rules_runtime');
const output=path.resolve(process.env.AFF_TEST_REPORT_DIR||path.join(__dirname,'../tmp/刮刮乐与外汇反馈-20261013'));
async function main(){let browser;const errors=[],report={};await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{
  const base='http://127.0.0.1:'+server.address().port,rt=createRulesRuntime();fs.mkdirSync(output,{recursive:true});
  for(const id of ['feedback-a','feedback-b']){const profile=structuredClone(rt.seedProfile({id,name:id},{coins:1000000,affection:200,syncVersion:1}));const res=await fetch(base+'/api/estate/ticket',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({playerId:id,playerName:id,code:'773355',profile})});assert.equal(res.status,200);}
  browser=await chromium.launch({channel:'msedge',headless:true});const context=await browser.newContext({viewport:{width:1366,height:768}}),page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  async function login(tab,id){await tab.goto(base+'/estate/');await tab.locator('#login-name').fill(id);await tab.locator('#login-code').fill('773355');await tab.locator('#btn-login-submit').click();await tab.waitForFunction(id=>currentSession?.playerId===id&&estateRealtime.connected('estate')&&estateConsole.getState()!=null,id);}
  await login(page,'feedback-a');await page.locator('[data-view="view-lobby"]').click();assert.equal(await page.locator('#estate-scratch-panel').isVisible(),false);report.hiddenOnLobbyEntry=true;
  const sizes=[];
  for(const type of ['幸运数字','三同符号','金库钥匙','倍率寻宝']){
   await page.locator('[data-lobby-scratch]').click();assert.equal(await page.locator('#estate-scratch-panel').isVisible(),true);
   await page.locator('#estate-scratch-type').selectOption(type);await page.locator('#estate-scratch-denom').fill('100');await page.locator('#estate-scratch-buy').click();
   await page.waitForFunction(()=>estateConsole.getState()?.scratch?.view?.scratchTicket?.revealed===false);await page.locator('#estate-scratch-reveal').click();await page.waitForFunction(()=>estateConsole.getState()?.scratch?.view?.scratchTicket?.revealed===true);
   const box=await page.locator('.estate-scratch-card').boundingBox();assert.ok(box.height<=360,JSON.stringify(box));assert.ok(box.y+box.height<=768,JSON.stringify(box));sizes.push({type,...box});
   await page.locator('#estate-scratch-close').click();assert.equal(await page.locator('#estate-scratch-panel').isVisible(),false);
  }
  report.allFourTicketsCompact=sizes;await page.locator('[data-lobby-scratch]').click();await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:path.join(output,'scratch-mobile-before-assert.png')});
  const mobile=await page.locator('.estate-scratch-card').boundingBox();assert.ok(mobile.height<=360&&mobile.x>=0&&mobile.x+mobile.width<=390,JSON.stringify(mobile));assert.ok(mobile.y+mobile.height<=844,JSON.stringify(mobile));
  report.mobileAllTickets=[];
  for(const type of ['幸运数字','三同符号','金库钥匙','倍率寻宝']){
   await page.locator('#estate-scratch-type').selectOption(type);await page.locator('#estate-scratch-buy').click();await page.waitForFunction(()=>estateConsole.getState()?.scratch?.view?.scratchTicket?.revealed===false);await page.locator('#estate-scratch-reveal').click();await page.waitForFunction(()=>estateConsole.getState()?.scratch?.view?.scratchTicket?.revealed===true);
   const box=await page.locator('.estate-scratch-card').boundingBox();assert.ok(box.height<=360&&box.x+box.width<=390&&box.y+box.height<=844,JSON.stringify(box));report.mobileAllTickets.push({type,...box});
  }
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));report.mobileTicket=mobile;
  await page.screenshot({path:path.join(output,'scratch-mobile.png')});await page.setViewportSize({width:1366,height:768});await page.locator('.lobby-sidebar .cat-btn').filter({hasText:'恶魔轮盘赌'}).click();assert.equal(await page.locator('#estate-scratch-panel').isVisible(),false);report.hiddenOnOtherCategory=true;
  await page.locator('[data-lobby-scratch]').click();await page.locator('[data-view="view-exchange"]').click();await page.waitForFunction(()=>estateConsole.getState()?.finance?.pairs?.length===26);assert.equal(await page.locator('#estate-scratch-panel').getAttribute('hidden'),'');
  await page.locator('[data-view="view-lobby"]').click();assert.equal(await page.locator('#estate-scratch-panel').isVisible(),false);await page.reload();await page.waitForFunction(()=>estateConsole.getState()?.scratch?.view?.scratchTicket?.revealed===true);await page.locator('[data-view="view-lobby"]').click();assert.equal(await page.locator('#estate-scratch-panel').isVisible(),false);report.hiddenAfterLeaveAndReload=true;
  await page.setViewportSize({width:1366,height:768});await page.locator('[data-lobby-scratch]').click();await page.screenshot({path:path.join(output,'scratch-desktop.png')});await page.locator('[data-view="view-exchange"]').click();await page.waitForFunction(()=>estateConsole.getState()?.finance!=null);
  const card=await page.locator('.estate-finance-card').first().boundingBox();assert.ok(card.height<260,JSON.stringify(card));report.financeCardHeight=card.height;
  const peer=await(await browser.newContext({viewport:{width:390,height:844}})).newPage();peer.on('pageerror',e=>errors.push(e.message));await login(peer,'feedback-b');await peer.locator('[data-view="view-exchange"]').click();await peer.waitForFunction(()=>estateConsole.getState()?.finance!=null);
  await page.locator('[data-finance-tab="fx"]').click();await page.locator('#estate-finance-symbol').selectOption('MUC/ARK');await page.locator('#estate-finance-margin').fill('1000');await page.locator('#estate-finance-leverage').fill('10');await page.locator('#estate-finance-buy').click();await page.waitForFunction(()=>playerProfile.exchange.positions.length===1);
  // Isolated adverse-price fixture; the actual rules/tick/WS perform all settlement.
  const live=estateProfiles.get('feedback-a');live.exchange.positions[0].openPrice*=1.5;
  const read=estateEngine.inspect(live.id);assert.equal(read.profile.exchange.positions.length,1);assert.equal(read.state.finance.account.positions.length,1);
  await estateEngine.tickFinance();const settled=estateProfiles.get(live.id),event=settled.exchange.recentTrades.find(r=>r.type==='FX_LIQUIDATION');assert.ok(event?.deficit>0);
  await page.waitForFunction(()=>playerProfile.exchange.positions.length===0&&document.getElementById('estate-finance-liquidations').textContent.includes('穿仓结算完成'));
  const text=await page.locator('#estate-finance-liquidations').textContent();assert.ok(text.includes(event.due.toLocaleString()+' 币'));assert.ok(text.includes(String(event.affectionDelta)));assert.equal(await peer.locator('#estate-finance-liquidations').isVisible(),false);
  assert.equal(await page.evaluate(()=>playerProfile.exchange.debt),settled.exchange.debt);assert.equal(await page.evaluate(()=>playerProfile.exchange.totalRealizedPnL),event.realized);report.liveWsSettlementVisible=true;report.peerReceiptPrivate=true;
  const legacy=estateEngine.inspect(live.id);legacy.profile.exchange.recentTrades=legacy.profile.exchange.recentTrades.filter(r=>r.type!=='FX_LIQUIDATION');legacy.state.finance.account.recentTrades=legacy.state.finance.account.recentTrades.filter(r=>r.type!=='FX_LIQUIDATION');
  await page.evaluate(data=>estateConsole.accept(data),legacy);assert.ok((await page.locator('#estate-finance-liquidations').textContent()).includes('见账户负债'));assert.ok((await page.locator('#estate-finance-liquidations').textContent()).includes('已按原规则结算'));report.legacyNoticeShowsKnownAmounts=true;
  await page.evaluate(()=>estateConsole.refresh(true));
  const before=[settled.coins,settled.exchange.debt,settled.affection,settled.exchange.totalRealizedPnL];await estateEngine.run(live.id,'finance',[],{requestId:'feedback-consume-qq-notice'});await page.waitForFunction(()=>estateConsole.getState()?.finance?.account?.pendingLiquidationNotices.length===0);
  assert.equal(await page.locator('#estate-finance-liquidations').isVisible(),true);await page.reload();await page.waitForFunction(()=>document.getElementById('estate-finance-liquidations').textContent.includes('穿仓结算完成'));assert.deepEqual([settled.coins,settled.exchange.debt,settled.affection,settled.exchange.totalRealizedPnL],before);report.receiptSurvivesNoticeAndReload=true;
  await page.locator('[data-view="view-exchange"]').click();await page.screenshot({path:path.join(output,'fx-liquidation-desktop.png')});await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));const settlementBox=await page.locator('#estate-finance-liquidations').boundingBox();assert.ok(settlementBox.y+settlementBox.height<=844,JSON.stringify(settlementBox));report.mobileSettlementVisibleWithoutScroll=true;await page.screenshot({path:path.join(output,'fx-liquidation-mobile.png')});
  await page.locator('#btn-logout').click();await page.waitForFunction(()=>estateConsole.getState()===null);assert.equal(await page.locator('#estate-finance-liquidations').isVisible(),false);assert.equal(await page.locator('#estate-scratch-panel').isVisible(),false);report.privateStateClearedOnLogout=true;
  assert.deepEqual(errors,[]);report.pageErrors=errors;fs.writeFileSync(path.join(output,'scratch-fx-browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
 }finally{await browser?.close();realtimeEvents.close();server.closeAllConnections();await new Promise(r=>server.close(r));fs.rmSync(dataDir,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
