'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'codex-alchemy-browser-'));
const {chromium}=require('C:/Users/11209/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'),{server}=require('../renderer/server'),engine=require('../renderer/alchemy_engine');
const output=path.join(__dirname,'../tmp/web-tabletop-validation-20261009');fs.mkdirSync(output,{recursive:true});
async function main(){let browser;const errors=[];await new Promise(r=>server.listen(0,'127.0.0.1',r));try{
  browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage({viewport:{width:1440,height:1000}});page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+server.address().port+'/estate/');
 // Turn/action coverage runs without display delays; the feedback browser suite measures the real 1500ms replay separately.
 await page.evaluate(()=>{showBotReplay=async()=>{};});
  await page.getByRole('button',{name:'🎮 暂不登录，直接以访客身份畅玩桌游',exact:true}).click();await page.locator('[data-view="view-lobby"]').click();let response=page.waitForResponse(r=>r.url().includes('/api/alchemy/single/state'));
  await page.locator('select').filter({has:page.locator('option[value="alchemy"]')}).first().selectOption('alchemy');const state=(await(await response).json()).state,g=engine.singleGames.get(state.ownerId);let steps=0,magics=0,collections=0;
  while(g.status==='playing'&&steps++<160){const me=g.players.find(p=>p.id===g.ownerId),magic=me.hand.findIndex(c=>c.type==='MAGIC');let button;
    if(magic>=0&&magics<8){button=page.locator('#alchemy-hand [data-magic-index="'+(magic+1)+'"]');magics++;}
    else{const first=me.hand.find(c=>c.type==='ELEMENT'&&c.attr!=='CONSERVATION');
      if(first){for(let i=0;i<me.hand.length;i++)if(me.hand[i].type==='ELEMENT'&&(me.hand[i].attr===first.attr||me.hand[i].attr==='CONSERVATION'))await page.locator('#alchemy-hand input[value="'+(i+1)+'"]').check();button=page.getByRole('button',{name:'收集所选元素',exact:true});collections++;}
      else button=page.getByRole('button',{name:'结束回合并补牌',exact:true});}
    const [r]=await Promise.all([page.waitForResponse(r=>r.url().includes('/api/alchemy/single/action')),button.click()]);assert.equal((await r.json()).ok,true);
  }
  assert.equal(g.status,'finished');assert.ok(collections>0);await page.screenshot({path:path.join(output,'alchemy-complete-game.png'),fullPage:true});assert.deepEqual(errors,[]);
  const report={steps,collections,magics,fullGame:'element selection, magic use, pool, bot turns, twelve rounds, settlement',pageErrors:errors};fs.writeFileSync(path.join(output,'alchemy-browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));}}
main().catch(e=>{console.error(e);process.exitCode=1;});
