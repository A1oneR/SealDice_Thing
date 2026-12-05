'use strict';
// These are the original QQ room objects stored in the shared rules world.
// No web practice table, shadow wallet or second admission is created here.
const crypto=require('node:crypto');
const {games,handlers,hasValidSeats}=require('./qq_game_rules');
const clone=value=>JSON.parse(JSON.stringify(value));
const prefixes={blackjack:'21点',demon:'恶魔',dmd:'神抽',love:'爱赢一切',alchemy:'炼金',tomb:'古墓',bounty:'赏金',fishingCard:'钓鱼牌',fourKnife:'四只刀',auction:'竞拍'};
const allowed=Object.fromEntries(Object.entries({
  blackjack:'状态 抽牌 停牌 出牌 使用 王牌 放弃 教程',
  demon:'状态 盘面 开始 机器人 开枪 使用 购买 认输 退出 教程 百科',
  dmd:'状态 开始 机器人 抽牌 收手 使用 退出 教程',
  love:'状态 开始 机器人 看牌 公开 宣告 确认公开 下注 过牌 跟注 加注 全押 弃牌 下一轮 投降 认输 退出 教程',
  alchemy:'状态 开始 机器人 选牌 选择 使用 结束 停手 退出 教程',
  tomb:'状态 开始 机器人 选择 拿 取 跳过 背包 下一墓 下一局 退出 教程',
  bounty:'状态 地图 私图 行动 确认 移动 攻击 射击 搜索 调查 使用 装备 武器 道具 仓库 购买 开始 机器人 退出 教程',
  fishingCard:'状态 开始 机器人 抽牌 分牌 吃牌 出牌 弃牌 摸牌 下一局 退出 教程',
  fourKnife:'状态 开始 机器人 看牌 刁牌 过牌 跟注 加注 全押 弃牌 下一局 买进 上诉 再来一局 退出 教程',
  auction:'状态 私图 探索 出价 确认 撤回 放弃 使用 技能 助手 工具 开始 机器人 退出 教程'
}).map(([game,verbs])=>[game,new Set(verbs.split(' '))]));
const detailOperations=new Set(['教程','百科','背包','武器','道具','仓库','助手','工具']);
function member(room,id){return room?.player ? room.player.id===id : Array.isArray(room?.players)&&room.players.some(p=>p?.id===id&&!p.isBot);}
function roomId(key,room){return 'qq-native-'+crypto.createHash('sha256').update(key+'|'+String(room._nativeWebId||room.createdAt||room.id||'legacy')).digest('hex').slice(0,32);}
function rooms(runtime,id){
  const out=[];
  for(const [key,raw] of runtime.storage){
    const match=/^aff\.room\.v1:([^:]+):(.+)$/.exec(key);
    if(!match||!games.has(match[1])||!raw)continue;
    let room,gid;try{room=JSON.parse(raw);gid=decodeURIComponent(match[2]);}catch{continue;}
    if(!room||!member(room,id))continue;
    out.push({id:roomId(key,room),game:match[1],gid,key,room});
  }
  return out;
}
// Hidden values must be absent from the JSON, not merely painted face-down.
function redactHidden(value){
  if(Array.isArray(value))return value.map(redactHidden);
  if(value&&typeof value==='object'){
    if(value.hidden)return {hidden:true};
    return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,redactHidden(item)]));
  }
  return value;
}
function viewFor(runtime,row,id){
  if(!hasValidSeats(row.room))throw Error('旧牌局席位记录不完整');
  const api=runtime.api,room=clone(row.room);let view;
  switch(row.game){
    case 'blackjack':view=api.blackjackView(room);break;
    case 'demon':view=api.demonView(api.DemonGame.revive(room),id);break;
    case 'dmd':view=api.dmdView(room);break;
    case 'love':view=api.loveView(room,id,true);break;
    case 'alchemy':view=api.alchemyView(room,id);break;
    case 'tomb':view=api.tombView(room);break;
    case 'bounty':view=api.bountyView(room,id,true);break;
    case 'fishingCard':view=api.fishCardView(room,id);break;
    case 'fourKnife':
      for(const player of room.players){player.cards=player.cards||[];player.front=player.front||[];player.back=player.back||[];}
      view=api.fourKnifeView(room,id,true);break;
    case 'auction':view=api.auctionRoomView(room,id,'',true);break;
    default:throw Error('未知原牌局');
  }
  view=redactHidden(clone(view));
  if(view.fishingCardTable)for(const pile of view.fishingCardTable.deal.piles)delete pile.cards;
  // Native prefilled private-chat commands are not browser credentials/actions.
  for(const key of ['privateHandCommand','privateInfoCommand','targetUserId'])delete view[key];
  return view;
}
function buttonsFor(runtime,game,view){
  const keyboard=runtime.api.officialKeyboard(view),result=[];
  for(const row of keyboard?.content?.rows||keyboard?.rows||[])for(const button of row.buttons||[]){
    const action=button.action||{},text=String(action.data||'').replace(/^\.yan\s+/,'').replace(/^\./,'');
    if(!text.startsWith(prefixes[game]+' '))continue;
    const command=text.slice(prefixes[game].length+1).replace(/（[^）]*）/g,'').trim();
    if(!allowed[game].has(command.split(/\s+/)[0]))continue;
    result.push({label:button.render_data?.label||command,command,draft:action.enter===false});
  }
  return result;
}
function project(runtime,row,id){
  let view;
  try{view=viewFor(runtime,row,id);}
  catch(error){
    // An incomplete historical QQ snapshot must not prevent unrelated wallet
    // queries/refunds from committing. Never fill in a deck or award a result.
    return {id:row.id,game:row.game,status:row.room.status,phase:row.room.phase||'',mode:row.room.modeKey||row.room.mode||'',needsRepair:true,
      view:{kind:'profile',title:prefixes[row.game]+' · 旧牌局待检查',lines:['这份旧房间记录缺少完整牌局字段，请在QQ查看状态后重新同步。'],quote:''},operations:['状态'],buttons:[]};
  }
  return {id:row.id,game:row.game,status:row.room.status,phase:row.room.phase||'',mode:row.room.modeKey||row.room.mode||'',view,
    operations:[...allowed[row.game]],buttons:buttonsFor(runtime,row.game,view)};
}
function state(runtime,p){return rooms(runtime,p.id).map(row=>project(runtime,row,p.id));}
function results(runtime,p,receipts,canonicalFinal=final=>final){
  const live=new Set(rooms(runtime,p.id).map(row=>row.game+'|'+row.gid)),seen=new Set(),out=[];
  const terminalReceipts=[...receipts].reverse().filter(entry=>Array.isArray(entry?.receipt?.nativeFinalRooms)).sort((a,b)=>(b.time||0)-(a.time||0));
  for(const entry of terminalReceipts)for(const saved of entry.receipt.nativeFinalRooms){
    if(!saved||!games.has(saved.game)||typeof saved.gid!=='string'||!saved.room||typeof saved.room!=='object'||Array.isArray(saved.room))continue;
    const final=canonicalFinal(saved);
    if(!member(final.room,p.id)||live.has(final.game+'|'+final.gid))continue;
    const key=runtime.api.roomKey(final.game,final.gid),id=roomId(key,final.room);if(seen.has(id))continue;seen.add(id);
    out.push({...project(runtime,{...final,key,id},p.id),closed:true,operations:[],buttons:[]});
    if(out.length>=6)return out;
  }
  return out;
}
function observe(runtime,p,game,id,frames,qqContext){
  const pointer=runtime.storage.get('aff.'+game+'.active.v1:'+encodeURIComponent(p.id));
  let active;try{active=pointer?JSON.parse(pointer):null;}catch{}
  const gid=qqContext?.isPrivate&&active?.gid?active.gid:qqContext?.groupId;
  const selected=rooms(runtime,p.id).find(row=>row.game===game&&(id?row.id===id:row.gid===gid));
  // QQ creation has no prior table; its first turn is displayed in the snapshot.
  if(!selected)return;
  runtime.observeActions((name,args,execute)=>{
    const room=args[0];
    const actor=name==='bjAdvance'?(room?.turn==='enemy'?room.enemy:room?.player):name==='fishCardFinishDeal'?room?.players?.[args[1]]:typeof args[1]==='object'?args[1]:room?.players?.find(player=>player.id===args[1]);
    const bot=actor?.isBot || (room?.enemy&&args[1]===room.enemy);
    const result=execute();
    if(bot&&room){const next={...selected,room:clone(room)};delete next.key;delete next.gid;
      if(JSON.stringify(next.room)!==JSON.stringify(frames.at(-1)?.room))frames.push(next);
    }
    return result;
  });
}
function replay(runtime,p,frames){return frames.filter(row=>member(row.room,p.id)).slice(-32).map(row=>project(runtime,row,p.id));}
async function command(runtime,p,args){
  const [game,id,...tokens]=args,row=rooms(runtime,p.id).find(row=>row.game===game&&row.id===id);
  if(!row)throw Error('未找到你参与的QQ牌局，房间可能已退出或结束');
  const op=tokens[0];if(!allowed[game]?.has(op))throw Error('该操作不能用于接续QQ牌局');
  if(project(runtime,row,p.id).needsRepair)throw Error('旧牌局记录不完整，请保留原记录并在QQ检查后重新同步');
  const privateOperation=(game==='love'&&['公开','宣告','看牌'].includes(op))||['私图','探索','看牌'].includes(op);
  const receipt=await runtime.nativeGameCommand(p,game,handlers[game],tokens,row.gid,privateOperation);
  Object.assign(p,runtime.api.loadProfile(p.id,p.name));
  // Rebuild the requesting player's view. Handler view arrays can contain
  // private replies intended for other players and must never reach a browser.
  const current=rooms(runtime,p.id).find(next=>next.game===game&&next.id===id);
  const final=receipt.nativeFinalRooms?.find(next=>member(next.room,p.id));
  const detail=detailOperations.has(op)&&receipt.views?.length===1?redactHidden(clone(receipt.view)):null;
  if(detail)for(const key of ['privateHandCommand','privateInfoCommand','targetUserId'])delete detail[key];
  return {messages:[...receipt.messages,...(receipt.view?.quote?[receipt.view.quote]:[])],view:current?viewFor(runtime,current,p.id):final?viewFor(runtime,final,p.id):null,detail,nativeFinalRooms:receipt.nativeFinalRooms};
}
module.exports={state,results,command,rooms,project,viewFor,member,roomId,allowed,observe,replay};
