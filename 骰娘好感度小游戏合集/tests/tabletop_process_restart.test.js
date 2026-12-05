'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{fork}=require('node:child_process');
const {WebSocket}=require(require.resolve('ws',{paths:[path.join(__dirname,'../renderer')]}));
const {createRulesRuntime}=require('../renderer/source_rules_runtime');
function wire(base,token){
 const ws=new WebSocket(base.replace('http:','ws:')+'/api/realtime'),messages=[],waiters=[];
 const client={ws,messages,send:m=>ws.send(JSON.stringify(m)),wait(predicate,after=0){
  return new Promise((resolve,reject)=>{const existing=messages.slice(after).find(predicate);if(existing)return resolve(existing);
   const waiter={predicate},timer=setTimeout(()=>{waiters.splice(waiters.indexOf(waiter),1);reject(Error('Restart WS timeout'));},10000);
   waiter.resolve=m=>{clearTimeout(timer);resolve(m);};waiters.push(waiter);});
 }};
 ws.on('error',()=>{});ws.on('open',()=>client.send({type:'auth',token}));
 ws.on('message',raw=>{const packet=JSON.parse(raw);messages.push(packet);for(const waiter of [...waiters])if(waiter.predicate(packet)){waiters.splice(waiters.indexOf(waiter),1);waiter.resolve(packet);}});return client;
}
function comparable(view,type){const copy=structuredClone(view);if(type==='tomb')delete copy.secondsRemaining;return copy;}
test('真实服务进程终止再启动：十种在途桌游、会话、资金、旧WS游标及下一步规则恢复',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tabletop-process-restart-')),runtime=createRulesRuntime(),ids=['restart-a','restart-b'],tokens={},clients=[],rooms=[];let child,port=0,sequence=0;
 async function launch(){
  const task=fork(path.join(__dirname,'helpers/restart_server_child.js'),[String(port)],{env:{...process.env,AFF_ESTATE_DATA_DIR:dir},stdio:['ignore','pipe','pipe','ipc'],windowsHide:true,execArgv:[]});
  child=task;let output='';task.stdout.on('data',b=>output+=b);task.stderr.on('data',b=>output+=b);
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Restart child startup timeout: '+output.slice(-2000))),30000);
   task.once('message',msg=>{clearTimeout(timer);port=msg.port;resolve();});task.once('error',e=>{clearTimeout(timer);reject(e);});task.once('exit',code=>{clearTimeout(timer);reject(Error('Server startup exited '+code+': '+output.slice(-2000)));});});
 }
 async function stop(){if(child&&child.exitCode===null&&child.signalCode===null){const exiting=new Promise(resolve=>child.once('exit',resolve));assert.equal(child.kill('SIGKILL'),true);await exiting;}child=null;}
 t.after(async()=>{for(const c of clients)c.ws.terminate();await stop();});
 await launch();const base=()=>`http://127.0.0.1:${port}`;
 async function call(id,route,body){const response=await fetch(base()+route,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(tokens[id]?{'x-session-token':tokens[id]}:{})},...(body?{body:JSON.stringify({requestId:'process-restart-'+(++sequence),...body})}:{})});const data=await response.json();assert.equal(response.status,200,route+': '+JSON.stringify(data));return data;}
 for(const id of ids){await call(id,'/api/estate/ticket',{playerId:id,playerName:id,code:'778811',profile:structuredClone(runtime.seedProfile({id,name:id},{coins:100000,affection:200,syncVersion:1}))});tokens[id]=(await call(id,'/api/estate/login',{name:id,code:'778811'})).token;}
 function state(row,data){return data[row.stateKey]||data.state;}
 async function move(row){
  let a=await call(ids[0],'/api/room/state?roomId='+row.roomId),v=state(row,a),actor=ids[0],action,params={};
  if(row.type==='blackjack'){action=v.phase==='settled'?'next_round':'stand';if(v.p1.stand&&!v.p2.stand)actor=v.p2.id;}
  else if(row.type==='fourKnife'){
   if(v.status==='arranging'){const p=v.seats.find(p=>!p.isBot&&!p.arranged);actor=p.id;action='auto_arrange';}
   else if(v.status==='showdown')action='next_round';
   else{const p=v.seats[v.currentTurn];actor=p.isBot?ids[0]:p.id;action=p.isBot?'bot_step':'call';}
  }else if(row.type==='auction'){action=v.ownConfirmed?'pass':'bid';params={amount:2000000};if(v.players?.find(p=>p.id===ids[0])?.submitted)action='confirm';}
  else if(row.type==='bounty'){actor=v.ownLocked?ids[1]:ids[0];action='submit';params={commands:'等待；等待'};}
  else{
   actor=v.currentPlayerId||ids[0];if(!ids.includes(actor)){actor=ids[0];action='bot_step';}
   else if(row.type==='alchemy')action='end_turn';
   else if(row.type==='dmd'){action=v.pending?'use_effect':'draw';params={optionIndex:0};}
   else if(row.type==='demon'){action='shoot';params={targetId:v.players.find(p=>p.id!==actor&&p.hp>0).id};}
   else if(row.type==='love'){action=['reveal','reveal_confirm'].includes(v.phase)?v.phase==='reveal'?'reveal':'confirm_reveal':v.phase==='round_result'?'next_round':'allin';params={optionIndex:0};if(v.phase==='reveal'&&v.ownLocked)actor=ids[1];}
   else if(row.type==='tomb'){action=v.status==='between_games'?'next_expedition':'pick';params={slot:(v.treasures||[]).find(p=>!p.claimedById)?.slot||1};}
   else if(row.type==='fishingCard'){action=v.status==='dealing'?v.phase==='dealer_draw'?'dealer_draw':'deal':v.status==='round_result'?'next_round':v.phase==='draw'?'draw':'discard';params={cardIndex:0,selected:[0,1,2,3],order:[1,2,3,4,5,6]};}
  }
  const body={roomId:row.roomId,action,...params,requestId:'restart-move-'+row.type+'-'+(++sequence)};
  const data=await call(actor,'/api/room/action',body);row.last={actor,body};return data;
 }
 for(const type of ['blackjack','fourKnife','demon','fishingCard','auction','dmd','love','alchemy','tomb','bounty']){
  const roomId=(await call(ids[0],'/api/room/create',{gameType:type,maxPlayers:['blackjack','love'].includes(type)?2:type==='bounty'?6:4,gameMode:type==='fishingCard'?'short':type==='tomb'?'耐久':type==='auction'?'新手仓':type==='bounty'?'duo':'经典',entryFee:100})).room.id;
  await call(ids[1],'/api/room/join',{roomId});
  if(type!=='blackjack')await call(ids[0],'/api/room/action',{roomId,action:'add_bot'});
  const row={type,roomId,stateKey:type==='blackjack'?'bjState':type==='fourKnife'?'fkState':type+'State'};rooms.push(row);await move(row);
 }
 const pair=[];for(const id of ids){const c=wire(base(),tokens[id]);clients.push(c);pair.push(c);await c.wait(m=>m.type==='ready');}
 const oldBoot=pair[0].messages.find(m=>m.type==='ready').boot;
 for(const row of rooms){row.before=[];row.cursors=[];
  for(let i=0;i<2;i++){pair[i].send({type:'subscribe',topic:'room:'+row.roomId});const snap=await pair[i].wait(m=>m.type==='snapshot'&&m.topic==='room:'+row.roomId);row.before.push(state(row,snap.data));row.cursors.push(snap.seq);}
 }
 const profileBefore=[];for(const id of ids)profileBefore.push((await call(id,'/api/estate/profile')).profile);
 const pid=child.pid;await stop();assert.equal(child,null);await launch();assert.notEqual(child.pid,pid,'This must be a fresh OS process');
 for(let i=0;i<2;i++){
  const profile=(await call(ids[i],'/api/estate/profile')).profile;
  for(const key of ['coins','affection','stats','webAuctionEscrow'])assert.deepEqual(profile[key],profileBefore[i][key],'Restart preserves '+key);
 }
 for(const c of pair)c.ws.terminate();const newPair=[];
 for(const id of ids){const c=wire(base(),tokens[id]);clients.push(c);newPair.push(c);const ready=await c.wait(m=>m.type==='ready');assert.notEqual(ready.boot,oldBoot);assert.equal(ready.playerId,id,'Persisted session survives restart');}
 for(const row of rooms)await t.test(row.type,async()=>{
  for(let i=0;i<2;i++){
   const data=await call(ids[i],'/api/room/state?roomId='+row.roomId);assert.deepEqual(comparable(state(row,data),row.type),comparable(row.before[i],row.type));
   const cursor=newPair[i].messages.length;newPair[i].send({type:'subscribe',topic:'room:'+row.roomId,boot:oldBoot,after:row.cursors[i]});
   const snap=await newPair[i].wait(m=>m.type==='snapshot'&&m.topic==='room:'+row.roomId,cursor);
   assert.deepEqual(comparable(state(row,snap.data),row.type),comparable(row.before[i],row.type));assert.equal(snap.seq,0,'Old process cursor cannot request deltas from a new boot');
  }
  const retry=await call(row.last.actor,'/api/room/action',row.last.body);assert.equal(retry.duplicate,true);assert.equal(retry.botReplay,undefined);
  await move(row);
 });
 for(let i=0;i<2;i++){const profile=(await call(ids[i],'/api/estate/profile')).profile;assert.equal(profile.id,ids[i]);assert.equal(typeof profile.coins,'number');assert.ok(profile.coins>=0);}
 // Check all balances before the post-restart moves separately; later legal
 // bets may legitimately change them. The original values are retained here.
 assert.equal(profileBefore.length,2);t.diagnostic('Fresh process restored 10 private room states and 2 persisted sessions; old boot subscriptions used new snapshots.');
});
