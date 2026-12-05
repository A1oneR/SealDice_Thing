'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../renderer/estate_console.html'),'utf8');
const start=html.indexOf('    async function showBotReplay('),end=html.indexOf('    let webActionPending',start);
assert.ok(start>=0&&end>start);
function fixture(type,single=false){
 const renders=[],timers=[],disabled=[{disabled:false}],cancelled=[];
 const sandbox={tabletopSessionGeneration:1,activeStageRoom:single?null:{id:'room',gameType:type},
  isSingleBlackjackActive:single&&type==='blackjack',isSingleFourKnifeActive:single&&type==='fourKnife',
  singleBlackjackState:null,singleFourKnifeState:null,fkBotStepTimer:null,BOT_OBSERVATION_MS:1500,
  renderStageView:room=>renders.push(structuredClone(room)),
  renderBlackjackStage:(state,isSingle)=>renders.push({state:structuredClone(state),isSingle}),
  renderFourKnifeStage(state,isSingle){renders.push({state:structuredClone(state),isSingle});sandbox.fkBotStepTimer='unexpected-bot-request';},
  setTimeout:(fn,ms)=>{assert.equal(ms,1500);timers.push(fn);},clearTimeout:id=>cancelled.push(id),
  document:{getElementById:()=>({prepend(){}}),createElement:()=>({style:{}}),querySelectorAll:()=>disabled}};
 vm.runInNewContext(html.slice(start,end),sandbox);return {sandbox,renders,timers,disabled,cancelled};
}
for(const type of ['blackjack','fourKnife'])for(const single of [false,true])test('实际回放函数映射'+type+(single?'单人':'房间')+'牌面、保留1.5秒并在离开后取消旧帧',async()=>{
 const f=fixture(type,single),frames=[{actorName:'Bot1',state:{round:1}},{actorName:'Bot2',state:{round:2}}];
 const pending=f.sandbox.showBotReplay(type,frames,1);
 assert.equal(f.renders.length,1);assert.equal(f.disabled[0].disabled,true);assert.equal(f.timers.length,1);
 if(single){assert.equal(f.renders[0].isSingle,true);assert.equal(f.sandbox[type==='blackjack'?'singleBlackjackState':'singleFourKnifeState'].round,1);}
 else assert.equal(f.renders[0][type==='blackjack'?'bjState':'fkState'].round,1);
 if(type==='fourKnife'&&single){assert.deepEqual(f.cancelled,['unexpected-bot-request']);assert.equal(f.sandbox.fkBotStepTimer,null);}
 f.sandbox.tabletopSessionGeneration++;f.sandbox.activeStageRoom=null;f.timers.shift()();await pending;
 assert.equal(f.renders.length,1,'Leaving must not revive frame two');
});
