'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm');
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'codex-table-sync-'));
const {server,estateProfiles,estateSessions}=require('../renderer/server');
function plugin(fetchImpl){
 const storage=new Map(),configs=new Map(),extensions=new Map();const ext={find:n=>extensions.get(n),new:(name)=>({name,cmdMap:{},storageGet:k=>storage.get(k)||'',storageSet:(k,v)=>storage.set(k,String(v))}),register:e=>extensions.set(e.name,e),newCmdItemInfo:()=>({}),newCmdExecuteResult:()=>({}),registerTask:()=>{}};
 for(const kind of ['Int','String','Bool','Option','Template','Float']){ext['register'+kind+'Config']=(e,k,v)=>configs.set(k,v);ext['get'+kind+'Config']=(e,k)=>configs.get(k);}
 const source=fs.readFileSync(path.join(__dirname,'../骰娘好感度小游戏合集2.js'),'utf8').replace(/\}\)\(\);\s*$/,'globalThis.api={loadProfile,saveProfile,syncProfileFromWebServer,syncDirtyProfilesBackground,estateWebSecret};})();');
 const ctx=vm.createContext({seal:{ext,replyToSender:()=>{},replyPerson:()=>{},format:(c,t)=>t},console,fetch:fetchImpl,setTimeout,clearTimeout});new vm.Script(source).runInContext(ctx);return {api:ctx.api,configs};
}
test('真实HTTP档案往返：八款战绩、恶魔分模式评分、猎人仓库和托管账本完整，旧版本禁止覆盖',async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 const h=plugin(fetch),id='sync_test',local=h.api.loadProfile(id,'同步玩家');h.configs.set('图片服务地址',base);
 local.registered=true;local.syncVersion=1;local.coins=500;local.stats.love.loveBestHand='银河';local.stats.love.loveBestHandRank=9;h.api.saveProfile(local);
 const secret=h.api.estateWebSecret();
 const post=async(route,body)=>fetch(base+route,{method:'POST',headers:{'Content-Type':'application/json','x-estate-plugin-key':secret},body:JSON.stringify(body)});
 try{
  assert.equal((await post('/api/estate/ticket',{playerId:id,playerName:'同步玩家',code:'123456',profile:local,config:{estatePluginSecret:secret}})).status,200);
  const live=estateProfiles.get(id);assert.equal(live.stats.love.loveBestHand,'银河');live.syncVersion=2;live._dirty=true;live.coins=777;live.affection=88;
  for(const g of ['demon','fishingCard','auction','dmd','love','alchemy','tomb','bounty'])live.stats[g].plays=11;
  live.demon={rating:1300,wins:4,losses:2,kills:8,damage:90,modeStats:{量子:3}};live.bounty.hunters[0].skillPoints=12;live.bounty.hunters[0].fieldTraits=['dark-sight'];live.webAuctionEscrow={openRoom:20};
  await h.api.syncDirtyProfilesBackground();const pulled=h.api.loadProfile(id,'同步玩家');assert.equal(pulled.coins,777);assert.equal(pulled.affection,88);assert.equal(pulled.syncVersion,2);
  assert.equal(pulled.demon.rating,1300);assert.equal(pulled.demon.modeStats.量子,3);assert.equal(pulled.bounty.hunters[0].skillPoints,12);assert.equal(pulled.webAuctionEscrow.openRoom,20);for(const g of Object.keys(live.stats))assert.equal(pulled.stats[g].plays,live.stats[g].plays);
  assert.equal((await post('/api/estate/sync',{profile:local})).status,409);assert.equal(estateProfiles.get(id).coins,777);
  assert.equal((await post('/api/estate/ticket',{playerId:id,playerName:'同步玩家',code:'123456',profile:local,config:{estatePluginSecret:secret}})).status,200);assert.equal(estateProfiles.get(id).coins,777);
  const fresh=h.api.loadProfile(id,'同步玩家');live.syncVersion=3;live.coins=999;live.webAuctionEscrow={};live.bounty.hunters[0].skillPoints=13;await h.api.syncProfileFromWebServer(fresh);
  assert.equal(fresh.coins,999);assert.equal(fresh.bounty.hunters[0].skillPoints,13);assert.equal(JSON.stringify(fresh.webAuctionEscrow),'{}');
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
test('空档案战绩首页返回零成绩，不生成占位胜率和金币',async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const token='empty_profile_session';estateSessions.set(token,{playerId:'new_player',playerName:'新玩家',expiresAt:Date.now()+60000});
 try{const rooms=await(await fetch('http://127.0.0.1:'+server.address().port+'/api/rooms')).json();assert.deepEqual(rooms.rooms,[]);const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/profile/full',{headers:{Authorization:'Bearer '+token}}),body=await r.json();assert.equal(body.profile.coins,0);assert.equal(body.profile.affection,0);assert.ok(Object.values(body.profile.stats).every(s=>s.plays===0&&s.wins===0&&s.losses===0));}
 finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});

test('原配置保留零奖励，并传递自定义大满贯与撤离奖励',()=>{
  const {createRulesRuntime}=require('../renderer/source_rules_runtime');const r=createRulesRuntime({affection:{win:0,loss:0,second:0,grandSlam:125,bountyReward:900}});
  assert.equal(r.api.affectionRules().win,0);assert.equal(r.api.affectionRules().second,0);assert.equal(r.api.affectionRules().loss,-1);assert.equal(r.api.affectionRules().grandSlam,125);assert.equal(r.configs.get('赏金对决撤离奖励'),900);
});
