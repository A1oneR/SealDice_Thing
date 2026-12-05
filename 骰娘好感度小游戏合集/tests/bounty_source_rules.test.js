'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),engine=require('../renderer/bounty_engine'),router=require('../renderer/web_games_router'),{createRulesRuntime}=require('../renderer/source_rules_runtime');
const api=createRulesRuntime().api,clone=v=>JSON.parse(JSON.stringify(v));
const humans=[{id:'p0',name:'甲',isBot:false},{id:'p1',name:'乙',isBot:false}];
function game(opts={}){return engine.createBountyGame({id:'bounty_test',ownerId:'p0',players:humans,isSingle:false,mode:'duo',...opts});}
test('源码13乘13地图、40回合、单排五独立Bot和双排三队',()=>{
 const s=game({isSingle:true,players:humans.slice(0,1)});assert.equal(s.players.length,6);assert.equal(s.players.filter(p=>p.isBot).length,5);assert.equal(new Set(s.players.map(p=>p.teamId)).size,6);assert.equal(s.maxRounds,40);
 const d=game();assert.deepEqual(clone(d.players.map(p=>p.teamId)),[1,1,2,2,3,3]);assert.equal(engine.sanitizeForClient(d,'p0').cells.length,169);
 assert.throws(()=>game({players:humans.slice(0,1)}),/两位真人/);
});
test('双行动必须全部校验后提交，两真人均锁定才推进，重交不会覆盖',()=>{
 const g=game(),before=clone(g);assert.equal(engine.stepGame(g,'p0','submit',{commands:'不存在；等待'}).ok,false);assert.deepEqual(clone(g),before);
 assert.equal(engine.stepGame(g,'observer','submit',{commands:'等待'}).ok,false);
 assert.equal(engine.stepGame(g,'p0','submit',{commands:'侦查；等待'}).ok,true);assert.equal(g.round,1);assert.equal(g.players[0].locked,true);
 assert.equal(engine.stepGame(g,'p0','submit',{commands:'瞄准'}).ok,false);assert.equal(g.players[0].actions[0].type,'scout');
 assert.equal(engine.stepGame(g,'p1','submit',{commands:'等待'}).ok,true);assert.equal(g.round,2);assert.ok(g.players.every(p=>!p.locked&&p.actions.length===0));
});
test('迷雾只提供本人和队友装备，敌方仅历史目击，动作及日志不传播',()=>{
 const g=game({mode:'pvpve',players:humans}),me=g.players[0],enemy=g.players[2];me.lastKnown[enemy.id]='G7';enemy.pos='M13';enemy.actions=[{type:'move',pos:'L12'}];enemy.locked=true;g.publicEvents=['秘密敌人在M13移动'];
 const s=engine.sanitizeForClient(g,'p0'),e=s.players.find(p=>p.id===enemy.id);assert.equal(e.pos,'G7');assert.equal(e.hp,undefined);assert.equal(e.weapon,undefined);assert.equal(JSON.stringify(s).includes('秘密敌人'),false);assert.equal(JSON.stringify(s).includes('L12'),false);
 const observer=engine.sanitizeForClient(g,'observer');assert.ok(observer.players.every(p=>p.pos===undefined&&p.weapons===undefined));assert.deepEqual(observer.ownActions,[]);assert.deepEqual(observer.logs,[]);
});
test('两动作模拟弹药与耐力、治疗次数、线索与撤离条件',()=>{
 const g=game(),p=g.players[0];p.pos='G7';const ammo=p.weapon.ammo;
 assert.equal(engine.stepGame(g,'p0','edit',{commands:'开火G6；开火G6'}).ok,true);assert.equal(p.weapon.ammo,ammo);assert.equal(p.actions.length,2);
 p.weapon.ammo=1;p.weapons[0].ammo=1;assert.equal(engine.stepGame(g,'p0','submit',{commands:'开火G6；开火G6'}).ok,false);assert.equal(p.weapon.ammo,1);
 p.stamina=0;assert.equal(engine.stepGame(g,'p0','submit',{commands:'冲刺G9；等待'}).ok,false);assert.equal(p.stamina,0);
 p.pos=g.exits[0];assert.equal(engine.stepGame(g,'p0','submit',{commands:'撤离'}).ok,false);g.round=3;assert.equal(engine.stepGame(g,'p0','submit',{commands:'撤离'}).ok,true);
 engine.stepGame(g,'p1','submit',{commands:'等待'});assert.equal(p.extracted,true);
});
test('原生线索定位、遗物技能成长、Boss放逐两回合后拾取',()=>{
 const g=game({isSingle:true,players:humans.slice(0,1)}),p=g.players[0];g.monsters=[];g.players.filter(p=>p.isBot).forEach(p=>p.dead=true);
 p.pos=g.clues[0];assert.equal(engine.stepGame(g,p.id,'submit',{commands:'线索；等待'}).ok,true);assert.equal(p.clues,1);assert.equal(g.boss.area.length,9);
 const relic=g.mapEvents.find(e=>e.type==='relic');p.pos=relic.pos;const points=p.skillPoints;assert.equal(engine.stepGame(g,p.id,'submit',{commands:'搜索'}).ok,true);assert.equal(p.skillPoints,points+1);assert.equal(p.fieldTraits.length,1);
 p.pos=g.boss.pos;g.boss.alive=false;g.boss.hp=0;assert.equal(engine.stepGame(g,p.id,'submit',{commands:'放逐'}).ok,true);assert.equal(engine.stepGame(g,p.id,'submit',{commands:'拾取赏金'}).ok,false);
 assert.equal(engine.stepGame(g,p.id,'submit',{commands:'等待'}).ok,true);assert.equal(engine.stepGame(g,p.id,'submit',{commands:'拾取赏金'}).ok,true);assert.equal(p.bounty,true);assert.equal(p.bountyVision,5);
});
test('原生完整40回合终结，Bot装备稳定，练习无真实档案结算',()=>{
 const g=game({isSingle:true,players:humans.slice(0,1)}),p=g.players[0],guns=g.players.slice(1).map(p=>p.weapons.map(w=>w.id));let steps=0;
 while(g.status==='playing'&&steps<45){if(!p.dead&&!p.extracted)assert.equal(engine.stepGame(g,p.id,'submit',{commands:'等待；等待'}).ok,true);else engine.stepBots(g,true);steps++;}
 assert.equal(g.status,'finished');assert.equal(g.round,41);assert.equal(g.settled,true);assert.deepEqual(clone(g.players.slice(1).map(p=>p.weapons.map(w=>w.id))),clone(guns));assert.ok(['迷失','死亡','已撤离','赏金撤离'].includes(p.status));assert.deepEqual(engine.collectProfileEffects(g),[]);
});
test('免费联机：真实配装导入、赏金撤离源码奖励和成长仅一次，游客不入账',()=>{
 const rt=createRulesRuntime();rt.seedProfile(humans[0]);const source=rt.profile('p0');source.bounty.hunters[0].skillPoints=9;source.bounty.hunters[0].name='真实猎人';
 const profiles=new Map([['p0',{coins:800,affection:20,stats:{tomb:{plays:99}},bounty:clone(source.bounty)}],['p1',{coins:123,affection:4,stats:{}}]]);
 const room={id:'bounty_money',gameType:'bounty',gameMode:'duo',hostId:'p0',hostName:'甲',status:'waiting',maxPlayers:6,players:[{...humans[0],authenticated:true},{...humans[1],authenticated:false}]};
 const act=(id,action,body={})=>router.handleRoomAction(room,id,id,action,body,()=> 'Bot',()=>({win:5,loss:-10,bountyReward:900}),profiles,()=>{});
 assert.equal(act('p0','start').ok,true);const g=room.bountyGame,p=g.players[0];assert.equal(p.hunterName,'真实猎人');assert.equal(p.skillPoints,9);assert.equal(profiles.get('p0').coins,800);g.players.slice(2).forEach(p=>p.dead=true);g.monsters=[];g.round=3;p.pos=g.exits[0];p.bounty=true;
 assert.equal(act('p0','submit',{commands:'撤离'}).ok,true);assert.equal(act('p1','submit',{commands:'等待'}).ok,true);
 g.round=40;assert.equal(act('p1','submit',{commands:'等待'}).ok,true);assert.equal(g.status,'finished');
 const live=profiles.get('p0');assert.equal(live.coins,1700);assert.equal(live.affection,20);assert.equal(live.stats.bounty.bountyBounties,1);assert.equal(live.stats.tomb.plays,99);assert.equal(live.bounty.hunters[0].skillPoints,10);
 assert.deepEqual(profiles.get('p1'),{coins:123,affection:4,stats:{}});const before=clone([...profiles]);act('p0','bot_step');assert.deepEqual(clone([...profiles]),before);
});
test('死亡猎人仓库读取不抛异常，也不复活旧猎人',()=>{
 const rt=createRulesRuntime();rt.seedProfile(humans[0]);const p=rt.profile('p0');p.bounty.hunters.forEach(h=>h.dead=true);assert.doesNotThrow(()=>api.bountyProfileNormalize(p));assert.equal(p.bounty.selected,'');assert.equal(p.bounty.hunters[0].dead,true);
});
