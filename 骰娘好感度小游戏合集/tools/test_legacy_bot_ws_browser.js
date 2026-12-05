'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'legacy-bot-browser-'));
const {chromium}=require('C:/Users/11209/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const {server,webRooms,realtimeEvents}=require('../renderer/server'),{createRulesRuntime}=require('../renderer/source_rules_runtime');
const out=path.join(__dirname,'../tmp/经济WS与FUT-20261011'),report={};
async function main(){let browser;const errors=[];await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const base='http://127.0.0.1:'+server.address().port,runtime=createRulesRuntime();browser=await chromium.launch({channel:'msedge',headless:true});
  async function login(id,mobile=false){
   const profile=structuredClone(runtime.seedProfile({id,name:id},{coins:100000,affection:200,syncVersion:1})),code='731'+id.length;
   const ticket=await fetch(base+'/api/estate/ticket',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({playerId:id,playerName:id,code,profile})});assert.equal(ticket.status,200);
   const page=await(await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1366,height:768}})).newPage();page.on('pageerror',e=>errors.push(e.message));
   await page.goto(base+'/estate/');await page.locator('#login-name').fill(id);await page.locator('#login-code').fill(code);await page.locator('#btn-login-submit').click();await page.waitForFunction(()=>estateRealtime.connected('estate'));await page.locator('[data-view="view-lobby"]').click();return page;
  }
  async function observe(page){await page.evaluate(()=>{window.__legacyFrames=[];window.__legacyFrameEnd=null;let previous;new MutationObserver(()=>{const notice=document.querySelector('.bot-replay-notice');if(notice&&notice!==previous){previous=notice;const state=activeStageRoom?.bjState||activeStageRoom?.fkState||singleBlackjackState||singleFourKnifeState;window.__legacyFrames.push({text:notice.textContent,time:Date.now(),state:JSON.parse(JSON.stringify(state)),buttonsDisabled:[...document.querySelectorAll('#stage-game-surface button,#stage-action-btns button')].every(b=>b.disabled)});}else if(!notice&&previous){window.__legacyFrameEnd=Date.now();previous=null;}}).observe(document.getElementById('stage-game-surface'),{childList:true,subtree:true});});}
  for(const type of ['blackjack','fourKnife']){
   const host=await login('legacy-'+type+'-host'),spectator=await login('legacy-'+type+'-spectator',true),peer=type==='fourKnife'?await login('legacy-fourKnife-peer'):null;
   await host.getByRole('button',{name:'➕ 创建新房间',exact:true}).click();await host.locator('#cr-game').selectOption(type);
   const creating=host.waitForResponse(r=>r.url().includes('/api/room/create'));await host.getByRole('button',{name:'🚀 立即创建房间',exact:true}).click();const roomId=(await(await creating).json()).room.id;
   if(peer)await peer.evaluate(id=>enterRoom(id,'player'),roomId);
   await spectator.evaluate(id=>enterRoom(id,'spectator'),roomId);
   const pages=[host,...(peer?[peer]:[]),spectator];for(const page of pages){await page.waitForFunction(id=>activeStageRoom?.id===id&&estateRealtime.connected('room:'+id),roomId);await observe(page);}
   if(type==='blackjack')await host.evaluate(()=>execBlackjackAction('add_bot'));
   else await host.evaluate(()=>execFourKnifeAction('add_bot'));
   for(const page of pages)await page.waitForFunction(type=>!!activeStageRoom?.[type==='blackjack'?'bjState':'fkState'],type);
   if(type==='blackjack')await host.evaluate(()=>execBlackjackAction('stand'));
   else{
    await host.evaluate(()=>execFourKnifeAction('auto_arrange'));await peer.evaluate(()=>execFourKnifeAction('auto_arrange'));
    let steps=0;
    while(steps++<15){const game=webRooms.get(roomId).fkGame;if(game.status!=='betting')break;
     const actor=game.players[game.currentTurn];assert.equal(actor.isBot,false);const page=actor.id.endsWith('-host')?host:peer;
     await page.waitForFunction(id=>!webActionPending&&!legacyTabletopPending&&activeStageRoom?.fkState?.currentTurnPlayerId===id,actor.id);
     await page.evaluate(()=>execFourKnifeAction('call'));
     if((await spectator.evaluate(()=>window.__legacyFrames.length))>=2)break;
    }
   }
   const expected=webRooms.get(roomId)[type==='blackjack'?'bjGame':'fkGame'];
   const engine=require('../renderer/'+(type==='blackjack'?'blackjack':'fourknife')+'_engine');
   for(const page of pages){
    const id=await page.evaluate(()=>getEffectiveUser().id),view=JSON.stringify(engine.sanitizeForClient(expected,id));
    await page.waitForFunction(({type,view})=>!webActionPending&&!legacyTabletopPending&&!document.querySelector('.bot-replay-notice')&&JSON.stringify(activeStageRoom?.[type==='blackjack'?'bjState':'fkState'])===view,{type,view},{timeout:20000});
   }
   for(const page of pages){const frames=await page.evaluate(()=>window.__legacyFrames);assert.ok(frames.length>= (type==='blackjack'?1:2));assert.ok(frames.every(f=>f.buttonsDisabled));
    const live=await page.evaluate(type=>activeStageRoom[type==='blackjack'?'bjState':'fkState'],type);assert.equal(live.phase,expected.phase);assert.equal(live.round,expected.round);
    if(page===spectator)for(const f of frames){if(type==='blackjack'){assert.equal(f.state.p1.hand[0],null);assert.equal(f.state.p2.hand[0],null);}else for(const seat of f.state.seats){assert.ok(seat.cards.every(c=>c===null));assert.equal(seat.frontHand,null);}}
    const intervals=frames.slice(1).map((f,i)=>f.time-frames[i].time),lastFrameMs=await page.evaluate(()=>window.__legacyFrameEnd-window.__legacyFrames.at(-1).time);
    assert.ok(intervals.every(ms=>ms>=1400));assert.ok(lastFrameMs>=1400);
    for(const frame of frames){if(type==='blackjack')assert.equal(frame.state.p2.hand[0],null);else for(const seat of frame.state.seats)if(!seat.isSelf)assert.ok(seat.cards.every(c=>c===null));}
    report[type+(page===host?'Actor':page===spectator?'Spectator':'Peer')]={frames:frames.length,intervalsMs:intervals,lastFrameMs,privateCardsMasked:true,finalMatchesServer:true};
   }
   assert.equal(await spectator.locator('#stage-action-btns button').count(),0);
   assert.ok((await spectator.locator('#stage-action-btns').innerText()).includes('观战模式'));
   if(type==='fourKnife')assert.equal(await spectator.locator('.fk-opponents-row > div').count(),4);
   report[type+'Spectator'].allSeatsVisible=true;report[type+'Spectator'].noPlayerActions=true;
   await host.screenshot({path:path.join(out,'legacy-bot-'+type+'-pc.png')});await spectator.screenshot({path:path.join(out,'legacy-bot-'+type+'-mobile.png')});
   await spectator.evaluate(()=>returnToTabletopLobby('回放验收返回'));await spectator.waitForFunction(()=>activeStageRoom===null&&!webActionPending&&!legacyTabletopPending);for(const page of pages)await page.context().close();
  }
  // A real single-player step must show its own frame, then schedule only the
  // next authoritative bot turn. No synthetic cards or accelerated timers.
  const practice=await login('legacy-practice');await observe(practice);await practice.evaluate(()=>startSingleBlackjackGame());await practice.evaluate(()=>execBlackjackAction('stand'));
  const frames=await practice.evaluate(()=>window.__legacyFrames);assert.ok(frames.length);report.singleBlackjackFrames=frames.length;
  await practice.evaluate(()=>returnToTabletopLobby('切换练习'));await practice.evaluate(()=>startSingleFourKnifeGame());await practice.evaluate(()=>{window.__legacyFrames=[];window.__legacyFrameEnd=null;});
  await practice.evaluate(()=>execFourKnifeAction('auto_arrange'));
  await practice.waitForFunction(()=>singleFourKnifeState?.status==='betting'&&!legacyTabletopPending);
  await practice.evaluate(()=>execFourKnifeAction('call'));
  await practice.waitForFunction(()=>window.__legacyFrames.length>=1&&!legacyTabletopPending&&!document.querySelector('.bot-replay-notice')&&(singleFourKnifeState?.status!=='betting'||singleFourKnifeState?.seats[singleFourKnifeState.currentTurn]?.isSelf),null,{timeout:30000});
  const fkFrames=await practice.evaluate(()=>window.__legacyFrames);assert.ok(fkFrames.length>=3);for(const frame of fkFrames)for(const seat of frame.state.seats)if(!seat.isSelf)assert.ok(seat.cards.every(c=>c===null));
  report.singleFourKnifeFrames=fkFrames.length;report.singleFourKnifeFinalTurnReady=true;
  await practice.evaluate(()=>returnToTabletopLobby('结束练习'));assert.deepEqual(errors,[]);report.pageErrors=errors;
  fs.writeFileSync(path.join(out,'legacy-bot-ws-browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
 }finally{await browser?.close();realtimeEvents.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
