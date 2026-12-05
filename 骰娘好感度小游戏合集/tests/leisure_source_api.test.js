'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'leisure-qq-http-'));process.env.AFF_ESTATE_DATA_DIR=dataDir;
const {server,estateProfiles}=require('../renderer/server');
function plugin(){
 const storage=new Map(),configs=new Map(),extensions=new Map(),messages=[];let offline=false;
 const ext={find:n=>extensions.get(n),new:name=>({name,cmdMap:{},storageGet:k=>storage.get(k)||'',storageSet:(k,v)=>storage.set(k,String(v))}),register:e=>extensions.set(e.name,e),newCmdItemInfo:()=>({}),newCmdExecuteResult:()=>({}),registerTask(){}};
 for(const kind of ['Int','String','Bool','Option','Template','Float']){ext['register'+kind+'Config']=(e,k,v)=>configs.set(k,v);ext['get'+kind+'Config']=(e,k)=>configs.get(k);}
 const code=fs.readFileSync(path.join(__dirname,'../骰娘好感度小游戏合集2.js'),'utf8').replace(/\}\)\(\);\s*$/,'globalThis.api={loadProfile,saveProfile,handleEstateWebLogin,syncDirtyProfilesBackground,fishingKey,workSessionKey,roomKey,storePageKey};})();');
 const context=vm.createContext({seal:{ext,replyToSender:(c,m,t)=>messages.push(t),replyPerson(){},format:(c,t)=>t},console,fetch:(...args)=>offline?Promise.reject(Error('offline fixture')):fetch(...args),setTimeout,clearTimeout});new vm.Script(code).runInContext(context);configs.set('启用图片输出',false);
 return {api:context.api,configs,storage,messages,extensions,setOffline:value=>offline=value};
}
test('实际QQ指令分发→四模块HTTP→QQ后台同步，签到和额度不重复、断网不转回旧账本',async t=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));fs.rmSync(dataDir,{recursive:true,force:true});});
 const base='http://127.0.0.1:'+server.address().port,h=plugin();h.configs.set('图片服务地址',base);
 const p=h.api.loadProfile('QQ:leisure-api','原插件联动员');Object.assign(p,{name:'原插件联动员',registered:true,coins:100000,affection:0,syncVersion:1});h.api.saveProfile(p);
 const ctx={isPrivate:true,player:{userId:p.id,name:p.name}},msg={sender:{userId:p.id,nickname:p.name},messageType:'private'};
 await h.api.handleEstateWebLogin(ctx,msg,['网页','987654'],p);
 const login=await(await fetch(base+'/api/estate/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:p.name,code:'987654'})})).json();assert.ok(login.ok,login.error);
 const headers={'Content-Type':'application/json','x-session-token':login.token};
 const web=async(domain,args,requestId)=>{const res=await fetch(base+'/api/estate/command',{method:'POST',headers,body:JSON.stringify({domain,args,requestId})});const result=await res.json();assert.ok(res.ok&&result.ok,result.error);return result;};
 const state=async()=>{const result=await(await fetch(base+'/api/estate/domain',{headers})).json();assert.ok(result.ok,result.error);return result;};
 const extension=h.extensions.get('骰娘好感度（小游戏合集）');
 const qq=async(command,args=[])=>{assert.equal(typeof extension.cmdMap[command]?.solve,'function');await extension.cmdMap[command].solve(ctx,msg,{command,getArgN:i=>args[i-1]||''});};
 const health=await(await fetch(base+'/health')).json();assert.equal(health.estateLeisure,'source-v1');assert.equal(health.estateUi,'20261013-fx-intent-heart');
 await qq('钓鱼',['江水']);assert.equal(estateProfiles.get(p.id).coins,99950);assert.equal((await state()).state.leisure.fishing.fishingScene.status,'playing');
 const bank=await web('fishing',['收杆'],'api-fishing-bank');await h.api.syncDirtyProfilesBackground();assert.equal(h.api.loadProfile(p.id,p.name).coins,bank.profile.coins);assert.equal(JSON.parse(h.storage.get(h.api.fishingKey(p.id))).status,'banked');
 await qq('钓鱼',['收杆']);assert.equal(estateProfiles.get(p.id).coins,bank.profile.coins);assert.ok((await state()).state.leisure.dex.fishingScene.unlockedCount>0);
 await qq('打工',['开始','Creek']);const work=(await state()).state.leisure.work.workScene;assert.equal(work.type,'creek');assert.equal(Object.hasOwn(work.puzzle,'cells'),false);
 await web('work',['结束'],'api-work-end');await h.api.syncDirtyProfilesBackground();assert.equal(h.storage.get(h.api.workSessionKey(p.id)),'');
 await qq('克一把',['单人']);assert.equal((await state()).state.leisure.cthulhudle.cthulhudleScene.status,'playing');
 const loss=await web('cthulhudle',['放弃'],'api-cthulhu-loss');await h.api.syncDirtyProfilesBackground();assert.equal(h.api.loadProfile(p.id,p.name).coins,loss.profile.coins);
 const room=await web('farkle',['联机开房','2'],'api-farkle-open');await h.api.syncDirtyProfilesBackground();const synced=h.api.loadProfile(p.id,p.name);assert.ok(synced.webLeisureRooms.farkle.startsWith('web-room-'));
 await qq('快艇骰',['状态']);assert.equal((await state()).state.leisure.farkle.farkleTable.ruleSet,2);const refund=await web('farkle',['退出'],'api-farkle-leave');assert.equal(refund.profile.coins,room.profile.coins+100);
 const signed=await web('sign',[],'api-daily-sign');await h.api.syncDirtyProfilesBackground();assert.equal(h.api.loadProfile(p.id,p.name).lastSign,signed.profile.lastSign);await qq('签到');assert.equal(estateProfiles.get(p.id).coins,signed.profile.coins);
 await qq('投喂',['蛋糕','2']);assert.equal(estateProfiles.get(p.id).coins,signed.profile.coins-240);
 const models=(await state()).state.leisure.store.storeScene.models;assert.ok(models.length);await qq('购买',[models[0].code,'2']);assert.equal(estateProfiles.get(p.id).logaiModelQuotas[models[0].code],2);
 await web('buy',['提示词','3'],'api-prompt-buy');await h.api.syncDirtyProfilesBackground();assert.equal(h.api.loadProfile(p.id,p.name).logaiPromptQuota,3);
 const quotaBefore=estateProfiles.get(p.id).logaiModelQuotas[models[0].code];const purchased=await web('buy',[models[0].code,'1'],'api-model-buy');await h.api.syncDirtyProfilesBackground();assert.equal(h.api.loadProfile(p.id,p.name).logaiModelQuotas[models[0].code],quotaBefore+1);assert.equal((await web('buy',[models[0].code,'1'],'api-model-buy')).profile.coins,purchased.profile.coins);
 h.setOffline(true);const before=h.api.loadProfile(p.id,p.name).coins;await qq('投喂',['蛋糕','1']);assert.equal(h.api.loadProfile(p.id,p.name).coins,before);assert.match(h.messages.at(-1),/暂不可用/);
});
