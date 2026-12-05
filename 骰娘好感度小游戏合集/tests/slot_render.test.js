'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
let canvasApi;
try { canvasApi = require('../renderer/node_modules/@napi-rs/canvas'); }
catch (e) { canvasApi = require('../renderer/node_modules/canvas'); }
const { createCanvas } = canvasApi;

const {
  normalizeSlotScene,
  drawSlotSymbol,
  drawSlotFrame,
  renderSlotGif,
  renderView
} = require('../renderer/server');

test('老虎机渲染器: normalizeSlotScene 结构归一化与防御校验', () => {
  const normalized = normalizeSlotScene({
    playerName: '测试员',
    bet: 100,
    lineBet: 5,
    grid: [
      ['STATUE', 'WILD', 'POTION', 'EYE', 'PARCHMENT']
    ],
    winLines: [
      { lineIndex: 1, symbol: 'STATUE', count: 3, multiplier: 50, payout: 250, positions: [[0,1],[1,1],[2,1]] }
    ]
  });

  assert.ok(normalized, '应返回有效对象');
  assert.strictEqual(normalized.playerName, '测试员');
  assert.strictEqual(normalized.bet, 100);
  assert.strictEqual(normalized.lineBet, 5);
  assert.strictEqual(normalized.grid.length, 3, '应自动填充为3行');
  assert.strictEqual(normalized.grid[0].length, 5, '每行应为5列');
  assert.strictEqual(normalized.winLines.length, 1);
  assert.strictEqual(normalized.winLines[0].symbol, 'STATUE');
});

test('老虎机渲染器: 9种专属克苏鲁符号矢量绘制无异常', () => {
  const canvas = createCanvas(300, 300);
  const ctx = canvas.getContext('2d');
  const symbols = ['PARCHMENT', 'REVOLVER', 'POTION', 'ELDER_SIGN', 'EYE', 'NECRONOMICON', 'STATUE', 'WILD', 'SCATTER'];

  for (const sym of symbols) {
    ctx.clearRect(0, 0, 300, 300);
    assert.doesNotThrow(() => {
      drawSlotSymbol(ctx, sym, 150, 150, 80, false);
      drawSlotSymbol(ctx, sym, 150, 150, 80, true);
    }, `符号 ${sym} 绘制应无异常`);
  }
});

test('老虎机渲染器: 单帧画面绘制 (drawSlotFrame)', () => {
  const canvas = createCanvas(1200, 900);
  const ctx = canvas.getContext('2d');
  const table = normalizeSlotScene({
    playerName: '调查员',
    bet: 200,
    lineBet: 10,
    totalPayout: 2000,
    grid: [
      ['STATUE', 'STATUE', 'STATUE', 'WILD', 'PARCHMENT'],
      ['POTION', 'POTION', 'POTION', 'REVOLVER', 'ELDER_SIGN'],
      ['SCATTER', 'EYE', 'SCATTER', 'NECRONOMICON', 'SCATTER']
    ],
    winLines: [
      { lineIndex: 2, lineName: '顶部横线', symbol: 'STATUE', count: 4, multiplier: 200, payout: 2000, positions: [[0,0],[1,0],[2,0],[3,0]] }
    ],
    scatters: [[0,2], [2,2], [4,2]],
    freeSpins: { triggered: true, count: 5, multiplier: 2, instantPay: 400, totalWon: 400 }
  });

  // 测试不同帧状态 (高速转动帧、定格帧、终局结算帧)
  assert.doesNotThrow(() => drawSlotFrame(ctx, table, 1, false), 'Frame 1 (全速旋转) 绘制无异常');
  assert.doesNotThrow(() => drawSlotFrame(ctx, table, 5, false), 'Frame 5 (逐列定格) 绘制无异常');
  assert.doesNotThrow(() => drawSlotFrame(ctx, table, 10, false), 'Frame 10 (中奖连线高亮) 绘制无异常');
  assert.doesNotThrow(() => drawSlotFrame(ctx, table, 12, true), 'Frame 12 (最终定格) 绘制无异常');

  const buf = canvas.toBuffer('image/png');
  assert.ok(buf.length > 5000, '生成的PNG应为非空有效图像');
});

test('老虎机渲染器: 12帧动态GIF生成与尾帧300秒(30000cs)超长定格验证', () => {
  const table = normalizeSlotScene({
    playerName: '调查员',
    bet: 100,
    lineBet: 5,
    totalPayout: 1000,
    grid: [
      ['STATUE', 'STATUE', 'STATUE', 'WILD', 'PARCHMENT'],
      ['POTION', 'POTION', 'POTION', 'REVOLVER', 'ELDER_SIGN'],
      ['SCATTER', 'EYE', 'SCATTER', 'NECRONOMICON', 'SCATTER']
    ],
    winLines: [
      { lineIndex: 2, lineName: '顶部横线', symbol: 'STATUE', count: 4, multiplier: 200, payout: 1000, positions: [[0,0],[1,0],[2,0],[3,0]] }
    ]
  });

  const gifBuffer = renderSlotGif(table);
  assert.ok(Buffer.isBuffer(gifBuffer), '应返回Buffer');
  assert.strictEqual(gifBuffer.slice(0, 6).toString('ascii'), 'GIF89a', '应为标准GIF89a格式头部');
  assert.strictEqual(gifBuffer[gifBuffer.length - 1], 0x3b, '结尾应为GIF文件结束符0x3b');

  // 解析帧中的 GCE 延迟信息
  // GCE 格式: 0x21 0xF9 0x04 packed delayLow delayHigh ...
  const delays = [];
  for (let i = 0; i < gifBuffer.length - 8; i++) {
    if (gifBuffer[i] === 0x21 && gifBuffer[i + 1] === 0xf9 && gifBuffer[i + 2] === 0x04) {
      const delay = gifBuffer.readUInt16LE(i + 4);
      delays.push(delay);
    }
  }

  assert.strictEqual(delays.length, 12, 'GIF应恰好包含12帧');
  // 验证最后一帧超长延迟 (30000cs = 300秒 = 5分钟)
  assert.strictEqual(delays[11], 30000, '最后一帧延迟应严格为 30000cs (300秒)');
});

test('老虎机渲染器: renderView 统一调度接口支持 GIF 动态输出与静态降级', async () => {
  const viewGif = {
    kind: 'slot',
    slotScene: {
      playerName: '调查员',
      bet: 20,
      lineBet: 1,
      totalPayout: 50,
      grid: [
        ['PARCHMENT', 'PARCHMENT', 'PARCHMENT', 'REVOLVER', 'POTION'],
        ['EYE', 'ELDER_SIGN', 'STATUE', 'WILD', 'NECRONOMICON'],
        ['SCATTER', 'SCATTER', 'REVOLVER', 'POTION', 'PARCHMENT']
      ],
      winLines: []
    }
  };

  const renderedGif = await renderView(viewGif);
  assert.ok(renderedGif && renderedGif.buffer, '应返回带buffer的对象');
  assert.strictEqual(renderedGif.mime, 'image/gif', '默认应返回 image/gif MIME类型');
  assert.strictEqual(renderedGif.buffer.slice(0, 6).toString('ascii'), 'GIF89a');

  // 静态模式 (view.static = true 或 slotScene.static = true)
  const viewStatic = {
    kind: 'slot',
    slotScene: {
      playerName: '静态调查员',
      bet: 20,
      static: true,
      grid: [
        ['PARCHMENT', 'PARCHMENT', 'PARCHMENT', 'REVOLVER', 'POTION'],
        ['EYE', 'ELDER_SIGN', 'STATUE', 'WILD', 'NECRONOMICON'],
        ['SCATTER', 'SCATTER', 'REVOLVER', 'POTION', 'PARCHMENT']
      ],
      winLines: []
    }
  };

  const renderedStatic = await renderView(viewStatic);
  assert.ok(Buffer.isBuffer(renderedStatic), '静态模式应直接返回PNG Buffer');
  assert.strictEqual(renderedStatic.slice(1, 4).toString('ascii'), 'PNG', '应为PNG魔数');
});
