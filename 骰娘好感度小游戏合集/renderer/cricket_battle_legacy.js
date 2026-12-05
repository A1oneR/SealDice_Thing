'use strict';

const {createHash} = require('node:crypto');
const roster = require('./cricket_roster_legacy');
const WIDTH = 14, HEIGHT = 8, TICK_MS = 100, ROUND = 20;
const {createTelemetry}=require('./cricket_combat_stats');
const RULES = {version: 2, normal: 600, overtime: 200, dotBp: 50, bonusBp: 15000, spells: true};
const initialSlots = [[2,3],[1,2],[1,5],[2,1],[2,6],[1,0]];
const MAX_TEAM_SIZE = initialSlots.length;
const distance = (a,b) => Math.abs(a.x-b.x) + Math.abs(a.y-b.y);

const ARENAS = [
  {
    id: 'rlyeh-pillars',
    name: '拉莱耶沉没石柱',
    subtitle: '非欧玄武岩柱林与潮湿祭坛',
    trait: '灵脉节点：每轮恢复法力',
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
    subtitle: '斜列黑曜镜壁与双向镜面折跃门',
    trait: '镜面折跃门 + 灵脉节点',
    accent: '#f0b857',
    walls: [[5,1],[5,2],[8,5],[8,6],[4,5],[9,2]],
    leylines: [[6,3],[7,4]],
    hazards: [],
    sanctums: [],
    portals: [[[4,2],[9,5]]]
  },
  {
    id: 'kadath-frost',
    name: '卡达斯寒风裂隙',
    subtitle: '双侧冰岩隘口与刺骨极地冰隙',
    trait: '极寒裂隙(每轮冻伤) + 灵脉节点',
    accent: '#6dc8ff',
    walls: [[6,0],[6,1],[7,6],[7,7],[4,4],[9,3]],
    leylines: [[6,4],[7,3]],
    hazards: [{x:6,y:3,element:'frost',damage:2},{x:7,y:4,element:'frost',damage:2}],
    sanctums: [],
    portals: []
  },
  {
    id: 'yuggoth-spire',
    name: '犹格斯真菌尖塔',
    subtitle: '星际菌丝晶簇与再生治愈孢子池',
    trait: '治愈神龛(每轮回血) + 灵脉节点',
    accent: '#b98cff',
    walls: [[4,1],[4,6],[9,1],[9,6],[6,2],[7,5]],
    leylines: [[5,4],[8,3]],
    hazards: [],
    sanctums: [[6,3],[7,4]],
    portals: []
  },
  {
    id: 'tindalos-angles',
    name: '廷达罗斯锐角迷宫',
    subtitle: '跨维折角屏障与高能时空折跃节点',
    trait: '折角折跃门 + 灵脉节点',
    accent: '#ff7a8a',
    walls: [[3,2],[3,5],[10,2],[10,5],[5,4],[8,3]],
    leylines: [[6,1],[7,6]],
    hazards: [],
    sanctums: [],
    portals: [[[5,1],[8,6]]]
  },
  {
    id: 'ulthar-sanctuary',
    name: '乌撒月夜祭坛',
    subtitle: '月光守护石阵与双侧古神祝福神龛',
    trait: '双治愈神龛 + 中心灵脉',
    accent: '#69e2b0',
    walls: [[4,3],[9,4],[6,0],[7,7]],
    leylines: [[6,3],[7,4]],
    hazards: [],
    sanctums: [[5,2],[8,5]],
    portals: []
  },
  {
    id: 'cthugha-forge',
    name: '克图格亚星焰熔炉',
    subtitle: '活火熔岩喷口与星辰余烬战场',
    trait: '星焰熔岩(每轮灼烧，火弱加伤)',
    accent: '#ff944d',
    walls: [[5,2],[8,5],[6,5],[7,2]],
    leylines: [[4,1],[9,6]],
    hazards: [{x:5,y:4,element:'fire',damage:2},{x:8,y:3,element:'fire',damage:2},{x:6,y:3,element:'fire',damage:2},{x:7,y:4,element:'fire',damage:2}],
    sanctums: [],
    portals: []
  },
  {
    id: 'azathoth-court',
    name: '阿撒托斯混沌宫廷',
    subtitle: '盲目痴愚宫殿：折跃、蚀瘴与神龛并存',
    trait: '折跃门 + 混沌虚空蚀地 + 治愈神龛',
    accent: '#c78cff',
    walls: [[3,1],[3,6],[10,1],[10,6],[6,2],[7,5]],
    leylines: [],
    hazards: [{x:6,y:4,element:'void',damage:2},{x:7,y:3,element:'void',damage:2}],
    sanctums: [[4,4],[9,3]],
    portals: [[[5,3],[8,4]]]
  }
];

const terrain = ARENAS[0].walls;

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
  if (rules?.terrain) {
    return {
      id: rules.arena || 'custom',
      name: rules.arenaName || '定制竞技场',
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
  if (rules?.arena) return ARENAS.find(a => a.id === rules.arena) || ARENAS[0];
  if ((rules?.version || 1) >= 2 && seed) return pickArena(seed);
  return ARENAS[0];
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

function assignSpells(mob, roll, rules) {
  if ((rules?.version || 1) < 2 || rules?.spells === false) return [];
  if (!mob.traits?.spellcaster && (mob.int < 60 || (mob.pow || 0) < 60)) return [];
  const themed = MYTHOS_SPELLS.filter(s => s.theme === mob.traits?.spellTheme);
  const others = MYTHOS_SPELLS.filter(s => s.theme !== mob.traits?.spellTheme);
  const picked = [];
  if (themed.length) picked.push(themed[roll(themed.length) - 1]);
  const secondPool = others.filter(s => !picked.some(p => p.name === s.name));
  if (secondPool.length && (mob.int >= 75 || (mob.pow || 0) >= 85 || !picked.length)) {
    picked.push(secondPool[roll(secondPool.length) - 1]);
  }
  return picked.map(s => ({...s}));
}

function createBattle(red,blue,seed,rules=RULES,record=true,collectStats=record) {
  if (![red,blue].every(side=>Array.isArray(side)&&side.length>=1&&side.length<=MAX_TEAM_SIZE)) throw Error(`双方各需 1–${MAX_TEAM_SIZE} 个出战单位`);
  const roll = rng(seed);
  const arena = resolveArena(rules, seed);
  const v2 = (rules?.version || 1) >= 2;
  const walls = new Set(arena.walls.map(([x,y]) => y * WIDTH + x));
  const leylines = new Set(v2 ? (arena.leylines || []).map(([x,y]) => y * WIDTH + x) : []);
  const sanctums = new Set(v2 ? (arena.sanctums || []).map(([x,y]) => y * WIDTH + x) : []);
  const hazards = new Map(v2 ? (arena.hazards || []).map(h => [h.y * WIDTH + h.x, h]) : []);
  const portalMap = new Map();
  if (v2) {
    for (const [a, b] of arena.portals || []) {
      portalMap.set(a[1] * WIDTH + a[0], b);
      portalMap.set(b[1] * WIDTH + b[0], a);
    }
  }

  function visible(a,b) {
    const dx=b.x-a.x, dy=b.y-a.y, n=Math.max(Math.abs(dx),Math.abs(dy));
    for (let i=1;i<n;i++) if (walls.has(Math.round(a.y+i*dy/n)*WIDTH+Math.round(a.x+i*dx/n))) return false;
    return true;
  }

  function advance(unit,target,units) {
    const blocked = new Set(units.filter(x=>x!==unit&&x.hp>0).flatMap(x=>footprint(x).map(([a,b])=>b*WIDTH+a)));
    const baseFits = (x,y) => footprint(unit,x,y).every(([a,b])=>a>=0&&a<WIDTH&&b>=0&&b<HEIGHT&&!blocked.has(b*WIDTH+a)&&!walls.has(b*WIDTH+a));
    const searchStep = avoidHazards => {
      const fits = (x,y) => baseFits(x,y) && (!avoidHazards || !footprint(unit,x,y).some(([a,b])=>hazards.has(b*WIDTH+a)));
      const start = {x:unit.x,y:unit.y,step:null};
      const queue = [start], visited = new Set([unit.y*WIDTH+unit.x]);
      let best = start;
      const reach = unit.preferredReach || 1;
      for (let i=0;i<queue.length;i++) {
        const p=queue[i];
        if (distance(p,target)<distance(best,target)) best=p;
        if (p.step&&distance(p,target)<=reach&&visible(p,target)) {best=p;break;}
        for (const [dx,dy] of [[unit.side==='red'?1:-1,0],[0,-1],[0,1],[unit.side==='red'?-1:1,0]]) {
          const x=p.x+dx,y=p.y+dy,key=y*WIDTH+x;
          if (!visited.has(key)&&fits(x,y)) {
            visited.add(key);
            queue.push({x,y,step:p.step||{x,y}});
          }
        }
      }
      return best.step;
    };
    const chosen = (hazards.size ? searchStep(true) : null) || searchStep(false);
    if (chosen) {
      Object.assign(unit, chosen);
      if (portalMap.size && (unit.portalCd || 0) <= tick) {
        const dest = portalMap.get(unit.y * WIDTH + unit.x);
        if (dest && baseFits(dest[0], dest[1])) {
          const from = [unit.x, unit.y];
          unit.x = dest[0];
          unit.y = dest[1];
          unit.portalCd = tick + 30;
          event('portal', {actor: unit.id, from, to: [dest[0], dest[1]]});
        }
      }
    }
  }

  function chooseTarget(unit,enemies) {
    const visibleEnemies=enemies.filter(enemy=>visible(unit,enemy));
    if (!visibleEnemies.length) return null;
    const choices=visibleEnemies;
    const current=choices.find(enemy=>enemy.id===unit.target);
    if (current&&unit.mob.int<45) return current;
    const score = enemy => -distance(unit,enemy)*3+(enemy===current?3:0)
      +(unit.mob.int>=45?(1-enemy.hp/enemy.max)*8:0)
      +(unit.mob.int>=75 ? enemy.mob.attacks*2+(enemy.cast?3:0)-(enemy.mob.armor||0) : 0);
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
    const cells=Array.from({length:WIDTH*HEIGHT},(_,i)=>({x:i%WIDTH,y:Math.floor(i/WIDTH)}))
      .filter(({x,y})=>!walls.has(y*WIDTH+x));
    return areaTargets({...skill,cap:cells.length},origin,aim,cells).map(cell=>[cell.x,cell.y]);
  }

  const pieces = [red,blue].flatMap((ids,index)=>ids.map((entry,i)=>{
    const mob=typeof entry==='object'?entry:roster.find(x=>x.id===entry);
    if (!mob) throw Error('怪物编号不存在');
    const [x,y]=initialSlots[i];
    const spells = assignSpells(mob, roll, rules);
    const allSkills = [...mob.skills, ...spells];
    return {
      id:(index?'B':'R')+(i+1),side:index?'blue':'red',x:index?WIDTH-1-x:x,y,mob,
      spells,allSkills,
      hp:mob.hp*100,max:mob.hp*100,str:mob.str,pow:mob.pow||0,
      damage:0,moves:0,acted:0,responses:0,initiative:roll(1e6),cooldowns:{},portalCd:0,hold:null,cast:null,target:null,
      preferredReach:Math.max(1,...allSkills.filter(s=>s.reach>0).map(s=>s.reach))
    };
  }));
  // Large units reserve a second row on spawn. Spread the team into free cells.
  const used=new Set(walls);
  for (const p of pieces) {
    const rows=Array.from({length:HEIGHT},(_,offset)=>(p.y+offset)%HEIGHT);
    const freeRow=rows.find(y=>footprint(p,p.x,y).every(([x,row])=>row<HEIGHT&&!used.has(row*WIDTH+x)));
    if (freeRow===undefined) throw Error('出生区没有可用站位');
    p.y=freeRow;
    for (const [x,y] of footprint(p)) used.add(y*WIDTH+x);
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
        if (v2 && cells.some(([cx,cy])=>leylines.has(cy*WIDTH+cx))) {
          const maxPow = unit.mob.pow || 0;
          if (unit.spells.length && unit.pow < maxPow) {
            const restored = Math.min(maxPow - unit.pow, 6);
            unit.pow += restored;
            if (restored > 0) event('leyline', {actor: unit.id, amount: restored});
          }
        }
        if (v2 && tick <= rules.normal && cells.some(([cx,cy])=>sanctums.has(cy*WIDTH+cx)) && unit.hp < unit.max) {
          const gained = Math.min(unit.max - unit.hp, 200);
          unit.hp += gained;
          if (gained > 0) event('sanctum', {target: unit.id, amount: gained / 100});
        }
        if (v2) {
          const haz = cells.map(([cx,cy])=>hazards.get(cy*WIDTH+cx)).find(Boolean);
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
        const search=unit.lastSeen&&distance(unit,unit.lastSeen)>1 ? unit.lastSeen : {x:unit.side==='red'?7:6,y:unit.y};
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
      if (usable.length&&unit.acted<unit.mob.attacks) {
        const skill=usable.sort((a,b)=>{
          const desirability=s=>s.heal?4:s.area?areaTargets(s,unit,target,foes).length+(unit.mob.int>=60?1:0)+(s.spell?0.5:0):s.spell&&target.mob.traits?.ordinaryCap===0?3:s.grapple&&!target.hold?2:1;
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
        unit.moves+=unit.mob.mov;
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
      units:pieces.map(p=>({
        id:p.id,side:p.side,monster:p.mob.id,name:p.mob.name,x:p.x,y:p.y,
        hp:p.hp/100,maxHp:p.max/100,remainingPower:p.pow,maxPower:p.mob.pow||0,
        large:!!p.mob.traits?.large,controlled:!!p.hold,casting:p.cast?.skill.name||null,
        castingSpell:!!p.cast?.skill?.spell,spells:p.spells.map(s=>s.name)
      })),
      events:events.splice(0)
    };
  }
  return {step,view,statistics:()=>winner&&telemetry?telemetry.finish(tick,winner,arena.id):null,
    get tick(){return tick;},get winner(){return winner;},arena};
}

function power(ids) {
  const mobs=ids.map(id=>roster.find(m=>m.id===id));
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

module.exports={WIDTH,HEIGHT,MAX_TEAM_SIZE,TICK_MS,RULES,ARENAS,MYTHOS_SPELLS,terrain,pickArena,resolveArena,createBattle,power,odds,level,dice};
