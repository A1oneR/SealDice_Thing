'use strict';
// Run the original plugin dispatcher against isolated HTTP storage; QQ replies
// are captured in memory and no real messaging adapter is connected.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'holdings-qq-'));process.env.AFF_ESTATE_DATA_DIR=dataDir;
const {server,estateEngine,estateProfiles,realtimeEvents}=require('../renderer/server');
const clone=value=>JSON.parse(JSON.stringify(value)),output=path.join(__dirname,'../tmp/经济WS与FUT-20261011');
const source=fs.readFileSync(path.join(__dirname,'../骰娘好感度小游戏合集2.js'),'utf8').replace(/\}\)\(\);\s*$/,'globalThis.holdingTest={loadProfile,saveProfile,profileKey,migrateUserIdentity,estateEntries,handleEstateWebLogin,syncProfileFromWebServer,syncDirtyProfilesBackground};})();');
function plugin(){
 const storage=new Map(),configs=new Map(),extensions=new Map(),replies=[],requests=[];let offline=false;
 const ext={find:name=>extensions.get(name),new:name=>({name,cmdMap:{},storageGet:key=>storage.get(key)||'',storageSet:(key,value)=>storage.set(key,String(value))}),register:e=>extensions.set(e.name,e),newCmdItemInfo:()=>({}),newCmdExecuteResult:()=>({solved:true}),registerTask(){}};
 for(const type of ['Int','String','Bool','Option','Template','Float']){ext['register'+type+'Config']=(e,key,value)=>configs.set(key,value);ext['get'+type+'Config']=(e,key)=>configs.get(key);}
 const context=vm.createContext({seal:{ext,replyToSender(c,m,text){replies.push(text);},replyPerson(){},format:(c,text)=>text},console,setTimeout,clearTimeout,fetch:async(url,options)=>{if(offline)throw Error('test backend offline');if(options?.body&&url.endsWith('/plugin-command'))requests.push(JSON.parse(options.body));return fetch(url,options);}});
 new vm.Script(source).runInContext(context);configs.set('启用图片输出',false);
 const api=context.holdingTest,ctx={isPrivate:false,privilegeLevel:0,player:{userId:'QQ:holdings-qq-target',name:'林间'},group:{groupId:'QQ-Group:holdings-qq'}},msg={groupId:ctx.group.groupId,sender:{userId:ctx.player.userId,nickname:ctx.player.name}};
 const command=args=>extensions.get('骰娘好感度（小游戏合集）').cmdMap.yan.solve(ctx,msg,{command:'庄园',at:[],getArgN:i=>args[i-1]||''});
 return {api,ctx,msg,storage,configs,replies,requests,command,offline:value=>offline=value};
}
async function main(){
 const report={};await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const h=plugin(),base='http://127.0.0.1:'+server.address().port;h.configs.set('图片服务地址',base);
  const a=h.api.loadProfile(h.ctx.player.userId),b=h.api.loadProfile('OpenQQ:holdings-qq-source');Object.assign(a,{registered:true,name:'林间',coins:50000,syncVersion:1});Object.assign(b,{registered:true,name:'湖畔',coins:60000,syncVersion:1});
  a.estate.farm.plots[0].cropId='wheat';b.estate.ranch.pens[0].animalId='chicken';a.estate.warehouse={'优质小麦':4};b.estate.warehouse={'土豆':7};
  h.api.saveProfile(a);h.api.saveProfile(b);assert.equal(h.api.migrateUserIdentity(b.id,a.id),true);const p=h.api.loadProfile(a.id);
  await h.api.handleEstateWebLogin(h.ctx,h.msg,['网页','656565'],p);assert.equal(estateProfiles.get(a.id).estateHoldings.length,1);report.realQQLoginImportsBothEstates=true;
  const before=h.api.loadProfile(a.id);await h.command(['切换','estate:'+b.id]);const switched=h.api.loadProfile(a.id);
  assert.equal(switched.estateHoldingId,'estate:'+b.id);assert.equal(estateProfiles.get(a.id).estateHoldingId,switched.estateHoldingId);assert.equal(switched.estate.ranch.pens[0].animalId,'chicken');assert.equal(switched.estateHoldings[0].estate.warehouse['优质小麦'],4);
  assert.equal(h.requests.at(-1).domain,'holdings');assert.equal(h.storage.get('aff.estate.remoteAuthority.v1'),'1');report.realQQDispatcherUsesServerTransaction=true;
  await estateEngine.run(a.id,'farm',['播种','2','wheat'],{requestId:'holdings-qq-web-plant'});await h.api.syncProfileFromWebServer(before);
  assert.equal(before.estateHoldingId,'estate:'+b.id);assert.equal(before.estate.farm.plots[1].cropId,'wheat');assert.equal(before.estateHoldings[0].estate.warehouse['优质小麦'],4);assert.equal(before.coins,estateProfiles.get(a.id).coins);report.singleProfileSyncKeepsHoldingIdentityAndAssets=true;
  await estateEngine.run(a.id,'holdings',['切换','estate:'+a.id],{requestId:'holdings-qq-web-switch'});await h.api.syncDirtyProfilesBackground();
  const synced=h.api.loadProfile(a.id);assert.equal(synced.estateHoldingId,'estate:'+a.id);assert.equal(synced.estateHoldings[0].estate.farm.plots[1].cropId,'wheat');assert.equal(synced.estateHoldings[0].estate.warehouse['土豆'],7);report.backgroundDirtySyncPreservesInactiveEstate=true;
  const coins=synced.coins,holdings=clone(h.api.estateEntries(synced));h.offline(true);await h.command(['切换','estate:'+b.id]);
  const unchanged=h.api.loadProfile(a.id);assert.equal(unchanged.estateHoldingId,'estate:'+a.id);assert.equal(unchanged.coins,coins);assert.deepEqual(clone(h.api.estateEntries(unchanged)),holdings);assert.match(h.replies.at(-1),/联动服务暂不可用/);report.backendFailureDoesNotSwitchLocally=true;
  h.offline(false);await h.command(['名下']);assert.match(h.replies.at(-1),/林间庄园/);assert.match(h.replies.at(-1),/湖畔庄园/);report.realQQHoldingListUsesOriginalView=true;
  fs.mkdirSync(output,{recursive:true});fs.writeFileSync(path.join(output,'multi-estate-qq-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
 }finally{realtimeEvents.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));fs.rmSync(dataDir,{recursive:true,force:true});}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
