'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'codex-bj-visibility-'));
const {chromium}=require('C:/Users/11209/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const {server}=require('../renderer/server'),engine=require('../renderer/blackjack_engine');
const output=path.join(__dirname,'../tmp/blackjack-visibility-validation-20261009');fs.mkdirSync(output,{recursive:true});
async function main(){let browser;const errors=[],report={};await new Promise(r=>server.listen(0,'127.0.0.1',r));try{
 browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage({viewport:{width:1280,height:1000}});page.on('pageerror',e=>errors.push(e.message));const base='http://127.0.0.1:'+server.address().port;
 await page.goto(base+'/estate/');await page.getByRole('button',{name:'🎮 暂不登录，直接以访客身份畅玩桌游',exact:true}).click();await page.evaluate(()=>startSingleBlackjackGame());
 const id=await page.evaluate(()=>getEffectiveUser().id),g=engine.singlePlayerGames.get(id);g.p1.hand=[1,2];g.p2.hand=[3,4];g.deck=[5,6,7,8,9,10,11];g.p1.trumps=['护盾+'];g.p2.trumps=[];g.logs=[];
 await page.evaluate(()=>startSingleBlackjackGame());const known=()=>page.locator('.bj-deck-num.used').allTextContents();assert.deepEqual(await known(),['1','2','4']);assert.equal(await page.locator('.bj-deck-num').filter({hasText:/^3$/}).getAttribute('title'),'未知：可能在牌库或对手暗牌中');
 const before=await(await fetch(base+'/api/blackjack/single/state?playerId='+encodeURIComponent(id))).json();[g.p2.hand[0],g.deck[0]]=[g.deck[0],g.p2.hand[0]];
 const after=await(await fetch(base+'/api/blackjack/single/state?playerId='+encodeURIComponent(id))).json();assert.deepEqual(after,before);await page.evaluate(()=>startSingleBlackjackGame());assert.deepEqual(await known(),['1','2','4']);report.httpStateIndependentOfHiddenCard=true;
 // The UI also computes from masked hands, rather than trusting an older deckUsed field.
 await page.evaluate(()=>{const s=JSON.parse(JSON.stringify(singleBlackjackState));s.deckUsed=[1,2,3,4,5,6,7,8,9,10,11];renderBlackjackStage(s,true);});assert.deepEqual(await known(),['1','2','4']);report.frontendIgnoresRawDeckComplement=true;
 await page.getByRole('button',{name:'查看王牌：护盾+',exact:true}).click();assert.match(await page.locator('#bj-trump-description').textContent(),/最低伤害为0/);report.shieldPlusDescription=await page.locator('#bj-trump-description').textContent();
 await page.locator('#bj-trump-detail').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(output,'blackjack-safe-tracker-and-shield.png')});
 g.phase='settled';await page.evaluate(()=>startSingleBlackjackGame());assert.deepEqual(await known(),['1','2','4','5']);report.hiddenCardAddedOnlyAtSettlement=true;
 assert.deepEqual(errors,[]);report.pageErrors=errors;fs.writeFileSync(path.join(output,'blackjack-visibility-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
 }finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
