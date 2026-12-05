'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createRulesRuntime}=require('../renderer/source_rules_runtime'),{createEstateEngine}=require('../renderer/estate_source_engine');
function fixture(t,game){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'game-waiting-')),runtime=createRulesRuntime(),profiles=new Map();
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 for(const id of ['QQ:owner','QQ:peer','QQ:guest','QQ:other'])profiles.set(id,structuredClone(runtime.seedProfile({id,name:id},{coins:id==='QQ:guest'?1:10000,syncVersion:1})));
 const options={profiles,dataDir:dir,save(){},clock:()=>1791800000000,random:()=>.4},gid='QQ-Group:waiting-'+game,key=runtime.api.roomKey(game,gid);let engine=createEstateEngine(options),sequence=0;
 const native=!['poker','landlord','farkle'].includes(game);
 return {profiles,runtime,gid,key,dir,room:()=>JSON.parse(engine.shared().storage[key]||'null'),world:()=>engine.shared(),restart(){engine=createEstateEngine(options);},
  run(id,op,requestId){return engine.run(id,native?'qqGame':game,native?[game,...op]:op,{trustedPlugin:true,qqContext:{groupId:gid,isPrivate:false},requestId:requestId||'waiting-lifecycle-'+(++sequence)});}};
}
for(const game of ['demon','dmd','love','alchemy','tomb','fishingCard','fourKnife','poker','landlord','farkle'])test(game+'等待房退出：实付退款、房主转交、重复请求及重启',async t=>{
 const f=fixture(t,game);await f.run('QQ:owner',['开房']);const fee=10000-f.profiles.get('QQ:owner').coins;assert.ok(fee>0);
 await f.run('QQ:peer',['加入']);assert.equal(f.profiles.get('QQ:peer').coins,10000-fee);
 const exited=await f.run('QQ:owner',['退出'],'owner-exit');assert.equal(f.profiles.get('QQ:owner').coins,10000);assert.equal(f.room().ownerId||f.room().players[0].id,'QQ:peer');assert.deepEqual(f.room().players.map(p=>p.id),['QQ:peer']);
 if(['poker','landlord','farkle'].includes(game)){const table=exited.view?.pokerTable||exited.view?.landlordTable||exited.view?.farkleTable;assert.ok(!table||table.status==='menu','The HTTP result immediately returns to the menu');assert.ok(!(table?.players||table?.seats||[]).some(player=>player.name==='QQ:peer'),'The old peer is absent from the returned menu');}
 assert.equal(f.profiles.get('QQ:owner').webLeisureRooms?.[game],undefined);
 f.restart();assert.equal((await f.run('QQ:owner',['退出'],'owner-exit')).duplicate,true);assert.equal(f.profiles.get('QQ:owner').coins,10000);
 await f.run('QQ:owner',['退出']);assert.equal(f.profiles.get('QQ:owner').coins,10000);assert.equal(f.room().players.length,1);
 await f.run('QQ:peer',['退出']);assert.equal(f.profiles.get('QQ:peer').coins,10000);assert.equal(f.room(),null);assert.equal(f.profiles.get('QQ:peer').webLeisureRooms?.[game],undefined);
 await f.run('QQ:peer',['退出']);assert.equal(f.profiles.get('QQ:peer').coins,10000);
});
for(const game of ['alchemy','fishingCard','poker','landlord','farkle'])test(game+'等待房清理：仅房主、付费与游客分别处理、全员解除房间指向',async t=>{
 const f=fixture(t,game);await f.run('QQ:owner',['开房']);await f.run('QQ:guest',['加入']);
 let denied;try{denied=await f.run('QQ:guest',['清理']);}catch(error){assert.match(error.message,/房主/);}
 assert.ok(f.room());assert.equal(f.profiles.get('QQ:owner').coins<10000,true);assert.equal(f.profiles.get('QQ:guest').coins,1);
 if(denied)assert.match(denied.view?.quote||denied.message,/房主|等待|进行/);
 await f.run('QQ:owner',['清理'],'owner-clear');assert.equal(f.room(),null);assert.equal(f.profiles.get('QQ:owner').coins,10000);assert.equal(f.profiles.get('QQ:guest').coins,1);
 for(const id of ['QQ:owner','QQ:guest'])assert.equal(f.profiles.get(id).webLeisureRooms?.[game],undefined);
 f.restart();await f.run('QQ:owner',['清理'],'owner-clear');assert.equal(f.profiles.get('QQ:owner').coins,10000);
});
test('赏金进行中的房间不能由清理指令跳过结算',async t=>{
 const f=fixture(t,'bounty');await f.run('QQ:owner',['人机']);const before=f.room();assert.equal(before.status,'playing');
 for(const id of ['QQ:other','QQ:owner']){const result=await f.run(id,['清理']);assert.match(result.view?.quote||result.message,/进行中|结算/);assert.equal(f.room().status,'playing');assert.equal(f.room().players.length,before.players.length);}
});
test('斗地主全部重置别名均受原处理器保护，不能清除进行中的牌局',async t=>{
 const f=fixture(t,'landlord');await f.run('QQ:owner',['人机']);assert.notEqual(f.room().status,'finished');
 for(const op of ['清理','重置','强制清理','clear','reset'])await assert.rejects(f.run('QQ:owner',[op]),/进行中|无效的庄园操作/);
 assert.equal(f.profiles.get('QQ:owner').coins,9950);assert.ok(f.room());
});
test('原JS处理器直接执行：退出最后一个斗地主席位清除私聊指向，重置别名不能跳过进行中结算',async()=>{
 const runtime=createRulesRuntime({now:1791800000000,random:()=>.4}),api=runtime.api,id='QQ:native-waiting',gid='QQ-Group:native-waiting';
 api.saveProfile(runtime.seedProfile({id,name:'原指令玩家'},{coins:10000}));
 const ctx={isPrivate:false,player:{userId:id,name:'原指令玩家'},group:{groupId:gid}},msg={sender:{userId:id,nickname:'原指令玩家'},groupId:gid},args={at:[]};
 await api.handleLandlord(ctx,msg,['开房'],args);const activeKey='aff.landlord.active.v1:'+encodeURIComponent(id);
 api.jsonSet(activeKey,{gid});await api.handleLandlord(ctx,msg,['退出'],args);assert.equal(api.jsonGet(api.roomKey('landlord',gid),null),null);assert.equal(api.jsonGet(activeKey,null),null);assert.equal(api.loadProfile(id).coins,10000);
 await api.handleLandlord(ctx,msg,['人机'],args);const before=JSON.stringify(api.jsonGet(api.roomKey('landlord',gid),null));
 for(const op of ['清理','重置','强制清理','clear','reset']){await api.handleLandlord(ctx,msg,[op],args);assert.equal(JSON.stringify(api.jsonGet(api.roomKey('landlord',gid),null)),before);assert.equal(api.loadProfile(id).coins,9950);}
});
