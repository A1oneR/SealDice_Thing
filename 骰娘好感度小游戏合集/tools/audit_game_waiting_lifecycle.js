'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createRulesRuntime}=require('../renderer/source_rules_runtime'),{createEstateEngine}=require('../renderer/estate_source_engine');
const games=['blackjack','demon','dmd','love','alchemy','tomb','bounty','fishingCard','fourKnife','auction','poker','landlord','farkle','cthulhudle'];
async function main(){const rows=[];for(const game of games){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'waiting-audit-')),r=createRulesRuntime({now:1791800000000,random:()=>.4}),profiles=new Map();
 for(const id of ['QQ:waiting-owner','QQ:waiting-peer'])profiles.set(id,JSON.parse(JSON.stringify(r.seedProfile({id,name:id},{coins:10000,syncVersion:1}))));
 const e=createEstateEngine({profiles,dataDir:dir,save(){},clock:()=>1791800000000,random:()=>.4}),row={game,steps:[]};let sequence=0;
 try{for(const [id,op] of [['QQ:waiting-owner','开房'],['QQ:waiting-peer','加入'],['QQ:waiting-peer','退出'],['QQ:waiting-peer','退出'],['QQ:waiting-owner','退出']]){
  const native=games.indexOf(game)<10,result=await e.run(id,native?'qqGame':game,native?[game,op]:[op],{requestId:'waiting-audit-'+(++sequence),trustedPlugin:true,qqContext:{groupId:'QQ-Group:waiting-'+game,isPrivate:false}});
  const stored=e.shared().storage[r.api.roomKey(game,'QQ-Group:waiting-'+game)],room=stored?JSON.parse(stored):null;row.steps.push({op,actor:id,coins:result.profile.coins,status:room?.status,players:room?.players?.map(p=>({id:p.id,paid:p.paid})),owner:room?.ownerId,active:result.profile.webLeisureRooms?.[game],message:(result.message||result.view?.quote||'').slice(0,90)});
 }}catch(error){row.error=error.message;}finally{fs.rmSync(dir,{recursive:true,force:true});}rows.push(row);
 }fs.writeFileSync(path.join(__dirname,'../tmp/经济WS与FUT-20261011/waiting-lifecycle-audit.json'),JSON.stringify(rows,null,2));console.log(JSON.stringify(rows.map(row=>({game:row.game,error:row.error,coins:row.steps.map(step=>step.coins),status:row.steps.map(step=>step.status),active:row.steps.at(-1)?.active,messages:row.steps.map(step=>step.message)}))));}
main().catch(error=>{console.error(error);process.exitCode=1;});
