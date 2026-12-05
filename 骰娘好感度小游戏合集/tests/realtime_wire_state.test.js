'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http'),path=require('node:path');
const {WebSocket}=require(require.resolve('ws',{paths:[path.join(__dirname,'../renderer')]}));
const {createRealtime}=require('../renderer/realtime_events');
function apply(base,patch){const out=structuredClone(base);for(const path of patch.remove){let node=out;for(const key of path.slice(0,-1))node=node[key];delete node[path.at(-1)];}for(const edit of patch.set){let node=out;for(const key of edit.path.slice(0,-1))node=node[key]||={};node[edit.path.at(-1)]=edit.value;}return out;}
test('WS以实际JSON快照计算增量：失效行动者删除，undefined数组项保留为null，新客户端基线一致',async t=>{
 const server=http.createServer(),packets=[],clients=[];let state={currentPlayerId:'player-a',phase:'playing',optional:undefined,nested:{hand:[undefined,'ace'],target:null}};
 const realtime=createRealtime({server,authenticate:()=>null,authorize:(_s,topic)=>topic==='wire',read:()=>state,execute:()=>{throw Error('not used');}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const url='ws://127.0.0.1:'+server.address().port+'/api/realtime';
 t.after(async()=>{for(const c of clients)c.terminate();realtime.close();await new Promise(resolve=>server.close(resolve));});
 function connect(){const ws=new WebSocket(url),own=[];clients.push(ws);ws.on('message',raw=>{const m=JSON.parse(raw);own.push(m);packets.push(m);if(m.type==='ready')ws.send(JSON.stringify({type:'subscribe',topic:'wire'}));});ws.on('open',()=>ws.send(JSON.stringify({type:'auth',token:''})));return {ws,own,async wait(predicate){const existing=own.find(predicate);if(existing)return existing;return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{ws.off('message',receive);reject(Error('JSON wire timeout'));},5000);function receive(raw){const m=JSON.parse(raw);if(predicate(m)){clearTimeout(timer);ws.off('message',receive);resolve(m);}}ws.on('message',receive);});}};}
 const first=connect(),initial=(await first.wait(p=>p.type==='snapshot')).data;assert.deepEqual(initial,JSON.parse(JSON.stringify(state)));assert.equal(Object.hasOwn(initial,'optional'),false);assert.deepEqual(initial.nested.hand,[null,'ace']);
 state={currentPlayerId:undefined,phase:'between_games',optional:undefined,nested:{hand:[undefined,'king'],target:null}};await realtime.publish('wire');
 const changed=await first.wait(p=>p.type==='event'&&p.seq===1);assert.equal(changed.delta,true);assert.ok(changed.data.remove.some(p=>p.join('.')==='currentPlayerId'));assert.ok(changed.data.set.every(edit=>Object.hasOwn(edit,'value')));assert.deepEqual(apply(initial,changed.data),JSON.parse(JSON.stringify(state)));
 const second=connect(),snapshot=(await second.wait(p=>p.type==='snapshot')).data;assert.deepEqual(snapshot,apply(initial,changed.data));assert.equal(Object.hasOwn(snapshot,'currentPlayerId'),false);
 state={currentPlayerId:'player-b',phase:'playing',nested:{hand:[undefined,'queen'],target:null}};await realtime.publish('wire');const event=await second.wait(p=>p.type==='event'&&p.seq===2);assert.deepEqual(apply(snapshot,event.data),JSON.parse(JSON.stringify(state)));
});
