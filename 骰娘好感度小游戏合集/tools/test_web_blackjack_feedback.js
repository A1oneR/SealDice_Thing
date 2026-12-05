'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'codex-bj-feedback-'));
const {chromium}=require('C:/Users/11209/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const {server}=require('../renderer/server'),engine=require('../renderer/blackjack_engine');
const output=path.join(__dirname,'../tmp/blackjack-feedback-validation-20261009');fs.mkdirSync(output,{recursive:true});
async function ready(page){await page.waitForFunction(()=>!legacyTabletopPending);}
async function action(page,button){const [res]=await Promise.all([page.waitForResponse(r=>r.url().includes('/api/blackjack/single/action')),button.click()]);assert.equal((await res.json()).ok,true);await ready(page);}
async function images(page){await page.waitForFunction(()=>[...document.querySelectorAll('.bj-trump-btn img')].every(i=>i.complete&&i.naturalWidth>0));}
async function main(){let browser;const errors=[],report={};await new Promise(r=>server.listen(0,'127.0.0.1',r));try{
 browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage({viewport:{width:1440,height:1000}});page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:'+server.address().port+'/estate/');await page.getByRole('button',{name:'🎮 暂不登录，直接以访客身份畅玩桌游',exact:true}).click();await page.evaluate(()=>startSingleBlackjackGame());
 const id=await page.evaluate(()=>getEffectiveUser().id),g=engine.singlePlayerGames.get(id);
 // Conserved deterministic deck: first Bot action is a shield, then it draws until standing.
 g.p1.hand=[10,8];g.p2.hand=[1,2];g.p1.trumps=[];g.p2.trumps=['护盾'];g.deck=[3,4,5,6,7,9,11];g.p1.stand=g.p2.stand=g.p1.busted=g.p2.busted=false;g.phase='playing';g.buffs=[];
 await page.evaluate(()=>startSingleBlackjackGame());await action(page,page.getByRole('button',{name:/停牌保持/}));
 assert.equal(g.phase,'playing');assert.equal(g.p1.stand,true);assert.equal(g.p2.hand.length,2);assert.equal(g.buffs[0].id,'护盾');
 assert.equal(await page.getByRole('button',{name:/停牌/}).isEnabled(),true,'must be able to stand again after Bot plays a trump');
 let continued=0;while(g.phase==='playing'&&continued<8){await action(page,page.getByRole('button',{name:/停牌/}));continued++;}
 assert.equal(g.phase,'settled');assert.ok(continued>1);report.repeatedStand={continued,settled:true};
 await action(page,page.getByRole('button',{name:/开启下一回合/}));g.p1.trumps=['护盾','退回','护盾'];g.phase='playing';g.buffs=[];g.p1.stand=false;g.p1.lastDrawn=g.p1.hand[1];await page.evaluate(()=>startSingleBlackjackGame());await images(page);
 let trumpRequests=0;page.on('request',r=>{if(r.url().includes('/api/blackjack/single/action')&&r.postDataJSON()?.action==='play_trump')trumpRequests++;});
 await page.locator('.bj-trump-btn').first().click();assert.equal(trumpRequests,0);assert.equal(g.p1.trumps.length,3);
 assert.equal(await page.locator('#bj-trump-description').textContent(),engine.TRUMPS['护盾'][1]);assert.ok(await page.locator('#bj-use-trump').isEnabled());
 const cardSize=await page.locator('.bj-trump-btn img').first().evaluate(el=>({width:el.clientWidth,height:el.clientHeight}));assert.ok(cardSize.width<=48&&cardSize.height<=66);report.cardSize=cardSize;
 await page.screenshot({path:path.join(output,'blackjack-trump-details-desktop.png'),fullPage:true});
 const botBefore=g.p2.hand.slice();await action(page,page.locator('#bj-use-trump'));assert.equal(trumpRequests,1);assert.equal(g.p1.trumps.filter(n=>n==='护盾').length,1);assert.deepEqual(g.p2.hand,botBefore,'trump use must not trigger Bot turn');
 await page.locator('.bj-trump-btn').filter({has:page.locator('img[alt="退回"]')}).click();await action(page,page.locator('#bj-use-trump'));assert.equal(await page.locator('#bj-trump-description').count(),0,'consumed selection is cleared');
 report.selectThenUse=true;report.duplicateCardConsumedOnce=true;
 g.p1.trumps=['护盾'];g.phase='settled';await page.evaluate(()=>startSingleBlackjackGame());await page.locator('.bj-trump-btn').first().click();assert.equal(await page.locator('#bj-use-trump').isEnabled(),false);report.settledUseBlocked=true;
 g.phase='playing';g.p1.trumps=['护盾攻击+','护盾'];g.buffs=[];await page.evaluate(()=>startSingleBlackjackGame());await page.locator('.bj-trump-btn').first().click();await actionFailure(page);assert.ok(await page.locator('#bj-use-trump').isEnabled(),'failed play must release pending guard');
 report.failedUseRecovers=true;report.mobile=[];
 for(const width of [360,390]){await page.setViewportSize({width,height:844});await page.locator('.bj-trump-btn').last().click();await images(page);const bounds=await page.locator('#stage-game-surface').evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth}));assert.ok(bounds.scroll<=bounds.width+2,JSON.stringify(bounds));const font=await page.locator('#bj-trump-description').evaluate(el=>parseFloat(getComputedStyle(el).fontSize));assert.ok(font>=15);report.mobile.push({viewport:width,...bounds,descriptionFont:font});await page.locator('#bj-trump-detail').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(output,'blackjack-trump-details-mobile-'+width+'.png')});}
 await page.evaluate(()=>leaveCurrentRoom());assert.equal(await page.evaluate(()=>blackjackTrumpSelection),null);report.leaveClearsSelection=true;
 assert.deepEqual(errors,[]);report.pageErrors=errors;fs.writeFileSync(path.join(output,'blackjack-feedback-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
 }finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
}
async function actionFailure(page){const [res]=await Promise.all([page.waitForResponse(r=>r.url().includes('/api/blackjack/single/action')),page.locator('#bj-use-trump').click()]);assert.equal(res.status(),400);await ready(page);}
main().catch(e=>{console.error(e);process.exitCode=1;});
