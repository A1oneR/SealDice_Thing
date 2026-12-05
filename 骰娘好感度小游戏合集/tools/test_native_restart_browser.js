'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict'),{fork}=require('node:child_process');
const {chromium}=require('C:/Users/11209/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const {createRulesRuntime}=require('../renderer/source_rules_runtime');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'native-browser-restart-')),out=path.join(__dirname,'../tmp/经济WS与FUT-20261011'),secret='native-browser-isolated-test',report={};let child,port=0,sequence=0;
fs.writeFileSync(path.join(dir,'plugin_config.json'),JSON.stringify({estatePluginSecret:secret}));
async function launch(){const task=fork(path.join(__dirname,'../tests/helpers/restart_server_child.js'),[String(port)],{env:{...process.env,AFF_ESTATE_DATA_DIR:dir},execArgv:[],stdio:['ignore','pipe','pipe','ipc'],windowsHide:true});child=task;let logs='';task.stdout.on('data',b=>logs+=b);task.stderr.on('data',b=>logs+=b);await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Native browser server timeout: '+logs.slice(-1000))),30000);task.once('message',m=>{clearTimeout(timer);port=m.port;resolve();});task.once('error',reject);task.once('exit',code=>{clearTimeout(timer);reject(Error('Native browser server exited '+code));});});}
async function stop(){if(child&&child.exitCode===null&&child.signalCode===null){const ended=new Promise(resolve=>child.once('exit',resolve));child.kill('SIGKILL');await ended;}child=null;}
async function main(){let browser;const pages=[],contexts=[],sessions=[],packets=[[],[]],errors=[],runtime=createRulesRuntime(),gid='QQ-Group:native-browser-restart';
  try{
    await launch();const base='http://127.0.0.1:'+port;
    const call=async(route,body,token,plugin=false)=>{const response=await fetch(base+route,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(token?{'x-session-token':token}:{}),...(plugin?{'x-estate-plugin-key':secret}:{})},...(body?{body:JSON.stringify(body)}:{})});const data=await response.json();assert.equal(response.status,200,JSON.stringify(data));assert.equal(data.ok,true);return data;};
    const state=session=>call('/api/estate/domain',null,session.token);
    const qq=async(session,game,args,group=gid)=>call('/api/estate/plugin-command',{profile:(await state(session)).profile,domain:'qqGame',args:[game,...args],context:{groupId:group},requestId:'native-browser-qq-'+(++sequence)},session.token,true);
    browser=await chromium.launch({channel:'msedge',headless:true});
    for(let i=0;i<2;i++){
      const id='native-restart-browser-'+i;await call('/api/estate/ticket',{playerId:id,playerName:id,code:'662914',config:{estatePluginSecret:secret},profile:structuredClone(runtime.seedProfile({id,name:id},{coins:10000,affection:200,syncVersion:1}))});
      const context=await browser.newContext({viewport:{width:1366,height:768}}),page=await context.newPage();contexts.push(context);pages.push(page);page.on('pageerror',error=>errors.push(error.message));page.on('websocket',ws=>ws.on('framereceived',event=>{try{const m=JSON.parse(String(event.payload));if(['ready','snapshot','event'].includes(m.type))packets[i].push({type:m.type,boot:m.boot,topic:m.topic,seq:m.seq});}catch{}}));
      await page.goto(base+'/estate/');await page.locator('#login-name').fill(id);await page.locator('#login-code').fill('662914');await page.locator('#btn-login-submit').click();await page.waitForFunction(()=>estateRealtime.connected('estate'));await page.locator('[data-view="view-lobby"]').click();sessions.push(await page.evaluate(()=>({token:currentSession.token,id:currentSession.playerId})));
    }
    const closed='QQ-Group:native-browser-closed';await qq(sessions[0],'demon',['开房'],closed);await qq(sessions[1],'demon',['加入'],closed);await qq(sessions[0],'demon',['开始'],closed);await qq(sessions[0],'demon',['认输'],closed);
    await qq(sessions[0],'alchemy',['开房']);await qq(sessions[1],'alchemy',['加入']);await qq(sessions[0],'alchemy',['开始']);
    for(const page of pages){await page.locator('.native-qq-rooms button').filter({hasText:'炼金'}).click();await page.waitForFunction(()=>nativeGamesConsole.getSelected()?.game==='alchemy'&&!document.querySelector('.native-qq-order button').disabled);}
    async function match(){for(let i=0;i<2;i++){const expected=(await state(sessions[i])).state.nativeGames.find(row=>row.game==='alchemy');await pages[i].waitForFunction(table=>JSON.stringify(nativeGamesConsole.getSelected())===JSON.stringify(table),expected,{timeout:30000});}}
    async function endTurn(page){await page.getByLabel('原牌局操作',{exact:true}).selectOption('结束');await page.getByLabel('操作参数',{exact:true}).fill('');await page.getByRole('button',{name:'执行操作',exact:true}).click();await page.waitForFunction(()=>!document.querySelector('.native-qq-order button').disabled&&document.querySelector('.native-qq-panel [role=status]').textContent!=='操作处理中…',{},{timeout:30000});}
    await endTurn(pages[0]);await match();const oldBoot=packets[0].find(m=>m.type==='ready').boot,before=await Promise.all(sessions.map(state)),pid=child.pid;
    for(const context of contexts)await context.setOffline(true);await stop();for(const page of pages)await page.waitForFunction(()=>!estateRealtime.connected('estate'));
    await launch();assert.notEqual(child.pid,pid);const raw=JSON.parse((await call('/api/estate/world',null,sessions[0].token,true)).world.storage[runtime.api.roomKey('alchemy',gid)]),actor=sessions.find(session=>session.id===raw.players[raw.turn].id);assert.ok(actor);await qq(actor,'alchemy',['结束']);
    const expected=await Promise.all(sessions.map(state));assert.notDeepEqual(expected[0].state.nativeGames,before[0].state.nativeGames,'The offline original command must change the real table');
    for(const context of contexts)await context.setOffline(false);for(const page of pages)await page.waitForFunction(()=>estateRealtime.connected('estate'),{},{timeout:30000});await match();
    for(let i=0;i<2;i++){
      assert.ok(packets[i].some(m=>m.type==='ready'&&m.boot!==oldBoot));assert.ok(packets[i].some(m=>m.type==='snapshot'&&m.topic==='estate'&&m.boot!==oldBoot&&m.seq===0));
      const visible=await pages[i].evaluate(()=>({coins:playerProfile.coins,affection:playerProfile.affection,table:nativeGamesConsole.getSelected(),history:estateConsole.getState().nativeGameResults}));assert.equal(visible.coins,expected[i].profile.coins);assert.equal(visible.affection,expected[i].profile.affection);assert.equal(visible.history.length,1);
      const native=JSON.parse((await call('/api/estate/world',null,sessions[i].token,true)).world.storage[runtime.api.roomKey('alchemy',gid)]);
      for(const seat of visible.table.view.alchemyTable.players)if(seat.name!==sessions[i].id)assert.ok(!seat.hand?.length);const own=visible.table.view.alchemyTable.players.find(p=>p.name===sessions[i].id);assert.deepEqual(own.hand,native.players.find(p=>p.id===sessions[i].id).hand.map(({id,...card})=>card));
    }
    report.freshProcess=true;report.automaticReconnect=true;report.newBootSnapshots=true;report.offlineQQOperationVisible=true;report.privateCardsCorrect=true;report.closedHistoryPreserved=true;report.walletsPreserved=true;
    const rawAfter=JSON.parse((await call('/api/estate/world',null,sessions[0].token,true)).world.storage[runtime.api.roomKey('alchemy',gid)]),next=sessions.findIndex(s=>s.id===rawAfter.players[rawAfter.turn].id);assert.ok(next>=0);await endTurn(pages[next]);await match();report.actionsWorkAfterRestart=true;
    await pages[0].screenshot({path:path.join(out,'native-restart-browser-pc.png')});await pages[1].setViewportSize({width:390,height:844});const overflow=await pages[1].evaluate(()=>{const panel=document.querySelector('.native-qq-panel');return panel.scrollWidth>panel.clientWidth+1;});assert.equal(overflow,false);await pages[1].screenshot({path:path.join(out,'native-restart-browser-mobile.png')});report.mobileNoOverflow=true;assert.deepEqual(errors,[]);report.pageErrors=errors;fs.writeFileSync(path.join(out,'native-restart-browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
  }finally{await browser?.close();await stop();fs.rmSync(dir,{recursive:true,force:true});}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
