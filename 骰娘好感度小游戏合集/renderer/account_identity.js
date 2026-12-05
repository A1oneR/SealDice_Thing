'use strict';
const clone=value=>JSON.parse(JSON.stringify(value));
// Rewrite ownership only. Request IDs, estate IDs/geology seeds and job IDs
// remain stable so an in-flight action cannot become a second purchase.
function storageKey(key,sourceId,targetId){
 const encodedSource=encodeURIComponent(sourceId),encodedTarget=encodeURIComponent(targetId);
 if(/^aff\.room\.v1:/.test(key)){
  const split=key.lastIndexOf(':'),gid=decodeURIComponent(key.slice(split+1));
  const next=gid===('private:'+sourceId)?'private:'+targetId:gid===('single:'+sourceId)?'single:'+targetId:/^web-leisure:[^:]+:/.test(gid)&&gid.slice(gid.indexOf(':',12)+1)===sourceId?gid.slice(0,gid.indexOf(':',12)+1)+targetId:gid;
  return key.slice(0,split+1)+encodeURIComponent(next);
 }
 if(/^aff\.(?:profile\.v1:|fishing\.v1:|work\.session\.v1:|store\.page\.v1:|scratch\.ticket\.v1:|videoPoker\.session\.v1:|logai\.comic\.v1:|\w+\.active\.v1:)/.test(key)&&key.endsWith(':'+encodedSource))return key.slice(0,-encodedSource.length)+encodedTarget;
 return key;
}
function assertRoom(room,sourceId,targetId){
 const seats=[...(room.players||[]),...(room.spectators||[])].filter(row=>row&&!row.isBot);
 if(seats.some(row=>row.id===sourceId)&&seats.some(row=>row.id===targetId))throw Error('两份档案同时参与同一房间，请先退出其中一席后再迁移；原档案保持不变');
}
function preflightStorage(runtime,sourceId,targetId){
 const source=runtime.profile(sourceId),target=runtime.profile(targetId);
 if(!source)return;
 const initial=Number(runtime.configs.get('初始游戏币'))||0;
 const coins=target?.registered?Number(source.coins)+Number(target.coins)-initial:Number(source.coins);
 if(!Number.isSafeInteger(coins)||coins>2000000000)throw Error('合并后的游戏币超过账户上限，请先处理余额；原档案保持不变');
 for(const [key,value] of runtime.storage){
  if(!value)continue;
  if(/^aff\.room\.v1:/.test(key))assertRoom(JSON.parse(value),sourceId,targetId);
 }
}
function migrateStorage(runtime,sourceId,targetId){
 for(const [key,value] of [...runtime.storage]){
  if(!value||/^aff\.(?:profile\.v1:|identity\.|recovery\.)/.test(key))continue;
  // Selected world records include rooms, per-user sessions and cached
  // ownership. JSON is decoded before rewriting; never edit arbitrary text.
  if(!/^aff\.(?:room\.|\w+\.active\.|fishing\.|work\.|store\.|scratch\.|videoPoker\.|logai\.|estate\.|exchange\.)/.test(key))continue;
  let parsed;try{parsed=JSON.parse(value);}catch{continue;}
  const adjusted=runtime.api.identityAdjusted(parsed,sourceId,targetId),nextKey=storageKey(key,sourceId,targetId);
  if(nextKey!==key){
   const existing=runtime.storage.get(nextKey);
   if(existing&&existing!==JSON.stringify(adjusted))throw Error('迁移目标存在同类未结算记录，请先结算；原档案保持不变');
   runtime.storage.set(key,'');
  }
  runtime.storage.set(nextKey,JSON.stringify(adjusted));
 }
}
function migrateWebSnapshot(snapshot,sourceId,targetId,adjust){
 const copy=clone(snapshot),affected=[];
 for(const [id,row] of copy.rooms){assertRoom(row.room,sourceId,targetId);if(JSON.stringify(row).includes(sourceId))affected.push(id);}
 for(const map of [copy.plainSingles,copy.singles])for(const rows of Object.values(map))if(rows.some(([id])=>id===sourceId)&&rows.some(([id])=>id===targetId))throw Error('两份档案都有同类网页个人牌局，请先结算后再迁移；原档案保持不变');
 const migrated=adjust(copy,sourceId,targetId);
 // Embedded source rule storage uses encoded keys and JSON strings.
 for(const row of [...migrated.rooms.map(([,row])=>row),...Object.values(migrated.singles).flat().map(([,state])=>({games:{single:state}}))]){
  for(const state of Object.values(row.games||{}))if(state.runtime?.storage){
   const entries=new Map();
   for(const [key,value] of state.runtime.storage){let parsed;try{parsed=JSON.parse(value);}catch{parsed=null;}
    const newKey=storageKey(key,sourceId,targetId),newValue=parsed===null?value:JSON.stringify(adjust(parsed,sourceId,targetId));
    if(entries.has(newKey)&&entries.get(newKey)!==newValue)throw Error('网页牌局的身份记录冲突，请先结算后再迁移');entries.set(newKey,newValue);
   }state.runtime.storage=[...entries];
  }
 }
 return {snapshot:migrated,affected};
}
module.exports={storageKey,preflightStorage,migrateStorage,migrateWebSnapshot};
