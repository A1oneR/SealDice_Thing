'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'codex-fishing-display-'));
const {chromium}=require('C:/Users/11209/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const {server}=require('../renderer/server'),engine=require('../renderer/fishingcard_engine');
const output=path.join(__dirname,'../tmp/fishing-display-validation-20261009');fs.mkdirSync(output,{recursive:true});
async function images(page){await page.waitForFunction(()=>[...document.querySelectorAll('#stage-game-surface .tabletop-card-img')].every(img=>img.complete&&img.naturalWidth>0));}
async function action(page,name){const [res]=await Promise.all([page.waitForResponse(r=>r.url().includes('/api/fishingCard/single/action')),page.getByRole('button',{name,exact:true}).click()]);assert.equal((await res.json()).ok,true);await page.waitForFunction(()=>!webActionPending);}
async function main(){let browser;const errors=[],report={};await new Promise(r=>server.listen(0,'127.0.0.1',r));try{
 browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage({viewport:{width:1440,height:1000}});page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:'+server.address().port+'/estate/');await page.getByRole('button',{name:'🎮 暂不登录，直接以访客身份畅玩桌游',exact:true}).click();
 // This case verifies display/interaction; the feedback suite separately measures production replay timing.
 await page.evaluate(()=>{showBotReplay=async()=>{};return startSingleWebGame('fishingCard');});const id=await page.evaluate(()=>getEffectiveUser().id),g=engine.singleGames.get(id);
 // Construct a conserved 56-card fixture using the actual shuffled deck.
 const all=[...g.drawPile,...g.publicPool,...g.players.flatMap(p=>[...p.hand,...p.scoreArea])];
 const take=text=>{const i=all.findIndex(c=>c.text===text);assert.ok(i>=0);return all.splice(i,1)[0];};
 for(const p of g.players){p.hand=[];p.scoreArea=[];}
 g.publicPool=['黑马','黑卒','红炮','黑将','红相','红帅','红仕','黑将','红伡','黑士','黑包','红兵'].map(take);
 g.players[0].hand=['红帅','红兵','黑象','黑车','红㐷'].map(take);
 g.players[1].scoreArea=['红相','黑象'].map(take);
 for(const p of g.players.slice(1))p.hand=Array.from({length:5},()=>all.shift());
 g.drawPile=all;g.turn=0;g.current=0;g.status='playing';g.phase='action';g.scent=null;
 const beforeOrder=g.publicPool.map(c=>c.id);
 await page.evaluate(()=>execWebGameAction('fishingCard','step_bots'));await images(page);
 const groups=await page.locator('#fishing-public-pool [data-fishing-pair]').evaluateAll(els=>els.map(el=>el.dataset.fishingPair));
 assert.deepEqual(groups,['帅/将','仕/士','相/象','伡/车','㐷/马','炮/包','兵/卒']);
 assert.deepEqual(await page.locator('#fishing-public-pool [data-fishing-pair="帅/将"] img').evaluateAll(els=>els.map(el=>el.alt)),['红帅','黑将','黑将']);
 assert.deepEqual(g.publicPool.map(c=>c.id),beforeOrder,'display grouping must not reorder the actual pool');
 assert.equal(await page.locator('#fishing-captured-cards [data-player-id="'+g.players[1].id+'"] img').count(),2);
 assert.equal(await page.locator('#fishing-captured-cards [data-player-id="'+id+'"] img').count(),0);
 await action(page,'吃牌');await images(page);
 assert.equal(await page.locator('#fishing-captured-cards [data-player-id="'+id+'"] img').count(),2);
 assert.deepEqual(await page.locator('#fishing-captured-cards [data-player-id="'+id+'"] img').evaluateAll(els=>els.map(el=>el.alt)),['红帅','黑将']);
 assert.equal(g.publicPool.filter(c=>c.text==='黑将').length,1);
 await page.screenshot({path:path.join(output,'fishing-eaten-and-grouped-desktop.png'),fullPage:true});
 await action(page,'手动摸牌（第二次翻牌）');await images(page);
 for(const p of g.players)assert.equal(await page.locator('#fishing-captured-cards [data-player-id="'+p.id+'"] img').count(),p.scoreArea.length);
 assert.equal([...g.drawPile,...g.publicPool,...g.players.flatMap(p=>[...p.hand,...p.scoreArea])].length,56);
 // Observer sees public captures, without receiving any opponent hand faces.
 const safe=engine.sanitizeForClient(g,'observer');assert.ok(safe.players.every(p=>p.hand.every(c=>c===null)));assert.ok(safe.players.some(p=>p.eaten.length));
 g.status='finished';await page.evaluate(()=>execWebGameAction('fishingCard','step_bots'));await images(page);
 assert.equal(await page.locator('#fishing-captured-cards [data-player-id="'+id+'"] img').count(),g.players[0].scoreArea.length);
 const mobile=[];for(const width of [360,390]){await page.setViewportSize({width,height:844});await images(page);const bounds=await page.locator('#stage-game-surface').evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth}));assert.ok(bounds.scroll<=bounds.width+2,JSON.stringify(bounds));mobile.push({width,...bounds});await page.screenshot({path:path.join(output,'fishing-eaten-mobile-'+width+'.png'),fullPage:true});}
 const {resolveCard}=require('../renderer/tabletop_card_images');assert.equal(resolveCard(new URLSearchParams({game:'fishingCard',name:'卒',color:'black'})).card.point,8);
 assert.deepEqual(errors,[]);Object.assign(report,{groups,eatenCounts:g.players.map(p=>({name:p.name,count:p.scoreArea.length})),eatAndDraw:true,publicOrderPreserved:true,observerHandsHidden:true,finishedCapturesVisible:true,mobile,pageErrors:errors});
 fs.writeFileSync(path.join(output,'fishing-display-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
 }finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));}}
main().catch(error=>{console.error(error);process.exitCode=1;});
