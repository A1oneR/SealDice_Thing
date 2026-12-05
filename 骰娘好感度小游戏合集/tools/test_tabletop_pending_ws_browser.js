'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'table-pending-browser-'));
const {chromium}=require('C:/Users/11209/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const {server,webRooms,realtimeEvents}=require('../renderer/server'),{createRulesRuntime}=require('../renderer/source_rules_runtime');
const output=path.join(__dirname,'../tmp/经济WS与FUT-20261011'),report={};
async function main(){let browser,release;const errors=[],requests=[];await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const base='http://127.0.0.1:'+server.address().port,runtime=createRulesRuntime(),pages=[];browser=await chromium.launch({channel:'msedge',headless:true});
  for(let i=0;i<2;i++){
   const id='pending-browser-'+i,p=structuredClone(runtime.seedProfile({id,name:'同步牌手'+i},{coins:10000,affection:200,syncVersion:1}));
   const ticket=await fetch(base+'/api/estate/ticket',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({playerId:id,playerName:p.name,code:'63811'+i,profile:p})});assert.equal(ticket.status,200);
   const page=await(await browser.newContext({viewport:{width:1366,height:768}})).newPage();pages.push(page);page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()));
   await page.goto(base+'/estate/');await page.locator('#login-name').fill(p.name);await page.locator('#login-code').fill('63811'+i);await page.locator('#btn-login-submit').click();await page.waitForFunction(()=>estateRealtime.connected('estate'));await page.locator('[data-view="view-lobby"]').click();
  }
  const [host,peer]=pages;await host.getByRole('button',{name:'➕ 创建新房间',exact:true}).click();await host.locator('#cr-game').selectOption('alchemy');
  const created=host.waitForResponse(r=>r.url().includes('/api/room/create'));await host.getByRole('button',{name:'🚀 立即创建房间',exact:true}).click();const roomId=(await(await created).json()).room.id;
  await peer.evaluate(()=>loadLobbyRooms());await peer.locator('.btn-join-room').first().click();for(const page of pages)await page.waitForFunction(()=>activeStageRoom&&estateRealtime.connected('room:'+activeStageRoom.id));
  await host.getByRole('button',{name:'开始炼金并补齐四席',exact:true}).click();await peer.waitForFunction(()=>activeStageRoom?.alchemyState?.currentPlayerId==='pending-browser-0');
  await host.evaluate(()=>{window.__pendingBotFrames=[];let previous;new MutationObserver(()=>{const notice=document.querySelector('.bot-replay-notice');if(notice&&notice!==previous){previous=notice;window.__pendingBotFrames.push({text:notice.textContent,time:Date.now()});}}).observe(document.getElementById('stage-game-surface'),{childList:true,subtree:true});});
  let processed;const received=new Promise(resolve=>processed=resolve),held=new Promise(resolve=>release=resolve);
  await host.route('**/api/room/action',async route=>{const body=route.request().postDataJSON();if(body.action!=='end_turn')return route.continue();const response=await route.fetch();processed();await held;await route.fulfill({response});});
  const requestBefore=requests.length;await host.getByRole('button',{name:'结束回合并补牌',exact:true}).click();await received;await peer.waitForFunction(()=>activeStageRoom?.alchemyState?.currentPlayerId==='pending-browser-1');
  const advanced=peer.waitForResponse(r=>r.url().includes('/api/room/action'));await peer.getByRole('button',{name:'结束回合并补牌',exact:true}).click();assert.equal((await(await advanced).json()).ok,true);
  const game=webRooms.get(roomId).alchemyGame,expectedRound=game.round,expectedCurrent=game.players[game.turn].id;assert.equal(expectedCurrent,'pending-browser-0');assert.ok(expectedRound>=2);
  release();await host.waitForFunction(({round,id})=>!webActionPending&&activeStageRoom?.alchemyState?.round===round&&activeStageRoom?.alchemyState?.currentPlayerId===id,{round:expectedRound,id:expectedCurrent},{timeout:15000});
  assert.equal(await host.getByRole('button',{name:'结束回合并补牌',exact:true}).isEnabled(),true);report.peerUpdateWhileOwnHttpPending=true;report.finalTableMatchesServer=true;report.noRoomStatePolling=requests.slice(requestBefore).every(url=>!url.includes('/api/room/state'));
  const frames=await host.evaluate(()=>window.__pendingBotFrames);assert.ok(frames.length>=2);report.botFrameCount=frames.length;report.botFrameIntervalsMs=frames.slice(1).map((f,i)=>f.time-frames[i].time);assert.ok(report.botFrameIntervalsMs.every(ms=>ms>=1400));report.botObservationDelayPreserved=true;
  assert.equal(report.noRoomStatePolling,true);await host.unroute('**/api/room/action');
  await host.evaluate(()=>returnToTabletopLobby('同步验收返回大厅'));await host.waitForFunction(()=>activeStageRoom===null&&!webActionPending&&!legacyTabletopPending);report.returnClearsPendingTable=true;
  await peer.waitForFunction(()=>!webActionPending);assert.deepEqual(errors,[]);report.pageErrors=errors;fs.writeFileSync(path.join(output,'tabletop-pending-ws-browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
 }finally{release?.();await browser?.close();realtimeEvents.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
