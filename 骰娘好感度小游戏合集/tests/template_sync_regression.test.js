'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const {createRulesRuntime}=require('../renderer/source_rules_runtime'),{createEstateEngine}=require('../renderer/estate_source_engine');
function setup(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'template-sync-')),rt=createRulesRuntime(),profiles=new Map([['a',structuredClone(rt.seedProfile({id:'a',name:'阿空'},{coins:10000,affection:200,syncVersion:1}))]]),options={profiles,dataDir:dir,random:()=>.4,save(){}};let engine=createEstateEngine(options);t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return {profiles,get engine(){return engine;},restart(){engine=createEstateEngine(options);}};}
test('QQ签到联动使用实时自定义候选与骰娘称呼，重试不多发补给，重启及网页查看仍保留配置',async t=>{
 const h=setup(t),snapshot={presentation:{diceName:'小白',templates:{'文案_签到':['【自定义】{dice}送给{name}金币{coins}/好感{delta}'],'文案_判别_普通好感_高金币':['【档案】{dice}-{name}-{affection}']}}};
 const first=await h.engine.run('a','sign',[''],{trustedPlugin:true,snapshot,requestId:'template-sign-001'});assert.ok(first.view.quote.includes('【自定义】小白送给阿空金币'));assert.ok(!first.view.quote.includes('{coins}'));
 const coins=h.profiles.get('a').coins;assert.equal((await h.engine.run('a','sign',[''],{trustedPlugin:true,snapshot,requestId:'template-sign-001'})).duplicate,true);assert.equal(h.profiles.get('a').coins,coins);
 h.restart();const profile=await h.engine.run('a','profile',[''],{requestId:'template-profile-01'});assert.ok(profile.view.quote.includes('【档案】小白-阿空'));
 await assert.rejects(h.engine.run('a','sign',[''],{trustedPlugin:true,snapshot:{presentation:{templates:{'文案_签到':[42]}}},requestId:'template-invalid-01'}),/文案配置/);assert.equal(h.profiles.get('a').coins,coins);
});
test('真实JS签到发出的可信HTTP请求携带当前文案，回复使用自定义文案并在海豹上下文格式化',async t=>{
 const h=setup(t),storage=new Map(),configs=new Map(),extensions=new Map(),replies=[],requests=[],sealExt={find:n=>extensions.get(n),new:name=>({name,cmdMap:{},storageGet:key=>storage.get(key)||'',storageSet:(key,v)=>storage.set(key,String(v))}),register:e=>extensions.set(e.name,e),newCmdItemInfo:()=>({}),newCmdExecuteResult:()=>({solved:true}),registerTask(){}};
 for(const kind of ['Int','String','Bool','Template','Option','Float']){sealExt['register'+kind+'Config']=(e,k,v)=>{if(!configs.has(k))configs.set(k,v);};sealExt['get'+kind+'Config']=(e,k)=>configs.get(k);}
 const source=fs.readFileSync(path.join(__dirname,'../骰娘好感度小游戏合集2.js'),'utf8').replace(/\}\)\(\);\s*$/,'globalThis.signTest={loadProfile,saveProfile,handleSign};})();');
 const context=vm.createContext({console,setTimeout,clearTimeout,seal:{ext:sealExt,format:(ctx,text)=>text.replace('{$t玩家}','海豹上下文'),replyToSender:(ctx,msg,text)=>replies.push(text),replyPerson(){}},fetch:async(url,options)=>{
  if(url.endsWith('/health'))return {ok:true,json:async()=>({ok:true,estateRules:'source-v1',estateLeisure:'source-v1'})};
  if(url.endsWith('/api/estate/plugin-command')){const body=JSON.parse(options.body);requests.push(body);const result=await h.engine.run(body.profile.id,body.domain,body.args,{trustedPlugin:true,incoming:body.profile,snapshot:body.world,qqContext:body.context,requestId:body.requestId});return {ok:true,json:async()=>({...result,world:h.engine.shared()})};}
  return {ok:true,json:async()=>({ok:true})};
 }});new vm.Script(source).runInContext(context);configs.set('启用图片输出',false);configs.set('骰娘称呼','小白');configs.set('文案_签到',['【联动签到】{dice}向{name}发放{coins}，{$t玩家}']);
 const p=context.signTest.loadProfile('a','阿空');Object.assign(p,structuredClone(h.profiles.get('a')));context.signTest.saveProfile(p);
 await extensions.get('骰娘好感度（小游戏合集）').cmdMap.yan.solve({isPrivate:false,player:{userId:'a',name:'阿空'},group:{groupId:'QQ-Group:sign'}},{groupId:'QQ-Group:sign',sender:{userId:'a',nickname:'阿空'}},{command:'签到',at:[],getArgN:()=>''});
 assert.equal(requests.length,1);assert.deepEqual(requests[0].world.presentation.templates['文案_签到'],configs.get('文案_签到'));assert.ok(replies.join('\n').includes('【联动签到】小白向阿空发放'));assert.ok(replies.join('\n').includes('海豹上下文'));
 assert.ok(!Object.hasOwn(requests[0].world.presentation,'secret'));
});
