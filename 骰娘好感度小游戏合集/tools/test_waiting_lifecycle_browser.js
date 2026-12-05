'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'waiting-browser-'));process.env.AFF_ESTATE_DATA_DIR=dataDir;
const {chromium}=require('C:/Users/11209/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const {server,estateProfiles,realtimeEvents}=require('../renderer/server'),{createRulesRuntime}=require('../renderer/source_rules_runtime');
const output=path.join(__dirname,'../tmp/经济WS与FUT-20261011');
async function main(){
 let browser;const errors=[],images=[],requests=[],report={};await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const base='http://127.0.0.1:'+server.address().port,runtime=createRulesRuntime(),pages=[],ids=[];browser=await chromium.launch({channel:'msedge',headless:true});
  for(let i=0;i<2;i++){
   const id='waiting-browser-'+i,p=structuredClone(runtime.seedProfile({id,name:'退出测试员'+i},{coins:100000,syncVersion:1}));ids.push(id);
   const ticket=await fetch(base+'/api/estate/ticket',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({playerId:id,playerName:p.name,code:'73111'+i,profile:p})});assert.equal(ticket.status,200);
   const page=await(await browser.newContext({viewport:{width:1366,height:768}})).newPage();pages.push(page);
   page.on('pageerror',error=>errors.push(error.message));page.on('request',request=>{requests.push(request.url());if(/\/api\/(render|tabletop\/card)/.test(request.url()))images.push(request.url());});
   await page.goto(base+'/estate/');await page.locator('#login-name').fill(p.name);await page.locator('#login-code').fill('73111'+i);await page.locator('#btn-login-submit').click();await page.waitForFunction(()=>estateConsole.getState()?.leisure&&estateRealtime.connected('estate'));
  }
  const [owner,peer]=pages;
  for(const game of ['poker','landlord','farkle']){
   const leisure=game==='farkle',panel=leisure?'#view-leisure':'#view-cards',tableKey=game==='poker'?'pokerTable':game==='landlord'?'landlordTable':'farkleTable',before=ids.map(id=>estateProfiles.get(id).coins);
   for(const page of pages){await page.locator('[data-view="'+(leisure?'view-leisure':'view-cards')+'"]').click();await page.locator(leisure?'[data-leisure-tab="farkle"]':'[data-cards-game="'+game+'"]').click();}
   await owner.locator(panel).getByRole('button',{name:leisure?'新建联机房间':'创建联机牌桌',exact:true}).click();
   await owner.waitForFunction(game=>!!estateConsole.getState().leisure.activeRooms[game],game);
   const code=await owner.evaluate(game=>estateConsole.getState().leisure.activeRooms[game].slice(9),game),fee=before[0]-estateProfiles.get(ids[0]).coins;
   await peer.locator(leisure?'#leisure-room-code':'#cards-room-code').fill(code);await peer.locator(panel).getByRole('button',{name:leisure?'加入联机房间':'加入联机牌桌',exact:true}).click();
   await peer.waitForFunction(game=>!!estateConsole.getState().leisure.activeRooms[game],game);
   const requestsBefore=requests.length;await owner.locator(panel).getByRole('button',{name:'退出等待房间并退款',exact:true}).click();
   await owner.waitForFunction(game=>!estateConsole.getState().leisure.activeRooms[game],game);
   await peer.waitForFunction(({game,tableKey})=>estateConsole.getState().leisure[game][tableKey].owner===true,{game,tableKey});
   assert.equal(estateProfiles.get(ids[0]).coins,before[0]);assert.equal(estateProfiles.get(ids[1]).coins,before[1]-fee);
   assert.equal(await owner.locator(panel).getByRole('button',{name:'开始人机对局',exact:true}).isEnabled(),true);
   assert.equal(await owner.locator(panel).getByRole('button',{name:'退出等待房间并退款',exact:true}).count(),0);
   assert.equal(requests.slice(requestsBefore).filter(url=>/\/api\/estate\/(?:state|domain)(?:\?|$)/.test(url)).length,0,'The peer updates through WS without a state fetch');
   if(leisure){await peer.locator(panel).getByRole('button',{name:'退出等待房间并退款',exact:true}).click();}
   else await peer.locator(panel).getByRole('button',{name:'清理牌桌并退款',exact:true}).click();
   await peer.waitForFunction(game=>!estateConsole.getState().leisure.activeRooms[game],game);assert.equal(estateProfiles.get(ids[1]).coins,before[1]);
   await owner.waitForFunction(code=>!estateConsole.getState().leisure.rooms.some(room=>room.code===code),code);
   await owner.screenshot({path:path.join(output,'waiting-browser-'+game+'-1366.png')});report[game+'OwnerTransferRefundAndMenu']=true;
  }
  for(const width of [390,320]){await owner.setViewportSize({width,height:844});await owner.screenshot({path:path.join(output,'waiting-browser-menu-'+width+'.png')});assert.equal(await owner.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);}
  assert.deepEqual(errors,[]);assert.deepEqual(images,[]);report.privateRoomPointerCleared=true;report.mobileNoHorizontalOverflow=true;report.noImageRenderRequests=true;report.pageErrors=errors;
  fs.writeFileSync(path.join(output,'waiting-lifecycle-browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
 }finally{await browser?.close();realtimeEvents.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));fs.rmSync(dataDir,{recursive:true,force:true});}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
