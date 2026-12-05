'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createRulesRuntime}=require('../renderer/source_rules_runtime'),{createEstateEngine}=require('../renderer/estate_source_engine');
function fixture(t,game,seed=13){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'native-finish-')),runtime=createRulesRuntime(),id='QQ:native-finish-'+game,profiles=new Map();t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 profiles.set(id,structuredClone(runtime.seedProfile({id,name:'终局牌手'},{coins:10000,affection:200,syncVersion:1})));
 let randomState=seed;const random=()=>{randomState=(Math.imul(randomState,1664525)+1013904223)>>>0;return randomState/4294967296;},gid='QQ-Group:native-finish-'+game,key=runtime.api.roomKey(game,gid),options={profiles,dataDir:dir,save(){},clock:()=>1791800000000,random};let engine=createEstateEngine(options),sequence=0;
 return {id,profiles,runtime,dir,key,room:()=>JSON.parse(engine.shared().storage[key]||'null'),restart(){engine=createEstateEngine(options);},run(args,requestId){return engine.run(id,'qqGame',[game,...args],{trustedPlugin:true,qqContext:{groupId:gid,isPrivate:false},requestId:requestId||'native-finish-'+(++sequence)});}};
}
function actionFor(f,game,room){
 const api=f.runtime.api;
 if(game==='alchemy'){
  const player=room.players[room.turn];if(player.isBot)return ['状态'];
  const element=player.hand.find(c=>c.type==='ELEMENT'&&c.attr!=='CONSERVATION');
  if(element)return ['选牌',player.hand.map((c,i)=>c.type==='ELEMENT'&&(c.attr===element.attr||c.attr==='CONSERVATION')?i+1:0).filter(Boolean).join(',')];
  const magic=player.hand.findIndex(c=>c.type==='MAGIC');return magic>=0?['使用',String(magic+1)]:['结束'];
 }
 if(game==='fishingCard'){
  if(room.status==='round_result')return ['下一局'];if(room.status==='dealing')return ['分牌'];
  const player=room.players[room.turn];if(player.isBot)return ['状态'];if(room.phase==='draw')return ['摸牌'];
  const index=player.hand.findIndex(c=>room.publicPool.some(x=>api.fishCardCanEat(c,x)));return [index>=0?'吃牌':'弃牌',String(index>=0?index+1:1)];
 }
 if(game==='tomb'){
  if(room.status==='between_games')return ['下一墓'];const player=api.tombCurrentPlayer(room);if(player.isBot)return ['状态'];
  return ['拿',String(room.treasures.find(t=>!t.claimedById).slot)];
 }
 if(game==='dmd'){
  if(room.players[room.current].isBot)return ['状态'];
  if(room.pending){const option=room.pending.options[0];assert.ok(option,'A mandatory effect has a legal target');return ['使用',room.pending.name,api.dmdCardCode(option.card||option),option.playerId||''];}
  return [room.board.length&&api.dmdSeaMonsterRemaining(room)===0?'收手':'抽牌'];
 }
 if(game==='love'){
  if(room.phase==='round_result')return ['下一轮'];
  if(room.phase==='reveal'){
   const player=room.players.find(p=>p.id===f.id);for(const common of ['',...Object.keys(api.LOVE_CARD_TYPES)])for(let i=1;i<=player.hand.length;i++)for(const hand of Object.values(api.LOVE_HANDS)){
    const publicAs=api.LOVE_CARD_TYPES[common]?.name||'';if(!api.loveValidateReveal(room,f.id,i,hand.name,publicAs).error)return ['公开',String(i),hand.name,publicAs];
   }throw Error('No legal declaration for the real hand');
  }
  if(room.phase==='reveal_confirm')return ['确认公开'];return [room.players[room.turn]?.isBot?'状态':'跟注'];
 }
 throw Error('Unknown finish strategy');
}
for(const [game,mode,rounds] of [['alchemy','',12],['fishingCard','短时',3],['tomb','耐久',4],['dmd','',1],['love','',1]])test('原QQ'+game+'完整自然终局、途中重启、经济与档案一致，重复终局不多发奖励',async t=>{
 const f=fixture(t,game);await f.run(['人机',...(mode?[mode]:[])]);assert.equal(f.profiles.get(f.id).coins,9900);let steps=0,lastArgs,lastResult;
 while(f.room()?.status!=='finished'&&steps++<500){const room=f.room();lastArgs=actionFor(f,game,room);lastResult=await f.run(lastArgs,'native-natural-step-'+steps);if(steps===4)f.restart();}
 assert.ok(steps<500,game+' did not reach a real terminal state: '+JSON.stringify({room:f.room(),args:lastArgs,quote:lastResult?.view?.quote}));
 const room=f.room(),p=f.profiles.get(f.id),stats=p.stats[game];assert.equal(room.settled,true);assert.equal(stats.plays,1);assert.equal(stats.wins+stats.losses+stats.draws,1);
 assert.equal(p.coins,10000+stats.profit,'The wallet agrees with the recorded net result');assert.equal(p.affection,200+stats.affection,'The real affection balance agrees with the recorded settlement');
 if(game==='fishingCard'){assert.equal(room.round,rounds);assert.equal(room.rounds.length,rounds);assert.equal(stats.fishingCardRounds,rounds);}
 if(game==='tomb'){assert.equal(room.gameNo,rounds);assert.equal(room.players.find(player=>player.id===f.id).gameResults.length,rounds);}
 if(game==='alchemy')assert.ok(stats.alchemyRounds>=rounds);
 const snapshot=structuredClone({coins:p.coins,affection:p.affection,stats});f.restart();
 await f.run(lastArgs,'native-natural-step-'+steps);await f.run(['状态']);await f.run(['状态']);
 const reloaded=f.profiles.get(f.id);assert.deepEqual({coins:reloaded.coins,affection:reloaded.affection,stats:reloaded.stats[game]},snapshot);
});
for(const mode of ['pve','pvp'])test('原钓鱼牌'+mode+'胜负结算更新真实好感，游客与机器人不结算，重复调用不重发',()=>{
 const runtime=createRulesRuntime(),api=runtime.api;
 const ranked=[api.fishCardPlayer('fish-winner','胜者',false,true),api.fishCardPlayer('fish-bot','机器人',true,true),api.fishCardPlayer('fish-guest','游客',false,false),api.fishCardPlayer('fish-loser','败者',false,true)];
 for(const player of ranked){runtime.seedProfile(player,{coins:9900,affection:200});player.totalScore=100;player.cardsEaten=2;player.scoreArea=[];}
 const room={mode,entry:100,round:3,players:ranked};api.fishCardSettle(room,ranked);
 for(const [i,player] of ranked.entries()){
  const p=runtime.profile(player.id);
  if(player.isBot||!player.paid){assert.equal(p.coins,9900);assert.equal(p.affection,200);assert.equal(p.stats.fishingCard.plays,0);continue;}
  const delta=mode==='pve'?(i===0?api.affectionRules().win:api.affectionRules().loss):api.rankedAffection(i,ranked.length);
  assert.equal(p.affection,200+delta);assert.equal(p.coins,i===0?10100:9900);assert.equal(p.stats.fishingCard.plays,1);assert.equal(p.stats.fishingCard.affection,delta);assert.equal(p.stats.fishingCard.fishingCardRounds,3);
 }
 assert.equal(room.settled,true);const saved=ranked.map(player=>runtime.profile(player.id));api.fishCardSettle(room,ranked);assert.deepEqual(ranked.map(player=>runtime.profile(player.id)),saved);
});
