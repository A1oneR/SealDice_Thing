'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'estate-leisure-pvp-'));process.env.AFF_ESTATE_DATA_DIR=dataDir;
const {chromium}=require('C:/Users/11209/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const {server,estateProfiles}=require('../renderer/server'),{createRulesRuntime}=require('../renderer/source_rules_runtime');
const output=path.join(__dirname,'../tmp/休闲模块与经济入口-20261010');
async function main(){let browser;await new Promise(r=>server.listen(0,'127.0.0.1',r));const errors=[],report={};try{
 const base='http://127.0.0.1:'+server.address().port,r=createRulesRuntime();browser=await chromium.launch({channel:'msedge',headless:true});
 const profiles=[],pages=[];for(let i=0;i<2;i++){
  const p=r.seedProfile({id:'leisure-pvp-'+i,name:'联机测试'+i},{coins:100000,syncVersion:1});profiles.push(p);
  await fetch(base+'/api/estate/ticket',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({playerId:p.id,playerName:p.name,code:'45678'+i,profile:p})});
  const page=await (await browser.newContext({viewport:{width:1280,height:900}})).newPage();pages.push(page);page.on('pageerror',e=>errors.push(e.message));await page.goto(base+'/estate/');await page.locator('#login-name').fill(p.name);await page.locator('#login-code').fill('45678'+i);await page.locator('#btn-login-submit').click();await page.waitForFunction(()=>estateConsole.getState()?.leisure);await page.locator('[data-view="view-leisure"]').click();
 }
 const select=async(page,tab)=>page.locator('[data-leisure-tab="'+tab+'"]').click();
 const waitRoom=async(page,status)=>page.waitForFunction(value=>estateConsole.getState().leisure.farkle.farkleTable.status===value,status);
 const a=pages[0],b=pages[1];await select(a,'farkle');await select(b,'farkle');await a.getByRole('button',{name:'新建联机房间',exact:true}).click();await waitRoom(a,'waiting');
 const code=await a.evaluate(()=>estateConsole.getState().leisure.activeRooms.farkle.slice(9));await b.locator('#leisure-room-code').fill(code);await b.getByRole('button',{name:'加入联机房间',exact:true}).click();await waitRoom(b,'waiting');
 assert.equal(estateProfiles.get(profiles[0].id).coins,99900);assert.equal(estateProfiles.get(profiles[1].id).coins,99900);
 await a.getByRole('button',{name:'开始双人对局',exact:true}).click();await waitRoom(a,'playing');await waitRoom(b,'playing');
 for(let turn=0;turn<3;turn++){
  const states=await Promise.all(pages.map(p=>p.evaluate(()=>estateConsole.getState().leisure.farkle.farkleTable)));const index=states.findIndex(s=>s.viewerTurn),actor=pages[index],other=pages[1-index];assert.ok(index>=0);
  assert.equal(await other.getByRole('button',{name:'投掷剩余骰子',exact:true}).isDisabled(),true);
  await actor.getByRole('button',{name:'投掷剩余骰子',exact:true}).click();await actor.waitForFunction(()=>{const s=estateConsole.getState().leisure.farkle.farkleTable;return s.phase==='rolled'||!s.viewerTurn;});
  if(await actor.evaluate(()=>estateConsole.getState().leisure.farkle.farkleTable.viewerTurn)){
   await actor.getByRole('button',{name:'选择建议的最高计分组合',exact:true}).click();assert.ok(await actor.locator('[data-die-index][data-selected="true"]').count()>0);await actor.getByRole('button',{name:'保留所选计分骰',exact:true}).click();await actor.waitForFunction(()=>estateConsole.getState().leisure.farkle.farkleTable.phase==='kept');await actor.getByRole('button',{name:'存分收手',exact:true}).click();
  }
  await other.waitForFunction(()=>estateConsole.getState().leisure.farkle.farkleTable.viewerTurn);await actor.waitForFunction(()=>!estateConsole.getState().leisure.farkle.farkleTable.viewerTurn);
 }
 await a.screenshot({path:path.join(output,'farkle-two-players.png')});report.farkleBothAccountsTurns=true;
 await select(a,'cthulhudle');await select(b,'cthulhudle');await a.getByRole('button',{name:'新建联机房间',exact:true}).click();await a.waitForFunction(()=>!!estateConsole.getState().leisure.activeRooms.cthulhudle);
 const ctCode=await a.evaluate(()=>estateConsole.getState().leisure.activeRooms.cthulhudle.slice(9));await b.locator('#leisure-room-code').fill(ctCode);await b.getByRole('button',{name:'加入联机房间',exact:true}).click();await b.waitForFunction(()=>!!estateConsole.getState().leisure.activeRooms.cthulhudle);
 const key=r.api.roomKey('cthulhudle','web-room-'+ctCode),world=JSON.parse(fs.readFileSync(path.join(dataDir,'estate_rules_world.json'))),room=JSON.parse(world.storage[key]);const target=r.api.CTHULHU_ENTITIES.find(e=>e.id===room.targetId),wrong=r.api.CTHULHU_ENTITIES.find(e=>e.id!==room.targetId);
 await a.locator('#leisure-cthulhu-guess').fill(wrong.name_cn);await a.getByRole('button',{name:'提交猜测',exact:true}).click();await b.waitForFunction(()=>estateConsole.getState().leisure.cthulhudle.cthulhudleScene.guesses.length===1);
 await b.locator('#leisure-cthulhu-guess').fill(target.name_cn);await b.getByRole('button',{name:'提交猜测',exact:true}).click();await b.waitForFunction(()=>estateConsole.getState().leisure.cthulhudle.cthulhudleScene.isWin);await a.waitForFunction(()=>estateConsole.getState().leisure.cthulhudle.cthulhudleScene.isWin);
 assert.equal(estateProfiles.get(profiles[0].id).affection,2);assert.equal(estateProfiles.get(profiles[1].id).coins,99960);await b.screenshot({path:path.join(output,'cthulhu-coop-result.png')});report.cthulhuSharedCluesAndWinner=true;
 // Private work and fish records do not become room-shared state.
 await select(a,'work');await a.getByRole('button',{name:'专家数独',exact:true}).click();await a.waitForFunction(()=>estateConsole.getState().leisure.work.workScene.type==='expertSudoku');assert.equal(await b.evaluate(()=>estateConsole.getState().leisure.work.workScene.mode),'menu');report.privatePuzzleIsolation=true;
 // A bot turn is shown as separate snapshots with 1.5 seconds between each.
 const c=await (await browser.newContext()).newPage(),botProfile=r.seedProfile({id:'leisure-bot',name:'机器人测试'},{coins:100000,syncVersion:1});c.on('pageerror',e=>errors.push(e.message));await fetch(base+'/api/estate/ticket',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({playerId:botProfile.id,playerName:botProfile.name,code:'456789',profile:botProfile})});await c.goto(base+'/estate/');await c.locator('#login-name').fill(botProfile.name);await c.locator('#login-code').fill('456789');await c.locator('#btn-login-submit').click();await c.waitForFunction(()=>estateConsole.getState()?.leisure);await c.locator('[data-view="view-leisure"]').click();await select(c,'farkle');
 await c.evaluate(()=>{window.__botFrames=[];const node=document.getElementById('leisure-text');new MutationObserver(()=>{const text=node.textContent;window.__botFrames.push({time:performance.now(),text});}).observe(node,{childList:true});});
 let found=false;for(let step=0;step<10&&!found;step++){
  let response;const action=c.waitForResponse(r=>r.url().endsWith('/api/estate/command'));
  if(step===0)await c.getByRole('button',{name:'开始人机对局',exact:true}).click();else{const state=await c.evaluate(()=>estateConsole.getState().leisure.farkle.farkleTable);if(state.phase==='turn')await c.getByRole('button',{name:'投掷剩余骰子',exact:true}).click();else if(state.phase==='rolled'){await c.getByRole('button',{name:'选择建议的最高计分组合',exact:true}).click();await c.getByRole('button',{name:'保留所选计分骰',exact:true}).click();}else await c.getByRole('button',{name:'存分收手',exact:true}).click();}
  response=await(await action).json();if(response.replay?.length>=2){await c.waitForFunction(()=>!document.querySelector('[data-leisure-tab="work"]').disabled);const frames=await c.evaluate(()=>window.__botFrames);const start=frames.findIndex(f=>f.text.includes(response.replay[0].lines.join('\n')));assert.ok(start>=0);assert.ok(frames[start+1].time-frames[start].time>=1400);report.botReplayIntervals=frames.slice(start,start+response.replay.length).map((f,i,arr)=>i?Math.round(f.time-arr[i-1].time):0);found=true;}else await c.waitForFunction(()=>!document.querySelector('[data-leisure-tab="work"]').disabled);
 }
 assert.ok(found,'A real bot turn must be replayed');report.botPlayback=true;assert.deepEqual(errors,[]);report.pageErrors=errors;fs.writeFileSync(path.join(output,'multiplayer-browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
 }finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));const abs=path.resolve(dataDir);assert.ok(abs.startsWith(path.resolve(os.tmpdir())+path.sep));fs.rmSync(abs,{recursive:true,force:true});}}
main().catch(e=>{console.error(e);process.exitCode=1;});
