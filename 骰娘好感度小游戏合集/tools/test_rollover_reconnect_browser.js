'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'rollover-browser-'));process.env.AFF_ESTATE_DATA_DIR=dataDir;
const {chromium}=require('C:/Users/11209/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const {server,estateEngine,realtimeEvents}=require('../renderer/server'),{createRulesRuntime}=require('../renderer/source_rules_runtime');
const output=path.resolve(process.env.AFF_TEST_REPORT_DIR||path.join(__dirname,'../tmp/滚存旧档与长连接-20261013'));
async function main(){let browser;const errors=[],report={};await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const base='http://127.0.0.1:'+server.address().port,rt=createRulesRuntime(),id='rollover-browser-a',peer='rollover-browser-b';
  for(const user of [id,peer]){const profile=structuredClone(rt.seedProfile({id:user,name:user},{coins:10000,affection:200,syncVersion:1}));const response=await fetch(base+'/api/estate/ticket',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({playerId:user,playerName:user,code:'772266',profile})});assert.equal(response.status,200);}
  const qq=(user,args,n)=>estateEngine.run(user,'qqGame',['fourKnife',...args],{trustedPlugin:true,qqContext:{groupId:'QQ-Group:browser-reconnect'},requestId:'browser-qq-'+n});
  await qq(id,['开房'],1);await qq(peer,['加入'],2);await qq(id,['开始'],3);
  const badKey=rt.api.roomKey('fourKnife','QQ-Group:broken-browser'),raw='{"players":[';estateEngine.adopt({storage:{[badKey]:raw}});
  const emptySeatKey=rt.api.roomKey('fourKnife','QQ-Group:empty-seat-browser'),emptySeatRaw=JSON.stringify({players:[null,{id,name:id}],status:'waiting'});
  const badEncodingKey='aff.room.v1:fourKnife:%E0%A4%A',badEncodingRaw=JSON.stringify({players:[{id,name:id}],status:'waiting'});
  estateEngine.adopt({storage:{[emptySeatKey]:emptySeatRaw,[badEncodingKey]:badEncodingRaw}});
  browser=await chromium.launch({channel:'msedge',headless:true});const page=await(await browser.newContext({viewport:{width:1366,height:768}})).newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/estate/');await page.locator('#login-name').fill(id);await page.locator('#login-code').fill('772266');await page.locator('#btn-login-submit').click();await page.waitForFunction(()=>estateRealtime.connected('estate'));await page.locator('[data-view="view-lobby"]').click();await page.waitForFunction(()=>nativeGamesConsole.getSelected()?.game==='fourKnife');
  assert.ok(await page.getByLabel('原牌局操作',{exact:true}).locator('option[value="买进"]').count());report.buyInAvailable=true;assert.equal(estateEngine.shared().storage[badKey],raw);report.corruptLegacyDidNotBlockLogin=true;
  const healthy=await page.evaluate(()=>nativeGamesConsole.getSelected().id),coins=estateEngine.inspect(id).profile.coins;
  await page.locator('.native-qq-rooms button').filter({hasText:'旧牌局待检查'}).click();
  assert.deepEqual(await page.getByLabel('原牌局操作',{exact:true}).locator('option').allTextContents(),['状态']);
  await page.locator('.native-qq-order button').first().click();await page.waitForFunction(()=>document.querySelector('.native-qq-panel [role=status]').textContent.includes('旧牌局记录不完整'));
  assert.equal(estateEngine.inspect(id).profile.coins,coins);assert.equal(estateEngine.shared().storage[emptySeatKey],emptySeatRaw);assert.equal(estateEngine.shared().storage[badEncodingKey],badEncodingRaw);
  report.damagedSeatShownAsRepair=true;report.damagedOperationDidNotCharge=true;
  await page.locator('.native-qq-rooms button').filter({hasNotText:'旧牌局待检查'}).click();assert.equal(await page.evaluate(()=>nativeGamesConsole.getSelected().id),healthy);
  await page.setViewportSize({width:390,height:844});await page.waitForTimeout(250);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));report.mobileNoHorizontalOverflow=true;await page.setViewportSize({width:1366,height:768});
  await page.evaluate(()=>{window.__observed=[];window.__oldControl=null;estateRealtime.unsubscribe('estate');estateRealtime.subscribe('estate',async(data,control)=>{window.__observed.push(data.profile.coins);if(window.__observed.length===1){window.__oldControl=control;await new Promise(resolve=>window.__releaseOld=resolve);}else estateConsole.accept(data);});});
  await page.waitForFunction(()=>window.__oldControl!=null);
  for(const socket of realtimeEvents.wss.clients)if(socket.subject?.playerId===id)socket.terminate();
  await page.waitForFunction(()=>window.__oldControl.valid()===false);
  await page.waitForFunction(()=>window.__observed.length>=2&&estateRealtime.connected('estate'),null,{timeout:10000});assert.equal(await page.evaluate(()=>window.__releaseOld!=null),true);report.reconnectedBeforeOldHandlerReleased=true;
  const payment=await estateEngine.run(id,'sdk',['pay','25'],{requestId:'browser-after-reconnect-01'});await page.waitForFunction(coins=>estateConsole.getState()!=null&&playerProfile.coins===coins,payment.profile.coins);
  await page.evaluate(()=>window.__releaseOld());assert.equal(await page.evaluate(()=>playerProfile.coins),payment.profile.coins);report.commandsAfterReconnect=true;
  // Keep a second old handler suspended and exercise the real logout/login UI.
  await page.evaluate(()=>{estateRealtime.unsubscribe('estate');estateRealtime.subscribe('estate',async()=>{window.__secondOldStarted=true;await new Promise(resolve=>window.__releaseSecondOld=resolve);});});await page.waitForFunction(()=>window.__secondOldStarted===true);await page.locator('#btn-logout').click();
  await page.locator('#login-name').fill(peer);await page.locator('#login-code').fill('772266');await page.locator('#btn-login-submit').click();await page.waitForFunction(id=>currentSession?.playerId===id&&estateRealtime.connected('estate')&&playerProfile?.id===id,peer,{timeout:10000});
  report.newAccountWhileOldHandlerSuspended=true;await page.evaluate(()=>window.__releaseSecondOld());
  assert.equal(await page.evaluate(()=>currentSession.playerId),peer);assert.deepEqual(errors,[]);report.pageErrors=errors;report.oldRecordPreserved=estateEngine.shared().storage[badKey]===raw;
  fs.mkdirSync(output,{recursive:true});fs.writeFileSync(path.join(output,'reconnect-browser-report.json'),JSON.stringify(report,null,2));await page.screenshot({path:path.join(output,'reconnect-browser.png')});console.log(JSON.stringify(report,null,2));
 }finally{await browser?.close();realtimeEvents.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));fs.rmSync(dataDir,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
