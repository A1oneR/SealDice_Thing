'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'account-browser-'));process.env.AFF_ESTATE_DATA_DIR=dataDir;
const {chromium}=require('C:/Users/11209/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const {server,estateProfiles,estateEngine,realtimeEvents}=require('../renderer/server'),{createRulesRuntime}=require('../renderer/source_rules_runtime');
const clone=v=>JSON.parse(JSON.stringify(v)),output=path.join(__dirname,'../tmp/经济WS与FUT-20261011');
async function main(){
 let browser;const errors=[],report={};await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{
  const base='http://127.0.0.1:'+server.address().port,rt=createRulesRuntime(),source=clone(rt.seedProfile({id:'QQ:browser-source',name:'青禾'},{coins:20000,syncVersion:1})),target=clone(rt.seedProfile({id:'QQ:browser-target',name:'海棠'},{coins:10000,syncVersion:1})),peer=clone(rt.seedProfile({id:'QQ:browser-peer',name:'独立访客'},{coins:5000,syncVersion:1})),admin=clone(rt.seedProfile({id:'QQ:browser-admin',name:'主控'},{coins:1000,syncVersion:1}));
  source.estate.farm.plots[0].cropId='wheat';target.estate.ranch.pens[0].animalId='chicken';estateProfiles.set(admin.id,admin);
  browser=await chromium.launch({channel:'msedge',headless:true});
  async function login(profile,code){
   const ticket=await fetch(base+'/api/estate/ticket',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({playerId:profile.id,playerName:profile.name,code,profile})});assert.equal(ticket.status,200);
   const context=await browser.newContext({viewport:{width:1366,height:768}}),page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
   await page.goto(base+'/estate/');await page.locator('#login-name').fill(profile.name);await page.locator('#login-code').fill(code);await page.locator('#btn-login-submit').click();
   await page.waitForFunction(()=>estateConsole.getState()?.holdings?.length>0&&estateRealtime.connected('estate'));return page;
  }
  const old=await login(source,'661111'),present=await login(target,'662222'),outside=await login(peer,'663333');
  await old.evaluate(()=>switchConsoleTab('view-farm'));await present.evaluate(()=>switchConsoleTab('view-ranch'));
  const oldToken=await old.evaluate(()=>currentSession.token),targetToken=await present.evaluate(()=>currentSession.token);
  const merged=await estateEngine.run(admin.id,'account',['admin','迁移',source.id,target.id],{trustedPlugin:true,requestId:'browser-account-migration',qqContext:{privilegeLevel:100}});assert.equal(merged.ok,true);
  for(const page of [old,present]){
   await page.waitForFunction(()=>!currentSession&&!playerProfile&&!estateRealtime.connected('estate'));
   assert.equal(await page.evaluate(()=>localStorage.getItem('sealdice_estate_token')),null);
   assert.equal(await page.locator('.estate-holding-switch option').count(),0);
   assert.equal(await page.evaluate(()=>estateConsole.getState()),null);
  }
  report.bothOldLoginsClearedPrivateState=true;
  assert.equal(await outside.evaluate(()=>currentSession.playerId===playerProfile.id&&estateRealtime.connected('estate')),true);
  assert.equal(estateProfiles.get(peer.id).coins,5000);report.otherAccountUnaffected=true;
  for(const token of [oldToken,targetToken])assert.equal((await fetch(base+'/api/estate/profile',{headers:{'x-session-token':token}})).status,401);report.oldHTTPLoginsRejected=true;
  const current=estateProfiles.get(target.id),fresh=await login(current,'664444');await fresh.evaluate(()=>switchConsoleTab('view-farm'));
  await fresh.waitForFunction(()=>estateConsole.getState()?.holdings?.length===2);assert.equal(await fresh.locator('#view-farm select[aria-label="经营庄园"] option').count(),2);report.reloginShowsBothPreservedEstates=true;
  assert.equal(estateProfiles.has(source.id),false);report.sourceProfileNotRecreated=true;
  for(const width of [1366,390]){await old.setViewportSize({width,height:844});assert.equal(await old.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}report.expiredLoginDesktopAndMobileNoOverflow=true;
  assert.deepEqual(errors,[]);report.pageErrors=errors;fs.mkdirSync(output,{recursive:true});fs.writeFileSync(path.join(output,'account-transactions-browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
 }finally{await browser?.close();realtimeEvents.close();server.closeAllConnections();await new Promise(r=>server.close(r));fs.rmSync(dataDir,{recursive:true,force:true});}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
