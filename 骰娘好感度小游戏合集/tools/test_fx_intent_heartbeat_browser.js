'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fx-intent-heart-'));process.env.AFF_ESTATE_DATA_DIR=dir;
const originalRandom=Math.random;Math.random=()=>.5; // Stable quotes; production clocks/timers remain real.
const {chromium}=require('C:/Users/11209/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const {server,estateProfiles,estateEngine,realtimeEvents}=require('../renderer/server'),{createRulesRuntime}=require('../renderer/source_rules_runtime');
const output=path.resolve(process.env.AFF_TEST_REPORT_DIR||path.join(__dirname,'../tmp/外汇开仓与心率-20261013'));
async function main(){let browser;const errors=[],report={productionMarketIntervalMs:30000,fixedTestRandom:true,firstClick:{},ticks:[]};await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{
  fs.mkdirSync(output,{recursive:true});const base='http://127.0.0.1:'+server.address().port,rt=createRulesRuntime(),ids=['fx-heart-long','fx-heart-short'];
  const idle=structuredClone(rt.seedProfile({id:'fx-heart-idle',name:'空仓首账户'},{coins:1000000,syncVersion:1}));idle.estate.industry.lastTick=Date.now()+120000;
  const idleTicket=await fetch(base+'/api/estate/ticket',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({playerId:idle.id,playerName:idle.name,code:'772244',profile:idle})});assert.equal(idleTicket.status,200);report.firstRegistryAccountIdle=true;
  for(const id of ids){const profile=structuredClone(rt.seedProfile({id,name:id},{coins:1000000,affection:200,syncVersion:1}));const ticket=await fetch(base+'/api/estate/ticket',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({playerId:id,playerName:id,code:'772244',profile})});assert.equal(ticket.status,200);await estateEngine.run(id,'finance',['开仓','MUC/ARK','做多','10','1000']);estateProfiles.get(id).exchange.positions[0].openPrice*=1.5;}
  await estateEngine.tickFinance();for(const id of ids){const p=estateProfiles.get(id);assert.equal(p.exchange.positions.length,0);assert.ok(p.exchange.pendingLiquidationNotices.length&&p.exchange.debt>0);}
  browser=await chromium.launch({channel:'msedge',headless:true});const pages=[];
  for(const id of ids){const page=await(await browser.newContext({viewport:{width:1366,height:768}})).newPage();pages.push(page);page.on('pageerror',e=>errors.push(e.message));await page.goto(base+'/estate/');await page.locator('#login-name').fill(id);await page.locator('#login-code').fill('772244');await page.locator('#btn-login-submit').click();await page.waitForFunction(id=>currentSession?.playerId===id&&estateRealtime.connected('estate')&&estateConsole.getState()?.finance!=null,id);await page.locator('[data-view="view-exchange"]').click();await page.waitForFunction(()=>!document.getElementById('estate-finance-symbol').disabled);await page.locator('[data-finance-tab="fx"]').click();await page.locator('#estate-finance-symbol').selectOption('MUC/ARK');await page.locator('#estate-finance-margin').fill('1000');await page.locator('#estate-finance-leverage').fill('10');
   const before=structuredClone(estateProfiles.get(id)),side=id.endsWith('long')?'buy':'sell';await page.locator('#estate-finance-'+side).click();
   await page.waitForFunction(()=>playerProfile.exchange.positions.length===1&&document.getElementById('estate-finance-receipt').textContent.includes('开仓成功'),null,{timeout:8000});const after=estateProfiles.get(id);
   assert.equal(after.exchange.positions[0].direction,side==='buy'?'long':'short');assert.equal(after.coins,before.coins-1000);assert.equal(after.exchange.debt,before.exchange.debt);assert.equal(after.affection,before.affection);assert.deepEqual(after.exchange.pendingLiquidationNotices,before.exchange.pendingLiquidationNotices);report.firstClick[side]={opened:true,chargedOnce:true,noticePreserved:true};
  }
  const initial=await pages[0].evaluate(()=>estateConsole.getState().finance.lastTick),begin=Date.now();
  const pair=estateEngine.inspect(ids[0]).state.finance.pairs.find(p=>p.code==='MUC/ARK');
  for(const [i,id] of ids.entries())estateProfiles.get(id).exchange.positions[0].openPrice=pair.currentPrice*(i===0?.6:1.4);
  // No manual tick or refresh after these fixtures. Use real production
  // timers (30s finance interval, 5s page heartbeat) and 30s quote steps.
  for(const page of pages)await page.waitForFunction(tick=>estateConsole.getState().finance.lastTick>tick&&estateConsole.getState().finance.sanity.bpm===95&&document.getElementById('estate-finance-sanity').textContent.includes('95 bpm'),initial,{timeout:45000});
  const first=await pages[0].evaluate(()=>estateConsole.getState().finance.lastTick);report.ticks.push({phase:'profit',elapsedMs:Date.now()-begin,tick:first,bpms:await Promise.all(pages.map(p=>p.evaluate(()=>estateConsole.getState().finance.sanity.bpm)))});console.log(JSON.stringify(report.ticks.at(-1)));
  const quote=estateEngine.inspect(ids[0]).state.finance.pairs.find(p=>p.code==='MUC/ARK').currentPrice;
  for(const [i,id] of ids.entries()){const pos=estateProfiles.get(id).exchange.positions[0];pos.openPrice=quote+(i===0?1:-1)*200/pos.lotSize;}
  for(const page of pages)await page.waitForFunction(tick=>{const f=estateConsole.getState().finance;return f.lastTick>tick&&f.account.positions.length===1&&[112,148,188].includes(f.sanity.bpm)&&document.getElementById('estate-finance-sanity').textContent.includes(f.sanity.bpm+' bpm');},first,{timeout:45000});
  report.ticks.push({phase:'loss',elapsedMs:Date.now()-begin,tick:await pages[0].evaluate(()=>estateConsole.getState().finance.lastTick),bpms:await Promise.all(pages.map(p=>p.evaluate(()=>estateConsole.getState().finance.sanity.bpm)))});console.log(JSON.stringify(report.ticks.at(-1)));
  for(const page of pages){const text=await page.locator('#estate-finance-sanity').textContent();assert.ok(text.includes('实时心率')&&text.includes('更新'));assert.ok((await page.locator('#estate-finance-receipt').textContent()).includes('操作时状态'));}
  assert.deepEqual(errors,[]);report.noManualRefreshDuringTicks=true;report.pageErrors=errors;await pages[0].screenshot({path:path.join(output,'live-heart-desktop.png')});await pages[1].setViewportSize({width:390,height:844});await pages[1].screenshot({path:path.join(output,'live-heart-mobile.png')});
  fs.writeFileSync(path.join(output,'fx-intent-heart-browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
 }finally{await browser?.close();realtimeEvents.close();server.closeAllConnections();await new Promise(r=>server.close(r));Math.random=originalRandom;fs.rmSync(dir,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
