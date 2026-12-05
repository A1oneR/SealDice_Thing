'use strict';
// Account decisions and asset merging use the original QQ handlers.
const operations=new Set(['rename','register','recover','confirm','admin','bind','group-bind']);
const isStorageKey=key=>/^aff\.identity\.(?:migrated\.v1:|group\.v1:|migration_logs\.v1$)/.test(key);
async function command(runtime,profile,args,options){
 if(!options.trustedPlugin)throw Error('账户操作仅允许可信QQ插件调用');
 if(!operations.has(args[0]))throw Error('尚未接入的账户操作');
 if(args[0]==='bind'){
  const proof=options.qqContext?.binding;
  if(!proof||proof.sourceId!==profile.id||proof.targetId!==args[1]||String(proof.sourceGroupId||'')!==String(args[2]||'')||String(proof.targetGroupId||'')!==String(args[3]||''))throw Error('账户绑定缺少可信身份映射');
 }
 if(args[0]==='group-bind'){
  const proof=options.qqContext?.binding;
  if(!proof||proof.mode!=='group'||proof.targetId!==profile.id||proof.sourceGroupId!==args[1]||proof.targetGroupId!==args[2])throw Error('群绑定缺少可信身份映射');
 }
 const previous=profile.name,receipt=await runtime.accountCommand(profile,args.slice(1),options.qqContext||{},args[0],options.migrationCheck);
 if(profile.name!==previous){
  // A player can have an active web table and QQ table in different groups.
  // Rename only identity labels; cards, timers and economic records stay intact.
  for(const [key,value] of runtime.storage){
   if(!value)continue;
   if(/^aff\.room\.v1:/.test(key)){
    const room=JSON.parse(value);if(runtime.api.syncRoomPlayerName(room,profile.id,profile.name))runtime.storage.set(key,JSON.stringify(room));
   }else if(key===runtime.api.fishingKey(profile.id)){
    const session=JSON.parse(value);if(session){session.name=profile.name;runtime.storage.set(key,JSON.stringify(session));}
   }
  }
 }
 return receipt;
}
module.exports={operations,command,isStorageKey};
