'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { renderView } = require('../renderer/server.js');

test('庄园系统优化：estateIndex无上限倍率验证', () => {
  // 模拟庄园推演步骤与暴涨新闻
  function simulateEstateStep(curIndex, prng) {
    const drift = -0.20 * (curIndex - 1.0);
    let shock = (prng() * 2 - 1) * 0.25;
    if (curIndex < 0.65 && shock < 0) shock *= 0.45;
    if (curIndex > 2.0 && shock > 0) shock *= 0.45;
    let newIndex = curIndex + drift + shock;
    newIndex = Math.max(0.40, newIndex);
    return Math.round(newIndex * 100) / 100;
  }

  // 1. 当指数处于高位时，不再被3.50截断
  const highIndex = simulateEstateStep(4.50, () => 0.8);
  assert.ok(highIndex > 3.50, `highIndex 应大于 3.50，实际为 ${highIndex}`);

  // 2. 暴涨新闻突破上限
  let state = { estateIndex: 3.50 };
  state.estateIndex = Math.round(state.estateIndex * 2.4 * 100) / 100;
  assert.equal(state.estateIndex, 8.4, '从3.50暴涨2.4倍应达到8.40，不再被截断在3.50');
});

test('庄园系统优化：农牧2:6:2丰收与欠收机制及亏本保证', () => {
  const CROPS_DEF = [
    { id: 'wheat', name: '小麦', seedPrice: 15, growMinutes: 15, baseYield: 4, productName: '优质小麦', baseProductPrice: 6 },
    { id: 'ginseng', name: '人参果', seedPrice: 500, growMinutes: 720, baseYield: 2, productName: '万寿人参果', baseProductPrice: 410 }
  ];
  const ANIMALS_DEF = [
    { id: 'chicken', name: '芦花鸡', cubPrice: 30, growMinutes: 30, baseYield: 4, productName: '优质土鸡蛋', baseProductPrice: 12 },
    { id: 'dream_canary', name: '梦境金丝雀', cubPrice: 1000, growMinutes: 1440, baseYield: 2, productName: '晨曦梦幻金羽', baseProductPrice: 890 }
  ];

  function calcHarvestOutcome(def, isCrop = true) {
    const cost = isCrop ? def.seedPrice : def.cubPrice;
    const basePrice = def.baseProductPrice;
    const baseYield = def.baseYield;
    const roll = Math.random();
    if (roll < 0.20) {
      const deficitYield = Math.max(1, Math.min(baseYield - 1, Math.floor((cost * 0.85) / basePrice)));
      return { type: 'deficit', yield: deficitYield, cost };
    } else if (roll >= 0.80) {
      const bumperYield = Math.max(baseYield + 1, Math.round(baseYield * 1.5));
      return { type: 'bumper', yield: bumperYield, cost };
    } else {
      return { type: 'normal', yield: baseYield, cost };
    }
  }

  // 验证对所有定义欠收时必定亏本
  [...CROPS_DEF, ...ANIMALS_DEF].forEach((def) => {
    const isCrop = !!def.seedPrice;
    const cost = isCrop ? def.seedPrice : def.cubPrice;
    const basePrice = def.baseProductPrice;
    const deficitYield = Math.max(1, Math.min(def.baseYield - 1, Math.floor((cost * 0.85) / basePrice)));
    const revenue = deficitYield * basePrice;
    assert.ok(revenue < cost, `${def.name} 欠收产出总值 (${revenue}) 必须小于生产成本 (${cost})`);
  });

  // 统计10000次抽样概率分布
  let counts = { deficit: 0, normal: 0, bumper: 0 };
  const totalSim = 10000;
  for (let i = 0; i < totalSim; i++) {
    const outcome = calcHarvestOutcome(CROPS_DEF[0], true);
    counts[outcome.type]++;
  }
  const deficitPct = counts.deficit / totalSim;
  const normalPct = counts.normal / totalSim;
  const bumperPct = counts.bumper / totalSim;
  assert.ok(Math.abs(deficitPct - 0.20) < 0.03, `欠收概率应接近20%，实际为 ${(deficitPct * 100).toFixed(1)}%`);
  assert.ok(Math.abs(normalPct - 0.60) < 0.03, `普通概率应接近60%，实际为 ${(normalPct * 100).toFixed(1)}%`);
  assert.ok(Math.abs(bumperPct - 0.20) < 0.03, `丰收概率应接近20%，实际为 ${(bumperPct * 100).toFixed(1)}%`);
});

test('庄园系统优化：仓库单件成本与大盘盈亏计算', () => {
  const warehouse = { '优质小麦': 10, '万寿人参果': 2 };
  const warehouseCosts = { '优质小麦': 2.5, '万寿人参果': 500.0 }; // 人参果曾欠收，成本为 500
  const curPrices = { '优质小麦': 6, '万寿人参果': 410 };

  // 小麦：成本2.5，市价6 -> 盈利 +3.5 (+140%)
  const wheatCost = warehouseCosts['优质小麦'];
  const wheatPrice = curPrices['优质小麦'];
  const wheatProfit = Math.round((wheatPrice - wheatCost) * 100) / 100;
  const wheatPct = Math.round(((wheatPrice - wheatCost) / wheatCost) * 100);
  assert.equal(wheatProfit, 3.5);
  assert.equal(wheatPct, 140);

  // 人参果：成本500，市价410 -> 亏损 -90 (-18%)
  const ginsengCost = warehouseCosts['万寿人参果'];
  const ginsengPrice = curPrices['万寿人参果'];
  const ginsengProfit = Math.round((ginsengPrice - ginsengCost) * 100) / 100;
  const ginsengPct = Math.round(((ginsengPrice - ginsengCost) / ginsengCost) * 100);
  assert.equal(ginsengProfit, -90);
  assert.equal(ginsengPct, -18);
});

test('庄园系统优化：仓库渲染器表头与数值对齐及图片生成', async () => {
  const warehouseViewInput = {
    kind: 'warehouse',
    title: '📦 庄园私享物产仓库',
    subtitle: '测试玩家 的存货资产储备清单  |  实时清仓估值 4580 游戏币',
    warehouseScene: {
      name: '测试玩家',
      coins: 8888,
      countdown: '18:45',
      warehouseCount: 35,
      warehouseValue: 4580,
      selfTotalValue: 3800,
      specTotalValue: 780,
      items: [
        {
          name: '优质小麦',
          category: '农产',
          icon: '🌾',
          count: 15,
          selfCount: 12,
          specCount: 3,
          costPrice: 2.50,
          profitPerUnit: 3.50,
          profitPct: 140,
          totalProfit: 52.5,
          price: 6,
          selfPrice: 8,
          basePrice: 6,
          selfSubtotal: 96,
          specSubtotal: 18,
          total: 114
        },
        {
          name: '万寿人参果',
          category: '农产',
          icon: '✨',
          count: 2,
          selfCount: 2,
          specCount: 0,
          costPrice: 500.00,
          profitPerUnit: -90.00,
          profitPct: -18,
          totalProfit: -180.00,
          price: 410,
          selfPrice: 410,
          basePrice: 410,
          selfSubtotal: 820,
          specSubtotal: 0,
          total: 820
        },
        {
          name: '晨曦梦幻金羽',
          category: '畜牧',
          icon: '🪶',
          count: 3,
          selfCount: 3,
          specCount: 0,
          costPrice: 500.00,
          profitPerUnit: 390.00,
          profitPct: 78,
          totalProfit: 1170.00,
          price: 890,
          selfPrice: 1202,
          basePrice: 890,
          selfSubtotal: 3606,
          specSubtotal: 0,
          total: 3606
        },
        {
          name: '沙面大土豆',
          category: '农产',
          icon: '🥔',
          count: 15,
          selfCount: 0,
          specCount: 15,
          costPrice: 0,
          profitPerUnit: 32,
          profitPct: 0,
          totalProfit: 480,
          price: 32,
          selfPrice: 43,
          basePrice: 32,
          selfSubtotal: 0,
          specSubtotal: 480,
          total: 480
        }
      ]
    }
  };

  const png = await renderView(warehouseViewInput);
  assert.ok(png && png.length > 50_000, '生成的仓库图片应为有效的非空 PNG Buffer');

  const outputPath = path.resolve(__dirname, '../../test_warehouse_aligned.png');
  fs.writeFileSync(outputPath, png);
  assert.ok(fs.existsSync(outputPath), '应成功保存对齐预览图');
});

test('市场大盘场景渲染与表头对齐验证', async () => {
  const marketViewInput = {
    kind: 'market',
    title: '万象商交所 · 实时大盘走势',
    subtitle: '农场作物与牧场副产物实时交易大厅',
    marketScene: {
      estateIndex: 1.25,
      prevEstateIndex: 1.15,
      countdown: '18:42',
      coins: 8888,
      breakingNews: [
        '【政策扶持】绿色健康农业补贴落地，高端作物普涨！',
        '【商贸畅通】跨服物流专线开通，农畜产物变现效率提升。'
      ],
      cropPrices: {
        wheat: 8,
        radish: 15,
        carrot: 13,
        cabbage: 30,
        corn: 28,
        tomato: 35,
        potato: 32,
        eggplant: 68,
        strawberry: 62,
        watermelon: 125,
        chili: 66,
        pumpkin: 105,
        grape: 110,
        apple: 135,
        peach: 160,
        blueberry: 120,
        melon: 240,
        cherry: 150,
        durian: 280,
        ginseng: 450
      },
      prevCropPrices: {
        wheat: 6,
        radish: 13,
        carrot: 14,
        cabbage: 26,
        corn: 28,
        tomato: 29,
        potato: 35,
        eggplant: 60,
        strawberry: 58,
        watermelon: 118,
        chili: 70,
        pumpkin: 110,
        grape: 102,
        apple: 140,
        peach: 155,
        blueberry: 110,
        melon: 235,
        cherry: 155,
        durian: 265,
        ginseng: 410
      },
      animalPrices: {
        chicken: 15,
        duck: 22,
        goose: 40,
        rabbit: 52,
        goat: 65,
        dairy_cow: 85,
        pig: 145,
        sheep: 130,
        beef_cattle: 220,
        deer: 330,
        alpaca: 260,
        ostrich: 410,
        horse: 630,
        yak: 360,
        bee: 310,
        musk_deer: 800,
        camel: 420,
        truffle_pig: 590,
        snow_fox: 600,
        dream_canary: 920
      },
      prevAnimalPrices: {
        chicken: 12,
        duck: 20,
        goose: 44,
        rabbit: 48,
        goat: 58,
        dairy_cow: 85,
        pig: 135,
        sheep: 135,
        beef_cattle: 200,
        deer: 310,
        alpaca: 260,
        ostrich: 390,
        horse: 630,
        yak: 340,
        bee: 290,
        musk_deer: 760,
        camel: 400,
        truffle_pig: 560,
        snow_fox: 580,
        dream_canary: 890
      },
      warehouseCount: 88,
      warehouseValue: 12600
    }
  };

  const png = await renderView(marketViewInput);
  assert.ok(png && png.length > 50_000, '生成的市场图片应为有效的非空 PNG Buffer');

  const outputPath = path.resolve(__dirname, '../../test_market_aligned.png');
  fs.writeFileSync(outputPath, png);
  assert.ok(fs.existsSync(outputPath), '应成功保存市场对齐预览图');
});

test('庄园系统优化：0.10x~8.0x超宽波动区间与0.38基础振幅验证', () => {
  function simulatePriceStep(curPrice, basePrice, prng, hoardedCount = 0) {
    const r = curPrice / basePrice;
    const drift = -0.12 * Math.log(r);
    let hoardDrift = 0;
    if (hoardedCount > 20) {
      const excess = hoardedCount - 20;
      hoardDrift = -0.04 * Math.min(2.0, excess / 40);
      if (r < 0.8) hoardDrift *= Math.max(0.1, r / 0.8);
    }
    const shockAmp = 0.38;
    const u = prng();
    let dropProb = 0.50;
    if (hoardedCount > 20) {
      const excess = hoardedCount - 20;
      dropProb = Math.min(0.60, 0.50 + 0.10 * (excess / (excess + 30)));
    }
    if (r < 0.5) {
      dropProb = Math.max(0.35, dropProb - 0.25 * (1.0 - r / 0.5));
    }
    let shock = 0;
    if (u < dropProb) {
      shock = -((dropProb - u) / dropProb) * shockAmp;
    } else {
      shock = ((u - dropProb) / (1.0 - dropProb)) * shockAmp;
    }
    if (r < 0.10 && shock < 0) shock *= 0.30;
    if (r > 8.0 && shock > 0) shock *= 0.30;
    const pctChange = drift + hoardDrift + shock;
    let newPrice = Math.max(1, Math.round(curPrice * (1 + pctChange)));
    const minPrice = Math.max(1, Math.round(basePrice * 0.10));
    const maxPrice = Math.round(basePrice * 8.0);
    return Math.min(maxPrice, Math.max(minPrice, newPrice));
  }

  const basePrice = 100;
  // 1. 深度下跌时最低可达 0.10x (10 币)
  let pDown = 20;
  for (let i = 0; i < 50; i++) {
    pDown = simulatePriceStep(pDown, basePrice, () => 0.0001, 100);
  }
  assert.equal(pDown, 10, '最低价限制应为 basePrice * 0.10 = 10');

  // 2. 强劲暴涨时最高可达 8.0x (800 币)
  let pUp = 600;
  for (let i = 0; i < 50; i++) {
    pUp = simulatePriceStep(pUp, basePrice, () => 0.9999, 0);
  }
  assert.equal(pUp, 800, '最高价限制应为 basePrice * 8.0 = 800');
});

test('庄园系统优化：高库存压制软化与超跌反弹防死锁机制验证', () => {
  function simulatePriceStep(curPrice, basePrice, prng, hoardedCount = 0) {
    const r = curPrice / basePrice;
    const drift = -0.12 * Math.log(r);
    let hoardDrift = 0;
    if (hoardedCount > 20) {
      const excess = hoardedCount - 20;
      hoardDrift = -0.04 * Math.min(2.0, excess / 40);
      if (r < 0.8) hoardDrift *= Math.max(0.1, r / 0.8);
    }
    const shockAmp = 0.38;
    const u = prng();
    let dropProb = 0.50;
    if (hoardedCount > 20) {
      const excess = hoardedCount - 20;
      dropProb = Math.min(0.60, 0.50 + 0.10 * (excess / (excess + 30)));
    }
    if (r < 0.5) {
      dropProb = Math.max(0.35, dropProb - 0.25 * (1.0 - r / 0.5));
    }
    let shock = 0;
    if (u < dropProb) {
      shock = -((dropProb - u) / dropProb) * shockAmp;
    } else {
      shock = ((u - dropProb) / (1.0 - dropProb)) * shockAmp;
    }
    if (r < 0.10 && shock < 0) shock *= 0.30;
    if (r > 8.0 && shock > 0) shock *= 0.30;
    const pctChange = drift + hoardDrift + shock;
    let newPrice = Math.max(1, Math.round(curPrice * (1 + pctChange)));
    const minPrice = Math.max(1, Math.round(basePrice * 0.10));
    const maxPrice = Math.round(basePrice * 8.0);
    return Math.min(maxPrice, Math.max(minPrice, newPrice));
  }

  // 模拟当全服积压 200 件物品，且当前价格已处于超跌底价（如 10 币，基准 100 币）时
  // 验证在连续多个周期中，物价具备反弹能力，绝对不会被死锁在 10 币
  const basePrice = 100;
  let price = 10;
  let reboundCount = 0;
  const steps = 300;
  let pricesTrack = [];

  // 使用可预测的伪随机数序列模拟
  let seed = 12345;
  function pseudoRandom() {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  }

  for (let i = 0; i < steps; i++) {
    price = simulatePriceStep(price, basePrice, pseudoRandom, 150);
    pricesTrack.push(price);
    if (price > 10) reboundCount++;
  }

  const maxReached = Math.max(...pricesTrack);
  const avgPrice = pricesTrack.reduce((a, b) => a + b, 0) / steps;
  assert.ok(reboundCount > steps * 0.70, `积压状态下反弹次数应大于 70%，实际反弹占比: ${(reboundCount / steps * 100).toFixed(1)}%`);
  assert.ok(maxReached > 50, `超跌后应能反弹至 50 币以上，实际最高达到: ${maxReached} 币`);
  assert.ok(avgPrice > 30, `平均物价应高于 30 币，脱离底价死锁泥潭，实际均值: ${avgPrice.toFixed(1)} 币`);
});

test('庄园系统优化：仓库物产每2小时折价10%陈化与上限80%验证', () => {
  function calcItemDepreciation(storedTime, now = Date.now()) {
    if (!storedTime || typeof storedTime !== 'number') {
      return { rate: 0, hours: 0, periods: 0, label: '0h (保鲜)' };
    }
    const elapsedMs = Math.max(0, now - storedTime);
    const hours = Math.round((elapsedMs / 3600000) * 10) / 10;
    const periods = Math.floor(elapsedMs / (2 * 3600000));
    const rate = Math.min(0.80, periods * 0.10);
    const label = rate > 0 ? `${hours}h (-${Math.round(rate * 100)}%)` : `${hours}h (保鲜)`;
    return { rate, hours, periods, label };
  }

  const now = 1700000000000;
  const h = 3600000;

  // 1. 0 ~ 2小时：未满首个周期，完全保鲜 0% 折价
  const fresh = calcItemDepreciation(now - 1.5 * h, now);
  assert.equal(fresh.rate, 0);
  assert.equal(fresh.periods, 0);
  assert.equal(fresh.hours, 1.5);
  assert.equal(fresh.label, '1.5h (保鲜)');

  // 2. 2 ~ 4小时：满 1 个周期，折价 10%
  const dep1 = calcItemDepreciation(now - 2.5 * h, now);
  assert.equal(dep1.rate, 0.10);
  assert.equal(dep1.periods, 1);
  assert.equal(dep1.hours, 2.5);
  assert.equal(dep1.label, '2.5h (-10%)');

  // 3. 4 ~ 6小时：满 2 个周期，折价 20%
  const dep2 = calcItemDepreciation(now - 4.2 * h, now);
  assert.equal(dep2.rate, 0.20);
  assert.equal(dep2.periods, 2);
  assert.equal(dep2.hours, 4.2);
  assert.equal(dep2.label, '4.2h (-20%)');

  // 4. 20小时：满 10 个周期，应触发 80% 上限保底（保留 20% 残值）
  const depMax = calcItemDepreciation(now - 20 * h, now);
  assert.equal(depMax.rate, 0.80);
  assert.equal(depMax.periods, 10);
  assert.equal(depMax.hours, 20);
  assert.equal(depMax.label, '20h (-80%)');

  // 5. 50小时：远超周期，依然封顶 80%
  const depExtreme = calcItemDepreciation(now - 50 * h, now);
  assert.equal(depExtreme.rate, 0.80);
});

test('庄园系统优化：种子与幼崽成本随大盘动态联动计算验证', () => {
  function getRealtimeSeedPrice(crop, cropPrices) {
    if (!crop) return 1;
    const curPrice = (cropPrices && cropPrices[crop.id]) || crop.baseProductPrice;
    const ratio = curPrice / crop.baseProductPrice;
    return Math.max(1, Math.round(crop.seedPrice * ratio));
  }

  function getRealtimeCubPrice(animal, animalPrices) {
    if (!animal) return 1;
    const curPrice = (animalPrices && animalPrices[animal.id]) || animal.baseProductPrice;
    const ratio = curPrice / animal.baseProductPrice;
    return Math.max(1, Math.round(animal.cubPrice * ratio));
  }

  const cropWheat = { id: 'wheat', name: '小麦', seedPrice: 15, baseYield: 4, productName: '优质小麦', baseProductPrice: 6 };
  const animalChicken = { id: 'chicken', name: '芦花鸡', cubPrice: 30, baseYield: 4, productName: '优质土鸡蛋', baseProductPrice: 12 };

  // 1. 基准价格时：成本即为基准种子/幼崽价
  assert.equal(getRealtimeSeedPrice(cropWheat, { wheat: 6 }), 15);
  assert.equal(getRealtimeCubPrice(animalChicken, { chicken: 12 }), 30);

  // 2. 价格翻倍时：种子与幼崽售价也翻倍
  assert.equal(getRealtimeSeedPrice(cropWheat, { wheat: 12 }), 30);
  assert.equal(getRealtimeCubPrice(animalChicken, { chicken: 24 }), 60);

  // 3. 价格暴跌 50% 时：种子与幼崽售价同步腰斩
  assert.equal(getRealtimeSeedPrice(cropWheat, { wheat: 3 }), 8); // round(15 * 0.5) = 8
  assert.equal(getRealtimeCubPrice(animalChicken, { chicken: 6 }), 15);

  // 4. 仓库动态成本核算 (curSeedPrice / baseYield)
  const dynWheatCost = Math.round((getRealtimeSeedPrice(cropWheat, { wheat: 12 }) / cropWheat.baseYield) * 100) / 100;
  assert.equal(dynWheatCost, 7.5); // 30 / 4 = 7.5
});

test('庄园系统优化：仓库含折价列与种子/幼崽商铺场景渲染验证', async () => {
  const now = Date.now();
  const warehouseWithDep = {
    kind: 'warehouse',
    title: '📦 庄园私享物产仓库',
    subtitle: '测试庄园主 的存货资产储备清单  |  实时清仓估值 6280 游戏币',
    warehouseScene: {
      name: '测试庄园主',
      coins: 16888,
      countdown: '21:15',
      warehouseCount: 42,
      warehouseValue: 6280,
      selfTotalValue: 4800,
      specTotalValue: 1480,
      items: [
        {
          name: '优质小麦',
          category: '农产',
          icon: '🌾',
          count: 20,
          selfCount: 15,
          specCount: 5,
          costPrice: 3.75,
          price: 9,
          profitPerUnit: 4.25,
          profitPct: 113,
          totalProfit: 85,
          storedHours: 3.5,
          depRate: 0.10,
          depText: '3.5h (-10%)',
          selfPrice: 11,
          specPrice: 8,
          basePrice: 6,
          selfSubtotal: 165,
          specSubtotal: 40,
          total: 205
        },
        {
          name: '万寿人参果',
          category: '农产',
          icon: '✨',
          count: 2,
          selfCount: 2,
          specCount: 0,
          costPrice: 410.00,
          price: 820,
          profitPerUnit: 410.00,
          profitPct: 100,
          totalProfit: 820.00,
          storedHours: 7.2,
          depRate: 0.30,
          depText: '7.2h (-30%)',
          selfPrice: 775,
          specPrice: 574,
          basePrice: 410,
          selfSubtotal: 1550,
          specSubtotal: 0,
          total: 1550
        },
        {
          name: '优质土鸡蛋',
          category: '畜牧',
          icon: '🥚',
          count: 20,
          selfCount: 10,
          specCount: 10,
          costPrice: 5.00,
          price: 18,
          profitPerUnit: 11.20,
          profitPct: 224,
          totalProfit: 224,
          storedHours: 0.8,
          depRate: 0,
          depText: '0.8h (保鲜)',
          selfPrice: 24,
          specPrice: 18,
          basePrice: 12,
          selfSubtotal: 240,
          specSubtotal: 180,
          total: 420
        }
      ]
    }
  };

  const seedStoreInput = {
    kind: 'farm',
    title: '🌱 农场种子中心',
    subtitle: '种子售价随物价大盘动态浮动',
    seedStoreScene: {
      coins: 16888,
      countdown: '21:15',
      cropPrices: {
        wheat: 12,
        ginseng: 820
      }
    }
  };

  const cubStoreInput = {
    kind: 'ranch',
    title: '🐣 阳光牧场幼崽中心',
    subtitle: '幼崽售价随副产物大盘动态浮动',
    cubStoreScene: {
      coins: 16888,
      countdown: '21:15',
      animalPrices: {
        chicken: 24,
        dream_canary: 1800
      }
    }
  };

  // 渲染仓库预览图（带存放/折价列）
  const warehousePng = await renderView(warehouseWithDep);
  assert.ok(warehousePng && warehousePng.length > 50_000, '仓库含折价列图片应生成成功');
  const whPath = path.resolve(__dirname, '../../test_warehouse_depreciation.png');
  fs.writeFileSync(whPath, warehousePng);
  assert.ok(fs.existsSync(whPath));

  // 渲染种子商铺预览图
  const seedPng = await renderView(seedStoreInput);
  assert.ok(seedPng && seedPng.length > 50_000, '种子商铺图片应生成成功');

  // 渲染幼崽商铺预览图
  const cubPng = await renderView(cubStoreInput);
  assert.ok(cubPng && cubPng.length > 50_000, '幼崽商铺图片应生成成功');
});

test('庄园系统优化：仓库入库计时持久化、分钟与小时级展示及陈化折价推进', async () => {
  // 1. 验证 calcItemDepreciation 的分钟与小时计算及文字格式化
  function calcItemDepreciation(storedTime, now = Date.now()) {
    const sTime = Number(storedTime);
    if (!sTime || isNaN(sTime) || sTime <= 0) {
      return { rate: 0, hours: 0, minutes: 0, periods: 0, label: '0分 (保鲜)', timeText: '0分' };
    }
    const elapsedMs = Math.max(0, now - sTime);
    const totalMinutes = Math.floor(elapsedMs / 60000);
    const hours = Math.round((elapsedMs / 3600000) * 10) / 10;
    const periods = Math.floor(elapsedMs / (2 * 3600000));
    const rate = Math.min(0.80, periods * 0.10);
    const timeText = totalMinutes >= 60 ? `${hours}h` : `${totalMinutes}分`;
    const label = rate > 0 ? `${timeText} (-${Math.round(rate * 100)}%)` : `${timeText} (保鲜)`;
    return { rate, hours, minutes: totalMinutes, periods, label, timeText };
  }

  const baseNow = 1700000000000;

  // 刚收获 0 分钟
  const t0 = calcItemDepreciation(baseNow, baseNow);
  assert.equal(t0.rate, 0);
  assert.equal(t0.minutes, 0);
  assert.equal(t0.timeText, '0分');
  assert.equal(t0.label, '0分 (保鲜)');

  // 存了 25 分钟（< 1小时显示分钟，保鲜阶段）
  const t25m = calcItemDepreciation(baseNow - 25 * 60000, baseNow);
  assert.equal(t25m.rate, 0);
  assert.equal(t25m.minutes, 25);
  assert.equal(t25m.timeText, '25分');
  assert.equal(t25m.label, '25分 (保鲜)');

  // 存了 59 分钟
  const t59m = calcItemDepreciation(baseNow - 59 * 60000, baseNow);
  assert.equal(t59m.rate, 0);
  assert.equal(t59m.minutes, 59);
  assert.equal(t59m.timeText, '59分');
  assert.equal(t59m.label, '59分 (保鲜)');

  // 存了 1.5 小时（>= 1小时显示小时，仍在保鲜期 0~2h）
  const t1_5h = calcItemDepreciation(baseNow - 1.5 * 3600000, baseNow);
  assert.equal(t1_5h.rate, 0);
  assert.equal(t1_5h.hours, 1.5);
  assert.equal(t1_5h.timeText, '1.5h');
  assert.equal(t1_5h.label, '1.5h (保鲜)');

  // 存了 2.5 小时（折价 10%）
  const t2_5h = calcItemDepreciation(baseNow - 2.5 * 3600000, baseNow);
  assert.equal(t2_5h.rate, 0.10);
  assert.equal(t2_5h.hours, 2.5);
  assert.equal(t2_5h.timeText, '2.5h');
  assert.equal(t2_5h.label, '2.5h (-10%)');

  // 存了 18 小时（折价 80% 封顶）
  const t18h = calcItemDepreciation(baseNow - 18 * 3600000, baseNow);
  assert.equal(t18h.rate, 0.80);
  assert.equal(t18h.hours, 18);
  assert.equal(t18h.timeText, '18h');
  assert.equal(t18h.label, '18h (-80%)');

  // 2. 模拟 loadProfile 与 normalizeEstateData 对 warehouseStoredTime 的持久化和自动回填
  function simulateNormalizeEstateData(raw) {
    const data = {
      warehouse: {},
      warehouseStoredTime: {}
    };
    if (raw && typeof raw === 'object') {
      if (raw.warehouse && typeof raw.warehouse === 'object') {
        Object.keys(raw.warehouse).forEach(k => {
          const v = Math.max(0, parseInt(raw.warehouse[k], 10) || 0);
          if (v > 0) data.warehouse[k] = v;
        });
      }
      if (raw.warehouseStoredTime && typeof raw.warehouseStoredTime === 'object') {
        Object.keys(raw.warehouseStoredTime).forEach(k => {
          const t = Number(raw.warehouseStoredTime[k]);
          if (!isNaN(t) && t > 0) data.warehouseStoredTime[k] = Math.round(t);
        });
      }
    }
    return data;
  }

  function simulateLoadProfileEstate(profile, now) {
    profile.estate = simulateNormalizeEstateData(profile.estate);
    let dirty = false;
    if (profile.estate.warehouse) {
      if (!profile.estate.warehouseStoredTime) profile.estate.warehouseStoredTime = {};
      Object.keys(profile.estate.warehouse).forEach(k => {
        if (!profile.estate.warehouseStoredTime[k] || profile.estate.warehouseStoredTime[k] <= 0) {
          profile.estate.warehouseStoredTime[k] = now;
          dirty = true;
        }
      });
      Object.keys(profile.estate.warehouseStoredTime).forEach(k => {
        if (!profile.estate.warehouse[k]) {
          delete profile.estate.warehouseStoredTime[k];
          dirty = true;
        }
      });
    }
    return { profile, dirty };
  }

  // 场景A：历史物品没有时间戳，首次加载时自动回填当前时间
  const p1 = {
    estate: {
      warehouse: { '优质小麦': 10, '万寿人参果': 2 }
    }
  };
  const res1 = simulateLoadProfileEstate(p1, baseNow);
  assert.equal(res1.dirty, true, '缺少时间戳时应标记需要存盘保存');
  assert.equal(res1.profile.estate.warehouseStoredTime['优质小麦'], baseNow);
  assert.equal(res1.profile.estate.warehouseStoredTime['万寿人参果'], baseNow);

  // 场景B：序列化并存储到 storage (JSON stringify -> parse)，再通过 loadProfile 加载
  const serialized = JSON.stringify(res1.profile);
  const loadedRaw = JSON.parse(serialized);
  const res2 = simulateLoadProfileEstate(loadedRaw, baseNow + 3600000);
  assert.equal(res2.dirty, false, '已存在合法时间戳时不应覆盖');
  assert.equal(res2.profile.estate.warehouseStoredTime['优质小麦'], baseNow, '原本的时间戳必须被完整保留');

  // 场景C：过 2.5 小时后结算
  const curTime = baseNow + 2.5 * 3600000;
  const wheatTime = res2.profile.estate.warehouseStoredTime['优质小麦'];
  const depCalc = calcItemDepreciation(wheatTime, curTime);
  assert.equal(depCalc.rate, 0.10, '2.5小时后折价率应推进到10%');
  assert.equal(depCalc.timeText, '2.5h');

  // 场景D：某物品卖空出库，清理 stale 时间戳
  delete res2.profile.estate.warehouse['优质小麦'];
  const res3 = simulateLoadProfileEstate(res2.profile, curTime);
  assert.equal(res3.dirty, true);
  assert.equal(res3.profile.estate.warehouseStoredTime['优质小麦'], undefined, '已卖空物品的时间戳应被自动清理');
  assert.equal(res3.profile.estate.warehouseStoredTime['万寿人参果'], baseNow, '其余物品时间戳仍保留');

  // 3. 渲染验证：分钟与小时级在仓库渲染器中的绘制
  const renderInput = {
    kind: 'warehouse',
    title: '📦 庄园私享物产仓库',
    subtitle: '测试计时持久化与分钟/小时级展示',
    warehouseScene: {
      name: '计时测试主',
      coins: 9999,
      countdown: '15:00',
      warehouseCount: 20,
      warehouseValue: 3500,
      selfTotalValue: 2000,
      specTotalValue: 1500,
      items: [
        {
          name: '优质小麦',
          category: '农产',
          icon: '🌾',
          count: 10,
          selfCount: 10,
          specCount: 0,
          costPrice: 3.75,
          price: 9,
          profitPerUnit: 4.25,
          profitPct: 113,
          totalProfit: 42.5,
          storedHours: 0.4,
          depRate: 0,
          depTimeText: '25分',
          depText: '25分 (保鲜)',
          selfPrice: 11,
          specPrice: 8,
          basePrice: 6,
          selfSubtotal: 110,
          specSubtotal: 0,
          total: 110
        },
        {
          name: '万寿人参果',
          category: '农产',
          icon: '✨',
          count: 2,
          selfCount: 2,
          specCount: 0,
          costPrice: 410,
          price: 820,
          profitPerUnit: 410,
          profitPct: 100,
          totalProfit: 820,
          storedHours: 2.5,
          depRate: 0.10,
          depTimeText: '2.5h',
          depText: '2.5h (-10%)',
          selfPrice: 775,
          specPrice: 574,
          basePrice: 410,
          selfSubtotal: 1550,
          specSubtotal: 0,
          total: 1550
        }
      ]
    }
  };

  const png = await renderView(renderInput);
  assert.ok(png && png.length > 50_000, '分钟与小时级仓库图片应生成成功');
  const outPath = path.resolve(__dirname, '../../test_warehouse_minute_depreciation.png');
  fs.writeFileSync(outPath, png);
  assert.ok(fs.existsSync(outPath));
});

test('商业楼市优化：收租画报渲染、多房产分账与0币累积中状态全流程验证', async () => {
  // 1. 测试用例 A：成功收租，包含多处房产、星级、偷盗扣除与到账金额
  const collectRewardInput = {
    kind: 'estateCollect',
    title: '🏢 黄金商业地产 · 租金清算入账凭证',
    subtitle: '地产大亨 的商业地产帝国 | 自动化租金清算到账',
    estateCollectScene: {
      name: '地产大亨',
      coins: 16888,
      totalCollected: 580,
      totalHourlyRent: 45,
      totalPlots: 8,
      collectedPlotsCount: 4,
      estateIndex: 1.35,
      totalDemoValue: 6200,
      hasReward: true,
      items: [
        {
          id: 1,
          name: '度假别墅',
          stars: 3,
          hourlyRent: 18,
          hours: 12.5,
          hoursText: '12.5小时',
          gross: 225,
          stolen: 25,
          net: 200,
          collected: true,
          demoCompensation: 2400
        },
        {
          id: 2,
          name: '商务写字楼',
          stars: 2,
          hourlyRent: 14,
          hours: 12.5,
          hoursText: '12.5小时',
          gross: 175,
          stolen: 0,
          net: 175,
          collected: true,
          demoCompensation: 1850
        },
        {
          id: 3,
          name: '便利超市',
          stars: 1,
          hourlyRent: 8,
          hours: 12.5,
          hoursText: '12.5小时',
          gross: 100,
          stolen: 0,
          net: 100,
          collected: true,
          demoCompensation: 1150
        },
        {
          id: 4,
          name: '青年公寓',
          stars: 1,
          hourlyRent: 5,
          hours: 21.0,
          hoursText: '21.0小时',
          gross: 105,
          stolen: 0,
          net: 105,
          collected: true,
          demoCompensation: 800
        },
        {
          id: 5,
          name: '金融中心',
          stars: 0,
          hourlyRent: 20,
          hours: 0.05,
          hoursText: '3分钟',
          gross: 0,
          stolen: 0,
          net: 0,
          collected: false,
          demoCompensation: 3200
        }
      ]
    }
  };

  const pngReward = await renderView(collectRewardInput);
  assert.ok(pngReward && pngReward.length > 50_000, '收租入账画报图片应生成成功且体积正常');
  const rewardPath = path.resolve(__dirname, '../../test_estate_collect_reward.png');
  fs.writeFileSync(rewardPath, pngReward);
  assert.ok(fs.existsSync(rewardPath), '应成功保存收租入账画报预览图');

  // 2. 测试用例 B：0币累积中状态，无租金到账，展示挂机进度与时租
  const collectZeroInput = {
    kind: 'estateCollect',
    title: '🏢 黄金商业地产 · 租金清算入账凭证',
    subtitle: '创业新星 的商业地产帝国 | 自动化租金清算到账',
    estateCollectScene: {
      name: '创业新星',
      coins: 520,
      totalCollected: 0,
      totalHourlyRent: 15,
      totalPlots: 3,
      collectedPlotsCount: 0,
      estateIndex: 1.05,
      totalDemoValue: 1200,
      hasReward: false,
      items: [
        {
          id: 1,
          name: '青年公寓',
          stars: 1,
          hourlyRent: 5,
          hours: 0.15,
          hoursText: '9分钟',
          gross: 0,
          stolen: 0,
          net: 0,
          collected: false,
          demoCompensation: 500
        },
        {
          id: 2,
          name: '便利超市',
          stars: 1,
          hourlyRent: 10,
          hours: 0.08,
          hoursText: '5分钟',
          gross: 0,
          stolen: 0,
          net: 0,
          collected: false,
          demoCompensation: 700
        }
      ]
    }
  };

  const pngZero = await renderView(collectZeroInput);
  assert.ok(pngZero && pngZero.length > 50_000, '0币累积中画报图片应生成成功且体积正常');
  const zeroPath = path.resolve(__dirname, '../../test_estate_collect_zero.png');
  fs.writeFileSync(zeroPath, pngZero);
  assert.ok(fs.existsSync(zeroPath), '应成功保存0币累积中画报预览图');

  // 3. 测试用例 C：无任何房产空状态保底渲染
  const collectEmptyInput = {
    kind: 'estateCollect',
    title: '🏢 黄金商业地产 · 租金清算入账凭证',
    subtitle: '新手探险家 的商业地产帝国 | 自动化租金清算到账',
    estateCollectScene: {
      name: '新手探险家',
      coins: 100,
      totalCollected: 0,
      totalHourlyRent: 0,
      totalPlots: 1,
      collectedPlotsCount: 0,
      estateIndex: 1.0,
      totalDemoValue: 0,
      hasReward: false,
      items: []
    }
  };

  const pngEmpty = await renderView(collectEmptyInput);
  assert.ok(pngEmpty && pngEmpty.length > 50_000, '空房产保底画报图片应生成成功');
  const emptyPath = path.resolve(__dirname, '../../test_estate_collect_empty.png');
  fs.writeFileSync(emptyPath, pngEmpty);
  assert.ok(fs.existsSync(emptyPath));
});



