'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../renderer/native_games_client.js'),'utf8');
const start=source.indexOf('  function update(state,id){'),end=source.indexOf('  async function submit(){',start);
assert.ok(start>=0&&end>start);
function fixture(){
 const timers=[],renders=[];
 const context={tables:[],owner:null,selected:null,busy:false,pending:null,generation:0,lastView:'',queued:null,revision:-1,replays:[],
  dialog:{close(){},replaceChildren(){}},notice:{textContent:''},lock(){},setTimeout:(fn,ms)=>{assert.equal(ms,1500);timers.push(fn);},
  render(){if(!context.tables.some(t=>t.id===context.selected))context.selected=context.tables[0]?.id||null;renders.push({selected:context.selected,tables:structuredClone(context.tables)});}
 };
 vm.runInNewContext(source.slice(start,end),context);
 const row=(id,label=id)=>({id,view:{title:label},operations:['状态']});
 const state=(rev,...rows)=>({nativeGamesRevision:rev,nativeGames:rows,nativeGameResults:[]});
 async function finish(){for(let i=0;i<30;i++){await Promise.resolve();if(timers.length)timers.shift()();else if(!context.busy&&!context.replays.length)return;}assert.fail('Replay did not drain');}
 return {context,timers,renders,row,state,finish};
}
test('原QQ牌局回放：HTTP最新状态抵达后，排队旧WS回放不能复活已退出的房间',async()=>{
 const h=fixture(),c=h.context; c.update(h.state(1,h.row('old')), 'a');
 const first=c.replayRealtime(h.state(2,h.row('old','first-final')),'a',[h.row('old','frame1'),h.row('old','frame2')],()=>true);
 await c.replayRealtime(h.state(3,h.row('old','queued-final')),'a',[h.row('old','queued-frame')],()=>true);
 const terminal=h.state(4);terminal.nativeGameResults=[{...h.row('old','terminal'),closed:true,operations:[]}];
 c.update(terminal,'a');await h.finish();await first;
 assert.equal(c.selected,'old');assert.equal(c.tables[0].view.title,'terminal');assert.equal(c.tables[0].closed,true);
 const latest=h.renders.findIndex(r=>r.tables[0]?.closed);assert.ok(latest>=0);assert.ok(h.renders.slice(latest).every(r=>r.tables[0]?.closed));
});
test('原QQ牌局回放：退出后空快照取消后续旧帧，无房间复活；过期连接不应用终态',async()=>{
 const h=fixture(),c=h.context; c.update(h.state(1,h.row('old')), 'a');
 const playing=c.replayRealtime(h.state(2,h.row('old')),'a',[h.row('old','frame1'),h.row('old','frame2')],()=>true);
 c.update(h.state(3),'a');await h.finish();await playing;assert.equal(c.tables.length,0);
 assert.ok(!h.renders.some(r=>r.tables.some(t=>t.view.title==='frame2')));
 await c.replayRealtime(h.state(4,h.row('old')),'a',[h.row('old')],()=>false);assert.equal(c.tables.length,0);
 c.update(h.state(4,h.row('active')),'a');let connected=true;
 const interrupted=c.replayRealtime(h.state(5,h.row('active','invalid-final')),'a',[h.row('active','valid-frame'),h.row('active','invalid-frame')],()=>connected);
 connected=false;await h.finish();await interrupted;
 assert.equal(c.tables[0].view.title,'valid-frame');assert.ok(!h.renders.some(r=>r.tables.some(t=>['invalid-final','invalid-frame'].includes(t.view.title))));
});
test('原QQ牌局回放：迁移或退出登录后，旧账户帧及旧操作凭据均失效',async()=>{
 const h=fixture(),c=h.context; c.update(h.state(1,h.row('old')), 'a');c.pending={requestId:'old-account-request'};
 const playing=c.replayRealtime(h.state(2,h.row('old')),'a',[h.row('old','frame1'),h.row('old','frame2')],()=>true);
 c.update(h.state(1,h.row('migrated')),'b');await h.finish();await playing;
 assert.equal(c.owner,'b');assert.equal(c.selected,'migrated');assert.equal(c.pending,null);assert.equal(c.busy,false);
 c.update(null,null);assert.equal(c.tables.length,0);assert.equal(c.selected,null);
});
