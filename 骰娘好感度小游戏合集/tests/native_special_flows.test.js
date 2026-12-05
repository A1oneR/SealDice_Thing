'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createRulesRuntime}=require('../renderer/source_rules_runtime'),{createEstateEngine}=require('../renderer/estate_source_engine');
function rng(seed=17){return ()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296;}
function setup(t){
 const now=Date.UTC(2026,9,13,12),dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'native-special-')),runtime=createRulesRuntime({now}),profiles=new Map();
 for(const id of ['a','b','c','guest'])profiles.set(id,structuredClone(runtime.seedProfile({id,name:id},{coins:id==='guest'?0:100000,affection:200,syncVersion:1})));
 const options={dataDir,profiles,save(){},random:rng(),clock:()=>now};let engine=createEstateEngine(options),seq=0;
 t.after(()=>fs.rmSync(dataDir,{recursive:true,force:true}));
 return {profiles,runtime,get engine(){return engine;},restart(){engine=createEstateEngine(options);},room:(game,gid)=>JSON.parse(engine.shared().storage[runtime.api.roomKey(game,gid)]||'null'),
 qq:(id,game,args,gid,requestId='special-qq-'+(++seq),isPrivate=false)=>engine.run(id,'qqGame',[game,...args],{trustedPlugin:true,requestId,qqContext:{groupId:gid,isPrivate}}),
 web:(id,game,tableId,args,requestId='special-web-'+(++seq))=>engine.run(id,'nativeGame',[game,tableId,...args],{requestId})};
}
for(const [modeIndex,mode] of Object.keys(createRulesRuntime().api.DEMON_MODES).entries())test('原恶魔 '+mode+'：倍率入场、网页认输、重启与同群再开局不重复结算',async t=>{
 const h=setup(t),gid='QQ-Group:special-demon',entry=Math.round(100*h.runtime.api.DEMON_MODES[mode].multiplier);
 await h.qq('a','demon',['开房',mode],gid);await h.qq('b','demon',['加入'],gid);await h.qq('a','demon',['开始'],gid);
 const table=h.engine.inspect('a').state.nativeGames[0];assert.equal(table.view.demonScene.modeKey,mode);assert.equal(h.room('demon',gid).entry,entry);
 assert.equal(h.profiles.get('a').coins,100000-entry);assert.equal(h.profiles.get('b').coins,100000-entry);
 const key='mode-surrender-'+modeIndex;await h.web('a','demon',table.id,['认输'],key);
 assert.equal(h.room('demon',gid),null);assert.equal(h.profiles.get('a').coins,100000-entry);assert.equal(h.profiles.get('b').coins,100000+entry);
 for(const id of ['a','b']){const p=h.profiles.get(id);assert.equal(p.stats.demon.plays,1);assert.equal(p.demon.modeStats[mode],1);assert.equal(p.coins,100000+p.stats.demon.profit);assert.equal(p.affection,200+p.stats.demon.affection);assert.equal(h.engine.inspect(id).state.nativeGameResults[0].id,table.id);}
 const saved=JSON.stringify([...h.profiles]);h.restart();assert.equal((await h.web('a','demon',table.id,['认输'],key)).duplicate,true);assert.equal(JSON.stringify([...h.profiles]),saved);
 await h.qq('a','demon',['开房',mode],gid);const next=h.engine.inspect('a').state.nativeGames[0];assert.notEqual(next.id,table.id);const before=JSON.stringify([...h.profiles]);
 await assert.rejects(h.web('a','demon',table.id,['认输']),/参与的QQ牌局/);assert.equal(JSON.stringify([...h.profiles]),before);assert.equal(h.profiles.get('a').coins,100000-entry*2);
 await h.web('a','demon',next.id,['退出']);assert.equal(h.room('demon',gid),null);assert.equal(h.profiles.get('a').coins,100000-entry);
});
test('原恶魔四人：淘汰后重启继续认输，游客不结算，已淘汰席位不能重复记录',async t=>{
 const h=setup(t),gid='QQ-Group:special-four';await h.qq('a','demon',['开房','随机'],gid);
 for(const id of ['b','c','guest'])await h.qq(id,'demon',['加入'],gid);await h.qq('a','demon',['开始'],gid);
 const table=h.engine.inspect('a').state.nativeGames[0],guest=structuredClone(h.profiles.get('guest'));
 await h.web('a','demon',table.id,['认输']);assert.equal(h.room('demon',gid).deadPlayers.length,1);h.restart();
 await h.qq('b','demon',['认输'],gid);await h.web('guest','demon',table.id,['认输']);assert.equal(h.room('demon',gid),null);
 for(const id of ['a','b','c']){const p=h.profiles.get(id);assert.equal(p.stats.demon.plays,1);assert.equal(p.coins,100000+p.stats.demon.profit);assert.equal(p.affection,200+p.stats.demon.affection);}
 assert.equal(h.profiles.get('guest').coins,guest.coins);assert.equal(h.profiles.get('guest').affection,guest.affection);assert.deepEqual(h.profiles.get('guest').stats,guest.stats);
 const board=JSON.parse(h.engine.shared().storage['aff.demon.board.v1']);assert.ok(!board.some(p=>p.id==='guest'));assert.equal(new Set(board.map(p=>p.id)).size,board.length);
});
test('原爱赢一切：网页认输沿用原投降结算，双群私聊指向与无关房间不变',async t=>{
 const h=setup(t),gid='QQ-Group:love-selected',other='QQ-Group:love-other';
 for(const group of [gid,other]){await h.qq('a','love',['开房'],group);await h.qq('b','love',['加入'],group);await h.qq('a','love',['开始'],group);}
 const tables=h.engine.inspect('a').state.nativeGames,chosen=tables[0],before=structuredClone(h.room('love',other));
 const pointer=h.engine.shared().storage['aff.love.active.v1:a'];const result=await h.web('a','love',chosen.id,['认输'],'love-private-surrender01');
 assert.equal(h.room('love',gid).status,'finished');assert.equal(result.view.loveTable.status,'finished');assert.deepEqual(h.room('love',other),before);
 assert.equal(h.engine.shared().storage['aff.love.active.v1:a'],pointer);assert.equal(h.profiles.get('a').stats.love.plays,1);assert.equal(h.profiles.get('b').stats.love.plays,1);
 const saved=structuredClone([...h.profiles]);h.restart();assert.equal((await h.web('a','love',chosen.id,['认输'],'love-private-surrender01')).duplicate,true);assert.deepEqual([...h.profiles],saved);
});
test('原爱赢一切：选中群的私密宣告锁定、重启、双方确认公开，保持另一群指向及暗牌保密',async t=>{
 const h=setup(t),gid='QQ-Group:private-selected',other='QQ-Group:private-other';
 for(const group of [gid,other]){await h.qq('a','love',['开房'],group);await h.qq('b','love',['加入'],group);await h.qq('a','love',['开始'],group);}
 const selected=h.engine.inspect('a').state.nativeGames.find(row=>h.room('love',gid)._nativeWebId&&row.id===require('../renderer/native_games').roomId(h.runtime.api.roomKey('love',gid),h.room('love',gid)));
 const pointers=['a','b'].map(id=>h.engine.shared().storage['aff.love.active.v1:'+id]),otherRoom=JSON.stringify(h.room('love',other));
 for(let i=0;i<10&&h.room('love',gid).phase!=='reveal';i++){const room=h.room('love',gid);await h.web(room.players[room.turn].id,'love',selected.id,['过牌']);}
 assert.equal(h.room('love',gid).phase,'reveal');
 function revealFor(id){const room=h.room('love',gid),hand=room.players.find(p=>p.id===id).hand;for(let index=1;index<=hand.length;index++)for(const declaration of Object.values(h.runtime.api.LOVE_HANDS))for(const publicAs of ['',...Object.values(h.runtime.api.LOVE_CARD_TYPES).map(t=>t.name)])if(!h.runtime.api.loveValidateReveal(room,id,index,declaration.name,publicAs).error)return ['公开',String(index),declaration.name,publicAs].filter(Boolean);throw Error('No legal private declaration');}
 await h.web('a','love',selected.id,revealFor('a'));const peer=h.engine.inspect('b').state.nativeGames.find(row=>row.id===selected.id).view.loveTable;
 assert.equal(peer.players[0].revealLocked,true);assert.equal(peer.players[0].declaration,'');assert.ok(peer.players[0].cards.every(c=>c.hidden));assert.ok(!Object.hasOwn(peer.players[0],'pendingEvaluation'));
 h.restart();await h.web('b','love',selected.id,revealFor('b'));assert.equal(h.room('love',gid).phase,'reveal_confirm');
 await h.web('a','love',selected.id,['确认公开']);const room=h.room('love',gid);assert.equal(room.phase,'bet2');assert.ok(room.players.every(p=>p.revealedIndex>=0&&p.declarationName));
 assert.equal(JSON.stringify(h.room('love',other)),otherRoom);assert.deepEqual(['a','b'].map(id=>h.engine.shared().storage['aff.love.active.v1:'+id]),pointers);
 const visible=h.engine.inspect('b').state.nativeGames.find(row=>row.id===selected.id).view.loveTable;
 assert.equal(visible.players[0].cards.filter(c=>!c.hidden).length,1);assert.equal(h.profiles.get('a').stats.love.plays,0);
});
for(const [mode,maxRounds] of [['单局',1],['短时',3],['中时',6],['长时',12]])test('原钓鱼牌 '+mode+'：逐局真实操作、重启续局、末局结算和重复下一局不多扣入场',async t=>{
 const h=setup(t),gid='QQ-Group:fish-'+maxRounds;await h.qq('a','fishingCard',['人机',mode],gid);
 const table=h.engine.inspect('a').state.nativeGames[0];assert.equal(h.room('fishingCard',gid).maxRounds,maxRounds);
 let steps=0,restarted=false,lastArgs,lastId;
 while(h.room('fishingCard',gid)?.status!=='finished'&&steps++<1500){const room=h.room('fishingCard',gid);assert.ok(room);
  if(room.status==='round_result'){lastArgs=['下一局'];if(!restarted){h.restart();restarted=true;}}
  else{assert.equal(room.status,'playing');assert.equal(room.players[room.turn].id,'a');lastArgs=[room.phase==='draw'?'摸牌':'弃牌',...(room.phase==='draw'?[]:['1'])];}
  lastId='fish-mode-'+maxRounds+'-'+steps;await h.web('a','fishingCard',table.id,lastArgs,lastId);
  const after=h.room('fishingCard',gid),cards=[...after.drawPile,...after.publicPool,...after.players.flatMap(p=>[...p.hand,...p.scoreArea])];assert.equal(cards.length,56);assert.equal(new Set(cards.map(c=>c.id)).size,56);
 }
 assert.ok(steps<1500);const room=h.room('fishingCard',gid);assert.equal(room.round,maxRounds);const p=h.profiles.get('a');assert.equal(p.stats.fishingCard.plays,1);assert.equal(p.stats.fishingCard.fishingCardRounds,maxRounds);assert.equal(p.coins,100000+p.stats.fishingCard.profit);assert.equal(p.affection,200+p.stats.fishingCard.affection);
 const assets=JSON.stringify(p);h.restart();assert.equal((await h.web('a','fishingCard',table.id,lastArgs,lastId)).duplicate,true);assert.equal(JSON.stringify(h.profiles.get('a')),assets);
 await h.web('a','fishingCard',table.id,['下一局']);assert.equal(JSON.stringify(h.profiles.get('a')),assets);assert.equal(h.room('fishingCard',gid).status,'finished');
});
