'use strict';
// Real production 15s transport heartbeat; no fake timers or clock override.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict'),{fork}=require('node:child_process');
const {WebSocket}=require(require.resolve('ws',{paths:[path.join(__dirname,'../renderer')]}));
const {createRulesRuntime}=require('../renderer/source_rules_runtime');
const output=path.resolve(process.env.AFF_TEST_REPORT_DIR||path.join(__dirname,'../tmp/经济WS与FUT-20261011')),dir=fs.mkdtempSync(path.join(os.tmpdir(),'live-ws-heartbeat-'));
fs.mkdirSync(output,{recursive:true});
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function connect(base,token,autoPong=true){
 const ws=new WebSocket(base.replace('http:','ws:')+'/api/realtime',{autoPong}),packets=[],pings=[],openedAt=Date.now();let closed=null;
 ws.on('error',()=>{});ws.on('open',()=>ws.send(JSON.stringify({type:'auth',token})));
 ws.on('ping',()=>pings.push(Date.now()-openedAt));ws.on('close',code=>closed={code,ms:Date.now()-openedAt});
 ws.on('message',raw=>packets.push(JSON.parse(raw.toString())));
 return {ws,packets,pings,get closed(){return closed;},send:msg=>ws.send(JSON.stringify(msg))};
}
async function until(fn,ms=6000){const end=Date.now()+ms;while(Date.now()<end){if(fn())return;await pause(25);}throw Error('Realtime observation timed out');}
async function main(){let child;const clients=[],report={};
 try{
  child=fork(path.join(__dirname,'../tests/helpers/restart_server_child.js'),['0'],{env:{...process.env,AFF_ESTATE_DATA_DIR:dir},execArgv:[],stdio:['ignore','pipe','pipe','ipc'],windowsHide:true});
  let logs='';child.stdout.on('data',b=>logs+=b);child.stderr.on('data',b=>logs+=b);
  const port=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Service did not start: '+logs.slice(-600))),20000);child.once('message',m=>{clearTimeout(timer);resolve(m.port);});child.once('error',reject);});
  const base='http://127.0.0.1:'+port,runtime=createRulesRuntime(),tokens=[];
  for(let i=0;i<3;i++){
   const id='heartbeat-live-'+i,profile=structuredClone(runtime.seedProfile({id,name:id},{coins:10000,affection:200,syncVersion:1}));
   const ticket=await fetch(base+'/api/estate/ticket',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({playerId:id,playerName:id,code:'773311',profile})});assert.equal(ticket.status,200);
   const login=await fetch(base+'/api/estate/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:id,code:'773311'})});assert.equal(login.status,200);const data=await login.json();tokens.push(data.token);
   const client=connect(base,data.token,i!==2);clients.push(client);await until(()=>client.packets.some(p=>p.type==='ready'));client.send({type:'subscribe',topic:'estate'});await until(()=>client.packets.some(p=>p.type==='snapshot'&&p.topic==='estate'));
  }
  // At least two unmodified 15s server heartbeat cycles. The third client
  // deliberately never pongs, simulating a silent dead connection.
  await until(()=>clients.slice(0,2).every(c=>c.pings.length>=2)&&clients[2].closed,36000);
  assert.ok(clients.slice(0,2).every(c=>c.ws.readyState===WebSocket.OPEN&&!c.closed));
  assert.equal(clients[2].closed.code,1006);assert.equal(clients[2].pings.length,1);
  report.productionHeartbeatMs=15000;report.healthyPingTimesMs=clients.slice(0,2).map(c=>c.pings);report.silentPeerTermination=clients[2].closed;
  const body={domain:'sdk',args:['transfer','100','heartbeat-live-1'],requestId:'heartbeat-live-transfer-001'},headers={'Content-Type':'application/json','x-session-token':tokens[0]};
  let response=await fetch(base+'/api/estate/command',{method:'POST',headers,body:JSON.stringify(body)});assert.equal(response.status,200);assert.equal((await response.json()).ok,true);
  await until(()=>clients[1].packets.some(p=>p.type==='event'&&p.delta&&p.data.set.some(e=>JSON.stringify(e.path)==='["profile","coins"]'&&e.value===10100)));
  response=await fetch(base+'/api/estate/command',{method:'POST',headers,body:JSON.stringify(body)});assert.equal(response.status,200);assert.equal((await response.json()).duplicate,true);
  for(const [i,coins] of [[0,9900],[1,10100]]){const inspect=await fetch(base+'/api/estate/profile',{headers:{'x-session-token':tokens[i]}});assert.equal(inspect.status,200);const data=await inspect.json();assert.equal(data.profile.coins,coins);}
  report.commandsAfterIdle=true;report.peerDeltaAfterIdle=true;report.duplicateDidNotChargeAgain=true;
  assert.ok(clients.slice(0,2).every(c=>!c.closed));fs.writeFileSync(path.join(output,'live-ws-heartbeat-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
 }finally{
  for(const c of clients)c.ws.terminate();if(child&&child.exitCode===null&&child.signalCode===null){const ended=new Promise(r=>child.once('exit',r));child.kill();await ended;}
 }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
