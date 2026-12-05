'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createRulesRuntime}=require('../renderer/source_rules_runtime'),{createEstateEngine}=require('../renderer/estate_source_engine');
function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'native-web-')),runtime=createRulesRuntime(),profiles=new Map();t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  for(const id of ['a','b','c'])profiles.set(id,structuredClone(runtime.seedProfile({id,name:'牌手'+id},{coins:100000,affection:200,syncVersion:1})));
  let engine=createEstateEngine({profiles,dataDir:dir,save(){}}),sequence=0;
  return {profiles,runtime,dir,get engine(){return engine;},restart(){engine=createEstateEngine({profiles,dataDir:dir,save(){}});},
    qq:(game,args,gid='QQ-Group:native-web',id='a')=>engine.run(id,'qqGame',[game,...args],{trustedPlugin:true,qqContext:{groupId:gid},requestId:'native-qq-step-'+(++sequence)}),
    web:(game,room,args,id='a',requestId='native-web-step-'+(++sequence))=>engine.run(id,'nativeGame',[game,room,...args],{requestId}),
    room:(game,gid='QQ-Group:native-web')=>JSON.parse(engine.shared().storage[runtime.api.roomKey(game,gid)]||'null')};
}

test('接续原牌局的教程和武器库返回独立说明，保留实时牌面及原规则分页',async t=>{
  const h=fixture(t);await h.qq('blackjack',['人机']);const table=h.engine.inspect('a').state.nativeGames[0];
  const tutorial=await h.web('blackjack',table.id,['教程','2']);assert.equal(tutorial.detail.tutorial.page,2);assert.ok(tutorial.detail.tutorial.entries.length>0);assert.deepEqual(tutorial.view.blackjackTable,table.view.blackjackTable);
  assert.equal((await h.web('blackjack',table.id,['状态'])).detail,null);
  await h.qq('bounty',['人机']);const bounty=h.engine.inspect('a').state.nativeGames.find(row=>row.game==='bounty');
  const library=await h.web('bounty',bounty.id,['武器','2']);assert.deepEqual(library.detail,JSON.parse(JSON.stringify(h.runtime.api.bountyLibraryView('weapon','2'))));assert.ok(library.view.bountyScene);
  assert.equal(h.profiles.get('a').coins,99900);await assert.rejects(h.web('bounty',bounty.id,['武器','2'],'c'),/参与的QQ牌局/);
});

test('原钓鱼牌混合房定庄Bot自动抽牌及分牌，停在真人操作且保持56张牌守恒',async t=>{
  const h=fixture(t);await h.qq('fishingCard',['开房','短时']);await h.qq('fishingCard',['加入'],'QQ-Group:native-web','b');await h.qq('fishingCard',['开始']);
  const table=h.engine.inspect('a').state.nativeGames[0];await h.web('fishingCard',table.id,['抽牌']);await h.qq('fishingCard',['抽牌'],'QQ-Group:native-web','b');
  const room=h.room('fishingCard');assert.equal(room.deal.dealerDraws.length,4);
  if(room.status==='dealing'){assert.equal(room.phase,'choose_piles');assert.equal(room.players[room.deal.distributor].isBot,false);}
  else{assert.equal(room.status,'playing');assert.equal(room.players[room.turn].isBot,false);assert.equal([...room.drawPile,...room.publicPool,...room.players.flatMap(p=>[...p.hand,...p.scoreArea])].length,56);}
});
for(const game of ['blackjack','demon','dmd','love','alchemy','tomb','bounty','fishingCard','fourKnife','auction'])test('QQ原'+game+'房间在网页显示，同一原房间继续操作且不重复入场',async t=>{
  const h=fixture(t);if(game==='auction')await h.qq(game,['助手','加布里埃拉']);
  await h.qq(game,['人机']);const before=h.room(game);assert.ok(before,game+' should create a native room');
  const state=h.engine.inspect('a').state,table=state.nativeGames.find(row=>row.game===game);assert.ok(table);assert.match(table.id,/^qq-native-/);assert.equal(table.view.kind,game);
  assert.equal(h.engine.inspect('c').state.nativeGames.length,0,'A nonmember receives no native room');
  const coins=h.profiles.get('a').coins;
  const result=await h.web(game,table.id,['状态']);assert.equal(result.profile.coins,coins);assert.equal(h.room(game)._nativeWebId,before._nativeWebId);assert.equal(result.state.nativeGames[0].id,table.id);
  await assert.rejects(h.web(game,table.id,['状态'],'c'),/参与的QQ牌局/);
  await assert.rejects(h.web(game,table.id,['人机']),/不能用于接续/);
  await assert.rejects(h.web(game,table.id,['清理']),/不能用于接续/);
  h.restart();assert.equal(h.engine.inspect('a').state.nativeGames[0].id,table.id);
  assert.equal(h.profiles.get('a').coins,coins);
});
test('原21点暗牌数值从网页JSON移除，投降重试和重启不重复结算，旧页面不能操作新局',async t=>{
  const h=fixture(t);await h.qq('blackjack',['人机']);const table=h.engine.inspect('a').state.nativeGames[0];
  assert.deepEqual(table.view.blackjackTable.enemy.hand[0],{hidden:true});assert.equal(table.view.blackjackTable.enemy.sum,null);
  assert.ok(table.buttons.some(button=>button.command==='停牌'));
  const request='native-web-surrender-one';await h.web('blackjack',table.id,['放弃'],'a',request);const ended=structuredClone(h.profiles.get('a').stats.blackjack),balance=h.profiles.get('a').coins;
  h.restart();const retry=await h.web('blackjack',table.id,['放弃'],'a',request);assert.equal(retry.duplicate,true);assert.deepEqual(h.profiles.get('a').stats.blackjack,ended);assert.equal(h.profiles.get('a').coins,balance);
  await h.qq('blackjack',['人机']);const next=h.engine.inspect('a').state.nativeGames[0];assert.notEqual(next.id,table.id);
  await assert.rejects(h.web('blackjack',table.id,['停牌']),/参与的QQ牌局/);assert.equal(h.profiles.get('a').coins,balance-100);
});
test('原四只刀多个群房间的私人看牌固定选中房间，不被最后私聊指针重定向',async t=>{
  const h=fixture(t);await h.qq('fourKnife',['人机'],'QQ-Group:first');await h.qq('fourKnife',['人机'],'QQ-Group:second');
  const before=h.engine.inspect('a').state.nativeGames,selected=before[0],other=before[1];
  const own=selected.view.fourKnifeTable.seats.find(p=>p.id==='a');assert.equal(own.cards.length,4);
  for(const seat of selected.view.fourKnifeTable.seats.filter(p=>p.id!=='a'))assert.ok(seat.cards.every(card=>card.hidden&&!card.rank&&!card.suit));
  const result=await h.web('fourKnife',selected.id,['看牌']);assert.deepEqual(result.view.fourKnifeTable.seats.find(p=>p.id==='a').cards,own.cards);
  assert.notDeepEqual(own.cards,other.view.fourKnifeTable.seats.find(p=>p.id==='a').cards);
  const pointer=JSON.parse(h.engine.shared().storage['aff.fourKnife.active.v1:a']);assert.equal(pointer.gid,'QQ-Group:second','Reading a selected private hand does not replace the existing QQ pointer');
});
test('钓鱼牌网页分牌堆不含原始牌值，收进的牌及公共牌保持可见',async t=>{
  const h=fixture(t);await h.qq('fishingCard',['人机']);const table=h.engine.inspect('a').state.nativeGames[0].view.fishingCardTable;
  assert.ok(table.deal.piles.every(p=>!Object.hasOwn(p,'cards')));
  const original=h.room('fishingCard');assert.deepEqual(table.publicPool,original.publicPool);
  original.players.forEach((player,i)=>assert.deepEqual(table.players[i].eaten,player.scoreArea));
});
test('不完整旧QQ房间不会阻断无关消费与退款，不编造牌库或结算',async t=>{
  const h=fixture(t),key=h.runtime.api.roomKey('demon','QQ-Group:legacy-incomplete'),old={ownerId:'a',players:[{id:'a',name:'牌手a',hand:[7,8]}],status:'playing'};
  h.engine.adopt({storage:{[key]:JSON.stringify(old)}});
  const table=h.engine.inspect('a').state.nativeGames[0];assert.equal(table.needsRepair,true);assert.deepEqual(table.operations,['状态']);assert.ok(!JSON.stringify(table).includes('hand'));
  const payment=await h.engine.run('a','sdk',['pay','200'],{requestId:'native-legacy-payment01'});assert.equal(payment.profile.coins,99800);
  const refund=await h.engine.run('a','sdk',['refund','native-legacy-payment01'],{requestId:'native-legacy-refund01'});assert.equal(refund.profile.coins,100000);assert.deepEqual(JSON.parse(h.engine.shared().storage[key]),old);
});
test('QQ多群Bot回放归属实际操作的房间，网页回放暗牌仍只返回隐藏对象',async t=>{
  const h=fixture(t);await h.qq('blackjack',['人机'],'QQ-Group:first');await h.qq('blackjack',['人机'],'QQ-Group:second');
  const tables=h.engine.inspect('a').state.nativeGames,events=[];h.engine.subscribe(event=>events.push(event));
  await h.qq('blackjack',['停牌'],'QQ-Group:second');const event=events.at(-1),frames=h.engine.replayFor('a',event);
  assert.ok(frames.length);assert.ok(frames.every(frame=>frame.id===tables[1].id));assert.deepEqual(h.engine.replayFor('c',event),[]);
  for(const frame of frames)for(const card of frame.view.blackjackTable.enemy.hand)if(card.hidden)assert.deepEqual(card,{hidden:true});
});
