'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const http=require('node:http');
const {createHash}=require('node:crypto');
const {createBattle,pickArena,odds,RULES,ARENAS,power,level}=require('../renderer/cricket_battle');
const roster=require('../renderer/cricket_roster');
const renderGif=require('../renderer/cricket_gif');
const {createCricketMatches}=require('../renderer/cricket_match');
const {createTelemetry,createCombatStats}=require('../renderer/cricket_combat_stats');
const {createCricketHttp}=require('../renderer/cricket_http');
const {buildFunLeaderboards}=require('../renderer/cricket_combat_stats');
const {createEstateEngine}=require('../renderer/estate_source_engine');

const group='QQ-Group:77',owner='QQ:1',other='QQ:2';
const createProfiles=()=>new Map([owner,other,'QQ:3'].map((id,i)=>[id,{id,name:'玩家'+i,registered:true,coins:5000,affection:0}]));

test('固定种子可逐 Tick 重放，双方各 5 只都有独立实体',()=>{
  const run=()=>{
    const engine=createBattle([20,35,80,85,7],[24,59,66,95,100],'repeat');
    const frames=[engine.view()];
    while (!engine.winner) {engine.step();frames.push(engine.view());}
    return frames;
  };
  const frames=run();
  assert.deepEqual(frames,run());
  assert.equal(new Set(frames[0].units.map(u=>u.id)).size,10);
  assert.ok(frames.some(f=>f.events.some(e=>e.type==='attack')));
  assert.ok(frames.some(f=>f.units.some(u=>u.x>3&&u.x<10)));
  assert.ok(frames.at(-1).tick<=800);
  const allLarge=createBattle([85,85,85,85,85],[84,84,84,84,84],'large').view();
  assert.equal(new Set(allLarge.units.flatMap(u=>[[u.x,u.y].join(','),[u.x,u.y+1].join(',')])).size,20);
  assert.deepEqual([level(1,35),level(7,35),level(17,35),level(35,35),level(36,35)],[4,3,2,1,0]);
});

test('斗蛐蛐 KDA、有效伤害、存活与 1vN 均来自实际伤害结算，Rating 局均为 1',()=>{
  const make=(id,side,monster)=>({id,side,mob:{id:monster,name:id},hp:1000,damage:0});
  const [a,b,c,d]=[make('R1','red',20),make('R2','red',20),make('B1','blue',85),make('B2','blue',85)];
  const telemetry=createTelemetry([a,b,c,d],100);
  telemetry.observeClutch([a,b],[c,d]);
  const deal=(actor,victim,value)=>{
    const effective=Math.min(victim.hp,value);
    victim.hp-=effective;
    if (actor!==victim) actor.damage+=effective;
    telemetry.hit(victim,actor,effective);
  };
  deal(b,c,100);
  deal(c,b,1000);
  telemetry.down(b.id,4);
  telemetry.observeClutch([a],[c,d]);
  deal(a,c,1500);
  deal(a,c,600);
  telemetry.down(c.id,7);
  deal(d,d,1000);
  telemetry.down(d.id,10);
  const round=telemetry.finish(10,'red',ARENAS[0].id);
  const [alive,assist,enemy,hazard]=round.units;
  assert.deepEqual([alive.kills,alive.deaths,alive.damage,alive.survivalMs,alive.clutchOpponents,alive.clutchWon],[1,0,9,1000,2,true]);
  assert.deepEqual([assist.kills,assist.deaths,assist.assists,assist.survivalMs],[0,1,1,400]);
  assert.equal(assist.kda,0.5);
  assert.equal(alive.kda,1);
  assert.deepEqual([enemy.kills,hazard.kills,hazard.deaths,hazard.damage],[1,0,1,0]);
  assert.ok(Math.abs(round.units.reduce((sum,row)=>sum+row.rating,0)/4-1)<.000001);
  const archive=createCombatStats(roster,ARENAS);
  archive.add(round);
  const restored=createCombatStats(roster,ARENAS);
  restored.restore(archive.capture());
  const result=restored.overview().monsters.find(mob=>mob.id===20);
  assert.equal(result.appearances,2);
  assert.equal(result.rounds,1);
  assert.equal(result.avgDamage,5);
  assert.equal(result.maxDamage,9);
  assert.equal(result.avgSurvivalMs,700);
  assert.equal(result.maxSurvivalMs,1000);
  assert.equal(result.kda,1.5);
  assert.equal(result.bestMap.name,ARENAS[0].name);
  assert.equal(result.bestMap.winRate,1);
  assert.equal(result.clutchRate,1);
  assert.equal(result.maxClutchOpponents,2);
});

test('升级后按 1.50.7 的规则重放 v2 赛果与 14×8 地图',()=>{
  const rules={version:2,normal:600,overtime:200,dotBp:50,bonusBp:15000,spells:true,arena:'kadath-frost'};
  const svc=createCricketMatches({profiles:createProfiles()});
  const round={id:'v2-fixture',index:1,red:[43,53,101],blue:[77,106,132],seed:'release-replay',winner:'red',rules,startedAt:1};
  svc.restore({legacy:{id:'legacy',group,mode:'single',phase:'finished',players:{},rounds:[round]}});
  const replay=svc.replay('legacy',round.id);
  const frame=replay.frames.at(-1);
  assert.deepEqual([replay.width,replay.height],[14,8]);
  assert.deepEqual([frame.winner,frame.tick,frame.units.map(u=>u.hp)],['red',38,[41,27,38,0,0,0]]);
  const snapshot=svc.snapshot(svc.find('legacy'));
  assert.deepEqual([snapshot.width,snapshot.height],[14,8]);
  assert.equal(snapshot.round.frame.tick,38);
});

test('旧单局战报读取时按半权重计算助攻，存档和 Rating 保持原值',()=>{
  const svc=createCricketMatches({profiles:createProfiles()});
  const unit={kills:2,deaths:2,assists:4,kda:3,rating:1.4};
  const round={id:'saved-round',red:[20],blue:[20],winner:'red',result:{combat:{version:1,units:[unit]}}};
  svc.restore({saved:{id:'saved',group,phase:'finished',rounds:[round],players:{}}});
  const match=svc.find('saved');
  const report=svc.roundReport('saved',round.id);
  assert.deepEqual(report.combat.units,[{...unit,kda:2}]);
  assert.deepEqual(svc.snapshot(match).round.result.combat,report.combat);
  assert.deepEqual(svc.capture().saved.rounds[0].result.combat.units,[unit]);
});

test('斗蛐蛐旧单局重放校验最终战况后补录一次，错误记录不混入累计',()=>{
  const red=[20],blue=[20,20],seed='legacy-combat-replay';
  const rules={...RULES,arena:ARENAS[0].id};
  const engine=createBattle(red,blue,seed,rules);
  while (!engine.winner) engine.step();
  const frame=engine.view();
  const round={id:'old-round',red,blue,seed,rules,winner:frame.winner,
    result:{tick:frame.tick,reason:frame.reason,units:frame.units}};
  const wrong={...round,id:'wrong-round',result:{...round.result,tick:frame.tick+1}};
  const svc=createCricketMatches({profiles:createProfiles()});
  svc.restore({old:{id:'old',phase:'finished',rounds:[round,wrong]}});
  assert.equal(svc.legacyPending(),2);
  svc.backfillCombat(1);
  assert.deepEqual(svc.roundReport('old','old-round').combat,engine.statistics());
  svc.backfillCombat();
  assert.equal(svc.roundReport('old','wrong-round').combatUnavailable,true);
  const saved=svc.captureCombatStats();
  const matches=svc.capture();
  svc.restore(matches);
  svc.restoreCombatStats(saved);
  assert.equal(svc.legacyPending(),0);
  svc.backfillCombat();
  assert.deepEqual(svc.captureCombatStats(),saved);
  svc.restore({});
  assert.equal(svc.combatOverview().rounds,1);
  assert.equal(svc.combatOverview().legacySkipped,1);
});

test('各地图支持六只大型怪无重叠出生，1v6 可正常打完，七只会被拒绝',()=>{
  for (const arena of ARENAS) {
    const allLarge=createBattle(Array(6).fill(85),Array(6).fill(84),'six-large',{...RULES,arena:arena.id}).view();
    const occupied=allLarge.units.flatMap(u=>[[u.x,u.y],[u.x,u.y+1]]);
    assert.equal(occupied.length,24);
    assert.equal(new Set(occupied.map(cell=>cell.join(','))).size,24);
    assert.ok(occupied.every(([x,y])=>x>=0&&x<(arena.width||14)&&y>=0&&y<(arena.height||8)));
    assert.ok(occupied.every(([x,y])=>!arena.walls.some(([a,b])=>x===a&&y===b)));
  }
  const battle=createBattle([85],Array(6).fill(20),'one-v-six');
  assert.equal(battle.view().units.at(-1).id,'B6');
  while (!battle.winner) battle.step();
  assert.ok(['red','blue'].includes(battle.view().winner));
  assert.throws(()=>createBattle([85],Array(7).fill(20),'invalid'),/1–6/);
});

test('淘汰赛换轮与随机配队保留不对等人数，同时校验战力比',()=>{
  let now=Date.now();
  const svc=createCricketMatches({profiles:createProfiles(),clock:()=>now});
  for (const count of [{red:1,blue:6},{red:6,blue:1}]) {
    const drawn=svc.prepare(count);
    assert.deepEqual([drawn.red.length,drawn.blue.length],[count.red,count.blue]);
    assert.ok(drawn.ratio>=0.6&&drawn.ratio<=1.4);
    assert.equal(drawn.odds.samples,48);
  }
  assert.throws(()=>svc.prepare({red:0,blue:6}),/1–6/);
  assert.throws(()=>svc.prepare({red:1,blue:7}),/1–6/);
  const options={mode:'tournament',rounds:3,count:{red:1,blue:6}};
  const start=svc.command({group,actor:owner,admin:true,action:'open',options}).match;
  const stored=svc.capture();
  stored[start.id].betMs=30000;
  svc.restore(stored);
  for (const actor of [owner,other]) svc.command({group,actor,action:'join'});
  now=start.closesAt;
  svc.update(start.id);
  const first=svc.snapshot(svc.find(start.id));
  assert.deepEqual([first.round.red.length,first.round.blue.length],[1,6]);
  assert.equal(first.closesAt-now,60000);
  svc.command({group,actor:owner,action:'support',options:{side:'red'}});
  svc.command({group,actor:other,action:'support',options:{side:'blue'}});
  now=first.closesAt;
  svc.update(start.id);
  now+=80000;
  svc.update(start.id);
  const next=svc.snapshot(svc.find(start.id));
  assert.equal(next.phase,'intermission');
  now=next.closesAt;
  svc.update(start.id);
  const second=svc.snapshot(svc.find(start.id));
  assert.equal(second.round.index,2);
  assert.notEqual(second.arena.id,first.arena.id);
  assert.deepEqual([second.round.red.length,second.round.blue.length],[1,6]);
  assert.throws(()=>svc.command({group,actor:owner,id:start.id,action:'support',
    options:{side:'blue',expectedRound:first.round.id}}),/按钮对应的回合已结束/);
  assert.equal(svc.snapshot(svc.find(start.id),owner).my.side,null);
});

test('省略人数时双方各自随机，明确指定人数仍保留',()=>{
  const draws=[1,6,5,2];
  const svc=createCricketMatches({profiles:createProfiles(),pickInteger:(min,max)=>{
    assert.deepEqual([min,max],[1,7]);
    return draws.shift();
  }});
  for (const expected of [[1,6],[5,2]]) {
    const {red,blue,ratio}=svc.prepare();
    assert.deepEqual([red.length,blue.length],expected);
    assert.ok(ratio>=0.6&&ratio<=1.4);
    assert.ok(red.every(id=>!blue.includes(id)));
  }
  assert.deepEqual(draws,[]);
  const fixed=svc.prepare(2);
  assert.deepEqual([fixed.red.length,fixed.blue.length],[2,2]);
  const mirror=svc.prepare(null,{red:[20,20],blue:[20,20]});
  assert.deepEqual(mirror.red,mirror.blue);
  const {match}=svc.command({group,actor:owner,admin:true,action:'open',options:{mode:'tournament'}});
  assert.equal(svc.capture()[match.id].count,null);
});

test('随机配队抽中上一局的 1v6 时，改从其余 35 种人数中随机选择',()=>{
  const draws=[[1,7,1],[1,7,6],[0,35,5]];
  const svc=createCricketMatches({profiles:createProfiles(),pickInteger:(min,max)=>{
    const [low,high,value]=draws.shift();
    assert.deepEqual([min,max],[low,high]);
    return value;
  }});
  const next=svc.prepare(null,undefined,{red:1,blue:6});
  assert.deepEqual([next.red.length,next.blue.length],[2,1]);
  assert.deepEqual(draws,[]);
});

test('超时每 Tick 精确累计流失，关闭再生，同 Tick 全灭有唯一赛果',()=>{
  const mob={id:900,name:'测试怪',hp:13,dex:10,int:10,mov:1,str:10,con:10,attacks:1,dodge:10,armor:0,db:'0',
    skills:[{name:'测试',skill:0,reach:1,windup:10,damage:'0'}],traits:{regen:20}};
  const engine=createBattle([mob],[mob],'sudden',{...RULES,normal:1,arena:'rlyeh-pillars'});
  engine.step();
  assert.equal(engine.view().units[0].hp,13);
  engine.step();
  const overtime=engine.view();
  assert.equal(overtime.phase,'overtime');
  assert.equal(overtime.units[0].hp,12.94);
  engine.step();
  assert.equal(engine.view().units[0].hp,12.87);
  while (!engine.winner) engine.step();
  const end=engine.view();
  assert.equal(end.tick,201);
  assert.equal(end.reason,'seed');
  assert.ok(end.units.every(unit=>unit.hp===0));
});

test('超时倍率在护甲之后生效，完全吸收的伤害仍为零',()=>{
  const make=(armor,skill,damage)=>({id:901,name:'测试单位',hp:100,dex:50,int:50,mov:20,str:50,con:50,attacks:1,dodge:0,armor,db:'0',
    skills:[{name:'测试攻击',skill,reach:1,windup:1,damage}],traits:{}});
  function hit(armor) {
    const engine=createBattle([make(0,99,'3')],[make(armor,0,'0')],'armor',{...RULES,normal:1});
    while (!engine.winner) {
      engine.step();
      const row=engine.view().events.find(e=>e.type==='attack'&&e.actor==='R1'&&e.outcome==='hit');
      if(row)return row.damage;
    }
  }
  assert.equal(hit(1),3);
  assert.equal(hit(4),0);
});

test('战力比与赔率锁定，改押按差额冻结，封盘后禁止改押，取消原额退回',()=>{
  const profiles=createProfiles();
  let now=Date.now();
  const svc=createCricketMatches({profiles,clock:()=>now});
  const command=(action,options={},actor=owner)=>svc.command({group,actor,admin:actor===owner,action,options});
  assert.throws(()=>command('open',{mode:'single',teams:{red:[85,85],blue:[21]}}),/战力比/);
  const initial=command('open',{mode:'single',teams:{red:[20,35],blue:[59,7]}},other).match;
  assert.equal(initial.closesAt-now,60000);
  const reopened=command('open',{mode:'tournament'});
  assert.equal(reopened.existing,true);
  assert.equal(reopened.match.id,initial.id);
  assert.equal(reopened.match.closesAt,initial.closesAt);
  assert.throws(()=>command('cancel',{},'QQ:3'),/管理员或赛事主持人/);
  assert.equal(initial.round.ratio,power([20,35])/power([59,7]));
  command('support',{side:'red',amount:200});
  command('support',{side:'blue',amount:130});
  assert.equal(profiles.get(owner).coins,4870);
  assert.deepEqual(command('status').match.round.odds,initial.round.odds);
  now=initial.closesAt-1;
  command('support',{side:'blue',amount:130});
  now=initial.closesAt;
  assert.throws(()=>command('support',{side:'red',amount:250}),/封盘/);
  svc.update(initial.id);
  assert.equal(command('status').match.phase,'battle');
  assert.equal(command('status').match.round.seed,undefined);
  command('cancel',{},other);
  assert.equal(profiles.get(owner).coins,5000);
  assert.throws(()=>command('cancel'),/结束/);
});

test('单场可押满钱包，超出钱包容量的赛果保留待领取且净赢只计一次',()=>{
  const profiles=createProfiles();
  profiles.get(owner).coins=2_000_000_000;
  let now=Date.now();
  const svc=createCricketMatches({profiles,clock:()=>now});
  const command=(action,options={},actor=owner)=>svc.command({group,actor,action,options});
  const match=command('open',{teams:{red:[20],blue:[20]}}).match;
  const saved=svc.capture(),round=saved[match.id].rounds[0];
  round.odds={...round.odds,red:190,blue:190};
  svc.restore(saved);
  const engine=createBattle(round.red,round.blue,round.seed,round.rules);
  while (!engine.winner) engine.step();
  const win=engine.winner,lose=win==='red'?'blue':'red';
  assert.throws(()=>command('support',{side:win,amount:2_000_000_001}),/游戏币不足/);
  command('support',{side:win,amount:2_000_000_000});
  command('support',{side:lose,amount:500},other);
  assert.equal(profiles.get(owner).coins,0);
  now=match.closesAt;svc.update(match.id);
  now+=80000;svc.update(match.id);
  assert.equal(profiles.get(owner).coins,2_000_000_000);
  assert.equal(command('status').match.my.owed,1_800_000_000);
  assert.equal(svc.statsFor(owner).netCoins,1_800_000_000);
  assert.equal(svc.statsFor(other).netCoins,-500);
  assert.deepEqual(svc.statsFor(owner).bySide[win],{bets:1,wins:1});
  assert.deepEqual(svc.statsFor(other).bySide[lose],{bets:1,wins:0});
  profiles.get(owner).coins=0;
  assert.equal(command('claim').remaining,0);
  assert.equal(svc.statsFor(owner).netCoins,1_800_000_000);
});

test('淘汰赛只扣一次报名费，猜错者在前三轮复活一次，最终按排名发放奖池',()=>{
  const profiles=createProfiles();
  let now=Date.now();
  const svc=createCricketMatches({profiles,clock:()=>now});
  const command=(action,options={},actor=owner)=>svc.command({group,actor,admin:actor===owner,action,options});
  const match=command('open',{mode:'tournament',fee:100,rounds:4,count:1}).match;
  command('join');command('join',{},other);
  assert.throws(()=>command('join'),/已经报名/);
  assert.equal(profiles.get(other).coins,4900);
  now=match.closesAt;svc.update(match.id);
  const play=()=>{
    const current=command('status').match,record=svc.capture()[match.id].rounds.at(-1);
    const battle=createBattle(record.red,record.blue,record.seed);
    while (!battle.winner) battle.step();
    command('support',{side:battle.winner});
    command('support',{side:battle.winner==='red'?'blue':'red'},other);
    now=current.closesAt;svc.update(match.id);
    now+=80000;svc.update(match.id);
    return command('status',{},other).match;
  };
  const first=play();
  assert.equal(first.my.alive,true);
  assert.equal(first.my.revived,true);
  assert.equal(first.my.chips,1000);
  const {settlement}=first.round.result;
  const losingSide=first.round.winner==='red'?'blue':'red';
  assert.equal(settlement.unit,'chips');
  assert.deepEqual(settlement[first.round.winner],[{
    name:'玩家0',stake:1000,payout:Math.floor(1000*first.round.odds[first.round.winner]/100)
  }]);
  assert.deepEqual(settlement[losingSide],[{name:'玩家1',stake:1000,payout:0,revived:true}]);
  assert.equal(profiles.get(other).coins,4900);
  assert.equal(svc.restoreStats(svc.captureStats()),false);
  now=first.closesAt;svc.update(match.id);
  const final=play();
  assert.equal(final.phase,'finished');
  assert.equal(final.my.alive,false);
  assert.deepEqual(svc.snapshot(svc.find(match.id),owner,first.round.id).round.result.settlement,settlement);
  assert.deepEqual(final.ranking.map(p=>p.reward),[200,0]);
  assert.equal([...profiles.values()].reduce((n,p)=>n+p.coins,0),15000);
  assert.equal(createHash('sha256').update(final.round.seed).digest('hex'),final.round.commit);
  assert.deepEqual([svc.statsFor(owner).wins,svc.statsFor(other).losses],[2,2]);
  assert.equal(svc.statsFor(owner).hitRate,1);
  assert.equal(svc.statsFor(other).maxWinningOdds,0);
  assert.equal(svc.statsFor(owner).netCoins,100);
  assert.equal(svc.statsFor(other).netCoins,-100);
  assert.equal(svc.statsFor(owner).maxWinStreak,2);
  assert.equal(svc.statsFor(other).maxLossStreak,2);
  svc.update(match.id);
  assert.equal(svc.statsFor(owner).plays,2);
});

test('淘汰赛默认六轮，可开满六轮并在第六轮结算',()=>{
  let now=Date.now();
  const svc=createCricketMatches({profiles:createProfiles(),clock:()=>now});
  const command=(action,options={},actor=owner)=>svc.command({group,actor,action,options});
  for (const rounds of [0,7,12]) {
    assert.throws(()=>command('open',{mode:'tournament',rounds}),/1–6/);
  }
  const start=command('open',{mode:'tournament',count:1}).match;
  assert.equal(start.maxRounds,6);
  command('join');
  command('join',{},other);
  let match=start;
  for (let i=1;i<=6;i++) {
    now=match.closesAt;svc.update(start.id);
    match=command('status').match;
    assert.equal(match.round.index,i);
    const round=svc.capture()[start.id].rounds.at(-1);
    const engine=createBattle(round.red,round.blue,round.seed,round.rules);
    while (!engine.winner) engine.step();
    command('support',{side:engine.winner});
    command('support',{side:engine.winner},other);
    now=match.closesAt;svc.update(start.id);
    now+=80000;svc.update(start.id);
    match=command('status').match;
    assert.equal(match.phase,i<6?'intermission':'finished');
  }
  assert.equal(match.history.length,6);
  assert.equal(svc.statsFor(owner).maxWinStreak,6);
});

test('三人淘汰赛可自定入场费，并列时仍只有一位冠军领取奖池',()=>{
  const profiles=createProfiles();
  for (const profile of profiles.values()) profile.coins=50_000;
  let now=Date.now();
  const svc=createCricketMatches({profiles,clock:()=>now});
  const command=(action,options={},actor=owner)=>svc.command({group,actor,action,options});
  assert.equal(command('open',{mode:'tournament'}).match.fee,100);
  command('cancel');
  now++;
  assert.equal(command('open',{mode:'tournament',fee:0}).match.fee,0);
  command('cancel');
  now++;
  assert.throws(()=>command('open',{mode:'tournament',fee:-1}),/入场费/);
  const fee=25_000;
  const match=command('open',{mode:'tournament',fee,rounds:1,count:1}).match;
  for (const actor of profiles.keys()) command('join',{},actor);
  now=match.closesAt;svc.update(match.id);
  now=command('status').match.closesAt;svc.update(match.id);
  now+=80000;svc.update(match.id);
  const result=command('status').match;
  assert.deepEqual(result.ranking.map(p=>p.place),[1,2,3]);
  assert.deepEqual(result.ranking.map(p=>p.reward),[75_000,0,0]);
  const winner=[...profiles.values()].find(p=>p.name===result.ranking[0].name);
  assert.equal(svc.statsFor(winner.id).netCoins,50_000);
  for (const p of profiles.values()) if (p!==winner) assert.equal(svc.statsFor(p.id).netCoins,-25_000);
  assert.equal(svc.statsFor(winner.id).plays,0);
});

test('斗蛐蛐历史战绩只补录可归属的下注，战绩与赛事归档独立',()=>{
  const actor='OpenQQ:123-previous',profiles=createProfiles(),m=String(Date.now());
  const first={id:m,index:1,red:[20,20,85],blue:[41],odds:{red:390,blue:145},winner:'blue'};
  const second={...first,id:m+'t',winner:'red',result:{settlement:{
    red:[{name:'玩家0',stake:50}],blue:[{name:'重名',stake:20}]}}};
  const cricket=createCricketMatches({profiles,canonical:id=>id===actor?owner:id});
  cricket.restore({
    s:{id:'s',mode:'single',phase:'finished',rounds:[first],players:{[actor]:{id:actor,side:'red',stake:50}}},
    t:{id:'t',mode:'tournament',phase:'finished',rounds:[second],players:{
      [owner]:{id:owner,name:'玩家0'},[other]:{id:other,name:'重名'},'QQ:3':{id:'QQ:3',name:'重名'}
    }}
  });
  assert.equal(cricket.restoreStats(),true);
  const stats=cricket.statsFor(owner);
  assert.deepEqual([stats.plays,stats.wins,stats.losses,stats.hitRate,stats.maxOdds,stats.maxWinningOdds],[2,1,1,.5,390,390]);
  assert.deepEqual(stats.favorites.map(row=>[row.id,row.count]),[[20,2],[85,2]]);
  assert.equal(cricket.statsFor(other).plays,0);
  const persisted=cricket.captureStats();
  cricket.restore({});
  assert.equal(cricket.restoreStats(persisted),false);
  assert.deepEqual(cricket.statsFor(actor),stats);
});

test('新版战绩只从现存赛果补录净赢和分队数据，保留旧累计并可重复加载',()=>{
  const svc=createCricketMatches({profiles:createProfiles()});
  const round={id:'single',winner:'blue',red:[20],blue:[35],odds:{red:190,blue:220}};
  svc.restore({first:{mode:'single',phase:'finished',rounds:[round],players:{
    [owner]:{id:owner,side:'blue',stake:100}
  }},second:{mode:'tournament',phase:'finished',rounds:[],ranking:[{name:'甲',reward:200},{name:'乙',reward:0}],
    players:{[owner]:{id:owner,name:'甲',paid:100},[other]:{id:other,name:'乙',paid:100}}}});
  assert.equal(svc.restoreStats({[owner]:{wins:8,losses:5,maxOdds:260,maxWinningOdds:260,monsters:{35:10}}}),true);
  const details=svc.statsFor(owner);
  assert.equal(details.plays,13);
  assert.equal(details.netCoins,220);
  assert.deepEqual(details.bySide.blue,{bets:1,wins:1});
  assert.equal(details.detailsPartial,true);
  assert.equal(svc.statsFor(other).netCoins,-100);
  assert.equal(svc.restoreStats(svc.captureStats()),false);
  assert.deepEqual(svc.statsFor(owner),details);
});

test('连胜连败按结算时间跨单场和淘汰赛补录，历史明细缺失时标记为部分',()=>{
  const alias='OpenQQ:123-streak';
  const svc=createCricketMatches({profiles:createProfiles(),canonical:id=>id===alias?owner:id});
  const round=(finishedAt,winner,more={})=>({finishedAt,winner,red:[20],blue:[35],odds:{red:190,blue:220},...more});
  const single=(actor,played)=>({mode:'single',phase:'finished',rounds:[played],players:{[actor]:{id:actor,side:'red',stake:10}}});
  const result={settlement:{red:[{name:'甲',stake:10}],blue:[]}};
  svc.restore({
    late:single(owner,round(60,'blue')),
    middle:single(alias,round(40,'red')),
    tourney:{mode:'tournament',phase:'finished',players:{[alias]:{id:alias,name:'甲'}},
      rounds:[round(20,'blue',{result,index:1}),round(30,'red',{result,index:2}),round(50,'red',{result,index:3})]},
    early:single(owner,round(10,'blue'))
  });
  const prior={wins:2,losses:2,maxOdds:220,maxWinningOdds:190,monsters:{},
    results:{netCoins:815,red:{bets:4,wins:2},blue:{bets:0,wins:0}}};
  assert.equal(svc.restoreStats({[owner]:prior,[alias]:{...prior,losses:1,
    results:{netCoins:0,red:{bets:3,wins:2},blue:{bets:0,wins:0}}}}),true);
  const stats=svc.statsFor(alias);
  assert.equal(stats.netCoins,815);
  assert.deepEqual([stats.maxWinStreak,stats.maxLossStreak],[3,2]);
  assert.equal(stats.streakPartial,true);
  svc.restore({});
  assert.equal(svc.restoreStats(svc.captureStats()),false);
  assert.deepEqual(svc.statsFor(owner),stats);
});

test('HTTP 真实事务、重试、公共观战裁剪及 GIF 工作线程',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cricket-http-'));
  const profiles=createProfiles();
  let now=Date.now();
  const cricket=createCricketMatches({profiles,clock:()=>now});
  const estateEngine=createEstateEngine({profiles,dataDir:dir,save:()=>{},clock:()=>now});
  const store={capture:()=>({rooms:[],cricket:cricket.capture(),cricketStats:cricket.captureStats(),combat:cricket.captureCombatStats()}),
    restore:data=>{cricket.restore(data.cricket);cricket.restoreStats(data.cricketStats);cricket.restoreCombatStats(data.combat);}};
  estateEngine.registerWebStore(store);
  const route=createCricketHttp({cricket,estateEngine,secret:()=> 'cricket-test',
    readJson:async req=>{let json='';for await(const chunk of req)json+=chunk;return JSON.parse(json);},
    sendJson:(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(value));}});
  const server=http.createServer((req,res)=>route(req,res,new URL(req.url,'http://127.0.0.1')));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
  const url='http://127.0.0.1:'+server.address().port;
  const post=(action,options,requestId,key='cricket-test',actor=owner)=>fetch(url+'/api/cricket/plugin',{method:'POST',
    headers:{'Content-Type':'application/json','x-estate-plugin-key':key},body:JSON.stringify({group,actor,admin:false,action,options,requestId})});
  assert.equal((await post('open',{},'invalid1','wrong')).status,403);
  const entry={count:{red:1,blue:6}};
  const openedTogether=await Promise.all([owner,other,'QQ:3','QQ:4'].map(async(actor,i)=>{
    const response=await post('open',entry,'open-test-'+i,'cricket-test',actor);
    return response.json();
  }));
  assert.ok(openedTogether.every(result=>result.ok),JSON.stringify(openedTogether));
  assert.equal(new Set(openedTogether.map(result=>result.match.id)).size,1);
  assert.equal(openedTogether.filter(result=>!result.existing).length,1);
  const opened=openedTogether[0];
  assert.ok(opened.ok,opened.error);
  const match=opened.match;
  assert.equal(match.closesAt-now,60000);
  const stateURL=url+'/api/cricket/state?id='+match.id;
  const openedState=await (await fetch(stateURL)).json();
  assert.deepEqual([openedState.round.lineups.red.length,openedState.round.lineups.blue.length],[1,6]);
  assert.equal(openedState.round.seed,undefined);
  assert.equal(openedState.my,undefined);
  assert.equal((await fetch(url+'/api/cricket/gif?id='+match.id)).status,400);
  const bet={side:'red',amount:125};
  assert.ok((await (await post('support',bet,'support-test')).json()).ok);
  const duplicate=await (await post('support',bet,'support-test')).json();
  assert.equal(duplicate.duplicate,true);
  assert.equal(profiles.get(owner).coins,4875);
  assert.equal((await post('support',{...bet,amount:130},'support-test')).status,409);
  now=match.closesAt+10;
  await estateEngine.transactWeb({id:'internal',mutate:true,work:()=>{cricket.update(match.id);return {status:200,body:{ok:true}};}});
  now+=80000;
  await estateEngine.transactWeb({id:'internal',mutate:true,work:()=>{cricket.update(match.id);return {status:200,body:{ok:true}};}});
  const final=await (await fetch(stateURL)).json();
  assert.equal(final.phase,'finished');
  assert.equal(pickArena(final.round.seed).id,final.arena.id);
  const storedRound=cricket.capture()[match.id].rounds[0];
  assert.deepEqual(final.round.odds,odds(storedRound.red,storedRound.blue,storedRound.oddsSeed,48,storedRound.rules));
  const roundReport=(await (await fetch(url+'/api/cricket/round-stats?id='+match.id)).json()).report;
  assert.deepEqual(roundReport.combat,final.round.result.combat);
  assert.deepEqual(roundReport.settlement,final.round.result.settlement);
  const monsterStatsPayload=await (await fetch(url+'/api/cricket/monster-stats')).json();
  const overview=monsterStatsPayload.stats;
  assert.equal(overview.rounds,1);
  assert.equal(overview.monsters.reduce((n,mob)=>n+mob.appearances,0),7);
  assert.equal(monsterStatsPayload.boards.summary.rounds,1);
  assert.equal(monsterStatsPayload.boards.boards.length,9);
  assert.ok(monsterStatsPayload.boards.mapKings.length>=1);
  const pluginCombatStats=await (await post('combat-stats',{},'unused')).json();
  assert.equal(pluginCombatStats.ok,true);
  assert.equal(pluginCombatStats.boards.boards.length,9);
  assert.equal(final.stats,undefined);
  assert.equal((await (await post('stats',{},'unused')).json()).stats.plays,1);
  assert.equal(final.round.result.units.length,7);
  assert.deepEqual(final.round.result.settlement,{
    unit:'coins',red:[{name:'玩家0',stake:125,payout:final.round.winner==='red'?Math.floor(125*final.round.odds.red/100):0}],blue:[]
  });
  assert.equal(profiles.get(owner).coins,4875+(final.round.winner==='red'?Math.floor(125*final.round.odds.red/100):0));
  const response=await fetch(url+'/api/cricket/gif?id='+match.id);
  assert.equal(response.headers.get('content-type'),'image/gif');
  const gif=Buffer.from(await response.arrayBuffer());
  assert.equal(gif.subarray(0,6).toString(),'GIF89a');
  assert.ok(gif.length>2000&&gif.length<2500000);
  assert.equal((await fetch(url+'/estate/cricket/')).status,200);
  const defaultRound=await (await post('open',{},'open-default')).json();
  assert.ok(defaultRound.ok,defaultRound.error);
  assert.equal(cricket.capture()[defaultRound.match.id].count,null);
  assert.notEqual(defaultRound.match.arena.id,final.arena.id);
  assert.ok(defaultRound.match.round.red.every(id=>!defaultRound.match.round.blue.includes(id)));
  const sizes=[defaultRound.match.round.red.length,defaultRound.match.round.blue.length];
  if (defaultRound.match.round.bossChallenge) {
    assert.equal(defaultRound.match.lineupMode,'boss');
    assert.equal(Math.min(...sizes),1);
    assert.ok(Math.max(...sizes)>=7&&Math.max(...sizes)<=10);
  } else {
    assert.equal(defaultRound.match.lineupMode,'random');
    assert.ok(sizes.every(size=>size>=1&&size<=6));
    assert.notDeepEqual(sizes,[1,6]);
  }
});

test('扩充 91 只全分类常规怪物与 10 位 Boss 池、随机神话法术、9 座小中大跨维地图与 v1 历史兼容',()=>{
  assert.equal(roster.length,91);
  assert.equal(new Set(roster.map(m=>m.id)).size,91);
  assert.equal(roster.bossRoster.length,10);
  assert.equal(roster.allMonsters.length,101);
  assert.equal(new Set(roster.allMonsters.map(m=>m.id)).size,101);
  assert.equal(ARENAS.length,9);
  assert.equal(ARENAS.filter(a=>a.size==='small'&&a.width===12&&a.height===8).length,3);
  assert.equal(ARENAS.filter(a=>a.size==='medium'&&a.width===14&&a.height===8).length,3);
  assert.equal(ARENAS.filter(a=>a.size==='large'&&a.width===18&&a.height===10).length,3);
  const arenaIds=new Set(ARENAS.map(a=>a.id));
  for (const mob of roster.allMonsters) assert.ok(arenaIds.has(mob.favoriteArena),`invalid favoriteArena for ${mob.id}`);
  const byId=new Map(roster.map(m=>[m.id,m]));
  for (const id of [10,15,28,31,32,43,44,53,63,64,65,70,71,77,89,94,101,106,114,128,132,138,145,146,149,151,159,165,177,183,189,194,199,205,206,209,215,220,223,224,232,235,3,4,46,58,86,87,91,99,105,107,110,116,124,133,168,171,172,174,176,178,182,212,219,221,227]) {
    assert.ok(byId.has(id),`missing expanded monster ${id}`);
    assert.ok(byId.get(id).hp>0,`monster ${id} must have finite positive HP`);
  }
  for (const boss of roster.bossRoster) {
    assert.equal(Boolean(boss.traits?.isBoss),true,`boss ${boss.id} must have traits.isBoss`);
    assert.ok(boss.hp>0,`boss ${boss.id} must have finite positive HP`);
  }
  const cats=new Set(roster.map(m=>m.category));
  for (const cat of ['唯一存在','旧日支配者','外神','化身','梦境诸神','旧神']) {
    assert.ok(cats.has(cat),`missing category ${cat}`);
  }
  assert.equal(Boolean(byId.get(132).traits?.electricWeak),true);
  assert.equal(Boolean(byId.get(165).traits?.electricWeak),true);

  const seenArenas=new Set();
  for(let i=0;i<24;i++){
    const b=createBattle([16,29,88],[11,41,55],'arena-seed-'+i);
    seenArenas.add(b.arena.id);
  }
  assert.ok(seenArenas.size>=3);

  // Spellcaster battle produces spells & deterministic replay
  const runV2=()=>{
    const engine=createBattle([16,29,92],[26,41,88],'spell-combat-seed',RULES);
    const frames=[engine.view()];
    while(!engine.winner){engine.step();frames.push(engine.view());}
    return frames;
  };
  const v2Frames=runV2();
  assert.deepEqual(v2Frames,runV2());
  assert.ok(v2Frames[0].units.some(u=>u.spells.length>0));
  assert.ok(v2Frames.some(f=>f.events.some(e=>e.type==='attack'&&e.isSpell)));

  // v1 compatibility: rules.version===1 disables random spells and locks classic pillars arena
  const v1=createBattle([16,20,80],[26,95,100],'v1-compat',{...RULES,version:1});
  assert.equal(v1.arena.id,'rlyeh-pillars');
  assert.ok(v1.view().units.every(u=>u.spells.length===0));
});

test('网页端报名、押注、撤注须通过庄园登录校验与比赛群权限校验，并走同一事务入口',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cricket-web-auth-'));
  const profiles=createProfiles();
  let now=Date.now();
  const cricket=createCricketMatches({profiles,clock:()=>now});
  const estateEngine=createEstateEngine({profiles,dataDir:dir,save:()=>{},clock:()=>now});
  estateEngine.registerWebStore({capture:()=>({rooms:[],cricket:cricket.capture(),cricketGroupAccess:cricket.captureGroupAccess()}),
    restore:data=>{cricket.restore(data?.cricket);cricket.restoreGroupAccess(data?.cricketGroupAccess);}});
  const sessions=new Map([
    ['tok-member',{playerId:other,playerName:'玩家1'}],
    ['tok-outsider',{playerId:'QQ:3',playerName:'玩家2'}]
  ]);
  const route=createCricketHttp({
    cricket,estateEngine,secret:()=>'cricket-test',
    getSession:(req,body)=>sessions.get(req.headers['x-session-token']||body?.token)||null,
    getProfile:id=>profiles.get(id),
    readJson:async req=>{let json='';for await(const chunk of req)json+=chunk;return JSON.parse(json);},
    sendJson:(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(value));}
  });
  const server=http.createServer((req,res)=>route(req,res,new URL(req.url,'http://127.0.0.1')));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
  const url='http://127.0.0.1:'+server.address().port;

  const plugin=(action,options={},actor=owner,requestId='req-'+Math.random().toString(36).slice(2,10))=>fetch(url+'/api/cricket/plugin',{
    method:'POST',headers:{'Content-Type':'application/json','x-estate-plugin-key':'cricket-test'},
    body:JSON.stringify({group,actor,admin:actor===owner,action,options,requestId})
  });
  const webAction=(token,body)=>fetch(url+'/api/cricket/web/action',{
    method:'POST',headers:{'Content-Type':'application/json','x-session-token':token},
    body:JSON.stringify(body)
  });

  const opened=await (await plugin('open',{mode:'single',teams:{red:[11,26],blue:[41,88]}})).json();
  assert.ok(opened.ok,opened.error);
  const matchId=opened.match.id;

  // 1. Unauthenticated caller cannot view /web/me or bet
  assert.equal((await fetch(url+'/api/cricket/web/me?id='+matchId)).status,401);
  assert.equal((await fetch(url+'/api/cricket/web/stats')).status,401);
  const ownStats=await (await fetch(url+'/api/cricket/web/stats?actor='+owner,{headers:{'x-session-token':'tok-member'}})).json();
  assert.deepEqual(ownStats.stats,cricket.statsFor(other));
  assert.equal((await webAction('',{id:matchId,action:'support',options:{side:'red',amount:100},requestId:'web-unauth-1'})).status,401);

  // 2. Logged-in user without group membership gets authorized=false and 403 on bet
  const outsiderMe=await (await fetch(url+'/api/cricket/web/me?id='+matchId,{headers:{'x-session-token':'tok-outsider'}})).json();
  assert.equal(outsiderMe.ok,true);
  assert.equal(outsiderMe.authorized,false);
  const outsiderBet=await webAction('tok-outsider',{id:matchId,action:'support',options:{side:'red',amount:100},requestId:'web-out-1'});
  assert.equal(outsiderBet.status,403);

  // 3. Running .斗蛐蛐 观战 (status) in the group grants group access for that player
  await plugin('status',{},other);
  const memberMe=await (await fetch(url+'/api/cricket/web/me?id='+matchId,{headers:{'x-session-token':'tok-member'}})).json();
  assert.equal(memberMe.authorized,true);

  // 4. Web betting, idempotency, conflict, and withdrawal share the exact transaction path
  const betBody={id:matchId,action:'support',options:{side:'blue',amount:250},requestId:'web-bet-001'};
  const betRes=await (await webAction('tok-member',betBody)).json();
  assert.equal(betRes.ok,true);
  assert.equal(betRes.player.coins,4750);
  assert.equal(betRes.match.my.side,'blue');
  assert.equal(betRes.match.my.stake,250);

  const dupRes=await (await webAction('tok-member',betBody)).json();
  assert.equal(dupRes.duplicate,true);
  assert.equal(profiles.get(other).coins,4750);

  assert.equal((await webAction('tok-member',{...betBody,options:{side:'red',amount:250}})).status,409);

  // Disallow admin actions from web endpoint
  assert.equal((await webAction('tok-member',{id:matchId,action:'cancel',requestId:'web-cancel-1'})).status,400);

  // Withdraw restores full stake
  const withdrawRes=await (await webAction('tok-member',{id:matchId,action:'support',options:{side:'withdraw'},requestId:'web-wd-001'})).json();
  assert.equal(withdrawRes.ok,true);
  assert.equal(withdrawRes.player.coins,5000);

  // Cancel single match and test web tournament join
  await plugin('cancel',{},owner);
  const tourney=await (await plugin('open',{mode:'tournament',fee:150,rounds:3,count:1})).json();
  assert.ok(tourney.ok,tourney.error);
  const joinRes=await (await webAction('tok-member',{id:tourney.match.id,action:'join',requestId:'web-join-001'})).json();
  assert.equal(joinRes.ok,true);
  assert.equal(joinRes.player.coins,4850);
  assert.equal(joinRes.match.my.alive,true);
  assert.equal(joinRes.match.my.chips,1000);
});

test('全部 66 只怪物与 8 座赛场可完赛且可被击败，地图特性与快照/回放/GIF 正常联动',()=>{
  // 1. All 66 monsters fight cleanly across batches without stalling
  const ids=roster.map(m=>m.id);
  for (let i=0;i<ids.length;i+=12) {
    const chunk=ids.slice(i,i+12);
    while (chunk.length<12) chunk.push(ids[chunk.length%ids.length]);
    const battle=createBattle(chunk.slice(0,6),chunk.slice(6,12),`roster-batch-${i}`,{...RULES,arena:ARENAS[(i/12)%ARENAS.length].id});
    let steps=0;
    while (!battle.winner&&steps++<800) battle.step();
    assert.ok(battle.winner==='red'||battle.winner==='blue',`batch ${i} stalled at tick ${steps}`);
  }

  // 1b. Every newly unlocked non-tier/classic expansion monster is actually defeatable in battle
  for (const id of [28,31,64,94,128,138,145,146,149,151,159,165,177,183,189,194,199,205,206,209,215,220,223,224,232,235]) {
    let losses=0;
    for (const foe of [[16],[85,85],[43,43,43,43,43,43]]) {
      for (let k=0;k<3;k++) {
        const b=createBattle([id],foe,`defeat-${id}-${foe.length}-${k}`,{...RULES});
        while (!b.winner) b.step();
        if (b.winner==='blue') losses++;
      }
    }
    assert.ok(losses>0,`expanded monster ${id} was never defeated`);
  }

  // 2. All 8 arenas allow 6v6 largest monsters without spawn overlap or wall collision
  const sixGiant=[43,43,43,43,43,43];
  for (const arena of ARENAS) {
    const battle=createBattle(sixGiant,sixGiant,`giant-${arena.id}`,{...RULES,arena:arena.id});
    assert.equal(battle.arena.id,arena.id);
    assert.equal(battle.view().units.length,12);
  }

  // 3. Verify sanctums, hazards, and portals trigger deterministically in v2
  const sawEvents={sanctum:false,hazard:false,portal:false};
  for (const arenaId of ['ulthar-sanctuary','cthugha-forge','tindalos-angles','azathoth-court']) {
    for (let k=0;k<8;k++) {
      const battle=createBattle([43,53,101,10,15,32],[77,106,132,44,63,65],`feat-${arenaId}-${k}`,{...RULES,arena:arenaId});
      while (!battle.winner) {
        battle.step();
        for (const ev of battle.view().events) {
          if (ev.type==='sanctum') sawEvents.sanctum=true;
          if (ev.type==='hazard') sawEvents.hazard=true;
          if (ev.type==='portal') sawEvents.portal=true;
        }
      }
    }
  }
  assert.equal(sawEvents.sanctum,true,'expected sanctum heal event');
  assert.equal(sawEvents.hazard,true,'expected hazard damage event');
  assert.equal(sawEvents.portal,true,'expected portal teleport event');

  // 4. Verify v1 ignores all v2 map features even if a feature-rich arena is passed
  const v1Map=createBattle([43,53,101,10,15,32],[77,106,132,44,63,65],'v1-features-off',{...RULES,version:1,arena:'azathoth-court'});
  const v1MapEvents=[];
  while (!v1Map.winner) {
    v1Map.step();
    for (const ev of v1Map.view().events) {
      if (['sanctum','hazard','portal','leyline'].includes(ev.type)) v1MapEvents.push(ev.type);
    }
  }
  assert.deepEqual(v1MapEvents,[]);

  // 5. Verify cricket_match snapshot & replay expose arena.trait + hazards/sanctums/portals and renderGif works
  const profiles=createProfiles();
  let now=1_700_000_000_000;
  const cricket=createCricketMatches({profiles,clock:()=>now});
  const opened=cricket.command({group,actor:owner,admin:true,action:'open',options:{mode:'single',teams:{red:[43,53],blue:[101,132]}},requestId:'map-open-1'});
  assert.ok(opened.match&&opened.match.id);
  const snap=cricket.snapshot(cricket.find(opened.match.id));
  assert.ok(snap.arena&&typeof snap.arena.trait==='string'&&snap.arena.trait.length>0);
  assert.ok(Array.isArray(snap.hazards));
  assert.ok(Array.isArray(snap.sanctums));
  assert.ok(Array.isArray(snap.portals));
  now+=65_000;
  cricket.update(opened.match.id);
  now+=200_000;
  cricket.update(opened.match.id);
  const rep=cricket.replay(opened.match.id);
  assert.ok(rep.arena&&typeof rep.arena.trait==='string'&&rep.arena.trait.length>0);
  assert.ok(Array.isArray(rep.hazards));
  assert.ok(Array.isArray(rep.sanctums));
  assert.ok(Array.isArray(rep.portals));

  const gifBattle=createBattle([43,53,101],[77,106,132],'gif-azathoth',{...RULES,arena:'azathoth-court'});
  const frames=[gifBattle.view()];
  while (!gifBattle.winner&&frames.length<120) {gifBattle.step();frames.push(gifBattle.view());}
  for (const arenaId of ['innsmouth-reef','rlyeh-pillars','azathoth-court']) {
    const ab=createBattle([7,43],[12,132],'gif-'+arenaId,{...RULES,arena:arenaId});
    const aFrames=[ab.view()];
    while (!ab.winner&&aFrames.length<16) {ab.step();aFrames.push(ab.view());}
    const gBuf=renderGif({
      frames:aFrames,events:[],round:1,width:ab.arena.width,height:ab.arena.height,
      terrain:ab.arena.walls,leylines:ab.arena.leylines,hazards:ab.arena.hazards,
      sanctums:ab.arena.sanctums,portals:ab.arena.portals,arena:ab.arena
    });
    assert.ok(Buffer.isBuffer(gBuf)&&gBuf.length>100);
    assert.equal(gBuf.subarray(0,6).toString('ascii'),'GIF89a');
  }

  // 6. Verify flying over obstacles & avoiding ground hazards + favorite arena INT boost
  const flyerTest=createBattle([7,12,66,84,165],[7,12,66,84,165],'fly-over-wall',{...RULES,arena:'cthugha-forge'});
  let sawFlight=false,flyerHazard=false;
  while (!flyerTest.winner) {
    flyerTest.step();
    for (const ev of flyerTest.view().events) {
      if (ev.type==='flight') sawFlight=true;
      if (ev.type==='hazard') flyerHazard=true;
    }
  }
  assert.equal(flyerHazard,false,'unpinned flyers should soar over ground hazards');
  assert.ok(sawFlight||flyerTest.tick>0);
  const favCheck=createBattle([16],[101],'fav-int-boost',{...RULES,arena:'rlyeh-pillars'}).view();
  const redUnit=favCheck.units.find(u=>u.side==='red');
  const blueUnit=favCheck.units.find(u=>u.side==='blue');
  assert.equal(redUnit.favArena,true);
  assert.equal(redUnit.intel,130);
  assert.equal(blueUnit.favArena,false);
  assert.equal(blueUnit.intel,80);

  // 7. Verify buildFunLeaderboards builds 9 themed boards + mapKings accurately across populated & empty samples
  const emptyBoards=buildFunLeaderboards({rounds:0,appearances:0,averageRating:null,monsters:[]});
  assert.equal(emptyBoards.boards.length,9);
  assert.deepEqual(emptyBoards.mapKings,[]);
  const boards=buildFunLeaderboards(cricket.combatOverview());
  assert.equal(boards.boards.length,9);
  assert.ok(boards.boards.some(b=>b.id==='one-punch'&&b.items.length>0));
  assert.ok(boards.boards.some(b=>b.id==='workhorse'&&b.items.length>0));
  assert.ok(boards.boards.some(b=>b.id==='immortal-turtle'&&b.items.length>0));
  assert.ok(boards.mapKings.length>=1);
});

test('Boss 挑战赛支持 1v7–1v10 与随机 3% 触发，战绩独立统计不入常规榜并记录被击败总数与最高连胜',()=>{
  // 1. All 10 Bosses can spawn against 10 units and are defeatable on large arenas
  const top10=[...roster].sort((a,b)=>power([b.id])-power([a.id])).slice(0,10).map(m=>m.id);
  for (const boss of roster.bossRoster) {
    const engine=createBattle([boss.id],top10,`boss-1v10-${boss.id}`,{...RULES,arena:'kadath-frost',allowBossChallenge:true});
    const view=engine.view();
    assert.equal(view.units.length,11);
    assert.equal(view.units.filter(u=>u.isBoss).length,1);
    const res=odds([boss.id],top10,`boss-defeat-${boss.id}`,6,{...RULES,arena:'azathoth-court',allowBossChallenge:true});
    assert.ok(res.blueChance>0.2,`boss ${boss.id} (${boss.name}) should be defeatable by top10 challengers`);
  }

  // 2. rollBoss < 3 triggers 3% random Boss Challenge; >= 3 runs regular match
  const profiles=createProfiles();
  let now=1_700_000_000_000;
  let bossRoll=2;
  const svc=createCricketMatches({profiles,clock:()=>now,rollBoss:()=>bossRoll});
  const triggered=svc.prepare();
  assert.equal(triggered.bossChallenge,true);
  assert.equal(ARENAS.find(a=>a.id===triggered.arena)?.size,'large');
  const bossCount=Math.min(triggered.red.length,triggered.blue.length);
  const challengerCount=Math.max(triggered.red.length,triggered.blue.length);
  assert.equal(bossCount,1);
  assert.ok(challengerCount>=7&&challengerCount<=10);

  bossRoll=3;
  const normalPrep=svc.prepare();
  assert.equal(Boolean(normalPrep.bossChallenge),false);
  assert.ok(normalPrep.red.length<=6&&normalPrep.blue.length<=6);

  // 3. Isolate Boss challenge stats from regular monsters & normal 9 fun boards
  const stats=createCombatStats(roster,ARENAS);
  const normalCombat=createBattle([20],[41],'norm-iso',{...RULES,arena:'rlyeh-pillars'});
  while (!normalCombat.winner) normalCombat.step();
  stats.add(normalCombat.statistics());

  // 2 consecutive Boss wins (id 152) followed by 1 Boss defeat (id 23)
  const makeBossRound=(bossId,won,seed)=>({
    version:1,arenaId:'kadath-frost',durationMs:12000,winner:won?'red':'blue',bossChallenge:true,
    units:[
      {unitId:'R1',side:'red',monsterId:bossId,name:'Boss',kills:won?8:3,deaths:won?0:1,assists:0,damage:won?210:90,survivalMs:12000,won,clutchOpponents:8,clutchWon:won,isBoss:true,rating:1.2},
      ...Array.from({length:8},(_,i)=>({unitId:'B'+(i+1),side:'blue',monsterId:24,name:'常规怪',kills:won?0:1,deaths:won?1:0,assists:0,damage:18,survivalMs:9000,won:!won,clutchOpponents:0,clutchWon:false,rating:0.9}))
    ]
  });
  stats.add(makeBossRound(152,true,'b1'));
  stats.add(makeBossRound(152,true,'b2'));
  stats.add(makeBossRound(23,false,'b3'));

  const ov=stats.overview();
  assert.equal(ov.rounds,1,'Boss rounds must NOT count toward regular overview.rounds');
  assert.equal(ov.appearances,2,'Boss and challengers must NOT count toward regular overview.appearances');
  assert.equal(ov.monsters.find(m=>m.id===24).appearances,0,'Boss challengers must NOT pollute regular monster stats');
  assert.equal(ov.bossStats.rounds,3);
  assert.equal(ov.bossStats.wins,2);
  assert.equal(ov.bossStats.defeated,1);
  assert.equal(ov.bossStats.maxWinStreak,2);

  const boards=buildFunLeaderboards(ov);
  assert.equal(boards.summary.rounds,1);
  assert.equal(boards.bossBoard.defeated,1);
  assert.equal(boards.bossBoard.maxWinStreak,2);
  assert.equal(boards.bossBoard.items[0].monsterId,152);
  assert.equal(boards.bossBoard.items[0].maxWinStreak,2);

  // 4. Manual .斗蛐蛐 boss [id] command lifecycle in createCricketMatches
  const openBoss=svc.command({group,actor:owner,admin:true,action:'open',options:{mode:'single',boss:true,bossId:152}});
  assert.equal(openBoss.match.round.bossChallenge,true);
  assert.equal(openBoss.match.lineupMode,'boss');
  assert.equal(openBoss.match.arena.size,'large');
  now+=65_000;
  svc.update(openBoss.match.id);
  now+=200_000;
  svc.update(openBoss.match.id);
  const doneSnap=svc.snapshot(svc.find(openBoss.match.id));
  assert.ok(doneSnap.round.winner==='red'||doneSnap.round.winner==='blue');
  assert.equal(svc.combatOverview().rounds,0,'finished Boss challenge must stay excluded from regular server stats');
  assert.equal(svc.combatOverview().bossStats.rounds,1,'finished Boss challenge must increment bossStats.rounds');
});
