'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),http=require('node:http');
const source=fs.readFileSync(path.join(__dirname,'../renderer/realtime_client.js'),'utf8');
function fixture(){
 const sockets=[],timers=[];class FakeWS{static OPEN=1;static CONNECTING=0;constructor(){this.readyState=0;this.sent=[];sockets.push(this);}send(text){this.sent.push(JSON.parse(text));}close(){this.readyState=3;}}
 const window={dispatchEvent(){}},context={window,WebSocket:FakeWS,location:{protocol:'http:',host:'test.invalid'},document:{getElementById:()=>null},setTimeout:fn=>{timers.push(fn);return timers.length;},clearTimeout(){},console,structuredClone,Event:class{}};
 vm.runInNewContext(source,context);const packet=(socket,data)=>socket.onmessage({data:JSON.stringify(data)}),ready=(socket,boot)=>{socket.readyState=1;socket.onopen();packet(socket,{type:'ready',boot});};
 return {api:window.estateRealtime,sockets,timers,packet,ready};
}
const flush=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
test('实际WS客户端：断线立即使旧回放回调失效，自动重连不等待旧回调结束',async()=>{
 const h=fixture(),seen=[];let oldControl,release;
 h.api.subscribe('estate',async(data,control)=>{seen.push(data.version);if(data.version===1){oldControl=control;await new Promise(resolve=>release=resolve);}});
 h.api.connect('same-token');const first=h.sockets[0];h.ready(first,'boot1');h.packet(first,{type:'snapshot',topic:'estate',seq:0,data:{version:1}});await flush();assert.deepEqual(seen,[1]);
 first.readyState=3;first.onclose({code:1006});assert.equal(oldControl.valid(),false,'Disconnected callback must immediately lose validity');
 h.timers.shift()();const next=h.sockets[1];h.ready(next,'boot2');h.packet(next,{type:'snapshot',topic:'estate',seq:0,data:{version:2}});await flush();assert.deepEqual(seen,[1,2],'Fresh snapshot must not be blocked by an old unresolved renderer');
 release();await flush();assert.equal(h.api.connected('estate'),true);h.api.close();
});
test('实际WS客户端：注销后的悬挂旧回调不阻断新账户，旧增量与旧结果不可应用',async()=>{
 const h=fixture(),seen=[];let release;
 h.api.subscribe('estate',async data=>{seen.push(data.id);if(data.id==='old')await new Promise(resolve=>release=resolve);});h.api.connect('old-token');const first=h.sockets[0];h.ready(first,'boot');h.packet(first,{type:'snapshot',topic:'estate',seq:0,data:{id:'old'}});await flush();
 h.api.close();h.api.connect('new-token');const next=h.sockets[1];h.ready(next,'boot');h.packet(next,{type:'snapshot',topic:'estate',seq:0,data:{id:'new'}});h.packet(first,{type:'event',topic:'estate',seq:1,data:{id:'stale'}});await flush();assert.deepEqual(seen,['old','new']);release();await flush();h.api.close();
});
test('真实WS服务：超出64条补播窗口和错误boot均恢复完整快照，随后增量一致',async t=>{
 const {WebSocket}=require(require.resolve('ws',{paths:[path.join(__dirname,'../renderer')]})),{createRealtime}=require('../renderer/realtime_events');
 const server=http.createServer(),clients=[];let value=0;
 const realtime=createRealtime({server,authenticate:()=>({playerId:'a'}),authorize:(_s,topic)=>topic==='estate',read:()=>({value}),execute:()=>({})});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(async()=>{for(const ws of clients)ws.terminate();realtime.close();await new Promise(resolve=>server.close(resolve));});
 function open(){const ws=new WebSocket('ws://127.0.0.1:'+server.address().port+'/api/realtime'),messages=[];clients.push(ws);ws.on('open',()=>ws.send(JSON.stringify({type:'auth',token:'a'})));ws.on('message',raw=>messages.push(JSON.parse(raw)));return {ws,messages,async wait(predicate){for(let i=0;i<300;i++){const found=messages.find(predicate);if(found)return found;await new Promise(resolve=>setTimeout(resolve,10));}throw Error('Realtime boundary timeout');}};}
 const first=open();await first.wait(p=>p.type==='ready');first.ws.send(JSON.stringify({type:'subscribe',topic:'estate'}));await first.wait(p=>p.type==='snapshot');
 for(value=1;value<=70;value++)await realtime.publish('estate');value=70;
 const fresh=open();await fresh.wait(p=>p.type==='ready');fresh.ws.send(JSON.stringify({type:'subscribe',topic:'estate',boot:realtime.boot,after:0}));const snapshot=await fresh.wait(p=>p.type==='snapshot');assert.equal(snapshot.seq,70);assert.deepEqual(snapshot.data,{value:70});assert.ok(!fresh.messages.some(p=>p.type==='event'&&p.seq<=70));
 value=71;await realtime.publish('estate');const delta=await fresh.wait(p=>p.type==='event'&&p.seq===71);assert.equal(delta.delta,true);assert.deepEqual(delta.data.set,[{path:['value'],value:71}]);
 const restarted=open();await restarted.wait(p=>p.type==='ready');restarted.ws.send(JSON.stringify({type:'subscribe',topic:'estate',boot:'previous-process',after:71}));assert.deepEqual((await restarted.wait(p=>p.type==='snapshot')).data,{value:71});
});
