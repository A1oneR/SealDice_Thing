'use strict';
// Bounded real-time soak: production heartbeat, isolated disk, loopback only.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict'),{fork}=require('node:child_process');
const {WebSocket}=require(require.resolve('ws',{paths:[path.join(__dirname,'../renderer')]}));
const {createRulesRuntime}=require('../renderer/source_rules_runtime');
const duration=Number(process.env.AFF_SOAK_DURATION_MS||600000),interval=30000;
assert.ok(Number.isSafeInteger(duration)&&duration>=60000&&duration<=7200000);
const output=path.resolve(process.env.AFF_TEST_REPORT_DIR||path.join(__dirname,'../tmp/边界收尾-20261013'));
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(fn,ms=15000){const end=Date.now()+ms;while(Date.now()<end){if(fn())return;await pause(50);}throw Error('Soak observation timed out');}
function wire(base,token,previous){
 const ws=new WebSocket(base.replace('http:','ws:')+'/api/realtime'),client={ws,pings:0,seq:previous?.seq||0,boot:previous?.boot,state:previous?.state,errors:[],closed:false,ready:false,snapshot:false,events:0};
 ws.on('error',e=>client.errors.push(e.message));ws.on('close',()=>client.closed=true);ws.on('ping',()=>client.pings++);
 ws.on('open',()=>ws.send(JSON.stringify({type:'auth',token})));
 ws.on('message',raw=>{
  const m=JSON.parse(raw.toString());if(m.type==='error'){client.errors.push(m.error);return;}
  if(m.type==='ready'){client.ready=true;ws.send(JSON.stringify({type:'subscribe',topic:'estate',...(previous?{boot:previous.boot,after:previous.seq}:{})}));return;}
  if(m.type==='subscribed'){client.snapshot=true;return;}
  if(!['snapshot','event'].includes(m.type)||m.topic!=='estate')return;
  if(m.delta){assert.ok(client.state);const state=structuredClone(client.state);
   for(const edit of m.data.remove){let n=state;for(const k of edit.slice(0,-1))n=n[k];delete n[edit.at(-1)];}
   for(const edit of m.data.set){if(!edit.path.length){client.state=edit.value;continue;}let n=state;for(const k of edit.path.slice(0,-1))n=n[k]||={};n[edit.path.at(-1)]=edit.value;}
   if(!m.data.set.some(edit=>!edit.path.length))client.state=state;
  }else client.state=m.data;
  client.seq=m.seq;client.boot=m.boot;client.snapshot=true;if(m.type==='event')client.events++;
 });return client;
}
async function main(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'estate-live-soak-')),all=[],tokens=[],ids=['soak-a','soak-b','soak-c'];let child,port=0,logs='',active=[],reconnected=false,restarted=false;
 const report={requestedDurationMs:duration,accounts:3,concurrentConnections:6,productionHeartbeatMs:15000,rounds:0,uniqueTransfers:0,duplicateTransfers:0,samples:[]};
 async function start(){
  child=fork(path.join(__dirname,'../tests/helpers/restart_server_child.js'),[String(port)],{env:{...process.env,AFF_ESTATE_DATA_DIR:dir},execArgv:[],stdio:['ignore','pipe','pipe','ipc'],windowsHide:true});const task=child;
  task.stdout.on('data',b=>logs+=b);task.stderr.on('data',b=>logs+=b);
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Soak server start timeout '+logs.slice(-500))),30000);task.once('message',m=>{clearTimeout(timer);port=m.port;resolve();});task.once('error',e=>{clearTimeout(timer);reject(e);});task.once('exit',code=>{clearTimeout(timer);reject(Error('Soak server exited '+code));});});
 }
 async function stop(){if(child&&child.exitCode===null&&child.signalCode===null){const ended=new Promise(r=>child.once('exit',r));child.kill('SIGKILL');await ended;}}
 const base=()=> 'http://127.0.0.1:'+port;
 async function connect(i,previous){const c=wire(base(),tokens[Math.floor(i/2)],previous);all.push(c);await until(()=>c.ready&&c.snapshot);assert.equal(c.state.profile.id,ids[Math.floor(i/2)]);return c;}
 async function request(i,body){const r=await fetch(base()+'/api/estate/command',{method:'POST',headers:{'Content-Type':'application/json','x-session-token':tokens[i]},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});assert.equal(r.status,200,await r.clone().text());return r.json();}
 try{
  await start();const rt=createRulesRuntime();
  for(const id of ids){const profile=structuredClone(rt.seedProfile({id,name:id},{coins:10000,affection:200,syncVersion:1}));
   const ticket=await fetch(base()+'/api/estate/ticket',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({playerId:id,playerName:id,code:'773388',profile})});assert.equal(ticket.status,200);
   const login=await fetch(base()+'/api/estate/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:id,code:'773388'})});assert.equal(login.status,200);tokens.push((await login.json()).token);
  }
  for(let i=0;i<6;i++)active.push(await connect(i));const begin=Date.now();
  while(Date.now()-begin<duration){
   const elapsed=Date.now()-begin;
   if(!reconnected&&elapsed>=duration/4){const old=active[0];old.ws.terminate();await until(()=>old.closed);active[0]=await connect(0,old);assert.equal(active[0].boot,old.boot);reconnected=true;report.sameBootResume=true;}
   if(!restarted&&elapsed>=duration/2){const previous=active;await stop();await until(()=>previous.every(c=>c.closed));await start();active=[];
    for(let i=0;i<6;i++){const c=await connect(i,previous[i]);assert.notEqual(c.boot,previous[i].boot);assert.equal(c.state.profile.coins,10000);active.push(c);}restarted=true;report.freshProcessResume=true;
   }
   const before=active.map(c=>c.seq),round=++report.rounds;
   const bodies=ids.map((id,i)=>({domain:'sdk',args:['transfer','100',ids[(i+1)%3]],requestId:'soak-transfer-'+round+'-'+i}));
   const result=await Promise.all(bodies.map((body,i)=>request(i,body)));assert.ok(result.every(r=>r.ok&&!r.duplicate));report.uniqueTransfers+=3;
   const duplicates=await Promise.all(bodies.map((body,i)=>request(i,body)));assert.ok(duplicates.every(r=>r.duplicate));report.duplicateTransfers+=3;
   await until(()=>active.every((c,i)=>c.seq>before[i]&&c.state.profile.coins===10000));
   for(let i=0;i<6;i++){const c=active[i];assert.equal(c.closed,false);assert.deepEqual(c.errors,[]);assert.equal(c.state.profile.id,ids[Math.floor(i/2)]);}
   const profiles=await Promise.all(tokens.map(async token=>{const r=await fetch(base()+'/api/estate/profile',{headers:{'x-session-token':token},signal:AbortSignal.timeout(15000)});assert.equal(r.status,200);return r.json();}));
   assert.ok(profiles.every(r=>r.profile.coins===10000));assert.equal(profiles.reduce((sum,r)=>sum+r.profile.coins,0),30000);
   report.samples.push({elapsedMs:Date.now()-begin,seq:active.map(c=>c.seq),pings:active.map(c=>c.pings),totalCoins:30000});
   console.log(JSON.stringify({round,elapsedMs:Date.now()-begin,connections:6,totalCoins:30000}));await pause(Math.min(interval,Math.max(0,duration-(Date.now()-begin))));
  }
  report.actualDurationMs=Date.now()-begin;report.sameAccountTwoTabs=true;report.privateAccountsIsolated=true;report.balancesConserved=true;report.errors=all.flatMap(c=>c.errors);assert.deepEqual(report.errors,[]);
  assert.ok(active.every(c=>c.pings>=1));assert.doesNotMatch(logs,/UnhandledPromiseRejection|uncaughtException|Panic in/);
  // Emit the evidence before writing it, so a report-directory permission
  // error cannot discard the already completed business assertions.
  console.log(JSON.stringify({businessAssertionsComplete:true,...report}));
  fs.mkdirSync(output,{recursive:true});fs.writeFileSync(path.join(output,'live-soak-report.json'),JSON.stringify(report,null,2));
 }finally{for(const c of all)c.ws.terminate();await stop();fs.rmSync(dir,{recursive:true,force:true});}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
