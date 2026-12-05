'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{fork}=require('node:child_process'),{isDeepStrictEqual}=require('node:util');
const {createRulesRuntime}=require('../renderer/source_rules_runtime');
const {WebSocket}=require(require.resolve('ws',{paths:[path.join(__dirname,'../renderer')]}));
function comparable(state){const copy=structuredClone(state);for(const row of [...copy.nativeGames,...copy.nativeGameResults])if(row.game==='tomb')delete row.view.tombScene.secondsRemaining;return {nativeGames:copy.nativeGames,nativeGameResults:copy.nativeGameResults};}
function wire(base,token,previous){
  const ws=new WebSocket(base.replace('http:','ws:')+'/api/realtime'),messages=[],waiters=[];let state=previous;
  const client={ws,messages,get state(){return state;},send:m=>ws.send(JSON.stringify(m)),wait(predicate,after=0){return new Promise((resolve,reject)=>{const found=messages.slice(after).find(predicate);if(found)return resolve(found);const w={predicate},timer=setTimeout(()=>{waiters.splice(waiters.indexOf(w),1);reject(Error('Native restart WS timeout'));},10000);w.resolve=value=>{clearTimeout(timer);resolve(value);};waiters.push(w);});}};
  ws.on('error',()=>{});ws.on('open',()=>client.send({type:'auth',token}));ws.on('message',raw=>{const m=JSON.parse(raw);if(['snapshot','event'].includes(m.type)&&m.topic==='estate'){
    if(m.delta){state=structuredClone(state);for(const p of m.data.remove){let n=state;for(const k of p.slice(0,-1))n=n[k];delete n[p.at(-1)];}for(const edit of m.data.set){if(!edit.path.length){state=edit.value;continue;}let n=state;for(const k of edit.path.slice(0,-1))n=n[k]||={};n[edit.path.at(-1)]=edit.value;}}
    else state=m.data;m.decoded=structuredClone(state);
  }messages.push(m);for(const w of [...waiters])if(w.predicate(m)){waiters.splice(waiters.indexOf(w),1);w.resolve(m);}});return client;
}

test('十种原QQ牌局实际服务终止/重启与WS断线：私牌、只读终局、会话、资产和下一步操作恢复',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'native-process-restart-')),rt=createRulesRuntime(),ids=['native-restart-a','native-restart-b'],tokens={},clients=[],rows=[],secret='native-restart-isolated-test';let child,port=0,sequence=0;
  fs.writeFileSync(path.join(dir,'plugin_config.json'),JSON.stringify({estatePluginSecret:secret}));
  async function launch(){
    const task=fork(path.join(__dirname,'helpers/restart_server_child.js'),[String(port)],{env:{...process.env,AFF_ESTATE_DATA_DIR:dir},execArgv:[],stdio:['ignore','pipe','pipe','ipc'],windowsHide:true});child=task;let output='';task.stdout.on('data',b=>output+=b);task.stderr.on('data',b=>output+=b);
    await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Native child start timeout: '+output.slice(-1000))),30000);task.once('message',m=>{clearTimeout(timer);port=m.port;resolve();});task.once('error',e=>{clearTimeout(timer);reject(e);});task.once('exit',code=>{clearTimeout(timer);reject(Error('Native child exited '+code+': '+output.slice(-1000)));});});
  }
  async function stop(){if(child&&child.exitCode===null&&child.signalCode===null){const ended=new Promise(resolve=>child.once('exit',resolve));assert.equal(child.kill('SIGKILL'),true);await ended;}child=null;}
  t.after(async()=>{for(const c of clients)c.ws.terminate();await stop();fs.rmSync(dir,{recursive:true,force:true});});await launch();const base=()=>`http://127.0.0.1:${port}`;
  async function call(id,route,body,plugin=false){const response=await fetch(base()+route,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(tokens[id]?{'x-session-token':tokens[id]}:{}),...(plugin?{'x-estate-plugin-key':secret}:{})},...(body?{body:JSON.stringify(body)}:{})});const data=await response.json();assert.equal(response.status,200,route+': '+JSON.stringify(data));assert.equal(data.ok,true);return data;}
  const domain=id=>call(id,'/api/estate/domain');
  const qq=async(id,game,args,gid,requestId='native-restart-qq-'+(++sequence))=>call(id,'/api/estate/plugin-command',{profile:(await domain(id)).profile,domain:'qqGame',args:[game,...args],context:{groupId:gid},requestId},true);
  for(const id of ids){await call(id,'/api/estate/ticket',{playerId:id,playerName:id,code:'462881',config:{estatePluginSecret:secret},profile:structuredClone(rt.seedProfile({id,name:id},{coins:100000,affection:200,syncVersion:1}))});tokens[id]=(await call(id,'/api/estate/login',{name:id,code:'462881'})).token;}
  const closedGroup='QQ-Group:native-closed-restart';await qq(ids[0],'demon',['开房'],closedGroup);await qq(ids[1],'demon',['加入'],closedGroup);await qq(ids[0],'demon',['开始'],closedGroup);await qq(ids[0],'demon',['认输'],closedGroup);
  async function move(row){
    const world=(await call(ids[0],'/api/estate/world',null,true)).world,room=JSON.parse(world.storage[rt.api.roomKey(row.game,row.gid)]),first=ids[0];let actor=first,args;
    if(row.game==='blackjack')args=[room.phase==='round_result'?'抽牌':'停牌'];
    else if(row.game==='demon'){actor=room.players[room.turn].id;args=['开枪',String(room.players.findIndex(p=>p.id!==actor&&p.hp>0)+1)];}
    else if(row.game==='alchemy'){actor=room.players[room.turn].id;args=['结束'];}
    else if(row.game==='dmd'){actor=room.players[room.current].id;const option=room.pending?.options[0];args=option?['使用',room.pending.name,rt.api.dmdCardCode(option.card||option),option.playerId||'']:['抽牌'];}
    else if(row.game==='love'){actor=room.players[room.turn].id;args=['全押'];}
    else if(row.game==='tomb'){actor=rt.api.tombCurrentPlayer(room).id;args=['拿',String(room.treasures.find(p=>!p.claimedById).slot)];}
    else if(row.game==='bounty'){actor=room.players.find(p=>!p.isBot&&!p.dead&&!p.extracted&&!p.locked).id;args=['行动','等待；等待'];}
    else if(row.game==='fishingCard'){const p=room.status==='dealing'?room.phase==='dealer_draw'?room.players[room.round===0?room.deal.dealerDraws.length:room.loserIndex??0]:room.players[room.deal.distributor]:room.players[room.turn];actor=p.id;args=room.status==='dealing'?[room.phase==='dealer_draw'?'抽牌':'分牌']:room.phase==='draw'?['摸牌']:['弃牌','1'];}
    else if(row.game==='fourKnife'){const p=room.status==='arranging'?room.players.find(p=>!p.isBot&&!p.arranged):room.players[room.currentTurn];actor=p.id;args=room.status==='arranging'?['刁牌','智能']:['跟注'];}
    else if(row.game==='auction'){const p=room.players.find(p=>!p.isBot&&p.active&&p.confirmedRound!==room.round);actor=p.id;args=p.submittedRound===room.round?['确认']:['出价',actor===first?'2000000':'1000000'];}
    assert.ok(ids.includes(actor),`Bots must stop on a human operation: ${row.game} status=${room.status} phase=${room.phase} round=${room.round} actor=${actor} turn=${room.turn} deal=${JSON.stringify(room.deal&&{draws:room.deal.dealerDraws?.length,distributor:room.deal.distributor})}`);const body={domain:'nativeGame',args:[row.game,row.id,...args],requestId:'native-restart-move-'+(++sequence)};const response=await call(actor,'/api/estate/command',body);row.last={actor,body};return response;
  }
  for(const game of ['blackjack','demon','dmd','love','alchemy','tomb','bounty','fishingCard','fourKnife','auction']){
    const gid='QQ-Group:native-restart-'+game;if(game==='auction')for(const id of ids)await qq(id,game,['助手','加布里埃拉'],gid);
    await qq(ids[0],game,game==='blackjack'?['人机']:game==='bounty'?['人机','双排']:['开房'],gid);if(game!=='blackjack'){await qq(ids[1],game,['加入'],gid);await qq(ids[0],game,['开始'],gid);}
    const table=(await domain(ids[0])).state.nativeGames.find(row=>row.game===game);assert.ok(table&&table.status!=='finished');const row={game,gid,id:table.id};rows.push(row);await move(row);
  }
  let pair=[];for(const id of ids){const c=wire(base(),tokens[id]);clients.push(c);pair.push(c);await c.wait(m=>m.type==='ready');c.send({type:'subscribe',topic:'estate'});await c.wait(m=>m.type==='snapshot'&&m.topic==='estate');}
  const oldBoot=pair[0].messages.find(m=>m.type==='ready').boot;
  // One player disconnects, then a genuine QQ command changes the same room.
  const oldPeer=pair[1],cursor=oldPeer.messages.findLast(m=>m.topic==='estate'&&['event','snapshot'].includes(m.type));oldPeer.ws.terminate();
  const alchemy=JSON.parse((await call(ids[0],'/api/estate/world',null,true)).world.storage[rt.api.roomKey('alchemy','QQ-Group:native-restart-alchemy')]),alchemyActor=alchemy.players[alchemy.turn].id;assert.ok(ids.includes(alchemyActor));await qq(alchemyActor,'alchemy',['结束'],'QQ-Group:native-restart-alchemy');
  const peer=wire(base(),tokens[ids[1]],structuredClone(oldPeer.state));clients.push(peer);pair[1]=peer;await peer.wait(m=>m.type==='ready');peer.send({type:'subscribe',topic:'estate',boot:oldBoot,after:cursor.seq});const peerExpected=await domain(ids[1]);assert.notDeepEqual(comparable(oldPeer.state.state),comparable(peerExpected.state),'The offline operation must genuinely change the original table');await peer.wait(m=>m.decoded&&isDeepStrictEqual(comparable(m.decoded.state),comparable(peerExpected.state)));assert.equal(peer.state.profile.coins,peerExpected.profile.coins);
  const before=await Promise.all(ids.map(domain)),cursors=pair.map(c=>c.messages.findLast(m=>m.topic==='estate'&&['event','snapshot'].includes(m.type)).seq),pid=child.pid;
  await stop();await launch();assert.notEqual(child.pid,pid);for(const c of pair)c.ws.terminate();pair=[];
  for(let i=0;i<ids.length;i++){
    const c=wire(base(),tokens[ids[i]]);clients.push(c);pair.push(c);const ready=await c.wait(m=>m.type==='ready');assert.notEqual(ready.boot,oldBoot);assert.equal(ready.playerId,ids[i]);c.send({type:'subscribe',topic:'estate',boot:oldBoot,after:cursors[i]});
    const snap=await c.wait(m=>m.type==='snapshot'&&m.topic==='estate');assert.equal(snap.seq,0);assert.deepEqual(comparable(snap.decoded.state),comparable(before[i].state));for(const field of ['coins','affection','stats'])assert.deepEqual(snap.decoded.profile[field],before[i].profile[field]);assert.equal(snap.decoded.state.nativeGameResults.length,1);
  }
  for(const row of rows)await t.test(row.game,async()=>{const retry=await call(row.last.actor,'/api/estate/command',row.last.body);assert.equal(retry.duplicate,true);assert.deepEqual(retry.nativeReplay,[]);const start=pair.map(c=>c.messages.length);await move(row);for(let i=0;i<ids.length;i++){const expected=await domain(ids[i]);await pair[i].wait(m=>m.decoded&&isDeepStrictEqual(comparable(m.decoded.state),comparable(expected.state))&&m.decoded.profile.coins===expected.profile.coins,start[i]);}});
  t.diagnostic('Ten native QQ room IDs, private projections and closed result survived a fresh OS process; persisted sessions resumed via a new WS boot snapshot.');
});
