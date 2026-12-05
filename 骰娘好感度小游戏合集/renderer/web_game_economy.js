'use strict';
// These two older web engines express virtual pots. Bridge actual invested
// amounts to the shared ledger, rather than inventing a starter wallet or
// charging a loss only after the player has already spent their funds elsewhere.
function players(game,type){return type==='blackjack'?[game.p1,game.p2]:game.players;}
function fundedGame(game,type,room,profiles){
 if(!room)return;
 game.webFunding ||= {};
 for(const p of players(game,type).filter(p=>p&&!p.isBot)){
  const profile=profiles.get(p.id),seat=room.players.find(s=>s.id===p.id&&!s.isBot);
  const invested=type==='blackjack'?game.entryFee:Math.max(0,Number(p.totalInvested)||0);
  if(!Number.isSafeInteger(invested)||invested<0)throw Error('牌桌投入金额无效');
  let record=game.webFunding[p.id];
  if(!record){if(seat?.authenticated&&profile&&profile.coins<invested)throw Object.assign(Error('游戏币不足，无法入场'),{status:400});record=game.webFunding[p.id]={paid:!!seat?.authenticated&&!!profile&&profile.coins>=invested,invested:0};p.paid=record.paid;}
  if(!record.paid)continue;
  const due=invested-record.invested;
  if(due<0)throw Error('牌桌累计投入异常');
  if(due){if(!profile||profile.coins<due)throw Object.assign(Error('游戏币不足，下注未执行'),{status:400});profile.coins-=due;record.invested=invested;profile.syncVersion=(profile.syncVersion||0)+1;profile._dirty=true;profile.updatedAt=Date.now();}
 }
}
function syncRoomStatus(game,room){if(game&&room)room.status=game.phase==='finished'?'finished':game.phase==='waiting'?'waiting':'playing';}
function settleGame(game,type,room,profiles,runtime){
 syncRoomStatus(game,room);
 if(!game||game.phase!=='finished'||game.profileSettled)return;
 if(!room){game.profileSettled=true;return;}
 fundedGame(game,type,room,profiles);
 const rules=game.affConfig||{},win=Number(rules.win??5),loss=Number(rules.loss??-10);
 for(const p of players(game,type).filter(p=>p&&!p.isBot)){
  const funding=game.webFunding[p.id],profile=profiles.get(p.id);if(!funding?.paid||!profile)continue;
  const won=type==='blackjack'?game.winner?.id===p.id:!!p.isSweepWinner||Number(p.reward)>0;
  const reward=type==='blackjack'?(won?game.entryFee*2:0):Math.max(0,Number(p.reward)||0);
  if(!Number.isSafeInteger(reward))throw Error('牌桌奖励金额无效');
  const delta=type==='fourKnife'&&p.affectionDelta!=null?Number(p.affectionDelta):won?win:loss;
  const shadow=runtime.seedProfile(p,JSON.parse(JSON.stringify(profile)));
  shadow.coins=Math.min(2000000000,shadow.coins+reward);
  runtime.api.changeAffection(shadow,delta);
  const extra={affectionDelta:delta};
  if(type==='fourKnife')Object.assign(extra,{sweeps:p.isSweepWinner?1:0,fourOfAKind:p.isFourOfAKind?1:0,bestHand:p.frontHand&&p.backHand?`前[${p.frontHand.text}]后[${p.backHand.text}]`:''});
  runtime.api.recordGame(shadow,type,won?'win':'loss',type==='blackjack'?Math.max(0,p.hp):0,reward-funding.invested,extra);
  runtime.api.saveProfile(shadow);
  for(const key of ['coins','affection','stats'])profile[key]=JSON.parse(JSON.stringify(shadow[key]));
  profile.syncVersion=(profile.syncVersion||0)+1;profile._dirty=true;profile.updatedAt=Date.now();
 }
 game.profileSettled=true;
}
function reconcile(rooms,profiles,runtime){
 for(const room of rooms.values())for(const [type,key] of [['blackjack','bjGame'],['fourKnife','fkGame']])if(room[key]){fundedGame(room[key],type,room,profiles);settleGame(room[key],type,room,profiles,runtime);}
}
module.exports={fundedGame,settleGame,reconcile,syncRoomStatus};
