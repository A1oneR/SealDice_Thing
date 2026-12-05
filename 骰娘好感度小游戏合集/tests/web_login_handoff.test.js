'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'web-login-handoff-'));
const {server,estateProfiles,realtimeEvents}=require('../renderer/server');
const source=fs.readFileSync(path.join(__dirname,'../骰娘好感度小游戏合集2.js'),'utf8').replace(/\}\)\(\);\s*$/,'globalThis.handoff={loadProfile,saveProfile,profileKey,handleEstateWebLogin,handleRename};})();');
function fixture(id,base,storage=new Map()){
 if(!storage.has('aff.estate.webSecret.v1'))storage.set('aff.estate.webSecret.v1','test-web-login-handoff-plugin-secret');
 const configs=new Map(),extensions=new Map(),replies=[],requests=[];let healthOffline=false,loseTicket=false,legacy=false;
 const ext={find:n=>extensions.get(n),new:name=>({name,cmdMap:{},storageGet:k=>storage.get(k)||'',storageSet:(k,v)=>storage.set(k,String(v))}),register:e=>extensions.set(e.name,e),newCmdItemInfo:()=>({}),newCmdExecuteResult:()=>({solved:true}),registerTask(){}};
 for(const type of ['Int','String','Bool','Option','Template','Float']){ext['register'+type+'Config']=(e,k,v)=>configs.set(k,v);ext['get'+type+'Config']=(e,k)=>configs.get(k);}
 const context=vm.createContext({seal:{ext,replyToSender(c,m,text){replies.push(text);},replyPerson(){},format:(c,text)=>text},console,setTimeout,clearTimeout,fetch:async(url,options)=>{
  if(healthOffline&&url.endsWith('/health'))throw Error('test proxy blocked health');
  if(url.endsWith('/plugin-command'))requests.push(JSON.parse(options.body));
  const response=await fetch(url,options);
  if(url.endsWith('/ticket')&&loseTicket){loseTicket=false;await response.arrayBuffer();throw Error('test ticket reply lost after commit');}
  if(url.endsWith('/ticket')&&legacy){const data=await response.json();delete data.estateAuthority;delete data.financeAuthority;return {ok:true,json:async()=>data};}
  return response;
 }});new vm.Script(source).runInContext(context);configs.set('图片服务地址',base);configs.set('启用图片输出',false);
 const ctx={isPrivate:false,privilegeLevel:0,player:{userId:id,name:id},group:{groupId:'QQ-Group:handoff'}},msg={groupId:ctx.group.groupId,sender:{userId:id,nickname:id}};
 const p=context.handoff.loadProfile(id,id);if(!storage.has('fixture-seeded')){Object.assign(p,{name:id,registered:true,coins:10000,syncVersion:1});context.handoff.saveProfile(p);storage.set('fixture-seeded','1');}
 return {api:context.handoff,ctx,msg,p,storage,replies,requests,healthOffline:value=>healthOffline=value,loseTicket:()=>loseTicket=true,legacy:()=>legacy=true,
  login:()=>context.handoff.handleEstateWebLogin(ctx,msg,['网页','665544'],context.handoff.loadProfile(id)),rename:name=>context.handoff.handleRename(ctx,msg,[name],context.handoff.loadProfile(id))};
}
test('首次网页账本交接：确认、丢失回复、插件重载和健康检查失败不会回退本地写账',async t=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 t.after(async()=>{realtimeEvents.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
 await t.test('已确认的新后端在首次QQ操作之前即持久记住账本归属',async()=>{
  const id='QQ:handoff-confirmed',h=fixture(id,base);await h.login();
  assert.equal(h.storage.get('aff.estate.remoteAuthority.v1'),'1');assert.equal(h.storage.get('aff.estate.webLogin.intent.v1:'+encodeURIComponent(id)),'');
  assert.equal(estateProfiles.get(id).coins,10000);const before=h.storage.get(h.api.profileKey(id));h.healthOffline(true);await h.rename('代理失败新名');
  assert.equal(h.storage.get(h.api.profileKey(id)),before);assert.equal(estateProfiles.get(id).name,id);assert.equal(h.requests.length,0);assert.match(h.replies.at(-1),/暂不可用/);
  h.healthOffline(false);await h.rename('归属已确认');assert.equal(h.requests.length,1);assert.equal(estateProfiles.get(id).name,'归属已确认');
 });
 await t.test('凭证已经提交但回复丢失：重载后保持保护，确认下一条原指令才清除意图',async()=>{
  const id='QQ:handoff-lost';let h=fixture(id,base);h.loseTicket();await h.login();
  const key='aff.estate.webLogin.intent.v1:'+encodeURIComponent(id);assert.ok(h.storage.get(key));assert.equal(estateProfiles.get(id).coins,10000);assert.match(h.replies.at(-1),/暂未确认/);
  assert.equal(h.storage.get('aff.estate.financeRemote.v1'),'1','Uncertain handoff also stops the local autonomous financial tick');
  h=fixture(id,base,h.storage);assert.equal(h.storage.get('aff.estate.remoteAuthority.v1'),'1');const before=h.storage.get(h.api.profileKey(id));
  h.healthOffline(true);await h.rename('丢失回复新名');assert.equal(h.storage.get(h.api.profileKey(id)),before);assert.equal(estateProfiles.get(id).name,id);
  h.healthOffline(false);await h.rename('重载后确认');assert.equal(estateProfiles.get(id).name,'重载后确认');assert.equal(h.storage.get(key),'');assert.equal(estateProfiles.get(id).coins,10000);
 });
 await t.test('明确的旧渲染服务响应恢复其既有QQ模式，已确认后端归属不能降级',async()=>{
  const id='QQ:handoff-legacy',h=fixture(id,base);h.legacy();await h.login();assert.equal(h.storage.get('aff.estate.remoteAuthority.v1'),'');
  h.storage.set('aff.estate.remoteAuthority.v1','1');await h.login();assert.equal(h.storage.get('aff.estate.remoteAuthority.v1'),'1');
 });
});
