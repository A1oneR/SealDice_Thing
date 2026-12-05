'use strict';
const {createRulesRuntime}=require('./source_rules_runtime');
const clone=value=>JSON.parse(JSON.stringify(value));
// Only server-side trusted storage reaches these helpers. Runtime objects and
// executable functions are rebuilt from local source, never deserialized code.
function captureRuntime(runtime){
 if(!runtime)throw Error('桌游规则上下文缺失');
 return clone({storage:[...runtime.storage],configs:[...runtime.configs]});
}
function restoreRuntime(snapshot,game){
 if(!snapshot||!Array.isArray(snapshot.storage)||!Array.isArray(snapshot.configs))throw Error('桌游规则存档损坏');
 const runtime=createRulesRuntime({botIds:(game.players||[]).filter(p=>p.isBot).map(p=>p.id)});
 runtime.storage.clear();for(const [key,value] of snapshot.storage)runtime.storage.set(key,value);
 runtime.configs.clear();for(const [key,value] of snapshot.configs)runtime.configs.set(key,value);
 return runtime;
}
function attachRoomAliases(game){Object.defineProperties(game,{state:{get:()=>game.status},entryFee:{get:()=>game.entry}});return game;}
module.exports={clone,captureRuntime,restoreRuntime,attachRoomAliases};
