'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'holdings-browser-'));process.env.AFF_ESTATE_DATA_DIR=dataDir;
const {chromium}=require('C:/Users/11209/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const {server,estateProfiles,estateEngine,realtimeEvents}=require('../renderer/server');
const {createRulesRuntime}=require('../renderer/source_rules_runtime');
const clone=value=>JSON.parse(JSON.stringify(value)),output=path.join(__dirname,'../tmp/经济WS与FUT-20261011');fs.mkdirSync(output,{recursive:true});
async function main(){
 let browser;const errors=[],report={},requests=[],frames=[];
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const base='http://127.0.0.1:'+server.address().port,r=createRulesRuntime({now:Date.now(),random:()=>.5});
  const a=clone(r.seedProfile({id:'QQ:holding-browser-a',name:'青禾'},{coins:100000})),b=clone(r.seedProfile({id:'QQ:holding-browser-b',name:'海棠'},{coins:100000})),outside=clone(r.seedProfile({id:'QQ:holding-browser-peer',name:'独立访客'},{coins:30000}));
  a.estate.farm.plots[0].cropId='wheat';b.estate.farm.plots[0].cropId='potato';
  a.estate.farm.plots[0].matureTime=b.estate.farm.plots[0].matureTime=Date.now()+3600000;
  a.estate.warehouse={'优质小麦':2};b.estate.warehouse={'土豆':3};
  a.estate.estate.plots[0]={id:1,buildingId:'apt',stars:2,buildCost:500,lastCollectTime:Date.now()};
  b.estate.estate.plots[0]={id:1,buildingId:'mall',stars:3,buildCost:3000,lastCollectTime:Date.now()};
  const p=clone(r.api.mergeProfiles(a,b,b.id,a.id));
  browser=await chromium.launch({channel:'msedge',headless:true});
  async function login(profile,code){
   const ticket=await fetch(base+'/api/estate/ticket',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({playerId:profile.id,playerName:profile.name,code,profile})});assert.equal(ticket.status,200);
   const context=await browser.newContext({viewport:{width:1366,height:768}}),page=await context.newPage();
   page.on('pageerror',error=>errors.push(error.message));page.on('request',req=>requests.push({page:profile.id,url:req.url()}));
   page.on('websocket',socket=>socket.on('framereceived',event=>{try{frames.push({page:profile.id,packet:JSON.parse(String(event.payload))});}catch{}}));
   await page.goto(base+'/estate/');await page.locator('#login-name').fill(profile.name);await page.locator('#login-code').fill(code);await page.locator('#btn-login-submit').click();
   await page.waitForFunction(()=>estateConsole.getState()?.holdings?.length>0&&estateRealtime.connected('estate'));
   return page;
  }
  const owner=await login(p,'651111'),mirror=await login(p,'652222'),peer=await login(outside,'653333');
  await owner.evaluate(()=>switchConsoleTab('view-farm'));await mirror.evaluate(()=>switchConsoleTab('view-farm'));
  const select=owner.locator('#view-farm select[aria-label="经营庄园"]');assert.equal(await select.locator('option').count(),2);assert.equal(await select.inputValue(),'estate:'+a.id);
  report.twoOperatingEstatesVisible=true;
  const worth=await owner.locator('#hud-networth').textContent(),balance=estateProfiles.get(p.id).coins,startRequests=requests.length;
  await select.selectOption('estate:'+b.id);
  for(const page of [owner,mirror])await page.waitForFunction(id=>estateConsole.getState()?.holdings.find(h=>h.active)?.id===id,'estate:'+b.id);
  assert.equal(estateProfiles.get(p.id).estate.farm.plots[0].cropId,'potato');assert.equal(await mirror.locator('#view-farm select[aria-label="经营庄园"]').inputValue(),'estate:'+b.id);
  assert.equal(await owner.locator('#hud-networth').textContent(),worth);assert.equal(estateProfiles.get(p.id).coins,balance);
  assert.equal(requests.slice(startRequests).filter(req=>req.url.includes('/api/estate/domain')).length,0);
  assert.ok(frames.some(({page,packet})=>page===p.id&&packet.type==='event'&&packet.topic==='estate'&&(packet.data?.event?.domain==='holdings'||packet.data?.set?.some(edit=>edit.path.join('.')==='event.domain'&&edit.value==='holdings'||edit.path.join('.')==='event'&&edit.value?.domain==='holdings'))));
  report.switchUsesOriginalRulesAndWallet=true;report.sameOwnerSecondBrowserUpdatedByWS=true;report.propertyValuationIncludesBothEstates=true;
  const outsiderState=await peer.evaluate(()=>estateConsole.getState().holdings);assert.equal(outsiderState.length,1);assert.doesNotMatch(JSON.stringify(outsiderState),/青禾|海棠|holding-browser-a|holding-browser-b/);
  const denied=await peer.evaluate(async id=>{const response=await fetch('/api/estate/command',{method:'POST',headers:{'Content-Type':'application/json','x-session-token':currentSession.token},body:JSON.stringify({domain:'holdings',args:['切换',id],requestId:'holding-browser-foreign'})});return response.json();},'estate:'+b.id);
  assert.equal(denied.rejected,true);assert.equal(estateProfiles.get(outside.id).coins,30000);assert.equal(estateProfiles.get(p.id).estateHoldingId,'estate:'+b.id);
  assert.equal(await peer.locator('.estate-holding-switch:visible').count(),0);report.otherAccountCannotReadOrSwitchEstates=true;
  for(const view of ['view-farm','view-realestate','view-warehouse','view-equipment','view-security','view-industry']){
   await owner.evaluate(view=>switchConsoleTab(view),view);assert.equal(await owner.locator('#'+view+' .estate-holding-switch:visible').count(),1,view);
   assert.equal(await owner.locator('#'+view+' select[aria-label="经营庄园"]').inputValue(),'estate:'+b.id);
  }
  report.switchPresentAcrossEstateModules=true;
  const wsResult=await owner.evaluate(id=>estateRealtime.command('holdings',['切换',id],'holding-browser-ws-switch'),'estate:'+a.id);assert.equal(wsResult.profile.estateHoldingId,'estate:'+a.id);
  for(const page of [owner,mirror])await page.waitForFunction(id=>estateConsole.getState()?.holdings.find(h=>h.active)?.id===id,'estate:'+a.id);
  report.authenticatedWSCommandsSwitchSameAssets=true;
  await owner.evaluate(()=>switchConsoleTab('view-farm'));
  for(const width of [1366,390,320]){await owner.setViewportSize({width,height:844});assert.equal(await owner.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await owner.screenshot({path:path.join(output,'multi-estate-'+width+'.png')});}
  report.desktopAndSmallPhoneNoOverflow=true;
  await owner.setViewportSize({width:1366,height:768});await select.selectOption('estate:'+a.id);await owner.waitForFunction(id=>estateConsole.getState()?.holdings.find(h=>h.active)?.id===id,'estate:'+a.id);
  assert.equal(estateProfiles.get(p.id).estate.warehouse['优质小麦'],2);assert.equal(estateProfiles.get(p.id).estateHoldings[0].estate.warehouse['土豆'],3);
  const httpId=estateProfiles.get(p.id).estateHoldingId;await owner.route('**/api/estate/command',route=>route.fulfill({status:503,contentType:'application/json',body:'{"ok":false,"error":"模拟连接失败"}'}));await select.selectOption('estate:'+b.id);await owner.waitForFunction(()=>!document.querySelector('#view-farm select[aria-label="经营庄园"]').disabled);
  assert.equal(await select.inputValue(),httpId);assert.equal(estateProfiles.get(p.id).estateHoldingId,httpId);await owner.unroute('**/api/estate/command');report.failedSwitchRestoresControlsAndOriginalEstate=true;
  await owner.locator('#btn-logout').click();assert.equal(await owner.locator('.estate-holding-switch:visible').count(),0);assert.equal(await owner.locator('.estate-holding-switch option').count(),0);report.logoutClearsPrivateEstateChoices=true;
  assert.deepEqual(errors,[]);report.pageErrors=errors;report.noImageRendererRoundTrip=requests.every(req=>!req.url.includes('/api/render'));
  assert.equal(report.noImageRendererRoundTrip,true);fs.writeFileSync(path.join(output,'multi-estate-browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
 }finally{await browser?.close();realtimeEvents.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));fs.rmSync(dataDir,{recursive:true,force:true});}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
