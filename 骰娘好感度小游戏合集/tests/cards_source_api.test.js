'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'cards-qq-http-'));process.env.AFF_ESTATE_DATA_DIR=dataDir;
const {server,estateProfiles}=require('../renderer/server');
test('实际QQ德州/斗地主别名接入共享HTTP账本，私聊看牌不会发送到公屏',async t=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));fs.rmSync(dataDir,{recursive:true,force:true});});
 const storage=new Map(),configs=new Map(),extensions=new Map(),groupMessages=[],privateMessages=[];
 const ext={find:n=>extensions.get(n),new:name=>({name,cmdMap:{},storageGet:k=>storage.get(k)||'',storageSet:(k,v)=>storage.set(k,String(v))}),register:e=>extensions.set(e.name,e),newCmdItemInfo:()=>({}),newCmdExecuteResult:()=>({}),registerTask(){}};
 for(const kind of ['Int','String','Bool','Option','Template','Float']){ext['register'+kind+'Config']=(e,k,v)=>configs.set(k,v);ext['get'+kind+'Config']=(e,k)=>configs.get(k);}
 const code=fs.readFileSync(path.join(__dirname,'../骰娘好感度小游戏合集2.js'),'utf8').replace(/\}\)\(\);\s*$/,'globalThis.api={loadProfile,saveProfile,handleEstateWebLogin,roomKey};})();');const context=vm.createContext({seal:{ext,replyToSender:(c,m,text)=>groupMessages.push(text),replyPerson:(c,m,text)=>privateMessages.push(text),format:(c,text)=>text},console,fetch,setTimeout,clearTimeout});new vm.Script(code).runInContext(context);configs.set('启用图片输出',false);const base='http://127.0.0.1:'+server.address().port;configs.set('图片服务地址',base);
 const p=context.api.loadProfile('QQ:cards-api','原插件扑克员');Object.assign(p,{registered:true,name:'原插件扑克员',coins:10000,affection:0,syncVersion:1});context.api.saveProfile(p);
 const ctx={isPrivate:false,player:{userId:p.id,name:p.name},group:{groupId:'QQ:test-cards'}},msg={sender:{userId:p.id,nickname:p.name},messageType:'group',groupId:'QQ:test-cards'};
 await context.api.handleEstateWebLogin(ctx,msg,['网页','876543'],p);const login=await(await fetch(base+'/api/estate/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:p.name,code:'876543'})})).json();assert.ok(login.ok,login.error);const headers={'Content-Type':'application/json','x-session-token':login.token};
 const extension=extensions.get('骰娘好感度（小游戏合集）'),qq=async(command,args)=>{assert.equal(typeof extension.cmdMap[command]?.solve,'function');await extension.cmdMap[command].solve(ctx,msg,{command,getArgN:i=>args[i-1]||''});},state=async()=>{const response=await fetch(base+'/api/estate/domain',{headers});return response.json();};
 await qq('德州',['开房']);assert.equal(estateProfiles.get(p.id).coins,9850);await qq('德州',['机器人','1']);await qq('德州',['开始']);const poker=(await state()).state.leisure.poker.pokerTable;assert.equal(poker.seats[0].cards.length,2);assert.equal(poker.seats[1].cards[0].rank,undefined);
 const before=groupMessages.length,privateBefore=privateMessages.length;await qq('德州',['看牌']);assert.equal(groupMessages.length,before);assert.ok(privateMessages.length>privateBefore);assert.match(privateMessages.at(-1),/手牌/);
 await qq('斗地主',['开房','四人','短时']);assert.equal(estateProfiles.get(p.id).coins,9750);assert.equal((await state()).state.leisure.landlord.landlordTable.maxRounds,3);await qq('斗地主',['机器人','3']);await qq('斗地主',['开始']);const oldGroup=groupMessages.length;await qq('斗地主',['看牌']);assert.equal(groupMessages.length,oldGroup);assert.match(privateMessages.at(-1),/手牌/);
 const native=JSON.parse(storage.get(context.api.roomKey('landlord','QQ:test-cards')));assert.equal(native.players.length,4);assert.equal(native.players[0].paidEntry,100);assert.equal(context.api.loadProfile(p.id,p.name).coins,9750);
});
