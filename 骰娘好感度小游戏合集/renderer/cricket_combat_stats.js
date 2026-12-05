'use strict';

const STATS_VERSION=1;
const roundTo=(number,decimals=2)=>Number(number.toFixed(decimals));
const ratio=(total,count)=>count?roundTo(total/count,4):null;
const kda=({kills,deaths,assists})=>roundTo((kills+0.5*assists)/Math.max(1,deaths));

function combatWithKda(combat) {
  if (!combat) return null;
  // Old reports already keep the raw counts, so the displayed ratio can be recalculated on read.
  return {...combat,units:combat.units.map(unit=>({...unit,kda:kda(unit)}))};
}

function createTelemetry(pieces,tickMs) {
  const units=new Map(pieces.map(p=>[p.id,{kills:0,assists:0,deathTick:null,clutchOpponents:0}]));
  const contributors=new Map();

  function hit(victim,actor,effective) {
    if (effective<=0||actor.side===victim.side) return;
    let previous=contributors.get(victim.id);
    if (!previous) {
      previous=new Set();
      contributors.set(victim.id,previous);
    }
    previous.add(actor.id);
    if (victim.hp>0) return;
    units.get(actor.id).kills++;
    for (const id of previous) if (id!==actor.id) units.get(id).assists++;
  }

  function observeClutch(red,blue) {
    if (red.length===1&&blue.length>=2) {
      const unit=units.get(red[0].id);
      unit.clutchOpponents=Math.max(unit.clutchOpponents,blue.length);
    }
    if (blue.length===1&&red.length>=2) {
      const unit=units.get(blue[0].id);
      unit.clutchOpponents=Math.max(unit.clutchOpponents,red.length);
    }
  }

  function finish(tick,winner,arena,bossChallenge=false) {
    const rows=pieces.map(p=>{
      const unit=units.get(p.id),won=p.side===winner;
      return {
        unitId:p.id,side:p.side,monsterId:p.mob.id,name:p.mob.name,
        kills:unit.kills,deaths:Number(unit.deathTick!==null),assists:unit.assists,
        damage:p.damage/100,survivalMs:(unit.deathTick??tick)*tickMs,
        won,clutchOpponents:unit.clutchOpponents,clutchWon:!!unit.clutchOpponents&&won&&p.hp>0,
        ...(p.mob.traits?.isBoss?{isBoss:true}:{})
      };
    });
    return rateRound(rows,arena,tick*tickMs,winner,bossChallenge);
  }

  return {hit,observeClutch,finish,down(id,tick){units.get(id).deathTick=tick;}};
}

// CS-inspired components, normalized against the participants in this round
// so uneven rosters and rounds with zero frags still have a 1.00 mean.
function rateRound(units,arenaId,durationMs,winner,bossChallenge=false) {
  const components=[['kills',.30],['assists',.15],['damage',.30],['survivalMs',.15],['won',.10]];
  const norms=components.map(([field,weight])=>({
    field,weight,mean:units.reduce((sum,unit)=>sum+Number(unit[field]),0)/units.length
  }));
  return {version:STATS_VERSION,arenaId,durationMs,winner,...(bossChallenge?{bossChallenge:true}:{}),units:units.map(unit=>({
    ...unit,kda:kda(unit),rating:roundTo(norms.reduce((score,{field,weight,mean})=>
      score+weight*(mean?Number(unit[field])/mean:1),0),6)
  }))};
}

function emptyMonster() {
  return {
    appearances:0,rounds:0,wins:0,kills:0,deaths:0,assists:0,totalDamage:0,totalSurvivalMs:0,
    maxDamage:0,maxSurvivalMs:0,clutchAttempts:0,clutchWins:0,maxClutchOpponents:0,totalRating:0,maps:{}
  };
}

function emptyBossEntry() {
  return {
    appearances:0,wins:0,defeated:0,currentWinStreak:0,maxWinStreak:0,kills:0,totalDamage:0,maxDamage:0
  };
}

function emptyBossStats() {
  return {rounds:0,wins:0,defeated:0,currentWinStreak:0,maxWinStreak:0,bosses:{}};
}

function createCombatStats(roster,arenas) {
  let totals={version:STATS_VERSION,rounds:0,legacySkipped:0,monsters:{},bossStats:emptyBossStats()};
  const mapNames=new Map(arenas.map(arena=>[arena.id,arena.name]));

  function add(round) {
    if (round?.bossChallenge) {
      const bs=totals.bossStats??=emptyBossStats();
      bs.rounds++;
      const redUnits=round.units.filter(u=>u.side==='red');
      const blueUnits=round.units.filter(u=>u.side==='blue');
      const bossUnit=round.units.find(u=>u.isBoss)
        ||(redUnits.length===1&&blueUnits.length>=2?redUnits[0]:null)
        ||(blueUnits.length===1&&redUnits.length>=2?blueUnits[0]:null);
      if (bossUnit) {
        const entry=bs.bosses[bossUnit.monsterId]??=emptyBossEntry();
        entry.appearances++;
        if (bossUnit.won) {
          bs.wins++;
          bs.currentWinStreak++;
          bs.maxWinStreak=Math.max(bs.maxWinStreak,bs.currentWinStreak);
          entry.wins++;
          entry.currentWinStreak++;
          entry.maxWinStreak=Math.max(entry.maxWinStreak,entry.currentWinStreak);
        } else {
          bs.defeated++;
          bs.currentWinStreak=0;
          entry.defeated++;
          entry.currentWinStreak=0;
        }
        entry.kills+=bossUnit.kills||0;
        entry.totalDamage+=bossUnit.damage||0;
        entry.maxDamage=Math.max(entry.maxDamage,bossUnit.damage||0);
      }
      return;
    }
    totals.rounds++;
    const seen=new Set();
    for (const unit of round.units) {
      const stats=totals.monsters[unit.monsterId]??=emptyMonster();
      stats.appearances++;
      if (!seen.has(unit.monsterId)) {
        seen.add(unit.monsterId);
        stats.rounds++;
      }
      stats.wins+=Number(unit.won);
      stats.kills+=unit.kills;
      stats.deaths+=unit.deaths;
      stats.assists+=unit.assists;
      stats.totalDamage+=unit.damage;
      stats.totalSurvivalMs+=unit.survivalMs;
      stats.maxDamage=Math.max(stats.maxDamage,unit.damage);
      stats.maxSurvivalMs=Math.max(stats.maxSurvivalMs,unit.survivalMs);
      stats.totalRating+=unit.rating;
      if (unit.clutchOpponents) stats.clutchAttempts++;
      if (unit.clutchWon) {
        stats.clutchWins++;
        stats.maxClutchOpponents=Math.max(stats.maxClutchOpponents,unit.clutchOpponents);
      }
      const map=stats.maps[round.arenaId]??={appearances:0,wins:0};
      map.appearances++;
      map.wins+=Number(unit.won);
    }
  }

  function overview() {
    const monsters=roster.map(mob=>{
      const s=totals.monsters[mob.id]||emptyMonster();
      const maps=Object.entries(s.maps)
        .sort(([a,x],[b,y])=>(y.wins*x.appearances-x.wins*y.appearances)||y.appearances-x.appearances||a.localeCompare(b))
        .map(([id,m])=>({id,name:mapNames.get(id)||id,appearances:m.appearances,wins:m.wins,winRate:ratio(m.wins,m.appearances)}));
      return {
        id:mob.id,name:mob.name,appearances:s.appearances,rounds:s.rounds,wins:s.wins,
        kills:s.kills,deaths:s.deaths,assists:s.assists,kda:s.appearances?kda(s):null,
        avgDamage:s.appearances?roundTo(s.totalDamage/s.appearances):null,maxDamage:s.appearances?s.maxDamage:null,
        avgSurvivalMs:s.appearances?Math.round(s.totalSurvivalMs/s.appearances):null,maxSurvivalMs:s.appearances?s.maxSurvivalMs:null,
        bestMap:maps[0]||null,maps,
        clutchAttempts:s.clutchAttempts,clutchWins:s.clutchWins,clutchRate:ratio(s.clutchWins,s.clutchAttempts),
        maxClutchOpponents:s.maxClutchOpponents,rating:s.appearances?roundTo(s.totalRating/s.appearances,3):null
      };
    });
    const sampled=Object.values(totals.monsters);
    const appearances=sampled.reduce((sum,mob)=>sum+mob.appearances,0);
    const ratingSum=sampled.reduce((sum,mob)=>sum+mob.totalRating,0);
    const rawBoss=totals.bossStats||emptyBossStats();
    const bossRoster=Array.isArray(roster.bossRoster)?roster.bossRoster:[];
    const bossPool=bossRoster.length
      ? bossRoster.map(boss=>{
          const b=rawBoss.bosses?.[boss.id]||emptyBossEntry();
          return {
            id:boss.id,name:boss.name,appearances:b.appearances,wins:b.wins,defeated:b.defeated,
            currentWinStreak:b.currentWinStreak,maxWinStreak:b.maxWinStreak,kills:b.kills,
            avgDamage:b.appearances?roundTo(b.totalDamage/b.appearances):null,
            maxDamage:b.appearances?b.maxDamage:null,winRate:ratio(b.wins,b.appearances)
          };
        })
      : Object.entries(rawBoss.bosses||{}).map(([id,b])=>({
          id:Number(id),name:`Boss #${id}`,appearances:b.appearances,wins:b.wins,defeated:b.defeated,
          currentWinStreak:b.currentWinStreak,maxWinStreak:b.maxWinStreak,kills:b.kills,
          avgDamage:b.appearances?roundTo(b.totalDamage/b.appearances):null,
          maxDamage:b.appearances?b.maxDamage:null,winRate:ratio(b.wins,b.appearances)
        }));
    const bestStreakBoss=[...bossPool].filter(b=>b.maxWinStreak>0)
      .sort((a,b)=>(b.maxWinStreak-a.maxWinStreak)||(b.wins-a.wins)||(a.id-b.id))[0]||null;
    const bossStats={
      rounds:rawBoss.rounds||0,
      wins:rawBoss.wins||0,
      defeated:rawBoss.defeated||0,
      currentWinStreak:rawBoss.currentWinStreak||0,
      maxWinStreak:rawBoss.maxWinStreak||0,
      topBossMaxStreak:bestStreakBoss?.maxWinStreak||0,
      topStreakBoss:bestStreakBoss?{id:bestStreakBoss.id,name:bestStreakBoss.name,maxWinStreak:bestStreakBoss.maxWinStreak}:null,
      bosses:bossPool
    };
    return {version:STATS_VERSION,rounds:totals.rounds,legacySkipped:totals.legacySkipped,
      appearances,averageRating:appearances?roundTo(ratingSum/appearances,3):null,monsters,bossStats};
  }

  return {add,overview,skipLegacy(){totals.legacySkipped++;},
    capture:()=>structuredClone(totals),
    restore(snapshot){
      totals=snapshot?structuredClone(snapshot):{version:STATS_VERSION,rounds:0,legacySkipped:0,monsters:{},bossStats:emptyBossStats()};
      if (!totals.bossStats) totals.bossStats=emptyBossStats();
    }};
}

function buildFunLeaderboards(overview) {
  const monsters=Array.isArray(overview?.monsters)?overview.monsters:[];
  const played=monsters.filter(m=>m.appearances>0);
  const stable=played.filter(m=>m.appearances>=2);
  const samplePool=stable.length>=3?stable:played;
  const pct=(num,den)=>den?`${((num/den)*100).toFixed(1)}%`:'0.0%';
  const sec=ms=>ms==null?'—':`${(ms/1000).toFixed(1)}s`;
  const by=(list,scoreFn,tieFn=(a,b)=>b.appearances-a.appearances||a.id-b.id)=>[...list].sort((a,b)=>(scoreFn(b)-scoreFn(a))||tieFn(a,b));
  const rankBoard=(id,category,badge,title,tagline,list,mapItem,emptyText='暂无满足条件的对局样本')=>({
    id,category,badge,title,tagline,emptyText,
    items:list.slice(0,5).map((m,i)=>({rank:i+1,monsterId:m.id,name:m.name,...mapItem(m)}))
  });

  const boards=[
    rankBoard('rating-kings','power','🏆','版本答案榜','综合 Rating 巅峰，不知道买谁跟买它准没错',
      by(samplePool.filter(m=>m.rating!=null),m=>m.rating),
      m=>({primaryLabel:`Rating ${m.rating.toFixed(2)}`,secondaryLabel:`胜率 ${pct(m.wins,m.appearances)} · ${m.appearances}场`,score:m.rating})
    ),
    rankBoard('one-punch','power','💥','一拳拆迁办','单局最高伤害纪录保持者，一巴掌赛场都震三震',
      by(played.filter(m=>(m.maxDamage||0)>0),m=>m.maxDamage,(a,b)=>(b.avgDamage||0)-(a.avgDamage||0)),
      m=>({primaryLabel:`单场 ${roundTo(m.maxDamage,1)} 伤`,secondaryLabel:`均伤 ${m.avgDamage??'—'} · 胜率 ${pct(m.wins,m.appearances)}`,score:m.maxDamage})
    ),
    rankBoard('headhunter','power','🔪','人头收割机','全服总击杀屠夫榜，专治各种不服与脆皮',
      by(played.filter(m=>m.kills>0),m=>m.kills,(a,b)=>(b.kda||0)-(a.kda||0)),
      m=>({primaryLabel:`${m.kills} 杀`,secondaryLabel:`KDA ${m.kda??'—'} · ${m.assists}助`,score:m.kills})
    ),
    rankBoard('lone-wolf','clutch','🐺','绝境孤狼榜','队友全灭不要紧，1vN 极限反杀才是真主角',
      by(played.filter(m=>m.clutchAttempts>0),m=>m.clutchWins*100+m.maxClutchOpponents*10+(m.clutchRate||0),(a,b)=>(b.clutchRate||0)-(a.clutchRate||0)),
      m=>({primaryLabel:m.maxClutchOpponents?`1v${m.maxClutchOpponents} 逆转`:`${m.clutchAttempts}次残局`,secondaryLabel:`${m.clutchWins}/${m.clutchAttempts} 胜 · ${pct(m.clutchWins,m.clutchAttempts)}`,score:m.maxClutchOpponents||m.clutchWins}),
      '暂无 1vN 残局翻盘记录'
    ),
    rankBoard('immortal-turtle','survival','🐢','千年老乌龟','打不死、拖加时、把对手熬走就算赢',
      by(played.filter(m=>m.avgSurvivalMs!=null),m=>m.avgSurvivalMs,(a,b)=>(b.maxSurvivalMs||0)-(a.maxSurvivalMs||0)),
      m=>({primaryLabel:`均存 ${sec(m.avgSurvivalMs)}`,secondaryLabel:`最长 ${sec(m.maxSurvivalMs)} · ${m.appearances}场`,score:m.avgSurvivalMs})
    ),
    rankBoard('glass-cannon-box','survival','🕯️','瞬狱脆皮鸡','开局两秒变盒子，红蓝下注齐沉默的速溶选手',
      by(played.filter(m=>m.deaths>0),m=>(m.deaths/m.appearances)*100-(m.avgSurvivalMs||0)/1500,(a,b)=>b.deaths-a.deaths),
      m=>({primaryLabel:`均存 ${sec(m.avgSurvivalMs)}`,secondaryLabel:`阵亡 ${m.deaths}/${m.appearances} · 死亡率 ${pct(m.deaths,m.appearances)}`,score:m.deaths}),
      '全服暂无阵亡记录，大家都是硬汉'
    ),
    rankBoard('best-support','survival','🤝','年度打工仔','苦活累活全自己抗，人头全让队友抢光光',
      by(played.filter(m=>m.assists>0),m=>m.assists,(a,b)=>(b.assists/Math.max(1,b.appearances))-(a.assists/Math.max(1,a.appearances))),
      m=>({primaryLabel:`${m.assists} 助攻`,secondaryLabel:`均助 ${(m.assists/m.appearances).toFixed(2)} · ${m.kills}杀`,score:m.assists}),
      '暂无助攻记录'
    ),
    rankBoard('workhorse','meme','🧰','跨维全勤劳模','全年无休 007 打工第一怪，场场都能撞见它',
      by(played,m=>m.appearances,(a,b)=>b.rounds-a.rounds),
      m=>({primaryLabel:`出场 ${m.appearances} 次`,secondaryLabel:`覆盖 ${m.rounds} 局 · 胜率 ${pct(m.wins,m.appearances)}`,score:m.appearances})
    ),
    rankBoard('black-list','meme','🤡','非酋质检员','全服胜率垫底常客，民间玄学：反买别墅靠海',
      by(samplePool,m=>1-(m.wins/m.appearances)+(m.deaths/Math.max(1,m.appearances))*0.15,(a,b)=>b.deaths-a.deaths),
      m=>({primaryLabel:`胜率 ${pct(m.wins,m.appearances)}`,secondaryLabel:`${m.wins}/${m.appearances} 胜 · ${m.deaths}死`,score:roundTo((m.wins/m.appearances)*100,1)})
    )
  ];

  const byArena=new Map();
  for (const mob of played) {
    for (const mp of (mob.maps||[])) {
      if (!mp.appearances) continue;
      const list=byArena.get(mp.id)||[];
      list.push({arenaId:mp.id,arenaName:mp.name,monsterId:mob.id,monsterName:mob.name,appearances:mp.appearances,wins:mp.wins,winRate:mp.winRate||0});
      byArena.set(mp.id,list);
    }
  }
  const mapKings=[];
  for (const [id,candidates] of byArena.entries()) {
    const valid=candidates.filter(c=>c.appearances>=2);
    const pool=valid.length?valid:candidates;
    pool.sort((a,b)=>(b.winRate-a.winRate)||(b.wins-a.wins)||(b.appearances-a.appearances)||a.monsterId-b.monsterId);
    mapKings.push({id,...pool[0]});
  }
  mapKings.sort((a,b)=>a.id.localeCompare(b.id));

  const bs=overview?.bossStats||emptyBossStats();
  const playedBosses=(Array.isArray(bs.bosses)?bs.bosses:[]).filter(b=>b.appearances>0);
  const bossBoard={
    id:'boss-challenge',
    category:'boss',
    badge:'👑',
    title:'传奇 Boss 讨伐录',
    tagline:'3% 突袭 1v10 史诗挑战（独立统计，不计入常规榜单）',
    emptyText:'尚未触发传奇 Boss 挑战赛',
    rounds:bs.rounds||0,
    wins:bs.wins||0,
    defeated:bs.defeated||0,
    currentWinStreak:bs.currentWinStreak||0,
    maxWinStreak:bs.maxWinStreak||0,
    topBossMaxStreak:bs.topBossMaxStreak||0,
    topStreakBoss:bs.topStreakBoss||null,
    items:[...playedBosses]
      .sort((a,b)=>(b.maxWinStreak-a.maxWinStreak)||(b.wins-a.wins)||(b.defeated-a.defeated)||(b.kills-a.kills)||(a.id-b.id))
      .slice(0,6)
      .map((b,i)=>({
        rank:i+1,
        monsterId:b.id,
        name:b.name,
        primaryLabel:`最高 ${b.maxWinStreak} 连胜`,
        secondaryLabel:`被击败 ${b.defeated} 次 · ${b.wins}/${b.appearances} 胜`,
        score:b.maxWinStreak,
        defeated:b.defeated,
        maxWinStreak:b.maxWinStreak,
        wins:b.wins,
        appearances:b.appearances
      }))
  };

  const mvp=boards[0]?.items[0]||null;
  return {
    version:STATS_VERSION,
    summary:{
      rounds:overview?.rounds||0,
      appearances:overview?.appearances||0,
      averageRating:overview?.averageRating??null,
      activeMonsters:played.length,
      totalMonsters:monsters.length,
      mvpMonster:mvp
    },
    boards,
    mapKings,
    bossBoard
  };
}

module.exports={STATS_VERSION,createTelemetry,rateRound,createCombatStats,buildFunLeaderboards,combatWithKda};
