'use strict';

const {parentPort, workerData} = require('node:worker_threads');
const {createCanvas} = require('@napi-rs/canvas');
const {GifEncoder} = require('./gif-encoder');

const PALETTES = {
  'rlyeh-pillars': { floorA: '#0c1118', floorB: '#101722', grid: '#1e2836', wall: '#2c394b', ley: '#4cc9a0' },
  'carcosa-mirror': { floorA: '#120f1a', floorB: '#171323', grid: '#29213c', wall: '#3c2e54', ley: '#f0b857' },
  'kadath-frost': { floorA: '#0b131c', floorB: '#101b27', grid: '#1e3042', wall: '#2b4760', ley: '#6dc8ff' },
  'yuggoth-spire': { floorA: '#110e19', floorB: '#171323', grid: '#29203a', wall: '#3b2b55', ley: '#b98cff' },
  'tindalos-angles': { floorA: '#140c12', floorB: '#1c1019', grid: '#331f2d', wall: '#4a2b40', ley: '#ff7a8a' },
  'ulthar-sanctuary': { floorA: '#0a1214', floorB: '#0e191c', grid: '#1b2e33', wall: '#28424a', ley: '#69e2b0' },
  'cthugha-forge': { floorA: '#140c0a', floorB: '#1b110d', grid: '#332018', wall: '#4a2e22', ley: '#ff944d' },
  'azathoth-court': { floorA: '#0f0b17', floorB: '#161022', grid: '#2b1e3f', wall: '#3e2c5c', ley: '#c78cff' },
  'innsmouth-reef': { floorA: '#091315', floorB: '#0d1b1e', grid: '#172d32', wall: '#223e44', ley: '#5de0c8' }
};

function render({frames, events, round, width: mapW = 14, height: mapH = 8, terrain, leylines = [], hazards = [], sanctums = [], portals = [], arena = null}) {
  const width = 680, height = 440;
  const cell = Math.floor(Math.min(620 / mapW, 336 / mapH));
  const ox = Math.floor((width - mapW * cell) / 2);
  const oy = 48 + Math.floor((344 - mapH * cell) / 2);
  const ctx = createCanvas(width, height).getContext('2d');
  const gif = new GifEncoder(width, height, {deltaFrames: true});
  const colors = {red: '#ff6b6b', blue: '#57c1ff'};
  const pal = PALETTES[arena?.id] || PALETTES['rlyeh-pillars'];
  const last = frames.at(-1);
  const important = new Set(events.filter(e => ['down', 'overtime', 'control', 'finish', 'heal', 'portal', 'flight'].includes(e.type)).map(e => e.tick));
  const interval = Math.max(5, Math.ceil(last.tick / 40));
  const picked = frames.filter((frame, index) => index === 0 || frame === last || important.has(frame.tick) || Math.floor(frames[index - 1].tick / interval) !== Math.floor(frame.tick / interval)).slice(0, 66);
  if (picked.at(-1) !== last) picked.push(last);
  gif.setRepeat(-1);

  function text(value, x, y, size, color = '#f4f4f6', align = 'left') {
    ctx.font = '600 ' + size + 'px "Microsoft YaHei", sans-serif';
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(value, x, y);
  }

  function unitCenter(u) {
    return [ox + (u.x + 0.5) * cell, oy + (u.y + (u.large ? 1 : 0.5)) * cell];
  }

  picked.forEach((frame, index) => {
    const prevTick = index > 0 ? picked[index - 1].tick : -1;
    ctx.fillStyle = '#07080a';
    ctx.fillRect(0, 0, width, height);

    // Header
    const title = '赛博斗蛐蛐 · 第 ' + round.index + ' 回合' + (arena?.name ? ' · ' + arena.name : '');
    text(title, 20, 26, 17, '#f4f4f6');
    const redAlive = frame.units.filter(u => u.side === 'red' && u.hp > 0).length;
    const blueAlive = frame.units.filter(u => u.side === 'blue' && u.hp > 0).length;
    text('红 ' + redAlive + '  VS  蓝 ' + blueAlive + '   ' + (frame.tick / 10).toFixed(1) + 's', width - 20, 26, 15, '#cfd4de', 'right');
    ctx.fillStyle = '#232834';
    ctx.fillRect(20, 38, width - 40, 1);

    // Checkerboard floor
    for (let y = 0; y < mapH; y++) {
      for (let x = 0; x < mapW; x++) {
        ctx.fillStyle = (x + y) % 2 === 0 ? pal.floorA : pal.floorB;
        ctx.fillRect(ox + x * cell, oy + y * cell, cell, cell);
      }
    }
    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = 1;
    for (let y = 0; y <= mapH; y++) {
      ctx.beginPath(); ctx.moveTo(ox, oy + y * cell); ctx.lineTo(ox + mapW * cell, oy + y * cell); ctx.stroke();
    }
    for (let x = 0; x <= mapW; x++) {
      ctx.beginPath(); ctx.moveTo(ox + x * cell, oy); ctx.lineTo(ox + x * cell, oy + mapH * cell); ctx.stroke();
    }

    // Leylines
    for (const [lx, ly] of leylines) {
      const cx = ox + (lx + 0.5) * cell, cy = oy + (ly + 0.5) * cell;
      ctx.strokeStyle = pal.ley;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 12); ctx.lineTo(cx + 12, cy); ctx.lineTo(cx, cy + 12); ctx.lineTo(cx - 12, cy); ctx.closePath();
      ctx.stroke();
    }

    // Sanctums
    for (const [sx, sy] of sanctums) {
      ctx.fillStyle = 'rgba(89, 212, 153, 0.22)';
      ctx.fillRect(ox + sx * cell + 5, oy + sy * cell + 5, cell - 10, cell - 10);
      ctx.strokeStyle = '#59d499';
      ctx.strokeRect(ox + sx * cell + 5, oy + sy * cell + 5, cell - 10, cell - 10);
    }

    // Hazards
    for (const haz of hazards) {
      ctx.fillStyle = haz.element === 'fire' ? 'rgba(255,122,77,0.28)' : haz.element === 'frost' ? 'rgba(109,200,255,0.25)' : 'rgba(199,140,255,0.28)';
      ctx.fillRect(ox + haz.x * cell + 4, oy + haz.y * cell + 4, cell - 8, cell - 8);
    }

    // Portals
    for (const [a, b] of portals) {
      for (const [px, py] of [a, b]) {
        ctx.strokeStyle = '#6dc8ff';
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(ox + (px + 0.5) * cell, oy + (py + 0.5) * cell, 11, 0, Math.PI * 2); ctx.stroke();
      }
    }

    // Obstacles
    ctx.fillStyle = pal.wall;
    for (const [wx, wy] of terrain) {
      ctx.fillRect(ox + wx * cell + 3, oy + wy * cell + 3, cell - 6, cell - 6);
    }

    // Active AoE warnings
    const activeWarnings = events.filter(e => e.type === 'cast' && e.tiles?.length && e.tick <= frame.tick && e.at > frame.tick);
    for (const w of activeWarnings) {
      ctx.fillStyle = w.actor.startsWith('R') ? 'rgba(255,107,107,0.28)' : 'rgba(87,193,255,0.28)';
      for (const [wx, wy] of w.tiles) {
        ctx.fillRect(ox + wx * cell + 2, oy + wy * cell + 2, cell - 4, cell - 4);
      }
    }

    // Units
    for (const unit of frame.units) {
      const x = ox + unit.x * cell + 4;
      const y = oy + unit.y * cell + 3;
      const w = cell - 8;
      const h = unit.large ? cell * 2 - 12 : cell - 11;
      ctx.globalAlpha = unit.hp > 0 ? 1 : 0.25;
      ctx.fillStyle = unit.side === 'red' ? '#2c161a' : '#132333';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = colors[unit.side];
      ctx.lineWidth = unit.casting ? 2 : 1.5;
      ctx.strokeRect(x, y, w, h);

      text(unit.id, x + 3, y + 10, 9, colors[unit.side]);
      text(unit.name.slice(0, 3), x + w / 2, y + (unit.large ? 36 : 22), 10, '#f4f4f6', 'center');
      if (unit.hp > 0 && (unit.controlled || unit.casting)) {
        text(unit.controlled ? '控' : '咏', x + w - 3, y + 10, 9, '#dfc7ff', 'right');
      }

      const barY = oy + unit.y * cell + (unit.large ? cell * 2 - 7 : cell - 6);
      ctx.fillStyle = '#18202c';
      ctx.fillRect(x, barY, w, 4);
      ctx.fillStyle = colors[unit.side];
      ctx.fillRect(x, barY, w * Math.max(0, unit.hp / Math.max(1, unit.maxHp)), 4);
      ctx.globalAlpha = 1;
    }

    // Attack beams between prevTick and frame.tick
    const stepAttacks = events.filter(e => e.type === 'attack' && e.tick > prevTick && e.tick <= frame.tick).slice(-3);
    for (const atk of stepAttacks) {
      const a = frame.units.find(u => u.id === atk.actor);
      const t = frame.units.find(u => u.id === atk.target);
      if (!a || !t) continue;
      const [ax, ay] = unitCenter(a);
      const [tx, ty] = unitCenter(t);
      ctx.strokeStyle = atk.isSpell ? '#c799ff' : colors[a.side];
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(tx, ty); ctx.stroke();
    }

    // Bottom ticker
    ctx.fillStyle = '#0d1016';
    ctx.fillRect(0, 400, width, 40);
    ctx.fillStyle = '#232834';
    ctx.fillRect(0, 400, width, 1);

    const recent = events.filter(e => e.tick <= frame.tick && ['attack', 'heal', 'sanctum', 'hazard', 'portal', 'flight', 'control', 'down'].includes(e.type)).at(-1);
    let line = '红蓝双方正在跨维赛场交锋';
    let lineColor = '#f4f4f6';
    if (frame.winner) {
      line = (frame.winner === 'red' ? '红方获胜' : '蓝方获胜') + ' · 本回合已结算';
      lineColor = colors[frame.winner];
    } else if (frame.phase === 'overtime') {
      line = '超时决胜阶段 · 持续流失生命 · 全伤害 ×1.5';
      lineColor = '#f5b942';
    } else if (recent) {
      if (recent.type === 'attack') {
        const dmg = recent.damage ? recent.damage + ' 伤害' : recent.outcome === 'dodge' ? '闪避' : '未命中';
        line = recent.actor + ' → ' + recent.target + ' · ' + recent.skill + ' · ' + dmg;
        lineColor = recent.isSpell ? '#dfc7ff' : '#f4f4f6';
      } else if (recent.type === 'heal' || recent.type === 'sanctum') {
        line = recent.target + ' 恢复 ' + recent.amount + ' 生命';
        lineColor = '#59d499';
      } else if (recent.type === 'hazard') {
        line = recent.target + ' 触发危险地形受 ' + recent.damage + ' 伤害';
        lineColor = '#ff944d';
      } else if (recent.type === 'portal') {
        line = recent.actor + ' 穿过跨维折跃门';
        lineColor = '#6dc8ff';
      } else if (recent.type === 'flight') {
        line = recent.actor + ' 凌空飞越地形障碍';
        lineColor = '#9adbc8';
      } else if (recent.type === 'control') {
        line = recent.actor + ' 用 ' + recent.skill + ' 控制 ' + recent.target;
        lineColor = '#6dc8ff';
      } else if (recent.type === 'down') {
        line = recent.target + ' 已倒下';
      }
    }
    text(line, 20, 426, 15, lineColor);

    const next = picked[index + 1];
    gif.addFrame(ctx, next ? Math.max(18, Math.min(85, (next.tick - frame.tick) * 4)) : 260);
  });

  return gif.finish();
}

if (parentPort) parentPort.postMessage(render(workerData));
module.exports = render;
