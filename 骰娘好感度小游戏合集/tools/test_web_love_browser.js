'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'codex-love-browser-'));
const {chromium}=require('C:/Users/11209/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const {server}=require('../renderer/server');const engine=require('../renderer/love_engine');
const output=path.join(__dirname,'../tmp/web-tabletop-validation-20261009');fs.mkdirSync(output,{recursive:true});
async function main(){let browser;const errors=[];await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));try{
  browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage({viewport:{width:1440,height:1000}});page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:'+server.address().port+'/estate/');
 // Turn/action coverage runs without display delays; the feedback browser suite measures the real 1500ms replay separately.
 await page.evaluate(()=>{showBotReplay=async()=>{};});await page.getByRole('button',{name:'🎮 暂不登录，直接以访客身份畅玩桌游',exact:true}).click();await page.locator('[data-view="view-lobby"]').click();
  let response=page.waitForResponse(r=>r.url().includes('/api/love/single/state'));await page.locator('select').filter({has:page.locator('option[value="love"]')}).first().selectOption('love');
  let state=(await(await response).json()).state;const game=engine.singleGames.get(state.ownerId);let steps=0,reveals=0,rounds=0;
  while(game.status==='playing'&&steps++<500){
    let button;
    if(game.phase==='reveal'){button='锁定我的公开牌与宣告';reveals++;await page.locator('#love-reveal-option').waitFor();assert.ok(await page.locator('#love-reveal-option option').count()>0);}
    else if(game.phase==='round_result'){button='确认结果，开始下一轮';rounds++;}
    else if(game.phase==='reveal_confirm')button='确认双方同步公开';
    else button='跟注';
    const [r]=await Promise.all([page.waitForResponse(r=>r.url().includes('/api/love/single/action')),page.getByRole('button',{name:button,exact:true}).click()]);
    const result=await r.json();assert.equal(result.ok,true);state=result.state;
    if(reveals===1)await page.screenshot({path:path.join(output,'love-reveal-and-bet.png'),fullPage:true});
  }
  assert.equal(game.status,'finished');assert.ok(reveals>0);assert.ok(rounds>0);await page.screenshot({path:path.join(output,'love-complete-match.png'),fullPage:true});
  await page.locator('[data-view="view-lobby"]').click();await page.getByRole('button',{name:'➕ 创建新房间',exact:true}).click();await page.locator('#cr-game').selectOption('love');
  await page.waitForFunction(()=>document.getElementById('cr-fee').value==='100');assert.equal(await page.locator('#cr-max').inputValue(),'2');assert.equal(await page.locator('#cr-max').isDisabled(),true);
  response=page.waitForResponse(r=>r.url().includes('/api/room/create'));await page.getByRole('button',{name:'🚀 立即创建房间',exact:true}).click();assert.equal((await(await response).json()).room.maxPlayers,2);
  response=page.waitForResponse(r=>r.url().includes('/api/room/action'));await page.getByRole('button',{name:'开始牌局（空席补Bot）',exact:true}).click();assert.equal((await(await response).json()).state.players.length,2);
  assert.deepEqual(errors,[]);const report={steps,reveals,roundResults:rounds,fullMatch:'bet, private legal declaration, simultaneous reveal, second betting street, next round, pressure shuffle, final settlement',pageErrors:errors};fs.writeFileSync(path.join(output,'love-browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{await browser?.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}}
main().catch(e=>{console.error(e);process.exitCode=1;});
