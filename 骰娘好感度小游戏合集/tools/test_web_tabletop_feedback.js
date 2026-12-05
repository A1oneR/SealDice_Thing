'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'codex-feedback-browser-'));
const {chromium}=require('C:/Users/11209/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const {server}=require('../renderer/server'),dmd=require('../renderer/dmd_engine'),bounty=require('../renderer/bounty_engine');
const output=path.join(__dirname,'../tmp/web-tabletop-feedback-validation-20261009');fs.mkdirSync(output,{recursive:true});
async function waitReady(page){await page.waitForFunction(()=>!webActionPending&&!legacyTabletopPending);}
async function images(page){const imgs=page.locator('#stage-game-surface img.tabletop-card-img');assert.ok(await imgs.count()>0);try{await page.waitForFunction(()=>[...document.querySelectorAll('#stage-game-surface img.tabletop-card-img')].every(img=>img.complete&&img.naturalWidth>0),null,{timeout:5000});}catch(error){console.error(await page.locator('#stage-game-surface img.tabletop-card-img').evaluateAll(imgs=>imgs.map(img=>({src:img.src,width:img.naturalWidth,alt:img.alt}))));throw error;}}
async function main(){let browser;const errors=[],report={};await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 try{
  browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage({viewport:{width:1440,height:1000}});page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/estate/');await page.getByRole('button',{name:'🎮 暂不登录，直接以访客身份畅玩桌游',exact:true}).click();
  for(const target of ['blackjack','fourKnife']){
   await page.evaluate(()=>startSingleWebGame('demon'));await page.waitForFunction(()=>activeStageRoom?.demonState?.sourceHash);
   await page.evaluate(()=>leaveCurrentRoom());await page.evaluate(g=>startSingleWebGame(g),target);
   assert.equal(await page.evaluate(()=>isSingleWebGameActive),false);assert.equal(await page.evaluate(()=>singleWebGameType),'');
   assert.equal(await page.evaluate(g=>g==='blackjack'?isSingleBlackjackActive:isSingleFourKnifeActive,target),true);
   assert.match(await page.locator('#stage-room-title').textContent(),target==='blackjack'?/21点/:/四只刀/);await images(page);
   await page.evaluate(()=>leaveCurrentRoom());
  }
  report.switchRegression=true;
  // Delay an old Demon response past leaving the room and entering Blackjack.
  let delayed;
  await page.route('**/api/demon/single/state*',async route=>{const response=await route.fetch();await new Promise(r=>delayed=r);await route.fulfill({response});});
  await page.evaluate(()=>{void startSingleWebGame('demon');});await page.waitForTimeout(150);
  await page.evaluate(()=>leaveCurrentRoom());await page.evaluate(()=>startSingleBlackjackGame());delayed();await page.waitForTimeout(100);
  assert.equal(await page.evaluate(()=>isSingleBlackjackActive),true);assert.equal(await page.evaluate(()=>singleWebGameState),null);assert.match(await page.locator('#stage-room-title').textContent(),/21点/);
  await page.unroute('**/api/demon/single/state*');await page.evaluate(()=>leaveCurrentRoom());report.staleResponseIgnored=true;
  for(const game of ['fishingCard','dmd','love','alchemy','tomb']){
   await page.evaluate(g=>startSingleWebGame(g),game);await page.waitForFunction(g=>!!activeStageRoom?.[g+'State']?.sourceHash,game);
   if(game==='dmd'){const id=await page.evaluate(()=>getEffectiveUser().id),g=dmd.singleGames.get(id);const i=g.deck.findIndex(c=>c.suit==='Y'&&c.value===2);g.board=[g.deck.splice(i,1)[0]];await page.evaluate(()=>execWebGameAction('dmd','step_bots'));}
   await waitReady(page);await images(page);await page.screenshot({path:path.join(output,game+'-image-cards.png'),fullPage:true});await page.evaluate(()=>leaveCurrentRoom());
  }
  report.imageGames=['blackjack','fourKnife','fishingCard','dmd','love','alchemy','tomb'];
  // Native Bot turn fixture: two draws then duplicate/bust, with visible intermediate card faces.
  await page.evaluate(()=>startSingleWebGame('dmd'));const id=await page.evaluate(()=>getEffectiveUser().id),g=dmd.singleGames.get(id);
  g.status='playing';g.current=0;g.pending=null;g.forcedDraws=0;g.board=[{suit:'C',value:2}];g.deck=[{suit:'Y',value:2},{suit:'Y',value:3},{suit:'B',value:2}];
  const responsePromise=page.waitForResponse(r=>r.url().includes('/api/dmd/single/action'));
  const actionPromise=page.evaluate(()=>execWebGameAction('dmd','bank'));const data=await(await responsePromise).json();assert.ok(data.botReplay.length>=1);
  await page.locator('.bot-replay-notice').waitFor();const visibleAt=Date.now();assert.equal(await page.getByRole('button',{name:'继续抽牌',exact:true}).isDisabled(),true);
  await page.waitForTimeout(1050);assert.equal(await page.evaluate(()=>webActionPending),true);
  await actionPromise;const elapsed=Date.now()-visibleAt;assert.ok(elapsed>=data.botReplay.length*1450,JSON.stringify({elapsed,frames:data.botReplay.length}));
  await waitReady(page);report.botFrames=data.botReplay.length;report.observationMs=elapsed;report.minimumPerFrameMs=1500;
  // Leaving mid-replay must not return to the old game when its sleep finishes.
  g.status='playing';g.current=0;g.pending=null;g.board=[{suit:'C',value:2}];g.deck=[{suit:'Y',value:2},{suit:'Y',value:3},{suit:'B',value:2}];
  await page.evaluate(()=>{void execWebGameAction('dmd','bank');});await page.locator('.bot-replay-notice').waitFor();await page.evaluate(()=>leaveCurrentRoom());await page.evaluate(()=>startSingleFourKnifeGame());await page.waitForTimeout(1700);
  assert.equal(await page.evaluate(()=>isSingleFourKnifeActive),true);assert.match(await page.locator('#stage-room-title').textContent(),/四只刀/);report.replayCancellation=true;
  await page.evaluate(()=>leaveCurrentRoom());
  await page.locator('#quick-single-game-select').selectOption('bounty');await page.locator('#bounty-lobby-modal').waitFor({state:'visible'});await page.waitForFunction(()=>!!bountyLobbyState);
  await page.locator('#bounty-new-hunter-name').fill('大厅测试');await page.getByRole('button',{name:'免费新建猎人',exact:true}).click();await page.waitForFunction(()=>bountyLobbyState.hunters.some(h=>h.name==='大厅测试'));
  await page.locator('#bounty-lobby-modal').getByRole('button',{name:'武器',exact:true}).click();await page.locator('[data-op="配装"][data-id="colt-saa"]').click();await page.waitForFunction(()=>bountyLobbyState.coins===999965);
  await page.locator('#bounty-lobby-modal').getByRole('button',{name:'技能',exact:true}).click();await page.locator('[data-op="技能"][data-id="necromancer"]').click();await page.waitForFunction(()=>bountyLobbyState.hunters.find(h=>h.id===bountyLobbyState.selected).traits.includes('necromancer'));
  await page.screenshot({path:path.join(output,'bounty-lobby-shop.png'),fullPage:true});await page.getByRole('button',{name:'进入单排练习猎场',exact:true}).click();await page.locator('#bounty-submit').waitFor();
  assert.equal(bounty.singleGames.get(id).players[0].traits.includes('necromancer'),true);report.bountyLobby=true;
  const mobile=await browser.newPage({viewport:{width:360,height:844},isMobile:true,hasTouch:true});mobile.on('pageerror',e=>errors.push(e.message));await mobile.goto(base+'/estate/');await mobile.getByRole('button',{name:'🎮 暂不登录，直接以访客身份畅玩桌游',exact:true}).click();await mobile.evaluate(()=>openBountyLobby());
  await mobile.locator('#bounty-lobby-modal').getByRole('button',{name:'武器',exact:true}).click();
  const bounds=await mobile.locator('.bounty-lobby-panel').evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth}));assert.ok(bounds.scroll<=bounds.width+2,JSON.stringify(bounds));report.mobileLobby=bounds;
  await mobile.screenshot({path:path.join(output,'bounty-lobby-mobile-360.png'),fullPage:true});assert.deepEqual(errors,[]);report.pageErrors=errors;
  fs.writeFileSync(path.join(output,'feedback-browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
 }finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
