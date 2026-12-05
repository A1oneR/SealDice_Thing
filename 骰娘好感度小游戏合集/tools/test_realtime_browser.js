'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'estate-realtime-browser-'));
const {chromium}=require('C:/Users/11209/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const {server,estateProfiles,estateTickets,realtimeEvents}=require('../renderer/server');
const {createRulesRuntime}=require('../renderer/source_rules_runtime');
const output=path.join(__dirname,'../tmp/经济WS与FUT-20261011');
async function main(){
  let browser;const errors=[],requests=[],report={};
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  try{
    const base='http://127.0.0.1:'+server.address().port,r=createRulesRuntime();
    browser=await chromium.launch({channel:'msedge',headless:true});
    const pages=[];
    for(let i=0;i<2;i++){
      const p=r.seedProfile({id:'ws-browser-'+i,name:'实时测试员'+i},{coins:100000,syncVersion:1});
      estateProfiles.set(p.id,structuredClone(p));estateTickets.set(p.name,{playerId:p.id,playerName:p.name,code:'65432'+i,expiresAt:Date.now()+120000});
      const page=await(await browser.newContext({viewport:{width:1366,height:768}})).newPage();pages.push(page);
      page.on('pageerror',e=>errors.push(e.message));page.on('request',q=>requests.push({index:i,url:q.url(),method:q.method()}));
      await page.goto(base+'/estate/');await page.locator('#login-name').fill(p.name);await page.locator('#login-code').fill('65432'+i);await page.locator('#btn-login-submit').click();
      await page.waitForFunction(()=>estateRealtime.connected('estate')&&estateConsole.getState()?.leisure);
    }
    const [a,b]=pages,ready=page=>page.waitForFunction(()=>!document.querySelector('#cards-tabs button').disabled);
    const mark=requests.length;
    await b.locator('[data-view="view-cards"]').click();await b.locator('#cards-room-code').fill('123');
    await a.evaluate(()=>SealDiceSDK.economy.transfer({recipientId:'ws-browser-1',amount:500,requestId:'ws-browser-transfer-01'}));
    await b.waitForFunction(()=>playerProfile.coins===100500);
    assert.equal(await b.locator('#cards-room-code').inputValue(),'123');assert.equal(await b.locator('#cards-room-code').evaluate(e=>document.activeElement===e),true);
    report.peerWalletAndEditingFocus=true;
    const start=Date.now();const rejected=await a.evaluate(async()=>{try{await SealDiceSDK.ws.send('external',['reward','99999','0'],'ws-forged-browser01');return false;}catch(e){return e.message;}});
    assert.match(rejected,/可信插件/);assert.ok(Date.now()-start<3000);report.commandErrorImmediate=true;
    await a.locator('[data-view="view-cards"]').click();await a.getByRole('button',{name:'创建联机牌桌',exact:true}).click();await ready(a);
    const code=await a.evaluate(()=>estateConsole.getState().leisure.activeRooms.poker.slice(9));
    await b.locator('#cards-room-code').fill(code);await b.getByRole('button',{name:'加入联机牌桌',exact:true}).click();await ready(b);
    await a.waitForFunction(()=>estateConsole.getState().leisure.poker.pokerTable.seats.length===2);
    await a.getByRole('button',{name:'开始牌局',exact:true}).click();await ready(a);await b.waitForFunction(()=>estateConsole.getState().leisure.poker.pokerTable.status==='playing');
    for(const page of pages){const t=await page.evaluate(()=>estateConsole.getState().leisure.poker.pokerTable);assert.equal(t.seats[t.viewerIndex].cards.length,2);assert.ok(t.seats[1-t.viewerIndex].cards.every(c=>c.hidden&&!c.rank));assert.equal(await page.locator('#cards-hand canvas').count(),2);}
    report.peerPokerWithoutPollingAndPrivateHands=true;
    const token=await b.evaluate(()=>currentSession.token),closeClient=[...realtimeEvents.wss.clients].find(s=>s.token===token);assert.ok(closeClient);closeClient.terminate();
    await b.waitForFunction(()=>!estateRealtime.connected('estate'));
    await a.evaluate(()=>SealDiceSDK.economy.transfer({recipientId:'ws-browser-1',amount:100,requestId:'ws-browser-offline01'}));
    await b.waitForFunction(()=>estateRealtime.connected('estate')&&playerProfile.coins===100450);
    report.reconnectReceivesOfflineCommit=true;
    await b.waitForTimeout(5500);
    const polling=requests.slice(mark).filter(q=>/\/api\/(estate\/domain|rooms)(\?|$)/.test(q.url));
    assert.equal(polling.filter(q=>q.url.includes('/estate/domain')).length,0,'Connected peers stop profile polling');report.connectedDomainPolling=0;
    await b.locator('[data-view="view-lobby"]').click();await b.locator('#btn-logout').click();await b.waitForFunction(()=>estateConsole.getState()===null);
    assert.equal(await b.locator('#cards-hand canvas').count(),0);
    estateTickets.set('实时测试员1',{playerId:'ws-browser-1',playerName:'实时测试员1',code:'654321',expiresAt:Date.now()+120000});
    await b.locator('#login-name').fill('实时测试员1');await b.locator('#login-code').fill('654321');await b.locator('#btn-login-submit').click();
    await b.waitForFunction(()=>estateRealtime.connected('estate')&&estateConsole.getState()?.leisure);
    await a.evaluate(()=>SealDiceSDK.economy.transfer({recipientId:'ws-browser-1',amount:50,requestId:'ws-browser-relogin01'}));
    await b.waitForFunction(()=>playerProfile.coins===100500);report.logoutClearsAndReloginSubscribes=true;
    assert.deepEqual(errors,[]);report.pageErrors=errors;report.noImageRoundTrips=requests.every(q=>!/\/api\/(render|tabletop\/card)/.test(q.url));assert.equal(report.noImageRoundTrips,true);
    await b.screenshot({path:path.join(output,'ws-peer-browser.png'),fullPage:false});
    fs.writeFileSync(path.join(output,'ws-browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
  }catch(error){fs.writeFileSync(path.join(output,'ws-browser-failure.json'),JSON.stringify({error:error.message,errors,report},null,2));throw error;}
  finally{await browser?.close();realtimeEvents.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
