'use strict';
const router=require('./web_games_router'),blackjack=require('./blackjack_engine'),fourKnife=require('./fourknife_engine'),bountyLobby=require('./bounty_lobby');
const clone=value=>JSON.parse(JSON.stringify(value));
function createWebGameStore(rooms){
 const plainSingles={blackjack:blackjack.singlePlayerGames,fourKnife:fourKnife.singleFourKnifeGames};
 function capture(){
  return {schema:1,rooms:[...rooms].map(([id,room])=>{
   const record=clone(room),games={};
   for(const [type,entry] of Object.entries(router.ENGINES))if(room[entry.gameKey]){delete record[entry.gameKey];games[type]=entry.engine.exportState(room[entry.gameKey]);}
   return [id,{room:record,games}];
  }),singles:Object.fromEntries(Object.entries(router.ENGINES).map(([type,entry])=>[type,[...entry.engine.singleGames].map(([id,game])=>[id,entry.engine.exportState(game)])])),
  plainSingles:clone(Object.fromEntries(Object.entries(plainSingles).map(([type,map])=>[type,[...map]]))),practiceProfiles:clone([...bountyLobby.practiceProfiles])};
 }
 function restore(snapshot){
  if(!snapshot)return;
  if(snapshot.schema!==1||!Array.isArray(snapshot.rooms)||!snapshot.singles||!snapshot.plainSingles)throw Error('网页桌游存档损坏，请保留原文件排查');
  const restoredRooms=new Map();
  for(const [id,row] of snapshot.rooms){const room=clone(row.room);for(const [type,state] of Object.entries(row.games||{})){const entry=router.ENGINES[type];if(!entry)throw Error('网页桌游存档类型未知');room[entry.gameKey]=entry.engine.restoreState(state);}restoredRooms.set(id,room);}
  const restoredSingles={};for(const [type,entry] of Object.entries(router.ENGINES))restoredSingles[type]=(snapshot.singles[type]||[]).map(([id,state])=>[id,entry.engine.restoreState(state)]);
  rooms.clear();for(const [id,room] of restoredRooms)rooms.set(id,room);
  for(const [type,entry] of Object.entries(router.ENGINES)){entry.engine.singleGames.clear();for(const [id,game] of restoredSingles[type])entry.engine.singleGames.set(id,game);}
  for(const [type,map] of Object.entries(plainSingles)){map.clear();for(const [id,game] of snapshot.plainSingles[type]||[])map.set(id,clone(game));}
  bountyLobby.practiceProfiles.clear();for(const [id,p] of snapshot.practiceProfiles||[])bountyLobby.practiceProfiles.set(id,clone(p));
 }
 function rename(id,name){
  const affected=[];
  function update(game,entry){
   if(!game)return false;let changed=false;
   for(const row of [...(game.players||[]),...(game.ranking||[]),...(game.lastRanking||[]),...(game.tournamentEntrants||[]),...(game.deadPlayers||[]),game.p1,game.p2,game.player,game.enemy].filter(Boolean))if(row.id===id&&row.name!==name){row.name=name;changed=true;}
   if(game.ownerId===id&&game.ownerName!==name){game.ownerName=name;changed=true;}
   if(game.winnerId===id && typeof game.winner==='string' && game.winner!==name){game.winner=name;changed=true;}
   for(const result of [game.settlement,game.result].filter(Boolean))if(result.winnerId===id&&result.winnerName!==name){result.winnerName=name;changed=true;}
   if(entry){const runtime=entry.engine.getRulesRuntime(game),key=runtime.api.profileKey(id),raw=runtime.storage.get(key);if(raw){const profile=JSON.parse(raw);profile.name=name;runtime.storage.set(key,JSON.stringify(profile));}changed=runtime.api.syncRoomPlayerName(game,id,name)||changed;}
   return changed;
  }
  for(const [roomId,room] of rooms){let changed=false;if(room.hostId===id&&room.hostName!==name){room.hostName=name;changed=true;}
   for(const seat of [...room.players,...room.spectators])if(seat.id===id&&seat.name!==name){seat.name=name;changed=true;}
   for(const entry of Object.values(router.ENGINES))changed=update(room[entry.gameKey],entry)||changed;
   changed=update(room.bjGame)||changed;changed=update(room.fkGame)||changed;
   if(changed){room.updatedAt=Date.now();affected.push(roomId);}
  }
  for(const entry of Object.values(router.ENGINES))for(const game of entry.engine.singleGames.values())update(game,entry);
  for(const map of Object.values(plainSingles))for(const game of map.values())update(game);
  for(const profile of bountyLobby.practiceProfiles.values())if(profile.id===id)profile.name=name;
  return affected;
 }
 function previewMigration(sourceId,targetId,adjust){return require('./account_identity').migrateWebSnapshot(capture(),sourceId,targetId,adjust);}
 function migrate(sourceId,targetId,adjust){const moved=previewMigration(sourceId,targetId,adjust);restore(moved.snapshot);return moved.affected;}
 return {capture,restore,rename,previewMigration,migrate};
}
module.exports={createWebGameStore};
