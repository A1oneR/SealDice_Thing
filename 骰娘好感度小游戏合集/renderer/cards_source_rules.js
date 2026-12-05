'use strict';
// The SealDice rules own cards, tournaments, fees and payouts. Only the viewer's
// hand and already public cards leave this adapter; even hidden rank fields are removed.
const crypto=require('node:crypto');
const group=(p,game)=>p.webLeisureRooms?.[game]||'web-leisure:'+game+':'+p.id;
function fromRoom(runtime,p,game,room,quote='',privateHand=true){
 const api=runtime.api,view=game==='poker'?api.pokerView(room,p.id,privateHand,quote):api.landlordView(room,p.id,privateHand,quote);
 delete view.privateHandCommand;delete view.landlordHandDrafts;
 const me=room.players.findIndex(x=>x.id===p.id),table=view.pokerTable||view.landlordTable;
 Object.assign(table,{owner:room.ownerId===p.id,seated:me>=0,viewerIndex:me,viewerTurn:me>=0&&room.players[game==='poker'?room.turn:room.current]?.id===p.id,phase:room.status,entry:room.entry,doubleDeck:!!room.doubleDeck,landlordIndex:room.landlordIndex,minRaise:room.minRaise||0});
 if(game==='poker')for(const seat of table.seats)seat.cards=seat.cards.map(c=>c.hidden?{hidden:true}:c);
 if(game==='landlord'){
  table.players.forEach((seat,i)=>seat.isTurn=['bidding','playing'].includes(room.status)?i===room.current:['landlordReveal','reportChoice','reportPlayChoice'].includes(room.status)?i===room.landlordIndex:false);
  table.canPass=!!room.currentPlay?.length;
  if(room.status==='finished'&&room.tournamentResult)table.tournamentResult=room.tournamentResult;
 }
 return JSON.parse(JSON.stringify(view));
}
function view(runtime,p,game){const room=runtime.api.jsonGet(runtime.api.roomKey(game,group(p,game)),null);return room?fromRoom(runtime,p,game,room):runtime.api[game+'MenuView']();}
async function command(runtime,p,game,args,options={}){
 const api=runtime.api;let gid=group(p,game),actual=args;
 const current=api.jsonGet(api.roomKey(game,gid),null),seated=current?.players?.some(x=>x.id===p.id);
 if(options.qqContext){gid=options.qqContext.bindingExit?options.qqContext.groupId:(p.webLeisureRooms?.[game]||options.qqContext.groupId||gid);p.webLeisureRooms={...(p.webLeisureRooms||{}),[game]:gid};api.saveProfile(p);}
 else if(['联机开房','联机加入','返回单人'].includes(args[0])){
  if(seated&&current.status!=='finished')throw Error('请先完成当前牌局；等待中的房间可退出退款');
  if(args[0]==='返回单人'){p.webLeisureRooms=p.webLeisureRooms||{};delete p.webLeisureRooms[game];api.saveProfile(p);return {messages:['已返回个人牌桌'],view:view(runtime,p,game)};}
  let code;if(args[0]==='联机开房'){do{code=String(crypto.randomInt(100000,1000000));}while(api.jsonGet(api.roomKey(game,'web-room-'+code),null));actual=['开房',...args.slice(1)];}
  else {code=args[1];if(!/^\d{6}$/.test(code||''))throw Error('请输入六位房间码');const target=api.jsonGet(api.roomKey(game,'web-room-'+code),null);if(!target||target.status!=='waiting'||target.players.length>=(game==='poker'?6:target.doubleDeck?4:3))throw Error('房间不存在、已经开始或席位已满');actual=['加入'];}
  gid='web-room-'+code;p.webLeisureRooms={...(p.webLeisureRooms||{}),[game]:gid};api.saveProfile(p);
 }
 let room=api.jsonGet(api.roomKey(game,gid),null);
 if(['人机','单人','锦标赛'].includes(actual[0])&&p.webLeisureRooms?.[game]&&!options.qqContext)throw Error('请先返回个人牌桌，再开始人机或锦标赛');
 if(game==='landlord'&&room&&['清理','重置','强制清理','clear','reset','下一局','再来一局'].includes(actual[0])){
  if(['清理','重置','强制清理','clear','reset'].includes(actual[0])&&room.status==='waiting'){if(room.ownerId!==p.id)throw Error('只有房主能清理等待中的房间');}
  else if(room.status!=='finished'||!room.players.some(x=>x.id===p.id))throw Error('进行中的牌局不能清理或重开');
 }
 const wasSeated=room?.players?.some(player=>player.id===p.id);
 const receipt=await runtime.estateCommand(game,p,actual,{groupId:gid,isPrivate:false});
 room=api.jsonGet(api.roomKey(game,gid),null);
 if(wasSeated&&!room?.players?.some(player=>player.id===p.id)){
  receipt.view=api[game+'MenuView'](receipt.view?.quote||'已离开牌桌。');
  return receipt;
 }
 if(options.qqContext?.bindingExit){api.clearExitedRoomReferences(game,p.id,gid);Object.assign(p,api.loadProfile(p.id,p.name));}
 if(room&&!['教程','规则'].includes(actual[0])&&!/失败|无法入场/.test(receipt.view?.title||'')){
  const privateHand=!options.qqContext||options.qqContext.isPrivate||actual[0]==='看牌';
  receipt.view=fromRoom(runtime,p,game,room,receipt.view?.quote||'',privateHand);
 }
 if(receipt.view){delete receipt.view.privateHandCommand;delete receipt.view.landlordHandDrafts;}
 return receipt;
}
module.exports={view,fromRoom,command,group};
