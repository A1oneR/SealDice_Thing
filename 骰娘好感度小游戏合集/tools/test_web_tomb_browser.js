'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'codex-tomb-browser-'));
const {chromium}=require('C:/Users/11209/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'),{server}=require('../renderer/server'),engine=require('../renderer/tomb_engine');const output=path.join(__dirname,'../tmp/web-tabletop-validation-20261009');fs.mkdirSync(output,{recursive:true});
async function main(){let browser;const errors=[];await new Promise(r=>server.listen(0,'127.0.0.1',r));try{
  browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage({viewport:{width:1440,height:1000}});page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+server.address().port+'/estate/');
 // Turn/action coverage runs without display delays; the feedback browser suite measures the real 1500ms replay separately.
 await page.evaluate(()=>{showBotReplay=async()=>{};});
  await page.getByRole('button',{name:'🎮 暂不登录，直接以访客身份畅玩桌游',exact:true}).click();await page.locator('[data-view="view-lobby"]').click();let response=page.waitForResponse(r=>r.url().includes('/api/tomb/single/state'));
  await page.locator('select').filter({has:page.locator('option[value="tomb"]')}).first().selectOption('tomb');await response;let modeReports=[];
  for(const mode of ['normal','durable']){
    if(mode==='durable'){response=page.waitForResponse(r=>r.url().includes('/api/tomb/single/action'));await page.locator('#tomb-mode').selectOption(mode);assert.equal((await(await response).json()).state.maxGames,4);}
    const g=[...engine.singleGames.values()][0];let picks=0,graves=0;
    while(g.status!=='finished'&&picks<40){
      const next=g.status==='between_games';const button=next?page.getByRole('button',{name:'开启下一墓',exact:true}):page.locator('#stage-game-surface [data-tomb-slot]').first();
      const [r]=await Promise.all([page.waitForResponse(r=>r.url().includes('/api/tomb/single/action')),button.click()]);const result=await r.json();assert.equal(result.ok,true);if(next)graves++;else picks++;
    }
    assert.equal(g.status,'finished');assert.equal(picks,mode==='durable'?32:8);assert.equal(graves,mode==='durable'?3:0);modeReports.push({mode,picks,nextGraves:graves});
    await page.screenshot({path:path.join(output,'tomb-'+mode+'-complete.png'),fullPage:true});
  }
  assert.deepEqual(errors,[]);const report={modeReports,pageErrors:errors};fs.writeFileSync(path.join(output,'tomb-browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));}}
main().catch(e=>{console.error(e);process.exitCode=1;});
