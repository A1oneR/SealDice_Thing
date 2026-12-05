'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../renderer/estate_console.html'),'utf8'),start=html.indexOf('    function startRoomPolling(roomId) {'),end=html.indexOf('    function stopRoomPolling()',start),source=html.slice(start,end);
assert.ok(start>=0&&end>start,'The actual room subscription handler must be present');
async function fixture(){const callbacks=[],timers=[],applied=[],left=[];
 const sandbox={window:{connectWebRealtime:()=>Promise.resolve(),estateRealtime:{subscribe:(_topic,fn)=>callbacks.push(fn),connected:()=>true}},console,stopRoomPolling(){},tabletopSessionGeneration:1,activeStageRoom:{id:'room-a'},webActionPending:false,legacyTabletopPending:false,setTimeout:fn=>timers.push(fn),setInterval:()=>1,applyLiveRoom:data=>applied.push(data),showBotReplay:async()=>{},getEffectiveUser:()=>({id:'own'}),returnToTabletopLobby:reason=>left.push(reason)};
 vm.runInNewContext(source,sandbox);sandbox.startRoomPolling('room-a');await Promise.resolve();await Promise.resolve();assert.equal(callbacks.length,1);
 return {sandbox,timers,applied,left,receive:callbacks[0],control:{valid:()=>true},tick(){assert.ok(timers.length);timers.shift()();}};
}
for(const pending of ['webActionPending','legacyTabletopPending'])test('实际房间WS回调在'+pending+'期间保留对手更新，操作结束后仅应用一次',async()=>{
 const f=await fixture();f.sandbox[pending]=true;const data={room:{id:'room-a'},event:{actorId:'peer',replay:[]},alchemyState:{round:2}},work=f.receive(data,f.control);
 assert.equal(f.applied.length,0);assert.equal(f.timers.length,1);f.sandbox[pending]=false;f.tick();await work;assert.equal(f.applied.length,1);assert.equal(f.applied[0],data);
});
test('等待HTTP期间切换牌桌或订阅失效，旧WS更新不复活旧状态',async()=>{
 for(const invalidate of [f=>f.sandbox.tabletopSessionGeneration++,f=>f.sandbox.activeStageRoom={id:'room-b'},f=>f.control.valid=()=>false]){
  const f=await fixture();f.sandbox.webActionPending=true;const work=f.receive({room:{id:'room-a'},event:{actorId:'peer',replay:[]}},f.control);invalidate(f);f.tick();await work;assert.equal(f.applied.length,0);
 }
});
test('房间吊销在HTTP等待期间立即清理，不等待旧操作完成',async()=>{
 const f=await fixture();f.sandbox.webActionPending=true;await f.receive(null,{unsubscribed:true,reason:'您已离开'});assert.deepEqual(f.left,['您已离开']);assert.equal(f.timers.length,0);assert.equal(f.applied.length,0);
});
