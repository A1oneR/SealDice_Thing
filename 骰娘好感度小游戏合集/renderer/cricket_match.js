'use strict';

const {randomBytes,randomInt,createHash} = require('node:crypto');
const battle = require('./cricket_battle');
const roster = require('./cricket_roster');
const {createCombatStats,buildFunLeaderboards,combatWithKda}=require('./cricket_combat_stats');
const copy = value => JSON.parse(JSON.stringify(value));
const identifier = () => randomBytes(12).toString('hex');
const sides = ['red','blue'];
const CREDIT_CAP = 2_000_000_000;
const CHIPS = 1000;
const ENTRANT_LIMIT = 80;
const BETTING_MS = 60_000;
const TOURNAMENT_ROUND_LIMIT = 6;
const positive = value => Number.isSafeInteger(value)&&value>0;
const emptyStreak = () => ({current:0,bets:0,maxWinStreak:0,maxLossStreak:0});
const emptyResults = () => ({netCoins:0,red:{bets:0,wins:0},blue:{bets:0,wins:0},streak:emptyStreak()});
const emptyStats = () => ({wins:0,losses:0,maxOdds:0,maxWinningOdds:0,monsters:{},results:emptyResults()});
const settlementName = value => String(value||'玩家').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,40)||'玩家';
const payoutAtOdds=(stake,odds)=>Math.floor(stake*odds/100);

function createCricketMatches({profiles,clock=Date.now,canonical=id=>id,canonicalGroup=gid=>gid,pickInteger=randomInt,rollBoss=null}) {
  const rollBossChance = typeof rollBoss === 'function' ? rollBoss : (pickInteger === randomInt ? () => randomInt(0, 100) : () => 99);
  let matches = {};
  let groupAccess = {};
  let playerStats = Object.create(null);
  let legacyCombat = [];
  const combatStats=createCombatStats(roster,battle.ARENAS);
  const live = new Map();
  const active = new Set();
  const archiveAge = 7*24*60*60*1000;
  const isEnded = match => ['finished','cancelled'].includes(match.phase);
  const safeActor = id => { try { return canonical(id); } catch (_) { return id; } };
  const safeGroup = gid => { try { return canonicalGroup(gid); } catch (_) { return gid; } };
  const isRealGroup = gid => typeof gid==='string'&&!!gid&&!/^private:/.test(gid);

  function recordStats(actor,side,stake,round,table=playerStats) {
    if (!actor||!sides.includes(side)||!positive(stake)||!sides.includes(round.winner)) return;
    const stats=table[actor]??=emptyStats();
    const picked=stats.results[side];
    picked.bets++;
    const odds=positive(round.odds?.[side])?round.odds[side]:0;
    if (side===round.winner) {
      stats.wins++;
      picked.wins++;
      stats.maxWinningOdds=Math.max(stats.maxWinningOdds,odds);
    } else stats.losses++;
    stats.maxOdds=Math.max(stats.maxOdds,odds);
    // A player backs a team. A species appearing twice in that team counts once.
    for (const id of new Set(round[side]||[])) if (positive(id)) stats.monsters[id]=(stats.monsters[id]||0)+1;
    return side===round.winner;
  }

  function recordStreak(actor,won,table=playerStats) {
    const id=safeActor(actor);
    const stats=table[id]??=emptyStats();
    const streak=stats.results.streak;
    streak.bets++;
    if (won) {
      streak.current=Math.max(0,streak.current)+1;
      streak.maxWinStreak=Math.max(streak.maxWinStreak,streak.current);
    } else {
      streak.current=Math.min(0,streak.current)-1;
      streak.maxLossStreak=Math.max(streak.maxLossStreak,-streak.current);
    }
  }

  function recordCoins(actor,net,table=playerStats) {
    if (!actor||!Number.isSafeInteger(net)||!net) return;
    const stats=table[actor]??=emptyStats();
    stats.results.netCoins+=net;
  }

  function statsFor(actor) {
    const target=safeActor(actor);
    const total=emptyStats();
    let detailsPartial=false;
    for (const [id,stats] of Object.entries(playerStats)) {
      if (safeActor(id)!==target) continue;
      total.wins+=stats.wins;
      total.losses+=stats.losses;
      total.maxOdds=Math.max(total.maxOdds,stats.maxOdds);
      total.maxWinningOdds=Math.max(total.maxWinningOdds,stats.maxWinningOdds);
      total.results.netCoins+=stats.results.netCoins;
      for (const side of sides) {
        total.results[side].bets+=stats.results[side].bets;
        total.results[side].wins+=stats.results[side].wins;
      }
      const streak=stats.results.streak,known=total.results.streak;
      known.bets+=streak.bets;
      known.maxWinStreak=Math.max(known.maxWinStreak,streak.maxWinStreak);
      known.maxLossStreak=Math.max(known.maxLossStreak,streak.maxLossStreak);
      detailsPartial ||= !!stats.results.partial;
      for (const [monster,count] of Object.entries(stats.monsters)) total.monsters[monster]=(total.monsters[monster]||0)+count;
    }
    const plays=total.wins+total.losses;
    const streak=total.results.streak;
    const favorites=Object.entries(total.monsters).sort(([a,x],[b,y])=>y-x||Number(a)-Number(b)).slice(0,3)
      .map(([id,count])=>({id:Number(id),name:(roster.allMonsters||roster).find(mob=>mob.id===Number(id))?.name||'怪物 #'+id,count}));
    return {plays,wins:total.wins,losses:total.losses,hitRate:plays?total.wins/plays:null,
      maxOdds:total.maxOdds,maxWinningOdds:total.maxWinningOdds,favorites,netCoins:total.results.netCoins,
      bySide:{red:total.results.red,blue:total.results.blue},
      maxWinStreak:streak.maxWinStreak,maxLossStreak:streak.maxLossStreak,streakPartial:streak.bets<plays,
      detailsPartial:detailsPartial||total.results.red.bets+total.results.blue.bets<plays};
  }

  function restoreStats(snapshot) {
    const priorRows=Object.entries(copy(snapshot||{}));
    if (priorRows.length&&priorRows.every(([,row])=>row?.results?.streak)) {
      playerStats=Object.assign(Object.create(null),Object.fromEntries(priorRows));
      return false;
    }
    const rebuilt=Object.create(null);
    const settledBets=[];
    function restoreBet(actor,side,stake,match,round) {
      const won=recordStats(actor,side,stake,round,rebuilt);
      if (won===undefined) return;
      settledBets.push({actor,won,
        at:round.finishedAt??match.finishedAt??round.startedAt??match.createdAt??0,index:round.index??0});
    }
    for (const match of Object.values(matches)) {
      const players=Object.values(match.players);
      if (match.mode==='single') {
        const round=match.rounds[0];
        if (round?.winner) for (const p of players) {
          restoreBet(p.id,p.side,p.stake,match,round);
          if (!sides.includes(p.side)||!positive(p.stake)||!p.id) continue;
          const odds=round.odds?.[p.side];
          if (p.side!==round.winner) recordCoins(p.id,-p.stake,rebuilt);
          else if (positive(odds)) recordCoins(p.id,payoutAtOdds(p.stake,odds)-p.stake,rebuilt);
          else rebuilt[p.id].results.partial=true;
        }
        continue;
      }
      // Older public settlement rows contain names only. A duplicate display
      // name in the same match does not identify an account.
      const byName=new Map();
      for (const p of players) {
        const name=settlementName(p.name);
        byName.set(name,byName.has(name)?null:p.id);
      }
      for (const round of match.rounds) {
        if (!round.winner) continue;
        for (const side of sides) {
          for (const row of round.result?.settlement?.[side]||[]) restoreBet(byName.get(row.name),side,row.stake,match,round);
        }
      }
      if (match.phase==='finished'&&match.ranking?.length) {
        // Archived ranks only include names. Never assign a payout to the wrong account.
        for (const p of players) {
          if (!p.id||!Number.isSafeInteger(p.paid)) continue;
          const rank=match.ranking.find(row=>row.name===p.name);
          if (byName.get(settlementName(p.name))===p.id&&Number.isSafeInteger(rank?.reward)) {
            recordCoins(p.id,rank.reward-p.paid,rebuilt);
          } else (rebuilt[p.id]??=emptyStats()).results.partial=true;
        }
      }
    }
    settledBets.sort((a,b)=>a.at-b.at||a.index-b.index);
    for (const {actor,won} of settledBets) recordStreak(actor,won,rebuilt);
    playerStats=Object.assign(Object.create(null),rebuilt);
    for (const [id,prior] of priorRows) {
      if (!prior||typeof prior!=='object') continue;
      const results=prior.results||rebuilt[id]?.results||emptyResults();
      playerStats[id]={...prior,results:{...results,streak:prior.results?.streak||rebuilt[id]?.results.streak||emptyStreak()}};
    }
    return Object.keys(playerStats).length>0;
  }

  function grantGroupAccess(group, actor) {
    if (!isRealGroup(group)||typeof actor!=='string'||!actor) return;
    const g = safeGroup(group), a = safeActor(actor);
    const list = groupAccess[g] || [];
    if (!list.includes(a)) {
      list.push(a);
      if (list.length > 512) list.shift();
      groupAccess[g] = list;
    }
  }

  function hasGroupAccess(match, actor) {
    if (!match||typeof actor!=='string'||!actor) return false;
    const a = safeActor(actor);
    if (safeActor(match.owner) === a) return true;
    if (entrant(match, a)) return true;
    const g = safeGroup(match.group);
    return Array.isArray(groupAccess[g]) && groupAccess[g].includes(a);
  }

  function current(group,onlyActive=false) {
    const g = safeGroup(group);
    return Object.values(matches).filter(match=>(!onlyActive||!isEnded(match))&&safeGroup(match.group)===g)
      .sort((a,b)=>b.createdAt-a.createdAt)[0];
  }
  const activeMatch = group => current(group,true);
  function find(id,group) {
    const match=id?matches[id]:current(group);
    if (!match||group&&safeGroup(match.group)!==safeGroup(group)) throw Error('找不到本群赛事');
    return match;
  }
  function entrant(match,actor) {
    return Object.values(match.players).find(p=>safeActor(p.id)===safeActor(actor));
  }
  function wallet(actor) {
    const profile=profiles.get(safeActor(actor));
    if (!profile?.registered) throw Error('请先注册并同步庄园档案');
    return profile;
  }
  function debit(actor,amount) {
    const p=wallet(actor);
    if (p.coins<amount) throw Error('游戏币不足');
    p.coins-=amount;
  }
  function credit(actor,amount) {
    if (!Number.isSafeInteger(amount)||amount<0) throw Error('结算金额异常');
    if (amount) {
      const p=wallet(actor);
      // Preserve the unpaid amount for later claim instead of dropping a credit at the wallet cap.
      const paid=Math.min(amount,CREDIT_CAP-p.coins);
      p.coins+=paid;
      return amount-paid;
    }
    return 0;
  }
  function recordCredit(match,actor,amount) {
    if (!amount) return;
    // A removed or temporarily unavailable wallet must not block other winners.
    let target;
    try {target=canonical(actor);} catch (_) {}
    const remainder=target&&profiles.get(target)?.registered?credit(target,amount):amount;
    if (remainder) match.owed[actor]=(match.owed[actor]||0)+remainder;
  }
  const sidePower=(red,blue) => battle.power(red)/battle.power(blue);
  const balanced=ratio=>ratio>=0.6&&ratio<=1.4;
  const validSize=size=>positive(size)&&size<=battle.MAX_TEAM_SIZE;
  function previousRoundSetup(group) {
    const g=safeGroup(group);
    const match=Object.values(matches).filter(row=>safeGroup(row.group)===g&&row.rounds.length)
      .sort((a,b)=>b.createdAt-a.createdAt)[0];
    const round=match?.rounds.at(-1);
    return round?{red:round.red.length,blue:round.blue.length,arena:round.rules?.arena||round.arena,bossId:round.bossId||null}:null;
  }
  function teamSizes(count,previous) {
    if (count==null) {
      const max=battle.MAX_TEAM_SIZE;
      const drawn={red:pickInteger(1,max+1),blue:pickInteger(1,max+1)};
      if (drawn.red!==previous?.red||drawn.blue!==previous?.blue) return drawn;
      // Draw uniformly from the other combinations by skipping the previous pair.
      const skip=(drawn.red-1)*max+drawn.blue-1;
      const pick=pickInteger(0,max*max-1);
      const index=pick<skip?pick:pick+1;
      return {red:Math.floor(index/max)+1,blue:index%max+1};
    }
    const sizes=typeof count==='number'?{red:count,blue:count}:count;
    if (!sizes||!sides.every(side=>validSize(sizes[side]))) throw Error(`红队和蓝队各需 1–${battle.MAX_TEAM_SIZE} 只怪物`);
    return sizes;
  }
  function selection(count,desired,seed,rules=battle.RULES,previous) {
    const parse = ids => {
      if (!Array.isArray(ids)||!validSize(ids.length)||ids.some(id=>!roster.some(m=>m.id===id))) throw Error(`每队使用 1–${battle.MAX_TEAM_SIZE} 个有效怪物编号`);
      return ids;
    };
    if (desired) {
      const red=parse(desired.red),blue=parse(desired.blue);
      const ratio=sidePower(red,blue);
      if (!balanced(ratio)) throw Error('指定阵容的红蓝战力比必须在 0.60–1.40');
      return {red,blue,ratio,odds:battle.odds(red,blue,seed,48,rules)};
    }
    const sizes=teamSizes(count,previous), uneven=sizes.red!==sizes.blue;
    const separateSpecies=count==null;
    const pool=roster.map(m=>m.id);
    const byPower=uneven?[...pool].sort((a,b)=>battle.power([a])-battle.power([b])):pool;
    const poolFor=side=>{
      const opponent=side==='red'?'blue':'red';
      if (!uneven) return pool;
      return sizes[side]<sizes[opponent]?byPower.slice(-Math.ceil(pool.length/2)):byPower.slice(0,Math.ceil(pool.length/2));
    };
    const draw = (side,biased,excluded) => {
      let choices=biased?poolFor(side):pool;
      if (excluded) {
        choices=choices.filter(id=>!excluded.has(id));
        if (!choices.length) choices=pool.filter(id=>!excluded.has(id));
      }
      return Array.from({length:sizes[side]},()=>choices[randomBytes(1)[0]%choices.length]);
    };
    const candidates=[];
    const attempts=uneven?128:64;
    for (let i=0;i<attempts&&candidates.length<6;i++) {
      const biased=uneven&&i%4!==0;
      const red=draw('red',biased);
      const blue=draw('blue',biased,separateSpecies?new Set(red):null);
      const ratio=sidePower(red,blue);
      if (balanced(ratio)) candidates.push({red,blue,ratio});
    }
    let best;
    for (const candidate of candidates.sort((a,b)=>Math.abs(a.ratio-1)-Math.abs(b.ratio-1)).slice(0,5)) {
      const estimate=battle.odds(candidate.red,candidate.blue,seed,32,rules);
      const quality=Math.abs(estimate.redChance-0.5);
      if (!best||quality<best.quality) best={...candidate,quality};
      if (quality<0.11) break;
    }
    if (best&&(separateSpecies||uneven||best.quality<0.32)) {
      const {red,blue,ratio}=best;
      return {red,blue,ratio,odds:battle.odds(red,blue,seed,48,rules)};
    }
    if (uneven||separateSpecies) {
      let fallback;
      for (const redId of pool) for (const blueId of pool) {
        if (separateSpecies&&redId===blueId) continue;
        const red=Array(sizes.red).fill(redId),blue=Array(sizes.blue).fill(blueId),ratio=sidePower(red,blue);
        if (balanced(ratio)&&(!fallback||Math.abs(ratio-1)<Math.abs(fallback.ratio-1))) fallback={red,blue,ratio};
      }
      if (!fallback) throw Error('当前怪物名单无法为该人数配出符合战力范围的队伍');
      return {...fallback,odds:battle.odds(fallback.red,fallback.blue,seed,48,rules)};
    }
    const red=draw('red',false),blue=[...red];
    return {red,blue,ratio:1,odds:{red:190,blue:190,redChance:0.5,blueChance:0.5,samples:0}};
  }
  function bossSelection(bossOption,seed,rules,previous) {
    const bossPool=roster.bossRoster||[];
    if (!bossPool.length) throw Error('当前没有可用的 Boss 单位');
    const requestedId=Number.isSafeInteger(bossOption?.bossId)?bossOption.bossId:null;
    let boss=null;
    if (requestedId!=null) {
      boss=bossPool.find(b=>b.id===requestedId);
      if (!boss) throw Error('指定的 Boss 编号不存在');
    } else {
      const fresh=bossPool.filter(b=>b.id!==previous?.bossId);
      const pickPool=fresh.length?fresh:bossPool;
      boss=pickPool[randomInt(0,pickPool.length)];
    }
    const bossSide=randomInt(0,2)===0?'red':'blue';
    const bossTeam=[boss.id];
    const bossPower=battle.power(bossTeam);
    const sorted=[...roster].sort((a,b)=>battle.power([a.id])-battle.power([b.id]));
    const lowMidPool=sorted.slice(0,Math.ceil(sorted.length*0.72)).map(m=>m.id);
    const allPool=sorted.map(m=>m.id);
    const candidates=[];
    for (let i=0;i<72&&candidates.length<5;i++) {
      const challengerCount=randomInt(7,11);
      const source=i%3===0?allPool:lowMidPool;
      const picked=[];
      for (let j=0;j<challengerCount;j++) picked.push(source[randomInt(0,source.length)]);
      const red=bossSide==='red'?bossTeam:picked;
      const blue=bossSide==='blue'?bossTeam:picked;
      const ratio=bossPower/Math.max(1,battle.power(picked));
      if (ratio>=0.5&&ratio<=1.85) candidates.push({red,blue,ratio:sidePower(red,blue)});
    }
    if (!candidates.length) {
      const fallbackCount=8;
      const midSlice=sorted.slice(Math.floor(sorted.length*0.2),Math.ceil(sorted.length*0.65)).map(m=>m.id);
      const picked=Array.from({length:fallbackCount},(_,k)=>midSlice[(k*3)%midSlice.length]);
      const red=bossSide==='red'?bossTeam:picked;
      const blue=bossSide==='blue'?bossTeam:picked;
      candidates.push({red,blue,ratio:sidePower(red,blue)});
    }
    let best=null;
    for (const candidate of candidates) {
      const est=battle.odds(candidate.red,candidate.blue,seed,16,rules);
      const quality=Math.abs(est.redChance-0.5);
      if (!best||quality<best.quality) best={...candidate,quality};
      if (quality<0.12) break;
    }
    return {
      red:best.red,
      blue:best.blue,
      ratio:best.ratio,
      odds:battle.odds(best.red,best.blue,seed,32,rules),
      bossId:boss.id,
      bossSide
    };
  }
  function prepare(count,desired,previous,extra) {
    const manualBoss=Boolean(extra?.boss||desired?.boss||count==='boss');
    const bossMode=manualBoss||(count==null&&!desired&&rollBossChance()<3);
    let seed,arena;
    // Redraw the seed on a repeat so the revealed seed still reproduces the arena.
    do {
      seed=identifier();
      arena=battle.pickArena(seed).id;
    } while (arena===previous?.arena||(bossMode&&battle.resolveArena({...battle.RULES,arena}).size!=='large'));
    const oddsSeed=identifier();
    if (bossMode) {
      const bossOpt=typeof desired==='object'&&desired?.boss?desired:(typeof extra==='object'?extra:{});
      const rules={...battle.RULES,arena,allowBossChallenge:true};
      const picked=bossSelection(bossOpt,oddsSeed,rules,previous);
      return {...picked,seed,arena,oddsSeed,bossChallenge:true};
    }
    return {...selection(count,desired,oddsSeed,{...battle.RULES,arena},previous),seed,arena,oddsSeed};
  }
  function newRound(match,desired,prepared) {
    const id=identifier();
    const isBossOpt=Boolean(desired&&!Array.isArray(desired.red)&&desired.boss);
    const setup=prepared||prepare(match.count,isBossOpt?null:desired,previousRoundSetup(match.group),isBossOpt?desired:undefined);
    const {seed,arena}=setup;
    const pool=roster.allMonsters||roster;
    const round={id,index:match.rounds.length+1,...setup,commit:createHash('sha256').update(seed).digest('hex'),
      combatants:copy(pool.filter(mob=>setup.red.includes(mob.id)||setup.blue.includes(mob.id))),
      rules:{...battle.RULES,arena,...(setup.bossChallenge?{allowBossChallenge:true}:{})},
      bossChallenge:!!setup.bossChallenge,bossId:setup.bossId||null,bossSide:setup.bossSide||null,
      closesAt:clock()+BETTING_MS,winner:null,result:null};
    match.rounds.push(round);
    match.phase='betting';
    match.closesAt=round.closesAt;
    for (const p of Object.values(match.players)) {p.side=null;p.stake=0;}
    return round;
  }
  const last = match => match.rounds.at(-1);
  function open(group,actor,options,prepared) {
    if (active.size>=8) throw Error('服务器的赛事席位已满');
    const mode=options.mode==='tournament'?'tournament':'single';
    const match={id:identifier(),group,owner:actor,mode,phase:'registration',createdAt:clock(),
      count:options.count??null,lineupMode:options.boss?'boss':options.teams?'manual':options.count==null?'random':'fixed',
      fee:options.fee===undefined?100:options.fee,limit:options.rounds===undefined?TOURNAMENT_ROUND_LIMIT:options.rounds,
      players:{},rounds:[],owed:{},ranking:[],commitVersion:battle.RULES.version};
    if (match.count!==null) teamSizes(match.count);
    if (mode==='single') newRound(match,options.boss?{boss:true,bossId:options.bossId}:options.teams,prepared);
    else {
      if (!Number.isSafeInteger(match.fee)||match.fee<0||match.fee>CREDIT_CAP) throw Error('入场费必须是账户可支付范围内的非负整数');
      if (!positive(match.limit)||match.limit>TOURNAMENT_ROUND_LIMIT) throw Error('总轮数必须在 1–'+TOURNAMENT_ROUND_LIMIT+' 之间');
      match.closesAt=clock()+60000;
    }
    matches[match.id]=match;
    active.add(match.id);
    return match;
  }
  function join(match,actor) {
    if (match.phase!=='registration'||clock()>=match.closesAt) throw Error('当前未开放赛事报名');
    if (entrant(match,actor)) throw Error('你已经报名');
    if (Object.keys(match.players).length>=ENTRANT_LIMIT) throw Error('报名人数已满');
    debit(actor,match.fee);
    match.players[actor]={id:actor,name:wallet(actor).name||'玩家',paid:match.fee,alive:true,chips:CHIPS,depth:0,revived:false,side:null,stake:0};
  }
  function support(match,actor,side,amount,expectedRound) {
    const round=last(match);
    if (expectedRound&&round?.id!==expectedRound) throw Error('此按钮对应的回合已结束，请重新查看赛况');
    if (match.phase!=='betting'||clock()>=match.closesAt) throw Error('本轮已封盘');
    if (!sides.includes(side)&&side!=='withdraw') throw Error('请选择红方或蓝方');
    let p=entrant(match,actor);
    if (match.mode==='tournament') {
      if (!p?.alive) throw Error('你没有本轮参赛资格');
      if (side==='withdraw') throw Error('淘汰赛每轮须全押');
      p.stake=p.chips;
      p.side=side;
      return;
    }
    if (side==='withdraw') {
      if (!p) return;
      recordCredit(match,p.id,p.stake);
      delete match.players[p.id];
      return;
    }
    if (!positive(amount)) throw Error('押注金额必须是正整数');
    if (!p&&Object.keys(match.players).length>=ENTRANT_LIMIT) throw Error('本场押注人数已满');
    const difference=amount-(p?.stake||0);
    if (difference>0) debit(actor,difference);
    else if (difference<0) recordCredit(match,actor,-difference);
    if (!p) p=match.players[actor]={id:actor,name:wallet(actor).name||'玩家'};
    Object.assign(p,{side,stake:amount});
  }
  const expandTeam=(round,side)=>round.combatants?round[side].map(id=>round.combatants.find(mob=>mob.id===id)):round[side];
  const rulesFor=round=>round?.rules||(round?{...battle.LEGACY_RULES,arena:round.arena}:battle.RULES);
  const arenaFor=round=>battle.resolveArena(rulesFor(round),round?.seed);
  const needsCombatStats=round=>round.winner&&!round.result?.combat&&!round.result?.combatUnavailable;

  function timeline(round,now=Infinity) {
    let state=live.get(round.id);
    if (!state) {
      const engine=battle.createBattle(expandTeam(round,'red'),expandTeam(round,'blue'),round.seed,rulesFor(round));
      state={engine,frames:[engine.view()],events:[]};
    }
    live.delete(round.id);
    live.set(round.id,state);
    if (live.size>24) {
      const stale=[...live].find(([id,run])=>id!==round.id&&run.engine.winner);
      if (stale) live.delete(stale[0]);
    }
    const rules=rulesFor(round);
    const target=Math.min(rules.normal+rules.overtime,Math.max(0,Math.floor((now-round.startedAt)/battle.TICK_MS)));
    while (!state.engine.winner&&state.engine.tick<target) {
      state.engine.step();
      const view=state.engine.view();
      state.events.push(...view.events);
      if (view.tick%3===0||view.events.length||view.winner) state.frames.push(view);
      state.latest=view;
    }
    return state;
  }
  function ranking(match) {
    const people=Object.values(match.players);
    const pool=people.reduce((n,p)=>n+p.paid,0);
    const compare=(a,b)=>Number(b.alive)-Number(a.alive)||b.depth-a.depth||b.chips-a.chips;
    const rankRow=(p,place,reward)=>{
      recordCredit(match,p.id,reward);
      recordCoins(p.id,reward-p.paid);
      return {place,name:p.name,chips:p.chips,depth:p.depth,reward};
    };
    if (people.length<=3) {
      const seed=last(match).seed;
      // A seeded tiebreak assigns one champion even when several entrants tie on every metric.
      const tieRank=new Map(people.map(p=>[p.id,createHash('sha256').update(seed+':ranking:'+p.id).digest('hex')]));
      people.sort((a,b)=>compare(a,b)||tieRank.get(a.id).localeCompare(tieRank.get(b.id)));
      return people.map((p,i)=>rankRow(p,i+1,i===0?pool:0));
    }
    people.sort(compare);
    const first=Math.floor(pool*0.5),second=Math.floor(pool*0.3);
    const prizes=[first,second,pool-first-second];
    const rows=[];
    for (let i=0;i<people.length;) {
      let next=i+1;
      while (next<people.length&&people[next].alive===people[i].alive&&people[next].depth===people[i].depth&&people[next].chips===people[i].chips) next++;
      const share=Math.floor(prizes.slice(i,Math.min(next,people.length)).reduce((a,b)=>a+b,0)/(next-i));
      for (const p of people.slice(i,next)) rows.push(rankRow(p,i+1,share));
      i=next;
    }
    return rows;
  }
  function finish(match,round,state) {
    const view=state.latest;
    round.winner=view.winner;
    const settlement={unit:match.mode==='tournament'?'chips':'coins',red:[],blue:[]};
    function recordBet(p,payout,revived=false) {
      if (!sides.includes(p.side)||!positive(p.stake)) return;
      const name=settlementName(p.name);
      settlement[p.side].push({name,stake:p.stake,payout,...(revived?{revived:true}:{})});
      const won=recordStats(p.id,p.side,p.stake,round);
      if (won!==undefined) recordStreak(p.id,won);
    }
    const payoutFor=p=>payoutAtOdds(p.stake,round.odds[p.side]);
    const combat=state.engine.statistics();
    if (round.bossChallenge&&combat) combat.bossChallenge=true;
    round.result={tick:view.tick,reason:view.reason,units:view.units,settlement,combat};
    combatStats.add(combat);
    round.finishedAt=clock();
    if (match.mode==='single') {
      for (const p of Object.values(match.players)) {
        const payout=p.side===round.winner?payoutFor(p):0;
        recordBet(p,payout);
        recordCoins(p.id,payout-p.stake);
        if (payout) recordCredit(match,p.id,payout);
      }
      match.phase='finished';
    } else {
      for (const p of Object.values(match.players).filter(x=>x.alive)) {
        if (p.side===round.winner) {
          p.chips=Math.min(CREDIT_CAP,payoutFor(p));
          recordBet(p,p.chips);
          p.depth=round.index;
        } else if (p.side&&round.index<=3&&!p.revived&&round.index<match.limit) {
          p.revived=true;
          p.chips=CHIPS;
          p.depth=round.index;
          recordBet(p,0,true);
        } else {
          recordBet(p,0);
          p.alive=false;
        }
      }
      if (Object.values(match.players).filter(p=>p.alive).length<=1||round.index>=match.limit) {
        match.ranking=ranking(match);
        match.phase='finished';
      } else {
        match.phase='intermission';
        match.closesAt=clock()+8000;
      }
    }
    if (match.phase==='finished') {
      active.delete(match.id);
      match.finishedAt=clock();
    }
  }
  function cancel(match) {
    if (isEnded(match)) throw Error('赛事已结束');
    for (const p of Object.values(match.players)) recordCredit(match,p.id,match.mode==='single'?p.stake:p.paid);
    match.phase='cancelled';
    match.finishedAt=clock();
    active.delete(match.id);
  }
  function due() {
    const now=clock();
    return [...active].map(id=>matches[id]).filter(m=>{
      if (m.phase!=='battle') return m.closesAt<=now;
      const round=last(m);
      return !!timeline(round,now).latest?.winner;
    }).map(m=>m.id);
  }
  function update(id,prepared) {
    const match=find(id),now=clock();
    if (isEnded(match)) return;
    if (match.phase==='battle') {
      const state=timeline(last(match),now);
      if (state.latest?.winner) finish(match,last(match),state);
      return;
    }
    if (now<match.closesAt) return;
    if (match.phase==='registration') {
      if (Object.keys(match.players).length<2) cancel(match);
      else newRound(match,null,prepared);
    } else if (match.phase==='intermission') newRound(match,null,prepared);
    else {
      last(match).startedAt=now;
      match.phase='battle';
    }
  }
  function owedFor(match, actor) {
    const target = safeActor(actor);
    return Object.keys(match.owed||{}).filter(k=>safeActor(k)===target).reduce((n,k)=>n+(match.owed[k]||0),0);
  }
  function snapshot(match,actor,roundId,since=0) {
    const round=roundId?match.rounds.find(r=>r.id===roundId):last(match);
    if (roundId&&!round) throw Error('找不到该回合');
    const p=actor&&entrant(match,actor);
    const owed=actor?owedFor(match,actor):0;
    const arena=arenaFor(round);
    const arenaInfo={id:arena.id,name:arena.name,size:arena.size||'medium',sizeLabel:arena.sizeLabel||'中型',subtitle:arena.subtitle,trait:arena.trait||'',accent:arena.accent};
    const data={id:match.id,mode:match.mode,phase:match.phase,closesAt:match.phase==='battle'?null:match.closesAt,
      lineupMode:round?.bossChallenge?'boss':(match.lineupMode||(match.count==null?'random':'fixed')),
      count:Object.keys(match.players).length,fee:match.fee,maxRounds:match.limit,ranking:match.ranking,
      width:arena.width||battle.WIDTH,height:arena.height||battle.HEIGHT,terrain:arena.walls,leylines:arena.leylines||[],
      hazards:arena.hazards||[],sanctums:arena.sanctums||[],portals:arena.portals||[],
      arena:arenaInfo,
      tickMs:battle.TICK_MS,
      ...(p||owed?{my:{side:p?.side||null,stake:p?.stake||0,chips:p?.chips||0,alive:p?.alive??false,revived:p?.revived??false,owed}}:{})};
    if (round) {
      const pool=round.combatants||roster;
      const lineups=Object.fromEntries(sides.map(side=>[side,round[side].map(id=>pool.find(row=>row.id===id)?.name||String(id))]));
      const combatants=copy(pool.map(mob=>({
        id:mob.id,name:mob.name,nameEn:mob.nameEn||'',category:mob.category,favoriteArena:mob.favoriteArena||null,
        hp:mob.hp,dex:mob.dex,int:mob.int,mov:mob.mov,pow:mob.pow,attacks:mob.attacks,
        dodge:mob.dodge,armor:mob.armor,db:mob.db,
        skills:mob.skills.map(s=>({name:s.name,skill:s.skill,damage:s.damage,reach:s.reach,area:s.area||null,grapple:!!s.grapple,ranged:!!s.ranged,type:s.type||'ordinary'})),
        traits:mob.traits||{}
      })));
      const picked={id:round.id,index:round.index,red:round.red,blue:round.blue,lineups,combatants,arena:arenaInfo,
        bossChallenge:!!round.bossChallenge,bossId:round.bossId||null,bossSide:round.bossSide||null,
        ratio:round.ratio,odds:round.odds,commit:round.commit,winner:round.winner};
      if (round.startedAt&&!['cancelled'].includes(match.phase)) {
        const state=timeline(round,clock());
        const frame=state.latest||state.frames[0];
        picked.frame={...frame,winner:round.winner,phase:round.winner?'finished':frame.phase==='finished'?'battle':frame.phase,events:[]};
        picked.events=state.events.filter(e=>e.tick>since&&(e.type!=='finish'||round.winner)).slice(-120);
      }
      if (round.winner) {
        const result=round.result?.combat?{...round.result,combat:combatWithKda(round.result.combat)}:round.result;
        Object.assign(picked,{result,seed:round.seed});
      }
      data.round=picked;
    }
    data.history=match.rounds.filter(r=>r.winner).map(r=>({id:r.id,index:r.index,winner:r.winner}));
    return data;
  }
  const combatOverview=()=>({...combatStats.overview(),legacyPending:legacyCombat.length});
  function command({group,actor,admin,action,options={},id},prepared) {
    if (action==='roster') return {roster,bossRoster:roster.bossRoster||[]};
    if (action==='stats') return {stats:statsFor(actor)};
    if (action==='combat-stats') {
      const stats=combatOverview();
      return {stats,boards:buildFunLeaderboards(stats)};
    }
    if (isRealGroup(group) && actor) grantGroupAccess(group, actor);
    if (action==='open') {
      if (!isRealGroup(group)) throw Error('请在群聊开赛');
      const existing=activeMatch(group);
      if (existing) return {match:snapshot(existing,actor),existing:true};
      for (const old of Object.values(matches)) {
        if (isEnded(old)&&clock()-old.finishedAt>archiveAge&&!Object.keys(old.owed).length&&!old.rounds.some(needsCombatStats)) delete matches[old.id];
      }
      return {match:snapshot(open(group,actor,options,prepared),actor)};
    }
    const match=find(id,group);
    if (action==='join') join(match,actor);
    else if (action==='support') support(match,actor,options.side,options.amount,options.expectedRound);
    else if (action==='cancel') {
      if (!admin&&safeActor(match.owner)!==safeActor(actor)) throw Error('仅群管理员或赛事主持人可取消');
      cancel(match);
    } else if (action==='claim') {
      const keys=Object.keys(match.owed).filter(id=>safeActor(id)===safeActor(actor));
      for (const key of keys) {
        const remaining=credit(actor,match.owed[key]);
        if (remaining) match.owed[key]=remaining;else delete match.owed[key];
      }
      return {match:snapshot(match,actor),remaining:keys.reduce((n,key)=>n+(match.owed[key]||0),0)};
    } else if (!['status','report'].includes(action)) throw Error('未知赛事操作');
    return {match:snapshot(match,actor,options.round)};
  }
  function replay(id,roundId) {
    const match=find(id),round=roundId?match.rounds.find(r=>r.id===roundId):last(match);
    if (!round?.winner) throw Error('该回合尚未结算');
    const state=timeline(round);
    const arena=arenaFor(round);
    return {
      round:{index:round.index,winner:round.winner},
      width:arena.width||battle.WIDTH,height:arena.height||battle.HEIGHT,
      arena:{id:arena.id,name:arena.name,size:arena.size||'medium',sizeLabel:arena.sizeLabel||'中型',subtitle:arena.subtitle,trait:arena.trait||'',accent:arena.accent},
      terrain:arena.walls,leylines:arena.leylines||[],
      hazards:arena.hazards||[],sanctums:arena.sanctums||[],portals:arena.portals||[],
      frames:state.frames,events:state.events
    };
  }
  function capture() {
    return copy(matches);
  }
  function restore(snapshot) {
    matches=copy(snapshot||{});
    active.clear();
    for (const match of Object.values(matches)) if (!isEnded(match)) active.add(match.id);
    legacyCombat=Object.values(matches).flatMap(match=>match.rounds.filter(needsCombatStats));
    const keep=new Set(Object.values(matches).flatMap(match=>match.rounds.map(round=>round.id)));
    for (const id of live.keys()) if (!keep.has(id)) live.delete(id);
  }
  function backfillCombat(limit=4) {
    for (const round of legacyCombat.splice(0,limit)) {
      if (!needsCombatStats(round)) continue;
      const result=round.result??={};
      let combat;
      try {
        if (round.seed&&positive(result.tick)&&Array.isArray(result.units)) {
          const engine=battle.createBattle(expandTeam(round,'red'),expandTeam(round,'blue'),round.seed,rulesFor(round),false,true);
          while (!engine.winner&&engine.tick<result.tick) engine.step();
          const frame=engine.view();
          const sameUnits=frame.units.length===result.units.length&&frame.units.every((unit,i)=>{
            const saved=result.units[i];
            return unit.id===saved?.id&&unit.monster===saved.monster&&unit.hp===saved.hp;
          });
          if (engine.winner===round.winner&&engine.tick===result.tick&&frame.reason===result.reason&&sameUnits) combat=engine.statistics();
        }
      } catch (_) {
        // Older or incomplete combatants may not be replayable by the current engine.
      }
      if (combat) {
        if (round.bossChallenge) combat.bossChallenge=true;
        result.combat=combat;
        combatStats.add(combat);
      } else {
        result.combatUnavailable=true;
        combatStats.skipLegacy();
      }
    }
  }

  function restoreCombatStats(snapshot) {
    combatStats.restore(snapshot);
    if (snapshot!=null) return false;
    let recovered=false;
    for (const match of Object.values(matches)) {
      for (const round of match.rounds) {
        if (round.result?.combat) {
          combatStats.add(round.result.combat);
          recovered=true;
        } else if (round.result?.combatUnavailable) {
          combatStats.skipLegacy();
          recovered=true;
        }
      }
    }
    return recovered;
  }

  function roundReport(id,roundId) {
    const match=find(id),round=roundId?match.rounds.find(row=>row.id===roundId):match.rounds.filter(row=>row.winner).at(-1);
    if (!round?.winner) throw Error('该回合尚未结算');
    const arena=arenaFor(round);
    return {id:match.id,roundId:round.id,index:round.index,winner:round.winner,
      arena:{id:arena.id,name:arena.name},reason:round.result?.reason||null,
      combat:combatWithKda(round.result?.combat),combatUnavailable:!!round.result?.combatUnavailable,
      settlement:round.result?.settlement||null};
  }
  function captureGroupAccess() {
    return copy(groupAccess);
  }
  function restoreGroupAccess(snapshot) {
    groupAccess=copy(snapshot||{});
  }
  return {
    command,due,update,find,snapshot,replay,prepare,previousRoundSetup,activeMatch,
    grantGroupAccess,hasGroupAccess,canonicalActor:safeActor,canonicalGroup:safeGroup,
    capture,restore,captureGroupAccess,restoreGroupAccess,statsFor,restoreStats,captureStats:()=>copy(playerStats),
    roundReport,backfillCombat,legacyPending:()=>legacyCombat.length,
    combatOverview,
    funBoards:()=>buildFunLeaderboards(combatOverview()),
    captureCombatStats:combatStats.capture,restoreCombatStats
  };
}

module.exports={createCricketMatches};
