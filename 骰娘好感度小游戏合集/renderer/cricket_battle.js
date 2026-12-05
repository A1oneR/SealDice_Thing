'use strict';

const {createHash} = require('node:crypto');
const roster = require('./cricket_roster');
const legacy = require('./cricket_battle_legacy');
const WIDTH = 14, HEIGHT = 8, TICK_MS = 100, ROUND = 20;
const {createTelemetry}=require('./cricket_combat_stats');
const RULES = {version: 3, normal: 600, overtime: 200, dotBp: 50, bonusBp: 15000, spells: true};
const initialSlots = [[2,3],[1,2],[1,5],[2,1],[2,6],[1,0],[0,0],[0,2],[0,4],[0,6]];
const MAX_TEAM_SIZE = 6;
const MAX_BOSS_TEAM_SIZE = initialSlots.length;
const distance = (a,b) => Math.abs(a.x-b.x) + Math.abs(a.y-b.y);

const ARENAS = [
  // 小型赛场 (12×8) × 3
  {
    id: 'tindalos-angles',
    name: '廷达罗斯锐角迷宫',
    size: 'small',
    sizeLabel: '小型',
    width: 12,
    height: 8,
    subtitle: '紧凑折角迷宫与斜对角高能折跃节点',
    trait: '小型(12×8) · 锐角折跃门 + 灵脉节点',
    accent: '#ff7a8a',
    walls: [[4,2],[4,5],[7,2],[7,5],[5,4],[6,3]],
    leylines: [[5,1],[6,6]],
    hazards: [],
    sanctums: [],
    portals: [[[3,1],[8,6]]]
  },
  {
    id: 'cthugha-forge',
    name: '克图格亚星焰熔炉',
    size: 'small',
    sizeLabel: '小型',
    width: 12,
    height: 8,
    subtitle: '炽焰活火岩浆群环伺窄道，飞行可凌空飞掠',
    trait: '小型(12×8) · 星焰熔岩(每轮灼烧，火弱加伤) + 灵脉',
    accent: '#ff944d',
    walls: [[4,1],[7,6],[5,5],[6,2]],
    leylines: [[3,6],[8,1]],
    hazards: [{x:5,y:3,element:'fire',damage:2},{x:6,y:4,element:'fire',damage:2},{x:5,y:4,element:'fire',damage:2},{x:6,y:3,element:'fire',damage:2}],
    sanctums: [],
    portals: []
  },
  {
    id: 'innsmouth-reef',
    name: '印斯茅斯沉礁祭坑',
    size: 'small',
    sizeLabel: '小型',
    width: 12,
    height: 8,
    subtitle: '潮汐暗礁共抢中心海龛，两侧虚空蚀水环伺',
    trait: '小型(12×8) · 双心共抢神龛 + 虚空蚀礁 + 灵脉',
    accent: '#5de0c8',
    walls: [[4,0],[4,7],[7,0],[7,7],[5,2],[6,5]],
    leylines: [[3,2],[8,5]],
    hazards: [{x:4,y:4,element:'void',damage:2},{x:7,y:3,element:'void',damage:2}],
    sanctums: [[5,3],[6,4]],
    portals: []
  },
  // 中型赛场 (14×8) × 3
  {
    id: 'rlyeh-pillars',
    name: '拉莱耶沉没石柱',
    size: 'medium',
    sizeLabel: '中型',
    width: 14,
    height: 8,
    subtitle: '非欧玄武岩柱林与潮湿祭坛',
    trait: '中型(14×8) · 灵脉节点：每轮恢复法力',
    accent: '#4cc9a0',
    walls: [[6,1],[7,1],[6,6],[7,6],[5,3],[8,4]],
    leylines: [[6,4],[7,3]],
    hazards: [],
    sanctums: [],
    portals: []
  },
  {
    id: 'carcosa-mirror',
    name: '卡科萨碎镜回廊',
    size: 'medium',
    sizeLabel: '中型',
    width: 14,
    height: 8,
    subtitle: '斜列黑曜镜壁与双向镜面折跃门',
    trait: '中型(14×8) · 镜面折跃门 + 灵脉节点',
    accent: '#f0b857',
    walls: [[5,1],[5,2],[8,5],[8,6],[4,5],[9,2]],
    leylines: [[6,3],[7,4]],
    hazards: [],
    sanctums: [],
    portals: [[[4,2],[9,5]]]
  },
  {
    id: 'ulthar-sanctuary',
    name: '乌撒月夜祭坛',
    size: 'medium',
    sizeLabel: '中型',
    width: 14,
    height: 8,
    subtitle: '月光守护石阵与双侧古神祝福神龛',
    trait: '中型(14×8) · 双治愈神龛 + 中心灵脉',
    accent: '#69e2b0',
    walls: [[4,3],[9,4],[6,0],[7,7]],
    leylines: [[6,3],[7,4]],
    hazards: [],
    sanctums: [[5,2],[8,5]],
    portals: []
  },
  // 大型赛场 (18×10) × 3
  {
    id: 'kadath-frost',
    name: '卡达斯寒风裂隙',
    size: 'large',
    sizeLabel: '大型',
    width: 18,
    height: 10,
    subtitle: '三路冰岩长脊分割战场，飞行单位可越脊突袭',
    trait: '大型(18×10) · 极寒裂隙 + 冰心神龛 + 灵脉',
    accent: '#6dc8ff',
    walls: [[6,1],[6,2],[6,7],[6,8],[11,1],[11,2],[11,7],[11,8],[8,4],[9,5]],
    leylines: [[7,3],[10,6]],
    hazards: [{x:8,y:2,element:'frost',damage:2},{x:9,y:2,element:'frost',damage:2},{x:8,y:7,element:'frost',damage:2},{x:9,y:7,element:'frost',damage:2}],
    sanctums: [[8,5],[9,4]],
    portals: []
  },
  {
    id: 'yuggoth-spire',
    name: '犹格斯真菌尖塔',
    size: 'large',
    sizeLabel: '大型',
    width: 18,
    height: 10,
    subtitle: '广袤星际菌丝圣殿、三处魔力塔与对角菌门',
    trait: '大型(18×10) · 双治愈神龛 + 三灵脉 + 菌丝折跃门',
    accent: '#b98cff',
    walls: [[5,2],[5,7],[12,2],[12,7],[8,1],[9,8],[8,5],[9,4]],
    leylines: [[7,4],[10,5],[8,8]],
    hazards: [],
    sanctums: [[6,4],[11,5]],
    portals: [[[4,1],[13,8]]]
  },
  {
    id: 'azathoth-court',
    name: '阿撒托斯混沌宫廷',
    size: 'large',
    sizeLabel: '大型',
    width: 18,
    height: 10,
    subtitle: '盲目痴愚终极殿堂：双组折跃门、四方蚀瘴与双神龛并存',
    trait: '大型(18×10) · 双折跃门 + 混沌蚀地 + 双神龛 + 灵脉',
    accent: '#c78cff',
    walls: [[5,1],[5,8],[12,1],[12,8],[8,3],[9,6],[7,5],[10,4]],
    leylines: [[8,4],[9,5]],
    hazards: [{x:7,y:2,element:'void',damage:2},{x:10,y:2,element:'void',damage:2},{x:7,y:7,element:'void',damage:2},{x:10,y:7,element:'void',damage:2}],
    sanctums: [[6,4],[11,5]],
    portals: [[[4,2],[13,7]],[[4,7],[13,2]]]
  }
];

const terrain = ARENAS.find(a => a.id === 'rlyeh-pillars').walls;

const MYTHOS_SPELLS = [
  {name: '枯萎术', theme: 'rot', cost: 14, skill: 68, reach: 4, windup: 4, cooldown: 50, damage: '2d6+2', type: 'spell', ranged: true, spell: true},
  {name: '黑色狂风', theme: 'rot', cost: 18, skill: 62, reach: 5, windup: 6, cooldown: 65, damage: '2d6', area: 'circle', size: 1, cap: 4, type: 'spell', spell: true},
  {name: '阿撒托斯之咒', theme: 'void', cost: 14, skill: 65, reach: 5, windup: 4, cooldown: 50, damage: '1d8', drainPower: '2d6', type: 'spell', ranged: true, spell: true},
  {name: '灼热之波', theme: 'flame', cost: 16, skill: 64, reach: 4, windup: 5, cooldown: 55, damage: '2d8', area: 'line', size: 2, cap: 3, type: 'fire', spell: true},
  {name: '伊塔库亚寒噬', theme: 'frost', cost: 16, skill: 64, reach: 4, windup: 5, cooldown: 55, damage: '1d8', grapple: true, ticks: 25, type: 'spell', ranged: true, spell: true},
  {name: '旧印震荡', theme: 'void', cost: 12, skill: 72, reach: 3, windup: 4, cooldown: 48, damage: '2d6', type: 'supernatural', ranged: true, spell: true},
  {name: '拉莱耶涌潮', theme: 'abyss', cost: 15, skill: 64, reach: 4, windup: 5, cooldown: 55, damage: '1d10+1', area: 'circle', size: 1, cap: 3, type: 'electric', spell: true},
  {name: '血肉修复', theme: 'abyss', cost: 14, skill: 75, reach: 0, windup: 4, cooldown: 70, damage: '0', heal: '2d4', type: 'spell', spell: true}
];

function rng(seed) {
  let state = createHash('sha256').update(String(seed)).digest().readUInt32LE() || 1;
  return n => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) % n + 1;
  };
}

function pickArena(seed) {
  const roll = rng(seed + ':arena');
  return ARENAS[roll(ARENAS.length) - 1];
}

function resolveArena(rules = RULES, seed = '') {
  if ((rules?.version??1)<3) return legacy.resolveArena(rules, seed);
  const classic = ARENAS.find(a => a.id === 'rlyeh-pillars') || ARENAS[0];
  if (rules?.terrain) {
    return {
      id: rules.arena || 'custom',
      name: rules.arenaName || '定制竞技场',
      size: rules.size || 'medium',
      sizeLabel: rules.sizeLabel || '中型',
      width: rules.width || WIDTH,
      height: rules.height || HEIGHT,
      subtitle: '固定场地布局',
      trait: '自定义障碍地形',
      accent: '#4cc9a0',
      walls: rules.terrain,
      leylines: rules.leylines || [],
      hazards: rules.hazards || [],
      sanctums: rules.sanctums || [],
      portals: rules.portals || []
    };
  }
  if (rules?.arena) return ARENAS.find(a => a.id === rules.arena) || classic;
  if ((rules?.version || 1) >= 2 && seed) return pickArena(seed);
  return classic;
}

function level(roll, skill) {
  if (roll === 1) return 4;
  if (roll > skill) return 0;
  if (roll <= Math.floor(skill / 5)) return 3;
  if (roll <= Math.floor(skill / 2)) return 2;
  return 1;
}

function dice(text, db, roll, mode = 'roll') {
  return String(text).replace(/db/gi,db).split('+').reduce((sum, term) => {
    const match = /^(\d+)d(\d+)$/i.exec(term);
    if (!match) return sum + Number(term);
    const count = Number(match[1]), sides = Number(match[2]);
    if (mode === 'max') return sum + count*sides;
    if (mode === 'min') return sum + count;
    for (let i=0;i<count;i++) sum += roll(sides);
    return sum;
  },0);
}

function footprint(unit,x=unit.x,y=unit.y) {
  return unit.mob.traits?.large ? [[x,y],[x,y+1]] : [[x,y]];
}

function assignSpells(mob, roll, rules, intel = mob.int) {
  if ((rules?.version || 1) < 2 || rules?.spells === false) return [];
  if (!mob.traits?.spellcaster && (intel < 60 || (mob.pow || 0) < 60)) return [];
  const themed = MYTHOS_SPELLS.filter(s => s.theme === mob.traits?.spellTheme);
  const others = MYTHOS_SPELLS.filter(s => s.theme !== mob.traits?.spellTheme);
  const picked = [];
  if (themed.length) picked.push(themed[roll(themed.length) - 1]);
  const secondPool = others.filter(s => !picked.some(p => p.name === s.name));
  if (secondPool.length && (intel >= 75 || (mob.pow || 0) >= 85 || !picked.length)) {
    picked.push(secondPool[roll(secondPool.length) - 1]);
  }
  return picked.map(s => ({...s}));
}

function createBattle(red,blue,seed,rules=RULES,record=true,collectStats=record) {
  if ((rules?.version??1)<3) return legacy.createBattle(red,blue,seed,rules,record,collectStats);
  const allowBoss = !!rules?.allowBossChallenge;
  const maxTeam = allowBoss ? MAX_BOSS_TEAM_SIZE : MAX_TEAM_SIZE;
  if (![red,blue].every(side=>Array.isArray(side)&&side.length>=1&&side.length<=maxTeam)) throw Error(`双方各需 1–${maxTeam} 个出战单位`);
  const roll = rng(seed);
  const arena = resolveArena(rules, seed);
  const v2 = (rules?.version || 1) >= 2;
  const arenaW = v2 ? (arena.width || WIDTH) : WIDTH;
  const arenaH = v2 ? (arena.height || HEIGHT) : HEIGHT;
  const walls = new Set(arena.walls.map(([x,y]) => y * arenaW + x));
  const leylines = new Set(v2 ? (arena.leylines || []).map(([x,y]) => y * arenaW + x) : []);
  const sanctums = new Set(v2 ? (arena.sanctums || []).map(([x,y]) => y * arenaW + x) : []);
  const hazards = new Map(v2 ? (arena.hazards || []).map(h => [h.y * arenaW + h.x, h]) : []);
  const portalMap = new Map();
  const portalPairs = [];
  if (v2) {
    for (const [a, b] of arena.portals || []) {
      portalMap.set(a[1] * arenaW + a[0], b);
      portalMap.set(b[1] * arenaW + b[0], a);
      portalPairs.push([a, b], [b, a]);
    }
  }

  function visible(a,b,flyer=!!a?.mob?.traits?.flight) {
    if (v2 && flyer) return true;
    const dx=b.x-a.x, dy=b.y-a.y, n=Math.max(Math.abs(dx),Math.abs(dy));
    for (let i=1;i<n;i++) if (walls.has(Math.round(a.y+i*dy/n)*arenaW+Math.round(a.x+i*dx/n))) return false;
    return true;
  }

  function tileOccupied(x, y, unit, blocked) {
    return footprint(unit, x, y).some(([a, b]) => blocked.has(b * arenaW + a));
  }

  function chooseObjective(unit, target, units) {
    if (!v2) return target;
    const intel = unit.intel;
    if (intel < 40) return target;
    const blocked = new Set(units.filter(x => x !== unit && x.hp > 0).flatMap(x => footprint(x).map(([a, b]) => b * arenaW + a)));
    const hpRatio = unit.hp / Math.max(1, unit.max);
    const curDist = distance(unit, target);
    // Mid-to-high INT seeks sanctums when injured before overtime
    if (sanctums.size && tick <= rules.normal && (hpRatio <= 0.45 || (intel >= 65 && hpRatio <= 0.65))) {
      let bestSanctum = null;
      for (const [sx, sy] of arena.sanctums || []) {
        if (sx === unit.x && sy === unit.y) return {x: sx, y: sy, isObjective: true};
        if (tileOccupied(sx, sy, unit, blocked)) continue;
        const d = distance(unit, {x: sx, y: sy});
        const maxDetour = intel >= 65 ? 5 : 3;
        if (d <= maxDetour && (!bestSanctum || d < distance(unit, bestSanctum))) bestSanctum = {x: sx, y: sy, isObjective: true};
      }
      if (bestSanctum) return bestSanctum;
    }
    // Tactical INT seeks leylines when out of mana for Mythos spells
    if (intel >= 65 && leylines.size && unit.spells.length && unit.pow < 18) {
      let bestLey = null;
      for (const [lx, ly] of arena.leylines || []) {
        if (lx === unit.x && ly === unit.y) return {x: lx, y: ly, isObjective: true};
        if (tileOccupied(lx, ly, unit, blocked)) continue;
        const d = distance(unit, {x: lx, y: ly});
        if (d <= 5 && (!bestLey || d < distance(unit, bestLey))) bestLey = {x: lx, y: ly, isObjective: true};
      }
      if (bestLey) return bestLey;
    }
    // Genius INT (>=90, including favorite-map boost) flanks/escapes through portals
    if (intel >= 90 && portalPairs.length && (unit.portalCd || 0) <= tick) {
      let bestPortal = null, bestSave = 1;
      for (const [entry, exit] of portalPairs) {
        if (tileOccupied(exit[0], exit[1], unit, blocked)) continue;
        const viaDist = distance(unit, {x: entry[0], y: entry[1]}) + distance({x: exit[0], y: exit[1]}, target);
        const save = curDist - viaDist;
        const lowHpEscape = hpRatio <= 0.35 && distance(unit, target) <= 1 && distance(unit, {x: entry[0], y: entry[1]}) <= 3 && distance({x: exit[0], y: exit[1]}, target) >= 3;
        if (save > bestSave || lowHpEscape) {
          bestSave = save;
          bestPortal = {x: entry[0], y: entry[1], isObjective: true};
        }
      }
      if (bestPortal) return bestPortal;
    }
    return target;
  }

  function advance(unit,target,units) {
    const blocked = new Set(units.filter(x=>x!==unit&&x.hp>0).flatMap(x=>footprint(x).map(([a,b])=>b*arenaW+a)));
    const inBounds = (x,y) => footprint(unit,x,y).every(([a,b])=>a>=0&&a<arenaW&&b>=0&&b<arenaH);
    const canLand = (x,y) => inBounds(x,y) && footprint(unit,x,y).every(([a,b])=>!blocked.has(b*arenaW+a)&&!walls.has(b*arenaW+a));
    const isFlying = v2 && !!unit.mob.traits?.flight;
    const intel = unit.intel;

    const searchStep = avoidHazards => {
      const fitsStep = (x,y) => inBounds(x,y)
        && footprint(unit,x,y).every(([a,b])=>!blocked.has(b*arenaW+a) && (isFlying || !walls.has(b*arenaW+a)))
        && (!avoidHazards || isFlying || !footprint(unit,x,y).some(([a,b])=>hazards.has(b*arenaW+a)));
      const start = {x:unit.x,y:unit.y,path:[]};
      const queue = [start], visited = new Set([unit.y*arenaW+unit.x]);
      let best = start;
      const reach = target.isObjective ? 0 : (unit.preferredReach || 1);
      for (let i=0;i<queue.length;i++) {
        const p=queue[i];
        if (canLand(p.x,p.y) && distance(p,target)<distance(best,target)) best=p;
        if (p.path.length && canLand(p.x,p.y) && distance(p,target)<=reach && (target.isObjective || visible(p,target,isFlying))) {best=p;break;}
        for (const [dx,dy] of [[unit.side==='red'?1:-1,0],[0,-1],[0,1],[unit.side==='red'?-1:1,0]]) {
          const x=p.x+dx,y=p.y+dy,key=y*arenaW+x;
          if (!visited.has(key)&&fitsStep(x,y)) {
            visited.add(key);
            queue.push({x,y,path:[...p.path,{x,y}]});
          }
        }
      }
      if (!best.path.length) return null;
      if (!isFlying) return {to: best.path[0], flown: false};
      // Flying units can vault straight over obstacles onto the first open tile along their shortest flight path
      const landIdx = best.path.findIndex((pt, idx) => idx < 4 && canLand(pt.x, pt.y));
      if (landIdx === -1) return null;
      return {to: best.path[landIdx], flown: landIdx > 0};
    };

    const wantAvoid = !isFlying && intel >= 40 && hazards.size > 0;
    const moveRes = (wantAvoid ? searchStep(true) : null) || searchStep(false);
    if (moveRes) {
      const from = [unit.x, unit.y];
      unit.x = moveRes.to.x;
      unit.y = moveRes.to.y;
      if (moveRes.flown) event('flight', {actor: unit.id, from, to: [unit.x, unit.y]});
      if (portalMap.size && (unit.portalCd || 0) <= tick) {
        const dest = portalMap.get(unit.y * arenaW + unit.x);
        if (dest && canLand(dest[0], dest[1])) {
          const pFrom = [unit.x, unit.y];
          unit.x = dest[0];
          unit.y = dest[1];
          unit.portalCd = tick + 30;
          event('portal', {actor: unit.id, from: pFrom, to: [dest[0], dest[1]]});
        }
      }
    }
  }

  function chooseTarget(unit,enemies) {
    const visibleEnemies=enemies.filter(enemy=>visible(unit,enemy));
    if (!visibleEnemies.length) return null;
    const choices=visibleEnemies;
    const current=choices.find(enemy=>enemy.id===unit.target);
    const intel = unit.intel;
    if (current && intel < 45) return current;
    const score = enemy => {
      let val = -distance(unit,enemy)*3 + (enemy===current?3:0);
      if (intel >= 45) val += (1 - enemy.hp/enemy.max)*8;
      if (intel >= 75) val += enemy.mob.attacks*2 + (enemy.cast?3:0) - (enemy.mob.armor||0);
      if (v2 && intel >= 90) {
        const eCells = footprint(enemy);
        if (eCells.some(([ex,ey])=>sanctums.has(ey*arenaW+ex))) val += 4;
        if (eCells.some(([ex,ey])=>leylines.has(ey*arenaW+ex))) val += 3;
      }
      return val;
    };
    return choices.reduce((best,enemy)=>!best||score(enemy)>score(best)?enemy:best,null);
  }

  function areaTargets(skill, origin, aim, enemies) {
    if (!skill.area) return enemies.filter(e=>e.x===aim.x&&e.y===aim.y).slice(0,1);
    if (skill.area==='circle') return enemies.filter(e=>distance(e,aim)<=skill.size&&visible(origin,e)).sort((a,b)=>distance(a,aim)-distance(b,aim)).slice(0,skill.cap||5);
    const dx=aim.x-origin.x,dy=aim.y-origin.y;
    return enemies.filter(e=>{
      const ex=e.x-origin.x,ey=e.y-origin.y;
      return ex*dx+ey*dy>0&&Math.abs(ex*dy-ey*dx)<=Math.max(Math.abs(dx),Math.abs(dy))&&distance(origin,e)<=skill.reach+skill.size&&visible(origin,e);
    }).slice(0,skill.cap||5);
  }

  function warningTiles(skill,origin,aim) {
    if (!skill.area) return [];
    const cells=Array.from({length:arenaW*arenaH},(_,i)=>({x:i%arenaW,y:Math.floor(i/arenaW)}))
      .filter(({x,y})=>!walls.has(y*arenaW+x));
    return areaTargets({...skill,cap:cells.length},origin,aim,cells).map(cell=>[cell.x,cell.y]);
  }

  const monsterPool = allowBoss ? (roster.allMonsters || roster) : roster;
  const pieces = [red,blue].flatMap((ids,index)=>ids.map((entry,i)=>{
    const mob=typeof entry==='object'?entry:monsterPool.find(x=>x.id===entry);
    if (!mob) throw Error('怪物编号不存在');
    const [x,y]=initialSlots[i];
    const favArena = v2 && mob.favoriteArena === arena.id;
    const intel = mob.int + (favArena ? 25 : 0);
    const spells = assignSpells(mob, roll, rules, intel);
    const allSkills = [...mob.skills, ...spells];
    return {
      id:(index?'B':'R')+(i+1),side:index?'blue':'red',x:index?arenaW-1-x:x,y,mob,
      intel,favArena,spells,allSkills,
      hp:mob.hp*100,max:mob.hp*100,str:mob.str,pow:mob.pow||0,
      damage:0,moves:0,acted:0,responses:0,initiative:roll(1e6),cooldowns:{},portalCd:0,hold:null,cast:null,target:null,
      preferredReach:Math.max(1,...allSkills.filter(s=>s.reach>0).map(s=>s.reach))
    };
  }));
  // Large units reserve a second row on spawn. Spread the team into free cells.
  const used=new Set(walls);
  for (const p of pieces) {
    const rows=Array.from({length:arenaH},(_,offset)=>(p.y+offset)%arenaH);
    const freeRow=rows.find(y=>footprint(p,p.x,y).every(([x,row])=>row<arenaH&&!used.has(row*arenaW+x)));
    if (freeRow===undefined) throw Error('出生区没有可用站位');
    p.y=freeRow;
    for (const [x,y] of footprint(p)) used.add(y*arenaW+x);
  }
  const order=[...pieces].sort((a,b)=>b.mob.dex-a.mob.dex||a.initiative-b.initiative);
  const tieSide=roll(2)===1?'red':'blue';
  let tick=0,winner=null,reason=null,events=[];
  const event=(type,fields={})=>{if(record)events.push({type,tick,...fields});};
  const members = (side,alive=false) => pieces.filter(x=>x.side===side&&(!alive||x.hp>0));
  const telemetry=collectStats?createTelemetry(pieces,TICK_MS):null;
  telemetry?.observeClutch(members('red',true),members('blue',true));
  function receive(victim,actor,skill,amount,hits,ignoreArmor=false) {
    const traits=victim.mob.traits||{},type=skill.type||'ordinary';
    const bypassArmor = ignoreArmor || type === 'spell' || type === 'supernatural' || (traits.electricWeak && type === 'electric');
    if (traits.impaleMinimum&&skill.impale&&amount>0&&!bypassArmor) amount=dice(skill.damage,actor.mob.db,roll,'min');
    if (!bypassArmor) {
      amount=Math.max(0,amount-victim.mob.armor);
      if ((traits.rangedHalf&&skill.ranged)||(traits.bulletsHalf&&type==='firearm')||(traits.flameHalf&&['fire','electric'].includes(type))) amount=Math.floor(amount/2);
      if (traits.ordinaryCap!=null&&['ordinary','firearm'].includes(type)) amount=Math.min(amount,traits.ordinaryCap);
    }
    if (traits.flameWeak && type === 'fire' && amount > 0) amount = Math.ceil(amount * 1.5);
    const damage=Math.floor(amount*(tick>rules.normal?rules.bonusBp:10000)/100);
    hits.push({victim,actor,damage});
    return damage/100;
  }
  function resolve(actor,cast,alive,hits) {
    const skill=cast.skill;
    if (skill.heal) {
      const check = roll(100);
      if (level(check, skill.skill) > 0) {
        const healAmt = dice(skill.heal, actor.mob.db, roll) * 100;
        const gained = Math.min(actor.max - actor.hp, healAmt);
        actor.hp += gained;
        event('heal', {actor: actor.id, target: actor.id, skill: skill.name, amount: gained / 100, hp: actor.hp / 100, isSpell: true});
      } else {
        event('miss', {actor: actor.id, skill: skill.name, isSpell: true});
      }
      return;
    }
    const enemies=alive.filter(x=>x.side!==actor.side);
    const target=enemies.find(x=>x.id===cast.target);
    const targets=skill.area ? areaTargets(skill,actor,cast.aim,enemies)
      : target&&distance(actor,target)<=skill.reach&&visible(actor,target)?[target]:[];
    if (!targets.length) {event('miss',{actor:actor.id,skill:skill.name,isSpell:!!skill.spell});return;}
    for (const enemy of targets) {
      const canDefend=!enemy.hold;
      const counter=enemy.mob.skills[0];
      const fightBack=canDefend&&!skill.ranged&&!skill.area&&!skill.spell&&distance(actor,enemy)<=counter.reach&&counter.skill>=enemy.mob.dodge+10;
      const bonus=enemy.responses>=enemy.mob.attacks&&!skill.ranged&&!skill.spell;
      const first=roll(100);
      const hit=bonus?Math.min(first,roll(100)):first;
      const defense=canDefend?roll(100):null;
      const offenseLevel=level(hit,skill.skill);
      const defenseLevel=canDefend?level(defense,fightBack?counter.skill:enemy.mob.dodge):0;
      if (canDefend) enemy.responses++;
      let damage=0, outcome='miss';
      if (offenseLevel&&(offenseLevel>defenseLevel||(fightBack&&offenseLevel===defenseLevel))) {
        const mode=offenseLevel>=3?'max':'roll';
        let raw=dice(skill.damage,actor.mob.db,roll,mode);
        if (mode==='max'&&skill.impale) raw+=dice(skill.damage.split('+db')[0],'0',roll)-dice(actor.mob.db,'0',roll,'max')+dice(actor.mob.db,'0',roll);
        if (skill.split&&offenseLevel<level(roll(100),enemy.str)) raw=0;
        if (skill.split) raw=Math.floor(raw/targets.length);
        damage=receive(enemy,actor,skill,raw,hits);
        if (skill.grapple&&(!skill.sizeLimited||enemy.max<=actor.max)&&!enemy.hold) {
          enemy.hold={source:actor.id,until:tick+(skill.ticks||80),skill};
          event('control',{actor:actor.id,target:enemy.id,skill:skill.name});
        }
        if (skill.poison&&level(roll(100),enemy.mob.con)<3) damage+=receive(enemy,actor,skill,dice(skill.poison,actor.mob.db,roll),hits,true);
        if (skill.drainPower) {
          const amount=Math.min(enemy.pow,dice(skill.drainPower,'0',roll));
          enemy.pow-=amount;
          event('debuff',{actor:actor.id,target:enemy.id,stat:'pow',amount,remaining:enemy.pow});
        }
        outcome='hit';
      } else if (fightBack&&defenseLevel>offenseLevel) {
        damage=receive(actor,enemy,counter,dice(counter.damage,enemy.mob.db,roll),hits);
        outcome='counter';
      } else if (defenseLevel) outcome='dodge';
      event('attack',{
        actor:actor.id,target:enemy.id,skill:skill.name,hit,defense,skillChance:skill.skill,
        damage,outcome,bonus,isSpell:!!skill.spell,skillType:skill.type||'ordinary',offenseLevel
      });
    }
  }
  function step() {
    if (winner) return;
    tick++;
    const alive=order.filter(p=>p.hp>0);
    const previous=Object.fromEntries(['red','blue'].map(side=>[side,members(side).reduce((n,p)=>n+p.hp,0)/members(side).reduce((n,p)=>n+p.max,0)]));
    const hits=[];
    if (tick===rules.normal+1) event('overtime');
    const roundStart=(tick-1)%ROUND===0;
    for (const unit of alive) {
      if (roundStart) {
        unit.acted=0;unit.responses=0;
        if (tick<=rules.normal&&unit.mob.traits?.regen) unit.hp=Math.min(unit.max,unit.hp+unit.mob.traits.regen*100);
        const cells = footprint(unit);
        if (v2 && cells.some(([cx,cy])=>leylines.has(cy*arenaW+cx))) {
          const maxPow = unit.mob.pow || 0;
          if (unit.spells.length && unit.pow < maxPow) {
            const restored = Math.min(maxPow - unit.pow, 6);
            unit.pow += restored;
            if (restored > 0) event('leyline', {actor: unit.id, amount: restored});
          }
        }
        if (v2 && tick <= rules.normal && cells.some(([cx,cy])=>sanctums.has(cy*arenaW+cx)) && unit.hp < unit.max) {
          const gained = Math.min(unit.max - unit.hp, 200);
          unit.hp += gained;
          if (gained > 0) event('sanctum', {target: unit.id, amount: gained / 100});
        }
        if (v2 && (!unit.mob.traits?.flight || unit.hold)) {
          const haz = cells.map(([cx,cy])=>hazards.get(cy*arenaW+cx)).find(Boolean);
          if (haz) {
            let amt = haz.damage;
            if (unit.mob.traits?.flameHalf && ['fire','electric'].includes(haz.element)) amt = Math.floor(amt / 2);
            const dealt = receive(unit, unit, {name: '地形', type: haz.element}, amt, hits, true);
            if (dealt > 0) event('hazard', {target: unit.id, element: haz.element, damage: dealt});
          }
        }
      }
      if (unit.hold) {
        const captor=alive.find(p=>p.id===unit.hold.source);
        if (!captor||tick>=unit.hold.until||distance(captor,unit)>1) unit.hold=null;
        else if (roundStart) {
          const skill=unit.hold.skill;
          if (level(roll(100),unit.str)>level(roll(100),captor.str)) unit.hold=null;
          else if (skill.dot) {
            const damage=receive(unit,captor,skill,dice(skill.dot,captor.mob.db,roll),hits,true);
            if (skill.drainStrength) unit.str=Math.max(1,unit.str-dice(skill.drainStrength,'0',roll));
            event('dot',{actor:captor.id,target:unit.id,skill:skill.name,damage});
          }
        }
      }
    }
    for (const unit of alive) {
      if (unit.hold) {unit.cast=null;continue;}
      if (unit.cast) {
        if (tick>=unit.cast.at) {resolve(unit,unit.cast,alive,hits);unit.cast=null;}
        continue;
      }
      if (alive.some(p=>p.hold?.source===unit.id&&p.hold.skill.exclusive)) continue;
      const foes=alive.filter(p=>p.side!==unit.side);
      const target=chooseTarget(unit,foes);
      if (!target) {
        const search=unit.lastSeen&&distance(unit,unit.lastSeen)>1 ? unit.lastSeen : {x:unit.side==='red'?Math.ceil(arenaW/2):Math.floor(arenaW/2)-1,y:unit.y};
        unit.preferredReach=1;
        unit.moves+=unit.mob.traits?.flight||unit.mob.mov;
        if (unit.moves>=40) {unit.moves-=40;advance(unit,search,alive);}
        continue;
      }
      unit.target=target.id;
      unit.lastSeen={x:target.x,y:target.y};
      const usable=unit.allSkills.filter(skill=>{
        if ((unit.cooldowns[skill.name]||0)>tick) return false;
        if (skill.cost && unit.pow < skill.cost) return false;
        if (skill.usesRound && unit.acted) return false;
        if (skill.heal) return unit.hp <= unit.max * 0.65;
        return distance(unit,target)<=skill.reach&&visible(unit,target)&&(!skill.drainPower||target.pow>0);
      });
      const destTarget = chooseObjective(unit, target, alive);
      if (destTarget.isObjective && (destTarget.x !== unit.x || destTarget.y !== unit.y)) {
        unit.preferredReach = 0;
        unit.moves += unit.mob.traits?.flight || unit.mob.mov;
        if (unit.moves >= 40) {unit.moves -= 40; advance(unit, destTarget, alive);}
      } else if (usable.length&&unit.acted<unit.mob.attacks) {
        const skill=usable.sort((a,b)=>{
          const desirability=s=>s.heal?4:s.area?areaTargets(s,unit,target,foes).length+(unit.intel>=60?1:0)+(s.spell?0.5:0):s.spell&&target.mob.traits?.ordinaryCap===0?3:s.grapple&&!target.hold?2:1;
          return desirability(b)-desirability(a)||b.reach-a.reach;
        })[0];
        if (skill.cost) unit.pow = Math.max(0, unit.pow - skill.cost);
        unit.acted+=skill.usesRound?unit.mob.attacks:1;
        unit.cooldowns[skill.name]=tick+(skill.cooldown||0);
        const aim = skill.heal ? {x:unit.x,y:unit.y} : {x:target.x,y:target.y};
        unit.cast={skill,target:skill.heal?unit.id:target.id,aim,at:tick+skill.windup};
        if (record) event('cast',{actor:unit.id,target:unit.cast.target,skill:skill.name,aim:unit.cast.aim,area:skill.area||null,at:unit.cast.at,tiles:warningTiles(skill,unit,unit.cast.aim),isSpell:!!skill.spell,skillType:skill.type||'ordinary'});
      } else if (distance(unit,target)>unit.preferredReach||!visible(unit,target)||!unit.allSkills.some(s=>!s.heal&&distance(unit,target)<=s.reach)) {
        const near=unit.allSkills.filter(s=>!s.heal&&(unit.cooldowns[s.name]||0)<=tick&&(!s.cost||unit.pow>=s.cost));
        if (near.length) unit.preferredReach=Math.max(1,...near.map(s=>s.reach));
        unit.moves+=unit.mob.traits?.flight||unit.mob.mov;
        if (unit.moves>=40) {unit.moves-=40;advance(unit,target,alive);}
      } else if (!usable.length&&distance(unit,target)>1) {
        unit.preferredReach=1;
        unit.moves+=unit.mob.traits?.flight||unit.mob.mov;
        if (unit.moves>=40) {unit.moves-=40;advance(unit,target,alive);}
      }
    }
    for (const {victim,actor,damage} of hits) {
      const effective=Math.min(victim.hp,damage);
      victim.hp-=effective;
      if (actor !== victim) actor.damage+=effective;
      telemetry?.hit(victim,actor,effective);
    }
    if (tick>rules.normal) for (const p of pieces) {
      const fractional=p.max*rules.dotBp+(p.overtimeRemainder||0);
      p.hp=Math.max(0,p.hp-Math.floor(fractional/10000));
      p.overtimeRemainder=fractional%10000;
    }
    for (const p of alive) if (!p.hp) {
      telemetry?.down(p.id,tick);
      event('down',{target:p.id});
    }
    const redSurvivors=members('red',true),blueSurvivors=members('blue',true);
    const redAlive=redSurvivors.length,blueAlive=blueSurvivors.length;
    if (redAlive&&blueAlive&&tick<rules.normal+rules.overtime) {
      telemetry?.observeClutch(redSurvivors,blueSurvivors);
      return;
    }
    if (!!redAlive!==!!blueAlive) {
      winner=redAlive?'red':'blue';reason='elimination';
    } else {
      const diff=previous.red-previous.blue;
      const dealt=side=>members(side).reduce((n,p)=>n+p.damage,0)/members(side==='red'?'blue':'red').reduce((n,p)=>n+p.max,0);
      const dealtDiff=dealt('red')-dealt('blue');
      winner=diff?(diff>0?'red':'blue'):dealtDiff?(dealtDiff>0?'red':'blue'):tieSide;
      reason=diff?'hp':dealtDiff?'damage':'seed';
    }
    event('finish',{winner,reason});
  }
  function view() {
    return {
      tick,phase:winner?'finished':tick>rules.normal?'overtime':'battle',winner,reason,arena:arena.id,
      width:arenaW,height:arenaH,
      units:pieces.map(p=>({
        id:p.id,side:p.side,monster:p.mob.id,name:p.mob.name,x:p.x,y:p.y,
        hp:p.hp/100,maxHp:p.max/100,remainingPower:p.pow,maxPower:p.mob.pow||0,
        intel:p.intel,favArena:p.favArena,flying:!!p.mob.traits?.flight,
        large:!!p.mob.traits?.large,isBoss:!!p.mob.traits?.isBoss,controlled:!!p.hold,casting:p.cast?.skill.name||null,
        castingSpell:!!p.cast?.skill?.spell,spells:p.spells.map(s=>s.name)
      })),
      events:events.splice(0)
    };
  }
  return {step,view,statistics:()=>winner&&telemetry?telemetry.finish(tick,winner,arena.id,allowBoss):null,
    get tick(){return tick;},get winner(){return winner;},arena};
}

function power(ids) {
  const pool = roster.allMonsters || roster;
  const mobs=ids.map(id=>pool.find(m=>m.id===id));
  if (mobs.some(m=>!m)) throw Error('怪物编号不存在');
  const values=mobs.map(m=>{
    const attack=m.skills[0];
    const avg=dice(attack.damage,m.db,()=>1,'max')/2+0.5;
    const damage=avg*attack.skill/100*m.attacks;
    const spellBonus=m.traits?.spellcaster?4.5:0;
    return (m.hp*0.65+damage*3+m.armor*2+m.dodge*0.08+m.mov*0.25+m.int*0.04+(m.traits?.regen||0)*2+spellBonus)*(m.traits?.ordinaryCap===0?1.45:m.traits?.ordinaryCap===1?1.25:1);
  });
  const base=values.reduce((n,v)=>n+v,0);
  const front=mobs.filter(m=>m.armor>=3||m.hp>=20).length;
  const support=mobs.filter(m=>m.skills.some(s=>s.ranged||s.area||s.grapple)||m.traits?.spellcaster).length;
  return base*(1+Math.min(front,support,mobs.length-1)*0.035);
}

function odds(red,blue,seed,samples=48,rules=RULES) {
  let wins=0;
  for (let i=0;i<samples;i++) {
    const battle=createBattle(red,blue,seed+'-'+i,rules,false);
    while(!battle.winner) battle.step();
    if (battle.winner==='red') wins++;
  }
  const probability=(wins+2)/(samples+4);
  return {samples,redChance:probability,blueChance:1-probability,
    red:Math.max(100,Math.floor(95/probability)),blue:Math.max(100,Math.floor(95/(1-probability)))};
}

module.exports={WIDTH,HEIGHT,MAX_TEAM_SIZE,MAX_BOSS_TEAM_SIZE,TICK_MS,RULES,LEGACY_RULES:legacy.RULES,ARENAS,MYTHOS_SPELLS,terrain,pickArena,resolveArena,createBattle,power,odds,level,dice};
