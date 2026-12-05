'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{isDeepStrictEqual}=require('node:util');
const {connect}=require('./helpers/natural_realtime_suite');
const {server,estateEngine,estateProfiles,estateSessions,realtimeEvents}=require('../renderer/server');
const {createRulesRuntime}=require('../renderer/source_rules_runtime');
function comparableTables(tables){return tables.map(table=>{const copy=structuredClone(table);if(copy.game==='tomb')delete copy.view.tombScene?.secondsRemaining;return copy;});}
function moveFor(game,room,api,ids){
  const first=ids[0];
  if(game==='blackjack')return {id:first,args:[room.phase==='round_result'?'抽牌':'停牌']};
  if(game==='demon'){const actor=room.players[room.turn];return {id:actor.id,args:['开枪',String(room.players.findIndex(p=>p.id!==actor.id&&p.hp>0)+1)]};}
  if(game==='alchemy')return {id:room.players[room.turn].isBot?first:room.players[room.turn].id,args:[room.players[room.turn].isBot?'状态':'结束']};
  if(game==='dmd'){
    const actor=room.players[room.current];if(actor.isBot)return {id:first,args:['状态']};
    if(room.pending){const option=room.pending.options[0];return {id:actor.id,args:['使用',room.pending.name,api.dmdCardCode(option.card||option),option.playerId||'']};}
    return {id:actor.id,args:[room.board.length&&api.dmdSeaMonsterRemaining(room)===0?'收手':'抽牌']};
  }
  if(game==='tomb')return room.status==='between_games'?{id:first,args:['下一墓']}:{id:api.tombCurrentPlayer(room).isBot?first:api.tombCurrentPlayer(room).id,args:[api.tombCurrentPlayer(room).isBot?'状态':'拿',String(room.treasures.find(t=>!t.claimedById)?.slot||1)]};
  if(game==='fishingCard'){
    if(room.status==='round_result')return {id:first,args:['下一局']};
    if(room.status==='dealing'){const p=room.phase==='dealer_draw'?room.players[room.round===0?room.deal.dealerDraws.length:room.loserIndex??0]:room.players[room.deal.distributor];return {id:p.id,args:[room.phase==='dealer_draw'?'抽牌':'分牌']};}
    const actor=room.players[room.turn];return {id:actor.isBot?first:actor.id,args:actor.isBot?['状态']:room.phase==='draw'?['摸牌']:['弃牌','1']};
  }
  if(game==='love'){
    if(room.phase==='round_result')return {id:first,args:['下一轮']};
    if(room.phase==='reveal_confirm')return {id:first,args:['确认公开']};
    if(room.phase==='reveal'){
      const actor=room.players.find(p=>!p.isBot&&!p.revealLocked);assert.ok(actor);
      for(let index=1;index<=actor.hand.length;index++)for(const hand of Object.values(api.LOVE_HANDS))for(const publicAs of ['',...Object.values(api.LOVE_CARD_TYPES).map(t=>t.name)])if(!api.loveValidateReveal(room,actor.id,index,hand.name,publicAs).error)return {id:actor.id,args:['公开',String(index),hand.name,publicAs],isPrivate:true};
      throw Error('No valid original love declaration');
    }
    return {id:room.players[room.turn].id,args:['全押']};
  }
  if(game==='fourKnife'){
    if(room.status==='arranging')return {id:room.players.find(p=>!p.isBot&&!p.arranged).id,args:['刁牌','智能']};
    if(room.status==='showdown'&&room.isRollover)return {id:first,args:['下一局']};
    const actor=room.players[room.currentTurn];return {id:actor.id,args:['跟注']};
  }
  if(game==='auction'){const actor=room.players.find(p=>!p.isBot&&p.active&&p.confirmedRound!==room.round);assert.ok(actor);return {id:actor.id,args:actor.submittedRound===room.round?['确认']:['出价',actor.id===first?'2000000':'1000000']};}
  if(game==='bounty'){const actor=room.players.find(p=>!p.isBot&&!p.dead&&!p.extracted&&!p.locked);assert.ok(actor,'Active native bounty round has an unlocked human');return {id:actor.id,args:['行动','等待；等待']};}
  throw Error('Unknown native game');
}
test('十种QQ原牌局：QQ与网页轮流合法操作至自然终局，双方WS、钱包、好感和重复请求一致',async t=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port,clients=[],runtime=createRulesRuntime(),api=runtime.api;let sequence=0;
  t.after(async()=>{for(const client of clients)client.ws.terminate();realtimeEvents.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
  async function post(id,game,tableId,args,requestId){
    const init={method:'POST',headers:{'Content-Type':'application/json','x-session-token':id+'-token'},body:JSON.stringify({domain:'nativeGame',args:[game,tableId,...args],requestId})};
    for(let attempt=0;attempt<2;attempt++)try{const response=await fetch(base+'/api/estate/command',init),data=await response.json();assert.equal(response.status,200,JSON.stringify(data));assert.equal(data.ok,true);return data;}
    catch(error){if(attempt||!['ECONNRESET','UND_ERR_SOCKET'].includes(error.cause?.code))throw error;t.diagnostic(game+' transport reset; retrying the identical operation ID '+requestId);}
  }
  const games=['blackjack','demon','dmd','love','alchemy','tomb','bounty','fishingCard','fourKnife','auction'];
  for(const game of games.filter(game=>!process.env.NATIVE_GAME_TESTS||process.env.NATIVE_GAME_TESTS.split(',').includes(game)))await t.test(game,async t=>{
    const ids=['bridge-'+game+'-a',...(game==='blackjack'?[]:['bridge-'+game+'-b'])],gid='QQ-Group:bridge-natural-'+game,key=api.roomKey(game,gid),pair=[];
    t.after(()=>{for(const client of pair)client.ws.terminate();});
    for(const id of ids){estateProfiles.set(id,structuredClone(runtime.seedProfile({id,name:id},{coins:100000,affection:200,syncVersion:1})));estateSessions.set(id+'-token',{playerId:id,expiresAt:Date.now()+600000});const client=connect(base,id+'-token');clients.push(client);pair.push(client);await client.wait(packet=>packet.type==='ready');client.send({type:'subscribe',topic:'estate'});await client.wait(packet=>packet.type==='snapshot'&&packet.topic==='estate');}
    const qq=(id,args,isPrivate=false,requestId='bridge-qq-'+(++sequence))=>estateEngine.run(id,'qqGame',[game,...args],{trustedPlugin:true,qqContext:{groupId:gid,isPrivate},requestId});
    if(game==='auction')for(const id of ids)await qq(id,['助手','加布里埃拉']);
    await qq(ids[0],game==='blackjack'?['人机']:game==='bounty'?['人机','双排']:['开房',...(game==='fishingCard'?['短时']:game==='tomb'?['耐久']:[])]);
    if(ids.length>1){await qq(ids[1],['加入']);await qq(ids[0],['开始']);}
    const original=JSON.parse(estateEngine.shared().storage[key]),tableId=estateEngine.inspect(ids[0]).state.nativeGames.find(table=>table.game===game).id;
    let steps=0,lastMove,lastRequest,lastDomain,lastResult,finished;
    while(steps++<750){
      const room=JSON.parse(estateEngine.shared().storage[key]||'null');if(!room||room.status==='finished'){finished=room;break;}
      const move=moveFor(game,room,api,ids);assert.ok(ids.includes(move.id),'Native bots must yield to a real player: '+JSON.stringify(move));lastMove=move;lastRequest='bridge-natural-'+game+'-'+steps;
      const cursors=pair.map(client=>client.messages.length);lastDomain=steps%2?'nativeGame':'qqGame';
      if(lastDomain==='nativeGame'){
        lastResult=await post(move.id,game,tableId,move.args,lastRequest);
      }else lastResult=await qq(move.id,move.args,!!move.isPrivate,lastRequest);
      for(let i=0;i<ids.length;i++){
        const expected=estateEngine.inspect(ids[i]);
        const event=await pair[i].wait(packet=>packet.type==='event'&&packet.topic==='estate'&&isDeepStrictEqual(comparableTables(packet.decoded.state.nativeGames),comparableTables(expected.state.nativeGames))&&isDeepStrictEqual(comparableTables(packet.decoded.state.nativeGameResults),comparableTables(expected.state.nativeGameResults)),cursors[i]);
        // Independent real-time projections may straddle a second. Compare all
        // logical fields exactly, then validate the original live countdown.
        if(game==='tomb')for(const row of [...event.decoded.state.nativeGames,...event.decoded.state.nativeGameResults]){const seconds=row.view.tombScene.secondsRemaining,other=[...expected.state.nativeGames,...expected.state.nativeGameResults].find(table=>table.id===row.id)?.view.tombScene.secondsRemaining;assert.ok(Number.isInteger(seconds)&&seconds>=0&&seconds<=60);assert.ok(Math.abs(seconds-other)<=1);}
        assert.equal(event.decoded.profile.coins,expected.profile.coins);assert.equal(event.decoded.profile.affection,expected.profile.affection);
        assert.ok(!Object.hasOwn(event.decoded,'nativeFinalRooms'));
      }
    }
    assert.ok(steps<750,game+' never reached a natural terminal state: '+JSON.stringify({room:JSON.parse(estateEngine.shared().storage[key]||'null'),lastMove,quote:lastResult?.message}));
    const saved=ids.map(id=>{const p=estateProfiles.get(id),stats=p.stats[game];assert.ok(stats.plays>=1,game+' recorded a terminal result');assert.equal(p.coins,100000+stats.profit);assert.equal(p.affection,200+stats.affection);return structuredClone({coins:p.coins,affection:p.affection,stats});});
    if(!finished)for(const id of ids){const result=estateEngine.inspect(id).state.nativeGameResults.find(row=>row.id===tableId);assert.ok(result?.closed);assert.deepEqual(result.operations,[]);}
    const retry=lastDomain==='qqGame'?await qq(lastMove.id,lastMove.args,!!lastMove.isPrivate,lastRequest):await post(lastMove.id,game,tableId,lastMove.args,lastRequest);assert.equal(retry.duplicate,true);
    ids.forEach((id,i)=>{const p=estateProfiles.get(id);assert.deepEqual({coins:p.coins,affection:p.affection,stats:p.stats[game]},saved[i]);});
    for(const client of pair)client.ws.terminate();
  });
});
