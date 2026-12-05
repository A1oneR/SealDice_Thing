'use strict';
const fs=require('node:fs'), path=require('node:path'), os=require('node:os'), assert=require('node:assert/strict');
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'codex-auction-browser-'));
const { chromium }=require('C:/Users/11209/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const {server}=require('../renderer/server');
const engine=require('../renderer/auction_engine');
const output=path.join(__dirname,'../tmp/web-tabletop-validation-20261009'); fs.mkdirSync(output,{recursive:true});
async function main(){
  let browser; const errors=[]; await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    browser=await chromium.launch({channel:'msedge',headless:true});
    const page=await browser.newPage({viewport:{width:1440,height:1000}}); page.on('pageerror',e=>errors.push(e.message));
    await page.goto('http://127.0.0.1:'+server.address().port+'/estate/');
 // Turn/action coverage runs without display delays; the feedback browser suite measures the real 1500ms replay separately.
 await page.evaluate(()=>{showBotReplay=async()=>{};});
    await page.getByRole('button',{name:'🎮 暂不登录，直接以访客身份畅玩桌游',exact:true}).click();
    await page.locator('[data-view="view-lobby"]').click();
    let response=page.waitForResponse(r=>r.url().includes('/api/auction/single/state'));
    await page.locator('select').filter({has:page.locator('option[value="auction"]')}).first().selectOption('auction');
    let state=(await(await response).json()).state;
    assert.equal(state.players.filter(p=>p.isBot).length,3);
    await page.locator('#auction-assistant').waitFor(); assert.equal(await page.locator('#auction-assistant option').count(),11);
    assert.equal(await page.locator('[data-cell]').count(),120);
    // Exercise all assistant choices through actual form controls and responses.
    for(const helper of engine.assistants){
      await page.locator('#auction-assistant').selectOption(helper.name);
      response=page.waitForResponse(r=>r.url().includes('/api/auction/single/action'));
      await page.getByRole('button',{name:'按所选助手和场地重开练习',exact:true}).click();
      const result=await(await response).json(); assert.equal(result.ok,true); assert.equal(result.state.assistant.name,helper.name); state=result.state;
    }
    // Complete all five rounds with equal sealed bids, then a sixth-round tiebreak.
    const g=engine.singleGames.get(state.ownerId);
    await page.screenshot({path:path.join(output,'auction-before-tool.png'),fullPage:true});
    const [toolResponse] = await Promise.all([page.waitForResponse(r=>r.url().includes('/api/auction/single/action')), page.locator('#stage-game-surface [data-tool]').first().click({timeout:10000})]);
    const toolResult=await toolResponse.json(); assert.equal(toolResult.ok,true); assert.equal(toolResult.state.tools.length,1); state=toolResult.state;
    response=page.waitForResponse(r=>r.url().includes('/api/auction/single/action'));
    await page.getByRole('button',{name:'发动助手技能',exact:true}).click();
    assert.equal((await(await response).json()).ok,true);
    for(let round=1;round<=6;round++){
      assert.equal(g.round,round);
      for(const bot of g.players.filter(p=>p.isBot)){bot.active=true;bot.bid=100000;bot.confirmedRound=round;bot.submittedRound=round;}
      if(round===1){
        const cell=state.cells.find(c=>!c.revealed).label;
        response=page.waitForResponse(r=>r.url().includes('/api/auction/single/action'));
        await page.locator('[data-cell="'+cell+'"]').click();
        assert.equal((await(await response).json()).state.personalExploreUsed,true);
      }
      await page.locator('#auction-bid').fill(round===6?'110000':'100000');
      response=page.waitForResponse(r=>r.url().includes('/api/auction/single/action'));
      await page.getByRole('button',{name:'提交我的暗标',exact:true}).click();
      const result=await(await response).json(); assert.equal(result.ok,true); state=result.state;
      if(round<6) assert.equal(state.round,round+1); else assert.equal(state.status,'finished');
    }
    await page.screenshot({path:path.join(output,'auction-fog-and-settlement.png'),fullPage:true});
    await page.locator('[data-view="view-lobby"]').click();
    await page.getByRole('button',{name:'➕ 创建新房间',exact:true}).click();
    await page.locator('#cr-game').selectOption('auction'); await page.waitForFunction(()=>document.getElementById('cr-fee').value==='0');
    await page.locator('#cr-mode').selectOption(engine.venues[1].name);
    response=page.waitForResponse(r=>r.url().includes('/api/room/create'));
    await page.getByRole('button',{name:'🚀 立即创建房间',exact:true}).click(); const created=await(await response).json();
    assert.equal(created.room.entryFee,0); assert.equal(created.room.maxPlayers,8);
    await page.locator('#auction-assistant').selectOption('玛丽亚');
    response=page.waitForResponse(r=>r.url().includes('/api/room/action'));
    await page.getByRole('button',{name:'选择我的助手',exact:true}).click(); assert.equal((await(await response).json()).ok,true);
    response=page.waitForResponse(r=>r.url().includes('/api/room/action'));
    await page.getByRole('button',{name:'开始竞拍并补齐Bot',exact:true}).click(); const started=await(await response).json();
    assert.equal(started.state.assistant.name,'玛丽亚'); assert.equal(started.state.selectedVenue,engine.venues[1].name);
    await page.locator('#auction-bid').fill('200000');
    response=page.waitForResponse(r=>r.url().includes('/api/room/action'));
    await page.getByRole('button',{name:'提交我的暗标',exact:true}).click(); const bid=await(await response).json();
    assert.equal(bid.state.ownConfirmed,false); assert.equal(bid.state.round,1);
    response=page.waitForResponse(r=>r.url().includes('/api/room/action'));
    await page.getByRole('button',{name:'确认本轮暗标',exact:true}).click(); const confirmed=await(await response).json(); assert.equal(confirmed.ok,true);
    await page.screenshot({path:path.join(output,'auction-multiplayer-dark-bid.png'),fullPage:true});
    assert.deepEqual(errors,[]);
    const report={assistants:11,cells:120,fullPractice:'five rounds plus sixth-round tiebreak',multiplayer:'free admission, choose assistant and venue, sealed bid, explicit confirmation',pageErrors:errors};
    fs.writeFileSync(path.join(output,'auction-browser-report.json'),JSON.stringify(report,null,2)); console.log(JSON.stringify(report));
  } finally {await browser?.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
