'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'codex-dmd-browser-'));
const {chromium}=require('C:/Users/11209/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const {server}=require('../renderer/server');const engine=require('../renderer/dmd_engine');
const output=path.join(__dirname,'../tmp/web-tabletop-validation-20261009');fs.mkdirSync(output,{recursive:true});
async function main(){let browser;const errors=[];await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
    browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage({viewport:{width:1440,height:1000}});page.on('pageerror',e=>errors.push(e.message));
    await page.goto('http://127.0.0.1:'+server.address().port+'/estate/');
 // Turn/action coverage runs without display delays; the feedback browser suite measures the real 1500ms replay separately.
 await page.evaluate(()=>{showBotReplay=async()=>{};});await page.getByRole('button',{name:'🎮 暂不登录，直接以访客身份畅玩桌游',exact:true}).click();await page.locator('[data-view="view-lobby"]').click();
    let response=page.waitForResponse(r=>r.url().includes('/api/dmd/single/state'));
    await page.locator('select').filter({has:page.locator('option[value="dmd"]')}).first().selectOption('dmd');
    const state=(await(await response).json()).state;const game=engine.singleGames.get(state.ownerId);assert.equal(game.players.length,2);
    // A reproducible mandatory-effect fixture, while all interaction stays in DOM.
    const codes=['Y2','M2'];const chosen=codes.map(code=>{const i=game.deck.findIndex(c=>c.suit===code[0]&&c.value===Number(code[1]));return game.deck.splice(i,1)[0];});game.deck.unshift(...chosen);
    for(let i=0;i<2;i++){
      response=page.waitForResponse(r=>r.url().includes('/api/dmd/single/action'));await page.getByRole('button',{name:'继续抽牌',exact:true}).click();assert.equal((await(await response).json()).ok,true);
    }
    await page.getByText('必须处理：美人鱼',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'继续抽牌',exact:true}).isDisabled(),true);assert.equal(await page.getByRole('button',{name:'收手保存战利品',exact:true}).isDisabled(),true);
    response=page.waitForResponse(r=>r.url().includes('/api/dmd/single/action'));await page.getByRole('button',{name:'1. 钥匙 2',exact:true}).click();assert.equal((await(await response).json()).ok,true);
    assert.equal(await page.getByRole('button',{name:'收手保存战利品',exact:true}).isEnabled(),true);
    await page.screenshot({path:path.join(output,'dmd-mandatory-effect.png'),fullPage:true});
    let steps=0;
    while(game.status==='playing'&&steps++<160){
      response=page.waitForResponse(r=>r.url().includes('/api/dmd/single/action'));
      if(game.pending){await page.locator('#stage-game-surface button').first().click();}
      else if(game.board.length>=2&&!game.forcedDraws){await page.getByRole('button',{name:'收手保存战利品',exact:true}).click();}
      else{await page.getByRole('button',{name:'继续抽牌',exact:true}).click();}
      assert.equal((await(await response).json()).ok,true);
    }
    assert.equal(game.status,'finished');await page.screenshot({path:path.join(output,'dmd-complete-game.png'),fullPage:true});
    await page.locator('[data-view="view-lobby"]').click();await page.getByRole('button',{name:'➕ 创建新房间',exact:true}).click();await page.locator('#cr-game').selectOption('dmd');
    await page.waitForFunction(()=>document.getElementById('cr-fee').value==='100');assert.equal(await page.locator('#cr-max').getAttribute('max'),'6');
    response=page.waitForResponse(r=>r.url().includes('/api/room/create'));await page.getByRole('button',{name:'🚀 立即创建房间',exact:true}).click();assert.equal((await(await response).json()).room.entryFee,100);
    response=page.waitForResponse(r=>r.url().includes('/api/room/action'));await page.getByRole('button',{name:'补齐Bot并开始',exact:true}).click();const start=await(await response).json();assert.equal(start.ok,true);assert.equal(start.state.players.length,4);
    assert.deepEqual(errors,[]);const report={mandatoryEffect:'draw mermaid, enforce option, resume bank',fullGameSteps:steps,multiplayer:'create, source fee, source seat cap, bots, start',pageErrors:errors};fs.writeFileSync(path.join(output,'dmd-browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
  }finally{await browser?.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}}
main().catch(e=>{console.error(e);process.exitCode=1;});
