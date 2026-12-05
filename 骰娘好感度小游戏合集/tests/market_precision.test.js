'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '..', '骰娘好感度小游戏合集2.js'), 'utf8');
const code = source.slice(source.indexOf('  function simulatePriceStep('), source.indexOf('  function findMarketProduct('));
const clone = value => JSON.parse(JSON.stringify(value));
function harness(news = false) {
  let stored = { lastEpoch: 100, estateIndex: 1, cropPrices: { wheat: 1 }, animalPrices: { chicken: 1 } };
  const context = vm.createContext({
    CROPS_DEF: [{ id: 'wheat', productName: '优质小麦', baseProductPrice: 6 }],
    ANIMALS_DEF: [{ id: 'chicken', productName: '鸡蛋', baseProductPrice: 6 }],
    jsonGet: () => clone(stored), jsonSet: (key, value) => { stored = clone(value); },
    getAllPlayersInventory: () => ({}),
    createEstatePrng: () => { let call = 0; return () => {
      call++;
      if (call <= 3) return 0.6;
      if (call === 4) return news ? 0.3 : 0; // 一个新闻或没有新闻
      if (call === 5) return 2.5 / 82; // 小麦利好
      return 0.5;
    }; }
  });
  vm.runInContext(code, context);
  return { context, state: () => clone(stored), step: epoch => context.getMarketState(epoch * 1800000) };
}
test('小麦无事件时累积小数涨幅，旧存档迁移并保持整数报价', () => {
  const h = harness();
  const first = h.step(101);
  assert.equal(first.cropPrices.wheat, 1);
  assert.ok(h.state().cropPrecisePrices.wheat > 1);
  const saved = h.state();
  h.step(101);
  assert.deepEqual(h.state(), saved, '同一期查看不能重复推进');
  let view;
  for (let epoch = 102; epoch <= 104; epoch++) view = h.step(epoch);
  assert.ok(view.cropPrices.wheat >= 2);
  assert.ok(view.animalPrices.chicken >= 2);
  assert.equal(view.breakingNews.length, 0);
  assert.ok(Number.isInteger(view.cropPrices.wheat));
  assert.ok(Number.isInteger(view.prevCropPrices.wheat));
});
test('新闻在精确行情上生效，并保留至下一期', () => {
  const h = harness(true);
  const first = h.step(101);
  const precise = h.state().cropPrecisePrices.wheat;
  assert.ok(precise > 2);
  assert.equal(first.cropPrices.wheat, Math.round(precise));
  assert.equal(first.breakingNews.length, 1);
  h.step(101);
  assert.equal(h.state().cropPrecisePrices.wheat, precise);
});
test('精确价格仍遵守上下限且允许下跌', () => {
  const h = harness();
  assert.equal(h.context.simulatePriceStep(1, 6, () => 0, 80), 1);
  assert.equal(h.context.simulatePriceStep(48, 6, () => 0.999999, 80), 48);
  assert.ok(h.context.simulatePriceStep(6, 6, () => 0, 0) < 6);
});
