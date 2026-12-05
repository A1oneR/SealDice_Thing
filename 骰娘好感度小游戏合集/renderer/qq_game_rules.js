'use strict';
// QQ tables keep their native handlers, private replies and group identifiers.
// Their wallets and room storage commit through the same queue as web purchases.
const handlers={blackjack:'handleBlackjack',demon:'handleDemon',dmd:'handleDmd',love:'handleLove',alchemy:'handleAlchemy',tomb:'handleTomb',bounty:'handleBounty',fishingCard:'handleFishingCard',fourKnife:'handleFourKnife',auction:'handleAuction'};
const games=new Set(Object.keys(handlers));
const crypto=require('node:crypto');
// A partial historical seat must not be treated as a playable participant.
// Keep its raw record intact until it is repaired through an explicit process.
const validSeat=seat=>seat&&typeof seat==='object'&&!Array.isArray(seat)&&typeof seat.id==='string'&&seat.id.length>0;
function hasValidSeats(room){return !!room&&typeof room==='object'&&!Array.isArray(room)&&(!Object.hasOwn(room,'players')||Array.isArray(room.players)&&room.players.every(validSeat))&&(!Object.hasOwn(room,'player')||validSeat(room.player));}
const isStorageKey=key=>key==='aff.demon.board.v1'||/^aff\.room\.v1:(blackjack|demon|dmd|love|alchemy|tomb|bounty|fishingCard|fourKnife|auction):/.test(key)||/^aff\.(poker|blackjack|demon|dmd|farkle|love|tomb|bounty|auction|landlord|alchemy|fishingCard|fourKnife|cthulhudle)\.active\.v1:/.test(key);
async function command(runtime,p,args,options){
  if(!options.trustedPlugin)throw Error('QQ牌局仅允许可信插件调用');
  const [game,...tokens]=args;if(!games.has(game))throw Error('未知QQ牌局');
  const receipt=await runtime.qqGameCommand(p,handlers[game],tokens,options.qqContext||{});
  // An incarnation survives saves/restarts, but a newly created table gets a
  // new ID. An old browser tab cannot accidentally act on the next QQ game.
  for(const [key,raw] of runtime.storage)if(key.startsWith('aff.room.v1:'+game+':')&&raw){
    let room;try{room=JSON.parse(raw);}catch{continue;}
    let gid;try{gid=decodeURIComponent(key.slice(('aff.room.v1:'+game+':').length));}catch{continue;}
    if(gid&&hasValidSeats(room)&&!room._nativeWebId){room._nativeWebId=crypto.randomUUID();runtime.storage.set(key,JSON.stringify(room));}
  }
  // An original handler may finish and clear a newly created table before
  // its first save. A timestamp (or the group key) is not its incarnation.
  for(const final of receipt.nativeFinalRooms||[])if(!final.room._nativeWebId){
    const saved=JSON.parse(runtime.storage.get(runtime.api.roomKey(final.game,final.gid))||'null');
    final.room._nativeWebId=saved?.status==='finished'?saved._nativeWebId:crypto.randomUUID();
  }
  Object.assign(p,runtime.api.loadProfile(p.id,p.name));
  return receipt;
}
module.exports={games,handlers,isStorageKey,command,hasValidSeats};
