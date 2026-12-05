'use strict';
const {ENGINES,publicRoom}=require('./web_games_router');
function phase(room){
 const entry=ENGINES[room.gameType],game=entry?room[entry.gameKey]:room.bjGame||room.fkGame;
 if(game)return game.finished===true||[game.status,game.state,game.phase].includes('finished')?'finished':'playing';
 return room.status==='waiting'?'waiting':room.status==='finished'?'finished':'playing';
}
function manage({rooms,subject,roomId,close=false}){
 const room=rooms.get(String(roomId));if(!room)throw Object.assign(Error('房间不存在或已关闭'),{status:404});
 const id=subject.playerId,seated=room.players.some(p=>p.id===id&&!p.isBot),watching=room.spectators.some(p=>p.id===id);
 if(!seated&&!watching)throw Object.assign(Error('请先加入房间'),{status:403});
 const state=phase(room);
 if(close){
  if(room.hostId!==id)throw Object.assign(Error('只有房主可以关闭房间'),{status:403});
  if(state==='playing')throw Object.assign(Error('请先完成当前对局，再关闭房间'),{status:409});
  rooms.delete(room.id);return {ok:true,roomClosed:true,roomId:room.id};
 }
 // Returning to the lobby during a paid game preserves the original seat,
 // cards and stakes. It is not a surrender or an implicit refund.
 if(seated&&state==='playing')return {ok:true,retainedSeat:true,left:false,room:publicRoom(room)};
 room.spectators=room.spectators.filter(p=>p.id!==id);
 if(seated)room.players=room.players.filter(p=>p.id!==id);
 const humans=room.players.filter(p=>!p.isBot);
 if(!humans.length){rooms.delete(room.id);return {ok:true,left:true,roomClosed:true,roomId:room.id};}
 if(room.hostId===id){room.hostId=humans[0].id;room.hostName=humans[0].name;}
 room.updatedAt=Date.now();return {ok:true,left:true,roomId:room.id};
}
module.exports={phase,manage};
