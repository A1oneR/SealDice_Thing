'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createRulesRuntime}=require('../renderer/source_rules_runtime'),{createEstateEngine}=require('../renderer/estate_source_engine');
const rng=seed=>()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296;
function setup(t,coins=100000){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rollover-legacy-')),now=Date.UTC(2026,9,13,12),rt=createRulesRuntime({now}),profiles=new Map();
 for(const id of ['a','b','c'])profiles.set(id,structuredClone(rt.seedProfile({id,name:id},{coins,affection:200,syncVersion:1})));
 const options={profiles,save(){},dataDir:dir,clock:()=>now,random:rng(17)};let engine=createEstateEngine(options),seq=0;const gid='QQ-Group:rollover';t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 return {rt,profiles,gid,get engine(){return engine;},restart(){engine=createEstateEngine(options);},room:()=>JSON.parse(engine.shared().storage[rt.api.roomKey('fourKnife',gid)]||'null'),
  qq:(id,args,requestId='rollover-qq-'+(++seq))=>engine.run(id,'qqGame',['fourKnife',...args],{trustedPlugin:true,qqContext:{groupId:gid},requestId}),
  web:(id,table,args,requestId='rollover-web-'+(++seq))=>engine.run(id,'nativeGame',['fourKnife',table,...args],{requestId})};
}
async function showdown(h){
 await h.qq('a',['开房']);await h.qq('b',['加入']);await h.qq('c',['加入']);await h.qq('a',['开始']);const id=h.engine.inspect('a').state.nativeGames[0].id;
 for(const player of ['a','b','c'])await h.web(player,id,['刁牌','智能']);
 for(let i=0;i<20&&h.room().status==='betting';i++){const room=h.room();await h.web(room.players[room.currentTurn].id,id,['跟注']);}
 assert.equal(h.room().status,'showdown');assert.equal(h.room().isRollover,true,'Seeded real deal must produce a rollover');return id;
}
test('原四只刀延长赛：余额不足不把付费玩家改游客，不推进局数或部分扣费',async t=>{
 const h=setup(t),id=await showdown(h),room=h.room(),buyer=room.players.filter(p=>!p.isLeader).at(-1);assert.ok(buyer);
 await h.engine.run(buyer.id,'sdk',['pay',String(h.profiles.get(buyer.id).coins-50)],{requestId:'rollover-low-balance-001'});
 const before=JSON.stringify([...h.profiles]),raw=JSON.stringify(room);h.restart();const result=await h.web('a',id,['下一局']);
 assert.equal(h.room().round,1);assert.equal(JSON.stringify(h.room()),raw);assert.equal(JSON.stringify([...h.profiles]),before);assert.match(result.message,/不足/);assert.ok(h.room().players.every(p=>p.paid));
 await h.engine.run(buyer.id,'sdk',['refund','rollover-low-balance-001'],{requestId:'rollover-balance-return-001'});await h.web('a',id,['买进']);assert.equal(h.room().round,2);assert.ok(h.room().players.every(p=>p.paid));
});
test('原四只刀延长赛：领跑免底注、买进别名、重启与双端重复请求，终局统计匹配累计投入',async t=>{
 const h=setup(t),id=await showdown(h),old=h.room(),leaders=new Set(old.players.filter(p=>p.isLeader).map(p=>p.id)),carry=old.carryPot;
 h.profiles.set('observer',structuredClone(h.rt.seedProfile({id:'observer',name:'observer'},{coins:100000,affection:200,syncVersion:1})));
 const spectatorAssets=JSON.stringify([...h.profiles].filter(([id])=>id!=='observer'));const denied=await h.qq('observer',['下一局']);assert.match(denied.view.quote,/不在这张牌桌/);assert.equal(JSON.stringify(h.room()),JSON.stringify(old));assert.equal(JSON.stringify([...h.profiles].filter(([id])=>id!=='observer')),spectatorAssets);assert.equal(h.profiles.get('observer').coins,100000);assert.equal(h.profiles.get('observer').stats.fourKnife.plays,0);
 h.restart();await h.web('a',id,['买进'],'rollover-buyin-001');const next=h.room();assert.equal(next.round,2);assert.equal(next.carryPot,carry);assert.equal(next.pot,100*(3-leaders.size));
 for(const p of next.players){assert.equal(p.totalInvested,leaders.has(p.id)?100:200);assert.equal(h.profiles.get(p.id).coins,100000-p.totalInvested);}
 const assets=JSON.stringify([...h.profiles]),state=JSON.stringify(next);h.restart();assert.equal((await h.web('a',id,['买进'],'rollover-buyin-001')).duplicate,true);assert.equal(JSON.stringify([...h.profiles]),assets);assert.equal(JSON.stringify(h.room()),state);
 // An independent late next-round command is rejected by the actual arranging phase.
 await h.qq('b',['下一局']);assert.equal(JSON.stringify([...h.profiles]),assets);assert.equal(h.room().round,2);
 let guard=0;
 while(h.room()?.status!=='finished'&&guard++<30){let room=h.room();
  if(room.status==='showdown')await h.web('a',id,['下一局']);
  else if(room.status==='arranging')for(const p of room.players)await h.web(p.id,id,['刁牌','智能']);
  else if(room.status==='betting')await h.web(room.players[room.currentTurn].id,id,['跟注']);
  else assert.fail('Unexpected phase '+room.status);
 }
 assert.ok(guard<30);assert.equal(h.room().status,'finished');for(const p of h.room().players){const profile=h.profiles.get(p.id);assert.equal(profile.coins,100000+profile.stats.fourKnife.profit);assert.equal(profile.affection,200+profile.stats.fourKnife.affection);}
 const final=JSON.stringify([...h.profiles]);await h.web('a',id,['下一局']);assert.equal(JSON.stringify([...h.profiles]),final);
});
test('损坏QQ旧存档：非法JSON与错误players形状不阻断钱包、正常牌局和重启，原记录保留',async t=>{
 const h=setup(t),badKey=h.rt.api.roomKey('fourKnife','QQ-Group:broken-json'),shapeKey=h.rt.api.roomKey('fourKnife','QQ-Group:broken-shape'),raw='{"players":[',shape=JSON.stringify({players:{id:'a'},status:'playing'});
 h.engine.adopt({storage:{[badKey]:raw,[shapeKey]:shape}});
 const before=h.engine.inspect('a');assert.equal(before.profile.coins,100000);await h.engine.run('a','sdk',['pay','200'],{requestId:'legacy-pay-001'});await h.engine.run('a','sdk',['refund','legacy-pay-001'],{requestId:'legacy-refund-001'});
 await h.qq('a',['开房']);assert.equal(h.engine.inspect('a').state.nativeGames.length,1);h.restart();assert.equal(h.engine.inspect('a').profile.coins,99900);assert.equal(h.engine.shared().storage[badKey],raw);assert.equal(h.engine.shared().storage[shapeKey],shape);
});
test('损坏私聊旧指向：网页选择正常牌局仍可看牌，旧值原样保留不串群',async t=>{
 const h=setup(t),key='aff.fourKnife.active.v1:a',raw='{broken-pointer';h.engine.adopt({storage:{[key]:raw}});
 // Adopt a real room from a separate isolated engine, retaining the malformed pointer.
 const other=setup(t);await other.qq('a',['开房']);await other.qq('b',['加入']);await other.qq('a',['开始']);const roomKey=h.rt.api.roomKey('fourKnife',h.gid);h.engine.adopt({storage:{[roomKey]:other.engine.shared().storage[roomKey]}});
 const id=h.engine.inspect('a').state.nativeGames[0].id;await h.web('a',id,['看牌']);assert.equal(h.engine.shared().storage[key],raw);assert.equal(h.engine.inspect('a').state.nativeGames[0].id,id);
});
