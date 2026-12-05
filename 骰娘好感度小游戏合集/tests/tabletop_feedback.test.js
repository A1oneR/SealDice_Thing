'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'codex-feedback-api-'));
const {createRulesRuntime}=require('../renderer/source_rules_runtime'),dmd=require('../renderer/dmd_engine'),bounty=require('../renderer/bounty_engine');
const {beginBotReplay}=require('../renderer/tabletop_bot_replay');
const {server,estateProfiles,estateSessions}=require('../renderer/server');
const players=[{id:'p',name:'玩家',isBot:false},{id:'op',name:'对手',isBot:false}];
function game(){return dmd.createDmdGame({id:'rule',ownerId:'p',isSingle:true,players});}
function put(g,codes){const chosen=codes.map(code=>{const index=g.deck.findIndex(c=>c.suit===code[0]&&c.value===Number(code.slice(1)));assert.ok(index>=0);return g.deck.splice(index,1)[0];});g.deck.unshift(...chosen);}
test('海怪：钩子、藏宝图、弯刀加入的牌计入后方两张，无需抽两次',()=>{
 for(const suit of ['G','T','D']){
  const g=game();put(g,['H2',suit+'2']);
  const index=g.deck.findIndex(c=>c.suit==='Y'&&c.value===2),card=g.deck.splice(index,1)[0];
  if(suit==='G')g.players[0].collected.Y.push(card.value);
  if(suit==='D')g.players[1].collected.Y.push(card.value);
  if(suit==='T')g.discard.push(card);
  dmd.stepGame(g,'p','draw');dmd.stepGame(g,'p','draw');assert.equal(g.forcedDraws,1);
  assert.equal(dmd.stepGame(g,'p','bank').ok,false,'合法效果仍必须先执行');
  assert.equal(dmd.stepGame(g,'p','use_effect',{optionIndex:0}).ok,true);assert.equal(g.forcedDraws,0);
  assert.equal(dmd.stepGame(g,'p','bank').ok,true,suit+'只抽一次，效果牌使后方达到两张');
 }
});
test('海怪：美人鱼移动按新位置重新计算，移海怪到末尾需补两张',()=>{
 for(const move of ['Y','H']){
  const g=game();put(g,['Y2','H2','M2']);for(let i=0;i<3;i++)dmd.stepGame(g,'p','draw');
  const optionIndex=g.pending.options.findIndex(o=>o.suit===move||(o.card&&o.card.suit===move));
  assert.ok(optionIndex>=0);assert.equal(dmd.stepGame(g,'p','use_effect',{optionIndex}).ok,true);
  assert.equal(g.forcedDraws,move==='H'?2:0);assert.equal(dmd.stepGame(g,'p','bank').ok,move==='Y');
 }
});
test('Bot回放保留海怪甲板与收手前状态，结束后移除观察器',()=>{
 const g=dmd.createDmdGame({id:'replay',ownerId:'p',isSingle:true,random:()=>.99,players:[players[0],{id:'bot',name:'骰娘',isBot:true}]});
 const i=g.deck.findIndex(c=>c.suit==='C'&&c.value===2);g.board=[g.deck.splice(i,1)[0]];put(g,['H2','Y2','B2','Z2']);
 const replay=beginBotReplay(dmd,g,'p');dmd.stepGame(g,'p','bank');dmd.stepBots(g);replay.finish();
 assert.ok(replay.frames.some(f=>f.state.board.map(c=>c.suit).join('')==='HYB'));
 assert.ok(replay.frames.every(f=>f.actorName==='骰娘'&&f.state.deck===undefined));
 const count=replay.frames.length;dmd.stepGame(g,'p','draw');assert.equal(replay.frames.length,count);
});
test('所有存活猎人免费创建具有唯一ID，同毫秒操作也不重复',()=>{
 const r=createRulesRuntime();const ids=Array.from({length:30},()=>r.api.bountyNewHunter('p','新猎人',false).id);assert.equal(new Set(ids).size,30);
});
test('图片目录、赏金大厅真实钱包与练习隔离、并发购买及入场配装',async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 const get=async(url,token)=>fetch(base+url,{headers:token?{Authorization:'Bearer '+token}:{}});
 const post=async(url,body,token)=>fetch(base+url,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
 try{
  const api=createRulesRuntime().api;
  const faces=[{game:'blackjack',value:11},{game:'blackjackTrump',name:'退回'},{game:'fourKnife',suit:'H',rank:'Q'},
   ...Object.keys(api.DMD_SUITS).flatMap(suit=>Array.from({length:6},(_,i)=>({game:'dmd',suit,value:i+2}))),
   ...Object.keys(api.LOVE_CARD_TYPES).map(type=>({game:'love',type})),...Object.keys(api.ALCHEMY_LABELS).map(attr=>({game:'alchemy',attr})),
   ...api.FISH_CARD_RANKS.flatMap(c=>['red','black'].map(color=>({game:'fishingCard',color,name:c[color]}))),...api.TOMB_TREASURES.map(t=>({game:'tomb',id:t.id})),
   ...['blackjack','fourKnife','dmd','love','alchemy','fishingCard','tomb'].map(game=>({game,back:1}))];
  for(const face of faces){const r=await get('/api/tabletop/card?'+new URLSearchParams(face));assert.equal(r.status,200,JSON.stringify(face));assert.match(r.headers.get('content-type'),/image\/png/);assert.equal(Buffer.from(await r.arrayBuffer()).subarray(1,4).toString(),'PNG');}
  assert.equal((await get('/api/tabletop/card?game=alchemy&attr=../../secret')).status,400);
  const backs=await Promise.all(['H2','Y7'].map(code=>get('/api/tabletop/card?game=dmd&back=1&code='+code).then(r=>r.arrayBuffer())));assert.deepEqual(Buffer.from(backs[0]),Buffer.from(backs[1]));
  const runtime=createRulesRuntime(),profile=runtime.seedProfile({id:'wallet',name:'玩家'},{coins:100});runtime.api.bountyProfileNormalize(profile);profile.syncVersion=1;estateProfiles.set(profile.id,profile);
  const token='wallet-token';estateSessions.set(token,{playerId:'wallet',playerName:'玩家',expiresAt:Date.now()+60000});
  let r=await get('/api/bounty/lobby/state',token),s=(await r.json()).state;assert.equal(s.practice,false);assert.equal(s.coins,100);assert.equal(s.hunters.length,1);
  const purchases=await Promise.all(Array.from({length:2},()=>post('/api/bounty/lobby/action',{args:['配装','1','colt-saa'],practice:false},token)));for(const r of purchases)assert.equal(r.status,200);
  assert.equal(profile.coins,30);assert.equal(profile._dirty,true);assert.ok(profile.syncVersion>1);
  const before=JSON.stringify(profile);r=await post('/api/bounty/lobby/action',{args:['配装','1','colt-saa'],practice:false},token);s=(await r.json()).state;assert.match(s.notice,/需要35/);assert.equal(JSON.stringify(profile),before);
  r=await post('/api/bounty/lobby/action',{args:['购买道具','medkit'],practice:true},token);s=(await r.json()).state;assert.equal(s.coins,1000000-45);assert.equal(JSON.stringify(profile),before);
  r=await post('/api/bounty/lobby/action',{args:['新建猎人','网页猎人'],practice:false},token);s=(await r.json()).state;assert.equal(s.hunters.length,2);assert.equal(s.hunters.find(h=>h.id===s.selected).name,'网页猎人');
  r=await get('/api/bounty/single/state?profileMode=account',token);const started=(await r.json()).state;assert.equal(started.players.find(p=>p.id==='wallet').name,'玩家');
  const g=bounty.singleGames.get('wallet');assert.equal(g.players[0].hunterId,profile.bounty.selected);
  // An unauthenticated request with a forged id cannot read the account warehouse or erase a protected practice table.
  r=await post('/api/bounty/lobby/action',{playerId:'wallet',args:['新建猎人','假冒'],practice:false});assert.equal(r.status,401);assert.equal((await r.json()).state,undefined);assert.equal(bounty.singleGames.get('wallet'),g);assert.equal(profile.bounty.hunters.length,2);
  r=await post('/api/bounty/lobby/action',{args:['配装','7','colt-saa'],practice:false},token);assert.equal((await r.json()).state.coins,30);
  r=await post('/api/bounty/lobby/action',{args:['选择猎人','0'],practice:false},token);assert.equal(r.status,400);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
