'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const {
  renderView,
  normalizeCthulhudleScene,
  drawCthulhudleScene
} = require('../renderer/server.js');

test('克一把渲染器: normalizeCthulhudleScene 结构归一化与防御校验', () => {
  const empty = normalizeCthulhudleScene(null);
  assert.strictEqual(empty, null);

  const normalized = normalizeCthulhudleScene({
    mode: 'single',
    maxGuesses: 8,
    status: 'playing',
    guesses: [
      {
        name: { text: '深潜者', match: 'gray', arrow: 'none' },
        category: { text: '下级仆从种族', match: 'yellow', arrow: 'none' },
        siz: { text: '82', match: 'gray', arrow: 'up' },
        db: { text: '+1D4', match: 'gray', arrow: 'up' },
        sc: { text: '0/1D6', match: 'gray', arrow: 'up' },
        mov: { text: '8', match: 'gray', arrow: 'up' },
        isWin: false
      }
    ],
    lastAction: '已记录猜测'
  });

  assert.strictEqual(normalized.mode, 'single');
  assert.strictEqual(normalized.maxGuesses, 8);
  assert.strictEqual(normalized.status, 'playing');
  assert.strictEqual(normalized.guesses.length, 1);
  assert.strictEqual(normalized.guesses[0].name.text, '深潜者');
  assert.strictEqual(normalized.guesses[0].category.match, 'yellow');
  assert.strictEqual(normalized.guesses[0].siz.arrow, 'up');
});

test('克一把渲染器: 单人进行中画面渲染', async () => {
  const view = {
    kind: 'cthulhudle',
    title: '克一把 · 克苏鲁神话猜猜乐',
    cthulhudleScene: {
      mode: 'single',
      maxGuesses: 8,
      status: 'playing',
      isWin: false,
      guesses: [
        {
          name: { text: '深潜者', match: 'gray', arrow: 'none' },
          category: { text: '下级仆从种族', match: 'yellow', arrow: 'none' },
          siz: { text: '82', match: 'gray', arrow: 'up' },
          db: { text: '+1D4', match: 'gray', arrow: 'up' },
          sc: { text: '0/1D6', match: 'gray', arrow: 'up' },
          mov: { text: '8', match: 'gray', arrow: 'up' }
        },
        {
          name: { text: '修格斯', match: 'gray', arrow: 'none' },
          category: { text: '上级仆从种族', match: 'green', arrow: 'none' },
          siz: { text: '420', match: 'gray', arrow: 'up' },
          db: { text: '+8D6', match: 'gray', arrow: 'up' },
          sc: { text: '1D6/1D20', match: 'gray', arrow: 'up' },
          mov: { text: '10', match: 'gray', arrow: 'up' }
        }
      ],
      lastAction: '已记录【修格斯】反馈'
    }
  };

  const buf = await renderView(view);
  assert.ok(Buffer.isBuffer(buf), '应该输出 Buffer 图像');
  assert.ok(buf.length > 5000, 'PNG 大小应大于 5KB');
  assert.strictEqual(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', '输出应为合法 PNG 头');
});

test('克一把渲染器: 胜利与失败结算画面渲染', async () => {
  // 1. 胜利画面
  const winView = {
    kind: 'cthulhudle',
    title: '克一把 · 克苏鲁神话猜猜乐',
    cthulhudleScene: {
      mode: 'single',
      maxGuesses: 8,
      status: 'finished',
      isWin: true,
      targetName: '克苏鲁星之眷族',
      targetCategory: '上级仆从种族',
      rewardCoins: 50,
      guesses: [
        {
          name: { text: '克苏鲁星之眷族', match: 'green', arrow: 'none' },
          category: { text: '上级仆从种族', match: 'green', arrow: 'none' },
          siz: { text: '1050', match: 'green', arrow: 'none' },
          db: { text: '+21D6', match: 'green', arrow: 'none' },
          sc: { text: '1D10/1D100', match: 'green', arrow: 'none' },
          mov: { text: '24', match: 'green', arrow: 'none' }
        }
      ]
    }
  };
  const winBuf = await renderView(winView);
  assert.ok(Buffer.isBuffer(winBuf) && winBuf.length > 5000);

  // 2. 失败画面（8次耗尽）
  const loseView = {
    kind: 'cthulhudle',
    title: '克一把 · 克苏鲁神话猜猜乐',
    cthulhudleScene: {
      mode: 'multi',
      maxGuesses: 8,
      status: 'finished',
      isWin: false,
      targetName: '深潜者',
      targetCategory: '下级仆从种族',
      penaltyCoins: 20,
      guesses: Array(8).fill(null).map((_, i) => ({
        name: { text: '实体' + (i + 1), match: 'gray', arrow: 'none' },
        category: { text: '外神', match: 'gray', arrow: 'none' },
        siz: { text: '100', match: 'gray', arrow: 'down' },
        db: { text: '+1D6', match: 'gray', arrow: 'down' },
        sc: { text: '1/1D10', match: 'gray', arrow: 'down' },
        mov: { text: '12', match: 'gray', arrow: 'down' }
      }))
    }
  };
  const loseBuf = await renderView(loseView);
  assert.ok(Buffer.isBuffer(loseBuf) && loseBuf.length > 5000);
});

test('克一把渲染器: 候选词条消歧与勘误提示状态画面渲染', async () => {
  // 1. 多候选消歧
  const multiChoicesView = {
    kind: 'cthulhudle',
    title: '克一把 · 克苏鲁神话猜猜乐',
    cthulhudleScene: {
      mode: 'single',
      maxGuesses: 8,
      status: 'playing',
      isWin: false,
      guesses: [],
      pendingChoices: ['克苏鲁星之眷族', '绿渊眷族', '哈斯塔之眷族', '欧图伊格的眷族'],
      pendingType: 'multiple',
      lastAction: '检索“眷族”，匹配到 4 个候选词条。'
    }
  };
  const buf1 = await renderView(multiChoicesView);
  assert.ok(Buffer.isBuffer(buf1) && buf1.length > 5000);

  // 2. 单项勘误建议
  const typoView = {
    kind: 'cthulhudle',
    title: '克一把 · 克苏鲁神话猜猜乐',
    cthulhudleScene: {
      mode: 'single',
      maxGuesses: 8,
      status: 'playing',
      isWin: false,
      guesses: [],
      pendingChoices: ['深潜者'],
      pendingType: 'typo',
      lastAction: '输入“深潜着”，可能是想猜【深潜者】。'
    }
  };
  const buf2 = await renderView(typoView);
  assert.ok(Buffer.isBuffer(buf2) && buf2.length > 5000);
});
