'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'native-qq-browser-'));
const {chromium}=require('C:/Users/11209/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const {server,estateEngine,realtimeEvents}=require('../renderer/server'),{createRulesRuntime}=require('../renderer/source_rules_runtime');
const out=path.join(__dirname,'../tmp/经济WS与FUT-20261011'),report={};
async function main(){let browser;const errors=[],requests=[];await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
    const base='http://127.0.0.1:'+server.address().port,id='native-browser-player',runtime=createRulesRuntime();
    const profile=structuredClone(runtime.seedProfile({id,name:id},{coins:10000,affection:200,syncVersion:1}));
    const ticket=await fetch(base+'/api/estate/ticket',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({playerId:id,playerName:id,code:'841226',profile})});assert.equal(ticket.status,200);
    await estateEngine.run(id,'qqGame',['blackjack','人机'],{trustedPlugin:true,qqContext:{groupId:'QQ-Group:native-browser'},requestId:'native-browser-start01'});
    browser=await chromium.launch({channel:'msedge',headless:true});const page=await(await browser.newContext({viewport:{width:1366,height:768}})).newPage();page.on('pageerror',error=>errors.push(error.message));page.on('request',request=>requests.push(request.url()));
    await page.goto(base+'/estate/');await page.locator('#login-name').fill(id);await page.locator('#login-code').fill('841226');await page.locator('#btn-login-submit').click();await page.waitForFunction(()=>estateRealtime.connected('estate'));await page.locator('[data-view="view-lobby"]').click();
    await page.waitForFunction(()=>document.querySelector('.native-qq-stage canvas')?.width>0&&nativeGamesConsole.getSelected()?.game==='blackjack');
    const pc=await page.evaluate(()=>{const canvas=document.querySelector('.native-qq-stage canvas'),panel=document.querySelector('.native-qq-panel'),r=canvas.getBoundingClientRect(),bottom=panel.querySelector('.native-qq-order').getBoundingClientRect().bottom;return {canvasWidth:canvas.width,canvasHeight:canvas.height,width:r.width,height:r.height,controlsBottom:bottom,viewportHeight:innerHeight,overflow:panel.scrollWidth>panel.clientWidth+1};});
    console.log(JSON.stringify({pc}));await page.screenshot({path:path.join(out,'native-qq-browser-pc.png')});assert.ok(pc.width>0&&pc.height>0&&!pc.overflow);assert.ok(pc.controlsBottom<=pc.viewportHeight,'QQ table and controls fit PC viewport');report.pc=pc;
    await page.screenshot({path:path.join(out,'native-qq-browser-pc.png')});
    await page.getByLabel('原牌局操作',{exact:true}).selectOption('教程');await page.getByRole('button',{name:'执行操作',exact:true}).click();
    const detail=page.getByRole('dialog',{name:'原牌局详细说明'});await detail.waitFor();await detail.getByRole('button',{name:'下一页',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.native-qq-detail[open]')?.textContent.includes('第 2/'));
    assert.ok(await detail.locator('article').count()>0);await detail.getByRole('button',{name:'关闭说明',exact:true}).click();report.originalTutorialPaging=true;
    await page.evaluate(()=>{window.__nativeFrames=[];const status=document.querySelector('.native-qq-panel [role=status]');new MutationObserver(()=>{if(status.textContent.startsWith('🤖 Bot'))window.__nativeFrames.push({text:status.textContent,time:Date.now(),disabled:[...document.querySelectorAll('.native-qq-panel button')].every(b=>b.disabled)});}).observe(status,{childList:true,subtree:true});});
    await page.getByRole('button',{name:'✋ 停牌',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('.native-qq-panel [role=status]').textContent!=='操作处理中…'&&!document.querySelector('.native-qq-order button').disabled,{},{timeout:20000});
    const frames=await page.evaluate(()=>window.__nativeFrames);assert.ok(frames.length>0);assert.ok(frames.every(frame=>frame.disabled));for(let i=1;i<frames.length;i++)assert.ok(frames[i].time-frames[i-1].time>=1400);report.frames=frames;
    const selected=await page.evaluate(()=>nativeGamesConsole.getSelected()),expected=estateEngine.inspect(id).state.nativeGames[0];assert.deepEqual(selected,expected);report.sameNativeTable=true;
    const stale=await page.evaluate(()=>structuredClone(estateConsole.getState()));
    const requestIds=[];let loseReply=true;
    await page.route('**/api/estate/command',async route=>{
      const body=route.request().postDataJSON();if(body.domain!=='nativeGame'){await route.continue();return;}
      requestIds.push(body.requestId);const response=await route.fetch();
      if(loseReply){loseReply=false;await route.abort('failed');}else await route.fulfill({response});
    });
    await page.getByLabel('原牌局操作',{exact:true}).selectOption('放弃');await page.getByRole('button',{name:'执行操作',exact:true}).click();
    await page.getByRole('button',{name:'重试同一操作',exact:true}).waitFor();const terminal=structuredClone(estateEngine.inspect(id).profile.stats.blackjack);
    await page.getByRole('button',{name:'重试同一操作',exact:true}).click();await page.getByRole('button',{name:'执行操作',exact:true}).waitFor();
    assert.equal(requestIds.length,2);assert.equal(requestIds[0],requestIds[1]);assert.deepEqual(estateEngine.inspect(id).profile.stats.blackjack,terminal);report.lostReplyRetrySameId=true;
    const finished=await page.evaluate(()=>structuredClone(nativeGamesConsole.getSelected()));
    await page.evaluate(({state,id})=>nativeGamesConsole.update(state,id),{state:stale,id});assert.deepEqual(await page.evaluate(()=>nativeGamesConsole.getSelected()),finished);report.olderSnapshotCannotReplaceNewTable=true;
    await estateEngine.run(id,'qqGame',['fourKnife','人机'],{trustedPlugin:true,qqContext:{groupId:'QQ-Group:native-browser'},requestId:'native-browser-fourknife01'});
    await page.locator('.native-qq-rooms button').filter({hasText:'四只刀'}).click();await page.getByLabel('原牌局操作',{exact:true}).selectOption('刁牌');await page.getByLabel('操作参数',{exact:true}).fill('智能');await page.getByRole('button',{name:'执行操作',exact:true}).click();
    await page.waitForFunction(()=>nativeGamesConsole.getSelected()?.status==='betting'&&!document.querySelector('.native-qq-order button').disabled,{},{timeout:30000});
    await page.getByLabel('原牌局操作',{exact:true}).selectOption('弃牌');await page.getByLabel('操作参数',{exact:true}).fill('');await page.getByRole('button',{name:'执行操作',exact:true}).click();await page.waitForFunction(()=>nativeGamesConsole.getSelected()?.closed===true,{},{timeout:30000});
    assert.ok(await page.getByRole('button',{name:'执行操作',exact:true}).isDisabled());assert.equal(await page.getByLabel('原牌局操作',{exact:true}).locator('option').count(),0);assert.equal((await page.evaluate(()=>nativeGamesConsole.getSelected())).view.fourKnifeTable.status,'finished');report.closedResultDisplayedWithoutActions=true;
    for(const width of [390,320]){await page.setViewportSize({width,height:844});const metrics=await page.evaluate(()=>{const panel=document.querySelector('.native-qq-panel'),canvas=panel.querySelector('canvas').getBoundingClientRect();return {right:canvas.right,width:innerWidth,overflow:panel.scrollWidth>panel.clientWidth+1};});assert.ok(!metrics.overflow&&metrics.right<=width+1);await page.screenshot({path:path.join(out,'native-qq-browser-mobile-'+width+'.png')});}
    report.mobileWidths=[390,320];report.noRendererRoundTrip=requests.every(url=>!url.includes('/render')&&!url.includes('/api/blackjack/render'));assert.ok(report.noRendererRoundTrip);assert.deepEqual(errors,[]);report.pageErrors=errors;
    fs.writeFileSync(path.join(out,'native-qq-browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
  }finally{await browser?.close();realtimeEvents.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
