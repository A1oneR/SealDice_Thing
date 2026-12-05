'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict'),{fork}=require('node:child_process');
const {chromium}=require('C:/Users/11209/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const {createRulesRuntime}=require('../renderer/source_rules_runtime');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'restart-ws-browser-')),out=path.join(__dirname,'../tmp/经济WS与FUT-20261011'),report={};
let child,port=0;
async function launch(){
 const task=fork(path.join(__dirname,'../tests/helpers/restart_server_child.js'),[String(port)],{env:{...process.env,AFF_ESTATE_DATA_DIR:dir},stdio:['ignore','pipe','pipe','ipc'],windowsHide:true,execArgv:[]});child=task;
 let logs='';task.stdout.on('data',b=>logs+=b);task.stderr.on('data',b=>logs+=b);
 await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('Child startup timeout: '+logs.slice(-1000))),30000);task.once('message',msg=>{clearTimeout(timeout);port=msg.port;resolve();});task.once('error',reject);task.once('exit',code=>{clearTimeout(timeout);reject(Error('Child exited '+code+': '+logs.slice(-1000)));});});
}
async function stop(){if(child&&child.exitCode===null&&child.signalCode===null){const exiting=new Promise(resolve=>child.once('exit',resolve));assert.equal(child.kill('SIGKILL'),true);await exiting;}child=null;}
async function main(){let browser;const pages=[],actions=[],errors=[],packets=[[],[]];
 try{
  await launch();const base='http://127.0.0.1:'+port,runtime=createRulesRuntime(),contexts=[];
  browser=await chromium.launch({channel:'msedge',headless:true});
  for(let i=0;i<2;i++){
   const id='restart-browser-'+i,profile=structuredClone(runtime.seedProfile({id,name:id},{coins:10000,affection:200,syncVersion:1}));
   const ticket=await fetch(base+'/api/estate/ticket',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({playerId:id,playerName:id,code:'662211',profile})});assert.equal(ticket.status,200);
   const ctx=await browser.newContext({viewport:{width:1366,height:768}}),page=await ctx.newPage();contexts.push(ctx);pages.push(page);page.on('pageerror',e=>errors.push(e.message));
   page.on('response',async response=>{if(response.url().includes('/api/room/action')){try{const data=await response.json();actions.push({status:response.status(),ok:data.ok,error:data.error,current:data.alchemyState?.currentPlayerId,players:data.room?.players?.map(p=>p.id)});}catch{}}});
   page.on('websocket',ws=>ws.on('framereceived',event=>{try{const p=JSON.parse(String(event.payload));if(['ready','snapshot','event'].includes(p.type))packets[i].push({type:p.type,boot:p.boot,topic:p.topic,seq:p.seq});}catch{}}));
   await page.goto(base+'/estate/');await page.locator('#login-name').fill(id);await page.locator('#login-code').fill('662211');await page.locator('#btn-login-submit').click();await page.waitForFunction(()=>estateRealtime.connected('estate'));await page.locator('[data-view="view-lobby"]').click();
  }
  const [host,peer]=pages;await host.getByRole('button',{name:'➕ 创建新房间',exact:true}).click();await host.locator('#cr-game').selectOption('alchemy');
  const creating=host.waitForResponse(r=>r.url().includes('/api/room/create'));await host.getByRole('button',{name:'🚀 立即创建房间',exact:true}).click();const roomId=(await(await creating).json()).room.id;
  await peer.evaluate(id=>enterRoom(id,'player'),roomId);await host.getByRole('button',{name:'开始炼金并补齐四席',exact:true}).click();
  await host.waitForFunction(()=>!webActionPending&&activeStageRoom?.alchemyState?.currentPlayerId==='restart-browser-0');
  await host.getByRole('button',{name:'结束回合并补牌',exact:true}).click();
  await peer.waitForFunction(()=>activeStageRoom?.alchemyState?.currentPlayerId==='restart-browser-1');
  const sessions=[];for(const page of pages)sessions.push(await page.evaluate(()=>({token:currentSession.token,id:getEffectiveUser().id,coins:playerProfile.coins,affection:playerProfile.affection})));
  const oldBoot=packets[0].find(p=>p.type==='ready').boot,pid=child.pid;
  for(const ctx of contexts)await ctx.setOffline(true);
  // Browser offline mode blocks new traffic but does not reliably close an
  // existing WebSocket. Terminating the real service produces the disconnect.
  await stop();for(const page of pages)await page.waitForFunction(()=>!estateRealtime.connected('estate'));
  await launch();assert.notEqual(child.pid,pid);
  const action=await fetch(base+'/api/room/action',{method:'POST',headers:{'Content-Type':'application/json','x-session-token':sessions[1].token},body:JSON.stringify({roomId,action:'end_turn',requestId:'restart-browser-offline-action'})});const result=await action.json();assert.equal(action.status,200,JSON.stringify(result));assert.ok(result.botReplay.length);report.operationWhileBrowsersOffline=true;
  const expected=[];for(const session of sessions){const response=await fetch(base+'/api/room/state?roomId='+roomId,{headers:{'x-session-token':session.token}});assert.equal(response.status,200);expected.push((await response.json()).alchemyState);}
  for(const ctx of contexts)await ctx.setOffline(false);
  for(let i=0;i<2;i++){
   await pages[i].waitForFunction(({state,coins,affection})=>estateRealtime.connected('estate')&&estateRealtime.connected('room:'+activeStageRoom?.id)&&JSON.stringify(activeStageRoom?.alchemyState)===JSON.stringify(state)&&playerProfile.coins===coins&&playerProfile.affection===affection,{state:expected[i],coins:sessions[i].coins,affection:sessions[i].affection},{timeout:20000});
   const fresh=packets[i].filter(p=>p.boot!==oldBoot),ready=fresh.find(p=>p.type==='ready');assert.ok(ready);
   assert.ok(fresh.some(p=>p.type==='snapshot'&&p.topic==='room:'+roomId&&p.seq===0));assert.ok(fresh.some(p=>p.type==='snapshot'&&p.topic==='estate'));
   const players=await pages[i].evaluate(()=>activeStageRoom.alchemyState.players);for(const p of players)if(!p.isSelf)assert.equal(p.hand.length,0);
  }
  report.freshOsProcess=true;report.persistedSessions=true;report.newBootSnapshots=true;report.privateCardsMasked=true;report.walletsPreserved=true;report.bothTablesMatchServer=true;
  await host.getByRole('button',{name:'结束回合并补牌',exact:true}).click();await peer.waitForFunction(()=>activeStageRoom?.alchemyState?.currentPlayerId==='restart-browser-1');report.actionsUsableAfterRestart=true;
  await host.evaluate(()=>{document.querySelector('.tabletop-viewport').scrollTop=0;});
  const layout=await host.evaluate(()=>{
   const seats=[...document.querySelectorAll('.alchemy-seat')].map(el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};});
   const arena=document.querySelector('.tabletop-viewport'),r=arena.getBoundingClientRect();
   return {seats,arenaBottom:r.bottom,contentBottom:document.querySelector('#stage-action-btns').getBoundingClientRect().bottom,handCards:document.querySelectorAll('#alchemy-hand canvas').length,handCount:activeStageRoom.alchemyState.players.find(p=>p.isSelf).hand.length};
  });
  console.log(JSON.stringify({alchemyLayout:layout}));await host.screenshot({path:path.join(out,'alchemy-layout-pc-check.png')});
  assert.equal(layout.seats.length,4);assert.equal(layout.seats[0].y,layout.seats[1].y);assert.equal(layout.seats[2].y,layout.seats[3].y);assert.equal(layout.handCards,layout.handCount);
  assert.ok(layout.contentBottom<=layout.arenaBottom,'PC cards and action controls should fit the available stage');report.alchemyDesktopTwoColumns=true;report.alchemyDesktopFits=true;
  for(const width of [390,320]){
   await peer.setViewportSize({width,height:844});
   const metrics=await peer.evaluate(()=>{const table=document.querySelector('.alchemy-table'),r=table.getBoundingClientRect();return {right:r.right,width:innerWidth,overflow:table.scrollWidth>table.clientWidth+1,seats:document.querySelectorAll('.alchemy-seat').length,columns:getComputedStyle(document.querySelector('.alchemy-seats')).gridTemplateColumns.split(' ').length};});
   assert.ok(metrics.right<=width+1&&!metrics.overflow);assert.equal(metrics.seats,4);assert.equal(metrics.columns,1);
   await peer.screenshot({path:path.join(out,'alchemy-layout-mobile-'+width+'.png')});
  }
  report.alchemyMobileWidths=[390,320];
  const elementIndex=await peer.evaluate(()=>activeStageRoom.alchemyState.players.find(p=>p.isSelf).hand.findIndex(c=>c.type==='ELEMENT'&&c.attr!=='CONSERVATION')+1);
  assert.ok(elementIndex>0);await peer.locator('#alchemy-hand input[value="'+elementIndex+'"]').check();
  const collected=peer.waitForResponse(r=>r.url().includes('/api/room/action'));await peer.getByRole('button',{name:'收集所选元素',exact:true}).click();const collectedResult=await(await collected).json();assert.equal(collectedResult.ok,true);assert.ok(collectedResult.alchemyState.players.find(p=>p.isSelf).score>0);report.alchemySelectionOperatesRealRules=true;
  await host.screenshot({path:path.join(out,'process-restart-ws-browser.png')});assert.deepEqual(errors,[]);report.pageErrors=errors;
  fs.writeFileSync(path.join(out,'process-restart-ws-browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
 }catch(error){
  console.log(JSON.stringify({actions,errors,pages:await Promise.all(pages.map(page=>page.evaluate(()=>({id:getEffectiveUser().id,pending:webActionPending,legacyPending:legacyTabletopPending,roomId:activeStageRoom?.id,gameType:activeStageRoom?.gameType,current:activeStageRoom?.alchemyState?.currentPlayerId,players:activeStageRoom?.players?.map(p=>p.id),buttons:[...document.querySelectorAll('#stage-action-btns button')].map(b=>b.textContent)})).catch(()=>null)))},null,2));throw error;
 }finally{await browser?.close();await stop();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
