'use strict';
const {createRulesRuntime}=require('./source_rules_runtime');
const engine=require('./bounty_source_engine');
const clone=v=>JSON.parse(JSON.stringify(v));
const practiceProfiles=new Map(),locks=new Map();
const allowed=new Set(['仓库','武器','弹药','道具','技能','地图特质','新建猎人','选择猎人','配装','双持','卸下','购买道具','模板']);
function practiceProfile(id,name,authenticated=false){
 const key=(authenticated?'auth:':'guest:')+id;
 if(!practiceProfiles.has(key)){const r=createRulesRuntime(),p=r.seedProfile({id,name},{coins:1000000});r.api.bountyProfileNormalize(p);practiceProfiles.set(key,clone(p));}
 return practiceProfiles.get(key);
}
function prepare(profile,id,name){const r=createRulesRuntime();r.seedProfile({id,name},clone(profile));const p=r.profile(id);r.api.bountyProfileNormalize(p);r.api.saveProfile(p);return r;}
function state(runtime,id,practice,notice=''){
 const p=runtime.profile(id),api=runtime.api;
 return {coins:p.coins,practice,selected:p.bounty.selected,hunters:p.bounty.hunters.map(h=>({...h,summary:api.bountyHunterSummary(h)})),templates:p.bounty.templates.map(t=>({name:t.name})),
  catalogue:{weapons:clone(api.BOUNTY_WEAPONS),items:clone(api.BOUNTY_ITEMS),ammo:clone(api.BOUNTY_AMMO),traits:clone(api.BOUNTY_TRAITS),fieldTraits:clone(api.BOUNTY_FIELD_TRAITS)},notice};
}
function preparedProfile(id,name,live,practice=true,authenticated=false){return clone(practice?practiceProfile(id,name,authenticated):live||practiceProfile(id,name,authenticated));}
async function handle(req,res,pathname,url,readJson,getSession,profiles,rooms,save,send){
 if(!['/api/bounty/lobby/state','/api/bounty/lobby/action'].includes(pathname))return false;
 const mutate=pathname.endsWith('/action');
 if(req.method!==(mutate?'POST':'GET')){send(res,405,{ok:false,error:'不支持的方法'});return true;}
 let body;try{body=mutate?await readJson(req):{};}catch(e){send(res,400,{ok:false,error:'无效请求'});return true;}
 const session=getSession(req,body),practice=(mutate?body.practice:url.searchParams.get('practice')==='1')||!session;
 const id=session?.playerId||body.playerId||url.searchParams.get('playerId')||'guest_single',name=session?.playerName||body.playerName||url.searchParams.get('playerName')||'探险家';
 const key=(practice?(session?'auth:':'guest:'):'account:')+id;
 // Commands use the original async handler; serialize per wallet to prevent two purchases spending the same balance.
 const previous=locks.get(key)||Promise.resolve();let release;const completion=new Promise(r=>release=r);locks.set(key,completion);await previous;
 try{
  const live=profiles.get(id);
  if(!practice&&!live)throw Error('登录档案不存在');
  const args=mutate?body.args:['仓库'];
  if(!Array.isArray(args)||args.length>5||!args.length||!args.every(v=>typeof v==='string'&&v.length<=80)||!allowed.has(args[0]))throw Error('无效的大厅操作');
  const readOnly=['仓库','武器','道具','地图特质'].includes(args[0])||['弹药','技能'].includes(args[0])&&args.length===1||args[0]==='模板'&&args.length===1;
  if(!practice&&!readOnly&&[...rooms.values()].some(room=>room.gameType==='bounty'&&room.status==='playing'&&room.players.some(p=>p.id===id&&!p.isBot)))throw Error('猎场对局进行中，完成本局后才能调整仓库');
  const base=practice?practiceProfile(id,name,!!session):live,runtime=prepare(base,id,name),p=runtime.profile(id);
  if(mutate&&!readOnly&&!['新建猎人','选择猎人'].includes(args[0])&&!runtime.api.bountySelectedHunter(p))throw Error('当前没有存活猎人，请先免费新建猎人');
  if(args[0]==='选择猎人'&&(!/^[1-9]\d*$/.test(args[1]||'')||Number(args[1])>p.bounty.hunters.length))throw Error('猎人序号无效');
  const view=await runtime.bountyLobbyCommand(id,name,args),updated=runtime.profile(id);
  const changed=JSON.stringify({coins:base.coins,bounty:base.bounty,stats:base.stats?.bounty})!==JSON.stringify({coins:updated.coins,bounty:updated.bounty,stats:updated.stats?.bounty});
  if(practice)practiceProfiles.set(key,updated);
  else if(changed){live.coins=updated.coins;live.bounty=clone(updated.bounty);live.stats=live.stats||{};live.stats.bounty=clone(updated.stats.bounty);live.syncVersion=(live.syncVersion||0)+1;live._dirty=true;live.updatedAt=Date.now();save();}
  if(mutate&&changed){const game=engine.singleGames.get(id);if(!game?.authenticatedOwnerId||session?.playerId===game.authenticatedOwnerId)engine.singleGames.delete(id);}
  send(res,200,{ok:true,state:state(runtime,id,practice,view?.bountyScene?.menuNotice||'')});
 }catch(error){send(res,400,{ok:false,error:error.message});}
 finally{release();if(locks.get(key)===completion)locks.delete(key);}
 return true;
}
module.exports={handle,practiceProfiles,preparedProfile};
