'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{fork}=require('node:child_process');
const {createRulesRuntime}=require('../renderer/source_rules_runtime');
const {WebSocket}=require(require.resolve('ws',{paths:[path.join(__dirname,'../renderer')]}));
test('恶魔四真人自然淘汰后实际进程重启：后续终局HTTP/WS金币好感和战绩一致',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'demon-dead-process-')),ids=Array.from({length:4},(_,i)=>'dead-restart-'+i),tokens={},clients=[];let child,port=0,sequence=0;
 async function launch(){
  child=fork(path.join(__dirname,'helpers/restart_server_child.js'),[String(port)],{env:{...process.env,AFF_ESTATE_DATA_DIR:dir},execArgv:[],stdio:['ignore','pipe','pipe','ipc'],windowsHide:true});let logs='';child.stdout.on('data',b=>logs+=b);child.stderr.on('data',b=>logs+=b);
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Child startup timeout: '+logs.slice(-500))),20000);child.once('message',m=>{clearTimeout(timer);port=m.port;resolve();});child.once('error',reject);});
 }
 async function stop(){if(child&&child.exitCode===null&&child.signalCode===null){const end=new Promise(r=>child.once('exit',r));child.kill('SIGKILL');await end;}child=null;}
 t.after(async()=>{for(const c of clients)c.ws.terminate();await stop();});await launch();
 async function call(id,route,body){const response=await fetch('http://127.0.0.1:'+port+route,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(tokens[id]?{'x-session-token':tokens[id]}:{})},...(body?{body:JSON.stringify({requestId:'dead-restart-'+(++sequence),...body})}:{})});const data=await response.json();assert.equal(response.status,200,JSON.stringify(data));assert.equal(data.ok,true);return data;}
 const runtime=createRulesRuntime();for(const id of ids){await call(id,'/api/estate/ticket',{playerId:id,playerName:id,code:'447711',profile:structuredClone(runtime.seedProfile({id,name:id},{coins:10000,affection:200,syncVersion:1}))});tokens[id]=(await call(id,'/api/estate/login',{name:id,code:'447711'})).token;}
 const roomId=(await call(ids[0],'/api/room/create',{gameType:'demon',gameMode:'经典',maxPlayers:4})).room.id;
 for(const id of ids.slice(1))await call(id,'/api/room/join',{roomId});let view=(await call(ids[0],'/api/room/action',{roomId,action:'start'})).demonState,steps=0,lastActor,lastBody;
 async function shoot(){
  const actor=view.currentPlayerId,target=view.players.find(p=>p.id!==actor&&p.hp>0);assert.ok(ids.includes(actor)&&target);lastActor=actor;lastBody={roomId,action:'shoot',targetId:target.id,requestId:'dead-restart-shot-'+(++steps)};
  view=(await call(actor,'/api/room/action',lastBody)).demonState;assert.ok(steps<200,'Natural duel must eventually finish');
 }
 while(!view.players.some(p=>p.hp===0))await shoot();assert.equal(view.status,'playing');const eliminated=view.players.find(p=>p.hp===0).id;
 const before=(await call(ids[0],'/api/room/state?roomId='+roomId)).demonState,profilesBefore=[];for(const id of ids)profilesBefore.push((await call(id,'/api/estate/profile')).profile);
 const pid=child.pid;await stop();await launch();assert.notEqual(child.pid,pid);view=(await call(ids[0],'/api/room/state?roomId='+roomId)).demonState;assert.deepEqual(view,before);
 for(let i=0;i<4;i++){const p=(await call(ids[i],'/api/estate/profile')).profile;assert.equal(p.coins,profilesBefore[i].coins);assert.equal(p.affection,profilesBefore[i].affection);}
 for(const id of ids){
  const ws=new WebSocket('ws://127.0.0.1:'+port+'/api/realtime'),packets=[];const c={ws,packets,state:null};clients.push(c);ws.on('error',()=>{});ws.on('message',raw=>{const m=JSON.parse(raw.toString());packets.push(m);if(['snapshot','event'].includes(m.type)&&m.topic==='estate')c.state=m.delta?patch(c.state,m.data):m.data;});await new Promise((resolve,reject)=>{ws.once('open',resolve);ws.once('error',reject);});ws.send(JSON.stringify({type:'auth',token:tokens[id]}));
  await wait(()=>packets.some(p=>p.type==='ready'));ws.send(JSON.stringify({type:'subscribe',topic:'estate'}));await wait(()=>packets.some(p=>p.type==='snapshot'));
 }
 while(view.status!=='finished')await shoot();const saved=[];
 for(let i=0;i<4;i++){
  const p=(await call(ids[i],'/api/estate/profile')).profile,s=p.stats.demon;assert.equal(s.plays,1);assert.equal(p.coins,10000+s.profit);assert.equal(p.affection,200+s.affection);
  if(ids[i]===eliminated){assert.equal(s.affection,-10);assert.equal(p.affection,190);}
  await wait(()=>clients[i].state?.profile?.stats?.demon?.plays===1&&clients[i].state.profile.coins===p.coins&&clients[i].state.profile.affection===p.affection);assert.equal(clients[i].state.profile.id,ids[i]);
  saved.push({coins:p.coins,affection:p.affection,stats:s});
 }
 assert.equal((await call(lastActor,'/api/room/action',lastBody)).duplicate,true);
 await stop();await launch();for(let i=0;i<4;i++){const p=(await call(ids[i],'/api/estate/profile')).profile;assert.deepEqual({coins:p.coins,affection:p.affection,stats:p.stats.demon},saved[i]);}
 assert.equal((await call(lastActor,'/api/room/action',lastBody)).duplicate,true);t.diagnostic('Four natural human seats, elimination before fresh process, final -10 preserved and settlement receipt survived another process restart.');
});
async function wait(predicate){const end=Date.now()+6000;while(Date.now()<end){if(predicate())return;await new Promise(r=>setTimeout(r,20));}throw Error('Elimination WS observation timed out');}
function patch(base,delta){const data=structuredClone(base);for(const row of delta.remove){let n=data;for(const key of row.slice(0,-1))n=n[key];delete n[row.at(-1)];}for(const row of delta.set){if(!row.path.length)return row.value;let n=data;for(const key of row.path.slice(0,-1))n=n[key]||={};n[row.path.at(-1)]=row.value;}return data;}
