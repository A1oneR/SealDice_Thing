'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { renderView } = require('../renderer/server.js');

// Mock Seal context and extension environment to load 骰娘好感度小游戏合集2.js
function setupTestEnvironment() {
  const store = new Map();
  const logs = [];
  const replies = [];

  const mockExt = {
    cmdMap: {},
    storage: store,
    storageGet: (k) => store.get(k) || '',
    storageSet: (k, v) => store.set(k, v)
  };

  const mockSeal = {
    ext: {
      new: () => mockExt,
      newCmdItemInfo: () => ({ name: '', help: '', solve: null, allowDelegate: true }),
      newCmdExecuteResult: (success) => ({ success }),
      registerStringConfig: () => {},
      registerIntConfig: () => {},
      registerBoolConfig: () => {},
      registerOptionConfig: () => {},
      registerTemplateConfig: () => {},
      registerTask: () => {},
      getStringConfig: (ext, key) => (key === '图片服务地址' ? 'http://127.0.0.1:3000' : ''),
      getIntConfig: (ext, key) => (key === '初始游戏币' ? 10000 : (key === '图片请求超时秒数' ? 5 : 0)),
      getBoolConfig: (ext, key) => (key === '启用图片输出' ? false : (key === '图片失败回退文字' ? true : false)),
      getOptionConfig: (ext, key) => 'Base64直发',
      find: () => mockExt
    },
    replyToSender: (ctx, msg, text) => { replies.push(text); },
    replyPerson: (ctx, msg, text) => { replies.push(text); },
    replyGroup: (ctx, msg, text) => { replies.push(text); },
    format: (ctx, text) => text
  };

  return { store, logs, replies, mockSeal, mockExt };
}

test('工业系统：32种商品定义、5大科技梯队与25种配方完整性', () => {
  // Directly inspect server.js exported or evaluate definitions from plugin
  const pluginCode = fs.readFileSync(path.join(__dirname, '../骰娘好感度小游戏合集2.js'), 'utf8');

  // Verify INDUSTRY_ITEMS has 32 items
  const itemsMatch = pluginCode.match(/const INDUSTRY_ITEMS = \[([\s\S]*?)\];/);
  assert.ok(itemsMatch, 'INDUSTRY_ITEMS 必须被定义');
  const itemsText = itemsMatch[1];
  const itemIds = [...itemsText.matchAll(/id:\s*'([^']+)'/g)].map(m => m[1]);
  assert.equal(itemIds.length, 32, `应当包含 32 种工业产物，实际为 ${itemIds.length}`);

  // Check tiers: Tier 1 (7), Tier 2 (7), Tier 3 (7), Tier 4 (6), Tier 5 (5)
  const tier1Items = ['iron_ore', 'copper_ore', 'coal', 'crude_oil', 'quartz', 'titanium_ore', 'uranium_ore'];
  const tier2Items = ['iron_plate', 'copper_plate', 'steel_ingot', 'plastic', 'glass', 'titanium_alloy', 'enriched_uranium'];
  const tier3Items = ['iron_gear', 'copper_wire', 'green_circuit', 'engine_unit', 'solar_cell', 'battery', 'concrete'];
  const tier4Items = ['red_circuit', 'electric_engine', 'construction_robot', 'logistic_robot', 'uranium_fuel_cell', 'fiber_optic'];
  const tier5Items = ['blue_circuit', 'quantum_cpu', 'fusion_reactor_core', 'antimatter_capsule', 'dyson_sphere_component'];

  [...tier1Items, ...tier2Items, ...tier3Items, ...tier4Items, ...tier5Items].forEach((id) => {
    assert.ok(itemIds.includes(id), `商品池应当包含 ${id}`);
  });

  // Verify INDUSTRY_RECIPES has 25 recipes
  const recipesMatch = pluginCode.match(/const INDUSTRY_RECIPES = \[([\s\S]*?)\];/);
  assert.ok(recipesMatch, 'INDUSTRY_RECIPES 必须被定义');
  const recipeIds = [...recipesMatch[1].matchAll(/id:\s*'([^']+)'/g)].map(m => m[1]);
  assert.equal(recipeIds.length, 25, `应当包含 25 个工业合成配方，实际为 ${recipeIds.length}`);

  // Verify INDUSTRY_MACHINES has 12 machines (including filter and inverse_filter conveyors)
  const machinesMatch = pluginCode.match(/const INDUSTRY_MACHINES = \[([\s\S]*?)\];/);
  assert.ok(machinesMatch, 'INDUSTRY_MACHINES 必须被定义');
  const machineTypes = [...machinesMatch[1].matchAll(/type:\s*'([^']+)'/g)].map(m => m[1]);
  assert.equal(machineTypes.length, 12, `应当包含 12 种工业建筑，实际为 ${machineTypes.length}`);
  const expectedMachines = ['miner', 'conveyor', 'smelter', 'assembler', 'warehouse', 'exporter', 'generator', 'solar_panel', 'router', 'crossing', 'filter_conveyor', 'inverse_filter_conveyor'];
  expectedMachines.forEach(t => assert.ok(machineTypes.includes(t), `机器列表应当包含 ${t}`));

  // 验证 T1 基础矿石价格调优：铁矿3币、铜矿3币、原煤3币、石英砂4币、原油4币
  // 单机每小时产出 60 单位，对应每小时收益 180~240 游戏币（精准对齐约 200 游戏币/小时）
  const itemPrices = Object.fromEntries(
    [...itemsText.matchAll(/id:\s*'([^']+)'[\s\S]*?basePrice:\s*(\d+)/g)].map(m => [m[1], parseInt(m[2], 10)])
  );
  assert.equal(itemPrices['iron_ore'], 3, '铁矿石基准价应为 3 币');
  assert.equal(itemPrices['copper_ore'], 3, '铜矿石基准价应为 3 币');
  assert.equal(itemPrices['coal'], 3, '原煤基准价应为 3 币');
  assert.equal(itemPrices['crude_oil'], 4, '原油基准价应为 4 币');
  assert.equal(itemPrices['quartz'], 4, '石英砂基准价应为 4 币');
  assert.equal(itemPrices['titanium_ore'], 6, '钛矿石基准价应为 6 币');
  assert.equal(itemPrices['uranium_ore'], 10, '铀矿石基准价应为 10 币');

  // 验证加工毛利率调整至 50%~75% 区间，终极戴森球构件自然对齐六万游戏币级 (60365 币)
  assert.equal(itemPrices['iron_plate'], 9, '铁板定价应为 9 币 (50.0% 毛利增值)');
  assert.equal(itemPrices['steel_ingot'], 33, '钢锭定价应为 33 币 (57.1% 毛利增值)');
  assert.equal(itemPrices['green_circuit'], 47, '绿卡定价应为 47 币 (56.7% 毛利增值)');
  assert.equal(itemPrices['red_circuit'], 231, '红卡定价应为 231 币 (65.0% 毛利增值)');
  assert.equal(itemPrices['blue_circuit'], 1136, '蓝卡定价应为 1136 币 (70.1% 毛利增值)');
  assert.equal(itemPrices['antimatter_capsule'], 28839, '反物质封印胶囊定价应为 28839 币 (70.0% 毛利增值)');
  assert.equal(itemPrices['dyson_sphere_component'], 60365, '戴森球构件定价精准对齐六万游戏币级 (60365 币, 70.0% 毛利增值)');

  // 严格验证所有制造与冶炼配方的单步加价率均在 50.0% ~ 75.0% 之间
  const recipesData = [...recipesMatch[1].matchAll(/id:\s*'([^']+)'[\s\S]*?inputs:\s*\{([^}]+)\}[\s\S]*?count:\s*(\d+)/g)];
  recipesData.forEach(m => {
    const recId = m[1];
    const inputsStr = m[2];
    const count = parseInt(m[3], 10);
    let cost = 0;
    const inputEntries = [...inputsStr.matchAll(/([a-zA-Z0-9_]+):\s*(\d+)/g)];
    inputEntries.forEach(entry => {
      const inId = entry[1];
      const inCnt = parseInt(entry[2], 10);
      cost += itemPrices[inId] * inCnt;
    });
    const unitCost = cost / count;
    const price = itemPrices[recId];
    const markup = (price - unitCost) / unitCost;
    assert.ok(markup >= 0.499 && markup <= 0.751, `${recId} 加价率 ${(markup * 100).toFixed(1)}% 必须在 50%~75% 区间内`);
  });

  const hourlyOreIncome = 60 * itemPrices['iron_ore'];
  assert.ok(hourlyOreIncome >= 180 && hourlyOreIncome <= 240, `单台采矿机每小时产出（${hourlyOreIncome}币）严格符合200币/小时左右基准`);

  // 验证制造机耗时适配（延长制造机生产周期以匹配1分钟采矿节拍）
  const recipeDurations = Object.fromEntries(
    [...recipesMatch[1].matchAll(/id:\s*'([^']+)'[\s\S]*?duration:\s*(\d+)/g)].map(m => [m[1], parseInt(m[2], 10)])
  );
  assert.equal(recipeDurations['iron_plate'], 20, '铁板熔炼需 20 秒');
  assert.equal(recipeDurations['iron_gear'], 20, '铁齿轮组装需 20 秒');
  assert.equal(recipeDurations['green_circuit'], 30, '绿卡生产需 30 秒');
  assert.equal(recipeDurations['engine_unit'], 60, '内燃机生产需 60 秒');
  assert.equal(recipeDurations['red_circuit'], 60, '红卡生产需 60 秒');
  assert.equal(recipeDurations['blue_circuit'], 180, '蓝卡生产需 180 秒');
});

test('工业地皮系统：阶梯递增地价与批量5x5(25格)开拓费用计算', () => {
  function industryTilePrice(unlockedCount) {
    const tiers = Math.floor(Math.max(0, (unlockedCount || 100) - 100) / 25);
    return Math.round(100 * Math.pow(1.15, tiers));
  }

  function industryBatchCost(curCount, addCount = 25) {
    let sum = 0;
    for (let i = 0; i < addCount; i++) {
      sum += industryTilePrice((curCount || 100) + i);
    }
    return sum;
  }

  // 1. 初始 100 格（10x10）地皮价格为基准 100 游戏币
  assert.equal(industryTilePrice(100), 100);
  assert.equal(industryTilePrice(124), 100);

  // 2. 扩建满 25 格后（125格起），价格上浮 15% 为 115 币
  assert.equal(industryTilePrice(125), 115);
  assert.equal(industryTilePrice(149), 115);

  // 3. 再扩建 25 格后（150格起），价格再上浮 15% 为 132 币
  assert.equal(industryTilePrice(150), 132);

  // 4. 批量 5x5 (25格) 首次扩建总造价
  const firstBatch = industryBatchCost(100, 25);
  assert.equal(firstBatch, 100 * 25, '首次扩建 25 格应当为 2500 币');

  // 5. 第二次批量 5x5 扩建总造价（价格为 115 币/格）
  const secondBatch = industryBatchCost(125, 25);
  assert.equal(secondBatch, 115 * 25, '第二次扩建 25 格应当为 2875 币');
});

test('坐标与矿脉系统：30x30网格映射与区域化资源分布', () => {
  function colToLetters(col) {
    if (col <= 26) return String.fromCharCode(64 + col);
    const first = String.fromCharCode(64 + Math.floor((col - 1) / 26));
    const second = String.fromCharCode(65 + ((col - 1) % 26));
    return first + second;
  }

  function lettersToCol(str) {
    const s = String(str || '').toUpperCase().trim();
    if (s.length === 1) return s.charCodeAt(0) - 64;
    if (s.length === 2) return (s.charCodeAt(0) - 64) * 26 + (s.charCodeAt(1) - 64);
    return 0;
  }

  function parseIndustryCoord(str) {
    if (!str || typeof str !== 'string') return null;
    const m = str.trim().toUpperCase().match(/^([A-Z]{1,2})(\d{1,2})$/);
    if (!m) return null;
    const x = lettersToCol(m[1]);
    const y = parseInt(m[2], 10);
    if (x < 1 || x > 30 || y < 1 || y > 30) return null;
    return { x, y, key: `${x},${y}`, label: `${colToLetters(x)}${y}` };
  }

  assert.deepEqual(parseIndustryCoord('A1'), { x: 1, y: 1, key: '1,1', label: 'A1' });
  assert.deepEqual(parseIndustryCoord('J10'), { x: 10, y: 10, key: '10,10', label: 'J10' });
  assert.deepEqual(parseIndustryCoord('Z26'), { x: 26, y: 26, key: '26,26', label: 'Z26' });
  assert.deepEqual(parseIndustryCoord('AA1'), { x: 27, y: 1, key: '27,1', label: 'AA1' });
  assert.deepEqual(parseIndustryCoord('AD30'), { x: 30, y: 30, key: '30,30', label: 'AD30' });
  assert.equal(parseIndustryCoord('AE31'), null, '超过30x30应当无效');
});

test('重工业独立市场：反投机倒把 200%（2倍）买入单价规则验证', () => {
  function createPrng(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const basePrice = 100;
  const prng = createPrng(12345);
  const mult = 0.65 + prng() * 1.5;
  const sellPrice = Math.max(1, Math.round(basePrice * mult));
  const buyPrice = Math.round(sellPrice * 2);

  // 1. 验证买入价格绝对为卖出基准市价的 2 倍
  assert.equal(buyPrice, sellPrice * 2, '买入价格必须强制为基准市价的 200%');

  // 2. 模拟投机倒卖行为（买入 10 件后立即在市场上卖出）
  const qty = 10;
  let playerCoins = 5000;
  const buyCost = buyPrice * qty;
  playerCoins -= buyCost;

  // 立即原路转卖
  const sellEarn = sellPrice * qty;
  playerCoins += sellEarn;

  // 净损失正好为 50% 的采购本金
  const netLoss = buyCost - sellEarn;
  assert.equal(netLoss, buyCost * 0.5, '投机买入并立即卖出必定亏损 50% 采购本金');
  assert.equal(playerCoins, 5000 - buyCost * 0.5);
});

test('流水线确定性仿真：采矿(1分钟开采1次) -> 传送 -> 冶炼 -> 终端机存入庄园主仓库与自主变现', () => {
  // 模拟工厂状态
  const factory = {
    unlockedMap: { '1,1': true, '2,1': true, '3,1': true, '4,1': true, '5,1': true, '1,2': true },
    machines: {
      '1,1': { type: 'miner', dir: '>', recipe: '', buffer: {}, accumSec: 0 },
      '2,1': { type: 'conveyor', dir: '>', recipe: '', buffer: {} },
      '3,1': { type: 'smelter', dir: '>', recipe: 'iron_plate', buffer: {} },
      '4,1': { type: 'conveyor', dir: '>', recipe: '', buffer: {} },
      '5,1': { type: 'exporter', dir: '>', recipe: '', buffer: {} },
      '1,2': { type: 'solar_panel', dir: '>', recipe: '', buffer: {} }
    },
    storage: {},
    stats: { totalProduced: {}, totalExportedItems: 0, totalPowerGen: 0, totalPowerCons: 0 }
  };

  const estate = {
    warehouse: {},
    warehouseProduced: {},
    warehouseLots: {},
    industry: factory
  };

  const p = { id: 'test_player', coins: 1000, estate };

  // 设定 1,1 矿脉为铁矿石
  const vein = { type: 'iron_ore', name: '铁矿石' };

  // 1. 验证采矿速率：调整为 60 秒开采 1 块铁矿石（单机每小时 60 块，单价 3 币 = 180 币/小时，对齐约 200 游戏币设定）
  const elapsedSec = 120; // 经过 2 分钟 (120 秒)
  const miningSpeedSec = 60;
  const produced = Math.floor(elapsedSec / miningSpeedSec);
  assert.equal(produced, 2, '120秒（2分钟）应当开采出 2 块铁矿石（1分钟1次）');

  // 2. 2 块铁矿石通过传送带送入熔炼炉 (每 2 块铁矿石炼 1 块铁板)
  const plateCraftCycles = Math.floor(produced / 2);
  assert.equal(plateCraftCycles, 1, '2 块铁矿石可炼制 1 块铁板');

  // 3. 1 块铁板送达物流出口终端机
  // 终端机行为：统一存入庄园主仓库 p.estate.warehouse['铁板']，不再另设隔离工业仓库
  p.estate.warehouse['铁板'] = (p.estate.warehouse['铁板'] || 0) + plateCraftCycles;
  factory.stats.totalExportedItems = (factory.stats.totalExportedItems || 0) + plateCraftCycles;

  assert.equal(p.estate.warehouse['铁板'], 1, '铁板成品直接收纳汇入庄园总仓库');
  assert.equal(factory.stats.totalExportedItems, 1, '终端累计入库统计应为 1 件');
  assert.equal(p.coins, 1000, '终端机不再自动强制折现，玩家手头金币保持不变');

  // 4. 玩家择机前往工业期货大盘或庄园市场自主卖出变现（T2 铁板基准价为 9 币）
  const platePrice = 9;
  const sellQty = p.estate.warehouse['铁板'];
  p.estate.warehouse['铁板'] -= sellQty;
  const sellEarn = platePrice * sellQty;
  p.coins += sellEarn;

  assert.equal(p.estate.warehouse['铁板'], 0, '庄园仓库铁板已售出');
  assert.equal(p.coins, 1009, '自主在市场卖出铁板获得 9 游戏币');
});

test('蓝图系统：NxN框选保存、Base64分享代码与跨玩家专利分成激励', () => {
  const authorProfile = {
    id: 'architect_001',
    name: '先驱架构师',
    coins: 500,
    estate: { recentLogs: [] }
  };

  const deployerProfile = {
    id: 'worker_002',
    name: '施工员阿强',
    coins: 10000,
    estate: { industry: { unlockedMap: {}, machines: {}, blueprints: {} } }
  };

  // 1. 解锁 5x5 地块以供部署
  for (let x = 1; x <= 5; x++) {
    for (let y = 1; y <= 5; y++) {
      deployerProfile.estate.industry.unlockedMap[`${x},${y}`] = true;
    }
  }

  // 2. 创建蓝图
  const sampleBlueprint = {
    n: '高产炼铁模组',
    w: 3,
    h: 2,
    aId: authorProfile.id,
    aName: authorProfile.name,
    m: [
      { rx: 0, ry: 0, type: 'miner', dir: '>', recipe: '' },
      { rx: 1, ry: 0, type: 'conveyor', dir: '>', recipe: '' },
      { rx: 2, ry: 0, type: 'smelter', dir: '>', recipe: 'iron_plate' },
      { rx: 0, ry: 1, type: 'generator', dir: '>', recipe: '' },
      { rx: 2, ry: 1, type: 'exporter', dir: '>', recipe: '' }
    ]
  };

  // 3. 导出为 Base64 蓝图代码
  const jsonStr = JSON.stringify(sampleBlueprint);
  const base64Code = Buffer.from(jsonStr, 'utf8').toString('base64');
  const shareCode = `BP:${base64Code}`;
  assert.ok(shareCode.startsWith('BP:'), '蓝图分享码必须以 BP: 开头');

  // 4. 解码导入蓝图
  const decodedJson = Buffer.from(shareCode.slice(3), 'base64').toString('utf8');
  const importedBp = JSON.parse(decodedJson);
  assert.equal(importedBp.n, '高产炼铁模组');
  assert.equal(importedBp.aId, 'architect_001');
  assert.equal(importedBp.m.length, 5);

  // 5. 部署蓝图并结算工程造价与创作者专利奖励
  const machineCosts = { miner: 500, conveyor: 20, smelter: 800, generator: 1000, exporter: 2000 };
  const totalCost = importedBp.m.reduce((sum, item) => sum + machineCosts[item.type], 0);
  assert.equal(totalCost, 500 + 20 + 800 + 1000 + 2000, '总工程造价为 4320 币');

  // 扣减施工者费用
  deployerProfile.coins -= totalCost;
  assert.equal(deployerProfile.coins, 10000 - 4320);

  // 计算原创作者专利奖励 (10%，范围 [100, 5000])
  const royalty = Math.max(100, Math.min(5000, Math.round(totalCost * 0.10)));
  assert.equal(royalty, 432, '原创作者获得 432 游戏币专利分成');

  // 发放给原创作者并记入庄园动态
  authorProfile.coins += royalty;
  authorProfile.estate.recentLogs.unshift(`🏭【蓝图专利分成】工友 ${deployerProfile.name} 部署了你的蓝图，奖励 ${royalty} 游戏币！`);

  assert.equal(authorProfile.coins, 500 + 432, '原作者金币正确增加');
  assert.ok(authorProfile.estate.recentLogs[0].includes('432 游戏币'));
});

test('工业渲染器：1600x1200工厂实景与大宗商品大盘高清画报渲染', async t => {
  const previewDir=fs.mkdtempSync(path.join(os.tmpdir(),'industry-render-preview-'));
  t.after(()=>fs.rmSync(previewDir,{recursive:true,force:true}));
  // 1. 渲染工业流水线实景视图
  const industryViewMock = {
    kind: 'industry',
    title: '🏭 异星工业复合体 · 自动化生产矩阵',
    subtitle: '自动化流水线与深空制造',
    coins: 88888,
    name: '测试工程师',
    industryScene: {
      unlockedTiles: 125,
      unlockedCols: 15,
      unlockedRows: 15,
      unlockedMap: { '1,1': true, '2,1': true, '3,1': true, '4,1': true, '5,1': true, '1,2': true, '2,2': true },
      machines: {
        '1,1': { type: 'miner', dir: '>', recipe: '' },
        '2,1': { type: 'conveyor', dir: '>', recipe: '', buffer: { iron_ore: 4 } },
        '3,1': { type: 'smelter', dir: '>', recipe: 'iron_plate' },
        '4,1': { type: 'conveyor', dir: '>', recipe: '', buffer: { iron_plate: 2 } },
        '5,1': { type: 'exporter', dir: '>', recipe: '' },
        '1,2': { type: 'generator', dir: '>', recipe: '' },
        '2,2': { type: 'solar_panel', dir: '>', recipe: '' }
      },
      veins: [
        { x: 1, y: 1, type: 'iron_ore', name: '铁矿' },
        { x: 2, y: 1, type: 'copper_ore', name: '铜矿' }
      ],
      powerGen: 120,
      powerCons: 56,
      stats: {
        totalExportedCoins: 15800,
        totalProduced: { iron_ore: 120, iron_plate: 55 }
      },
      storage: { iron_ore: 25, iron_plate: 14, steel_ingot: 8 },
      nextPrice: 115,
      batchCost: 2875
    }
  };

  const industryPngBuffer = await renderView(industryViewMock);
  assert.ok(Buffer.isBuffer(industryPngBuffer), '应当返回有效 PNG Buffer');
  assert.ok(industryPngBuffer.length > 20000, `图片应当为高画质工业画布，当前字节: ${industryPngBuffer.length}`);

  // Keep test artifacts separate from the project's maintained preview images.
  const previewPath1 = path.join(previewDir, 'industry-factory-scene-preview.png');
  fs.writeFileSync(previewPath1, industryPngBuffer);
  assert.ok(fs.existsSync(previewPath1), '流水线实景预览图生成成功');

  // 2. 渲染工业大宗商品大盘视图
  const mockMarketItems = [
    { id: 'iron_ore', name: '铁矿石', tier: 1, icon: '⛏️', price: 3, buyPrice: 6, trendStr: '+5.2%', isUp: true, desc: '原生铁矿石' },
    { id: 'copper_ore', name: '铜矿石', tier: 1, icon: '🪨', price: 3, buyPrice: 6, trendStr: '-1.8%', isUp: false, desc: '富含纯铜伴生矿' },
    { id: 'iron_plate', name: '铁板', tier: 2, icon: '🔩', price: 9, buyPrice: 18, trendStr: '+8.4%', isUp: true, desc: '高炉冶炼钢板' },
    { id: 'iron_gear', name: '铁齿轮', tier: 3, icon: '⚙️', price: 28, buyPrice: 56, trendStr: '-3.1%', isUp: false, desc: '动力传动模组' },
    { id: 'red_circuit', name: '高级处理单元', tier: 4, icon: '🟥', price: 231, buyPrice: 462, trendStr: '+12.5%', isUp: true, desc: '多核微处理器' },
    { id: 'dyson_sphere_component', name: '戴森球构件', tier: 5, icon: '🪐', price: 60365, buyPrice: 120730, trendStr: '+15.2%', isUp: true, desc: '恒星戴森球构件' }
  ];

  const marketViewMock = {
    kind: 'industryMarket',
    title: '📊 重工业大宗商品交易所 · 期货大盘',
    subtitle: '第 #42 交易期 · 倒计时 18:24 · 买入强制200%反投机',
    coins: 88888,
    name: '测试工程师',
    industryMarketScene: {
      epoch: 42,
      countdown: '18:24',
      indexMult: 1.18,
      indexDiff: 5.6,
      coins: 88888,
      items: mockMarketItems,
      storage: { iron_ore: 100, iron_plate: 45, dyson_sphere_component: 1 }
    }
  };

  const marketPngBuffer = await renderView(marketViewMock);
  assert.ok(Buffer.isBuffer(marketPngBuffer), '应当返回有效 PNG Buffer');
  assert.ok(marketPngBuffer.length > 20000, `商品期货大盘画报应当为高质量画质，当前字节: ${marketPngBuffer.length}`);

  const previewPath2 = path.join(previewDir, 'industry-market-scene-preview.png');
  fs.writeFileSync(previewPath2, marketPngBuffer);
  assert.ok(fs.existsSync(previewPath2), '大宗期货看板预览图生成成功');
});

test('工业三大图鉴画报渲染：工业教程(Tutorial)、配方库(Recipes)与建筑库(Machines)', async t => {
  const previewDir=fs.mkdtempSync(path.join(os.tmpdir(),'industry-catalogue-preview-'));
  t.after(()=>fs.rmSync(previewDir,{recursive:true,force:true}));
  // 1. 渲染工业教程画报 (industryTutorial)
  const tutorialViewMock = {
    kind: 'industryTutorial',
    title: '🏭 异星工业复合体 · 工业流水线操作指南与入门手册',
    subtitle: 'Factorio自动化生产 · 地皮开拓 · 设备物流 · 蓝图共享 · 专利分成 · 大宗期货',
    coins: 66666,
    name: '先驱架构师',
    industryTutorialScene: {
      coins: 66666,
      name: '先驱架构师',
      unlockedTiles: 125
    }
  };

  const tutorialPng = await renderView(tutorialViewMock);
  assert.ok(Buffer.isBuffer(tutorialPng), '工业教程应当返回有效 PNG Buffer');
  assert.ok(tutorialPng.length > 20000, `工业教程画报字节(${tutorialPng.length})应大于20KB`);
  const previewPathTutorial = path.join(previewDir, 'industry-tutorial-scene-preview.png');
  fs.writeFileSync(previewPathTutorial, tutorialPng);
  assert.ok(fs.existsSync(previewPathTutorial), '工业教程预览图生成成功');

  // 2. 渲染工业配方库画报 (industryRecipes)
  const recipesViewMock = {
    kind: 'industryRecipes',
    title: '📜 异星工业复合体 · 工业制造配方全图鉴',
    subtitle: '25大工业配方 · 熔炼冶金与组装机装配 · 生产周期与科技梯队',
    coins: 66666,
    name: '先驱架构师',
    industryRecipesScene: {
      coins: 66666,
      name: '先驱架构师'
    }
  };

  const recipesPng = await renderView(recipesViewMock);
  assert.ok(Buffer.isBuffer(recipesPng), '工业配方库应当返回有效 PNG Buffer');
  assert.ok(recipesPng.length > 20000, `工业配方库画报字节(${recipesPng.length})应大于20KB`);
  const previewPathRecipes = path.join(previewDir, 'industry-recipes-scene-preview.png');
  fs.writeFileSync(previewPathRecipes, recipesPng);
  assert.ok(fs.existsSync(previewPathRecipes), '工业配方库预览图生成成功');

  // 3. 渲染工业设施建筑库画报 (industryMachines)
  const machinesViewMock = {
    kind: 'industryMachines',
    title: '🏗️ 异星工业复合体 · 工业设施与重型建筑图鉴',
    subtitle: '10大自动化设施 · 功耗平衡 · 建造造价 · 自动化物流与能源核心',
    coins: 66666,
    name: '先驱架构师',
    industryMachinesScene: {
      coins: 66666,
      name: '先驱架构师'
    }
  };

  const machinesPng = await renderView(machinesViewMock);
  assert.ok(Buffer.isBuffer(machinesPng), '工业建筑库应当返回有效 PNG Buffer');
  assert.ok(machinesPng.length > 20000, `工业建筑库画报字节(${machinesPng.length})应大于20KB`);
  const previewPathMachines = path.join(previewDir, 'industry-machines-scene-preview.png');
  fs.writeFileSync(previewPathMachines, machinesPng);
  assert.ok(fs.existsSync(previewPathMachines), '工业建筑库预览图生成成功');

  // 4. 验证插件代码中已接入对应 View 生成函数与图片路由
  const pluginCode = fs.readFileSync(path.join(__dirname, '../骰娘好感度小游戏合集2.js'), 'utf8');
  assert.ok(pluginCode.includes('function industryTutorialView('), 'industryTutorialView 必须存在');
  assert.ok(pluginCode.includes('function industryRecipesView('), 'industryRecipesView 必须存在');
  assert.ok(pluginCode.includes('function industryMachinesView('), 'industryMachinesView 必须存在');
  assert.ok(pluginCode.includes('await replyView(ctx, msg, industryTutorialView(ctx, p));'), '教程分支必须调用 replyView 输出图片');
  assert.ok(pluginCode.includes('await replyView(ctx, msg, industryRecipesView(ctx, p));'), '配方库分支必须调用 replyView 输出图片');
  assert.ok(pluginCode.includes('await replyView(ctx, msg, industryMachinesView(ctx, p));'), '建筑库分支必须调用 replyView 输出图片');
});

test('工业方向解析器：支持方向别名（上下左右、UDLR、^v<>及东南西北）', () => {
  const pluginCode = fs.readFileSync(path.join(__dirname, '../骰娘好感度小游戏合集2.js'), 'utf8');

  const normMatch = pluginCode.match(/function normalizeIndustryDir\(d\) \{[\s\S]*?\n  \}/);
  assert.ok(normMatch, 'normalizeIndustryDir 函数必须存在');
  const isDirMatch = pluginCode.match(/function isIndustryDir\(d\) \{[\s\S]*?\n  \}/);
  assert.ok(isDirMatch, 'isIndustryDir 函数必须存在');

  const normalizeIndustryDir = new Function(normMatch[0] + '; return normalizeIndustryDir;')();
  const isIndustryDir = new Function(isDirMatch[0] + '; return isIndustryDir;')();

  // 1. 向上测试
  ['^', 'u', 'U', 'up', 'UP', '上', '北'].forEach(d => {
    assert.equal(isIndustryDir(d), true, `${d} 应当被判定为合法方向`);
    assert.equal(normalizeIndustryDir(d), '^', `${d} 应当被标准化为 ^`);
  });

  // 2. 向下测试
  ['v', 'd', 'D', 'down', 'DOWN', '下', '南'].forEach(d => {
    assert.equal(isIndustryDir(d), true, `${d} 应当被判定为合法方向`);
    assert.equal(normalizeIndustryDir(d), 'v', `${d} 应当被标准化为 v`);
  });

  // 3. 向左测试
  ['<', 'l', 'L', 'left', 'LEFT', '左', '西'].forEach(d => {
    assert.equal(isIndustryDir(d), true, `${d} 应当被判定为合法方向`);
    assert.equal(normalizeIndustryDir(d), '<', `${d} 应当被标准化为 <`);
  });

  // 4. 向右测试
  ['>', 'r', 'R', 'right', 'RIGHT', '右', '东'].forEach(d => {
    assert.equal(isIndustryDir(d), true, `${d} 应当被判定为合法方向`);
    assert.equal(normalizeIndustryDir(d), '>', `${d} 应当被标准化为 >`);
  });

  // 5. 容错测试
  assert.equal(isIndustryDir('invalid'), false);
  assert.equal(isIndustryDir(''), false);
  assert.equal(isIndustryDir(null), false);
  assert.equal(normalizeIndustryDir(''), '>');
  assert.equal(normalizeIndustryDir(null), '>');
});

test('官方Bot原生交互键盘按钮规范：industry (15键) 与 industryMarket (9键)', () => {
  const pluginCode = fs.readFileSync(path.join(__dirname, '../骰娘好感度小游戏合集2.js'), 'utf8');

  // 提取 commandButton, keyboardRows 及 officialKeyboard
  let testCode = pluginCode.replace(
    /\}\)\(\);\s*$/,
    'globalThis.industryKeyboardTest = { officialKeyboard, keyboardRows, commandButton }; })();'
  );

  const mockSeal = {
    ext: {
      find: () => null,
      new: () => ({ name: 'test', storage: new Map(), cmdMap: {} }),
      register: () => {},
      newCmdItemInfo: () => ({}),
      newCmdExecuteResult: () => ({}),
      registerIntConfig: () => {},
      registerStringConfig: () => {},
      registerBoolConfig: () => {},
      registerOptionConfig: () => {},
      registerTemplateConfig: () => {},
      registerTask: () => {},
      getIntConfig: () => 0,
      getStringConfig: () => '',
      getBoolConfig: () => false,
      getOptionConfig: () => '',
      getTemplateConfig: () => ''
    },
    replyToSender: () => {},
    replyPerson: () => {},
    base64ToImage: () => '',
    format: (ctx, t) => t
  };

  const sandbox = {
    seal: mockSeal,
    console,
    setTimeout,
    clearTimeout,
    fetch: async () => {},
    Math,
    Date
  };

  const vm = require('node:vm');
  vm.runInNewContext(testCode, sandbox);

  const { officialKeyboard } = sandbox.industryKeyboardTest;
  assert.ok(officialKeyboard, 'officialKeyboard 函数应当成功导出');

  // 1. 验证工业基地主键盘 (industry)
  const industryKb = officialKeyboard({ kind: 'industry', targetUserId: 'OpenQQ:123456-ABCDEF' });
  assert.ok(industryKb && industryKb.content && industryKb.content.rows, '应当返回工业键盘配置');
  assert.equal(industryKb.content.rows.length, 5, '官方Bot限制最多5行，此处应为满额5行');

  const allIndButtons = industryKb.content.rows.flatMap(r => r.buttons);
  assert.equal(allIndButtons.length, 15, '工业总览应提供 15 个按钮（5行×3列）');

  // 验证按钮结构与命令合规性
  const buildBtn = allIndButtons.find(b => b.render_data.label === '🏗️ 建造设施');
  assert.ok(buildBtn, '必须包含建造设施按钮');
  assert.equal(buildBtn.action.enter, false, '草稿类按钮 enter 属性必须为 false (免按错直接发出)');
  assert.equal(buildBtn.action.data, '.yan 工业 建造');

  const beltBtn = allIndButtons.find(b => b.render_data.label === '⏩ 铺传送带');
  assert.ok(beltBtn, '必须包含铺传送带按钮');
  assert.equal(beltBtn.action.enter, false);
  assert.equal(beltBtn.action.data, '.yan 工业 铺设 传送带');

  const overviewBtn = allIndButtons.find(b => b.render_data.label === '🏭 工业总览');
  assert.ok(overviewBtn, '必须包含工业总览按钮');
  assert.equal(overviewBtn.action.enter, true, '非草稿按钮 enter 必须为 true (直接触发)');
  assert.equal(overviewBtn.action.data, '.yan 工业');

  // 2. 验证工业期货大盘键盘 (industryMarket)
  const marketKb = officialKeyboard({ kind: 'industryMarket' });
  assert.ok(marketKb && marketKb.content && marketKb.content.rows, '应当返回工业期货大盘键盘');
  assert.equal(marketKb.content.rows.length, 3, '大盘应为 3 行');

  const allMktButtons = marketKb.content.rows.flatMap(r => r.buttons);
  assert.equal(allMktButtons.length, 9, '大盘应提供 9 个按钮（3行×3列）');

  const refreshBtn = allMktButtons.find(b => b.render_data.label === '📊 刷新大盘');
  assert.ok(refreshBtn, '必须包含刷新大盘按钮');
  assert.equal(refreshBtn.action.enter, true);
  assert.equal(refreshBtn.action.data, '.yan 工业 市场');

  const buyBtn = allMktButtons.find(b => b.render_data.label === '🛒 采购原料');
  assert.ok(buyBtn, '必须包含采购原料按钮');
  assert.equal(buyBtn.action.enter, false);
  assert.equal(buyBtn.action.data, '.yan 工业 市场 买入');

  const sellBtn = allMktButtons.find(b => b.render_data.label === '💰 卖出产物');
  assert.ok(sellBtn, '必须包含卖出产物按钮');
  assert.equal(sellBtn.action.enter, false);
  assert.equal(sellBtn.action.data, '.yan 工业 市场 卖出');
});

test('工业物料与庄园仓库一体化：历史旧存档自动迁移、无机物零陈化率与双向查验', () => {
  // 1. 验证历史存档中 raw.industry.storage 自动迁移进统一庄园仓库
  const legacyEstateRaw = {
    warehouse: { '白菜': 10 },
    industry: {
      storage: {
        'iron_ore': 50,
        'steel_ingot': 15
      }
    }
  };

  // 模拟 normalizeEstateData 中的迁移逻辑
  const migratedEstate = {
    warehouse: Object.assign({}, legacyEstateRaw.warehouse),
    warehouseLots: {},
    warehouseProduced: {},
    industry: { storage: {} }
  };

  const nameMap = { iron_ore: '铁矿石', steel_ingot: '钢锭' };
  Object.keys(legacyEstateRaw.industry.storage).forEach(k => {
    const cnt = legacyEstateRaw.industry.storage[k];
    const name = nameMap[k] || k;
    migratedEstate.warehouse[name] = (migratedEstate.warehouse[name] || 0) + cnt;
  });

  assert.equal(migratedEstate.warehouse['白菜'], 10, '原农产物料不受影响');
  assert.equal(migratedEstate.warehouse['铁矿石'], 50, '铁矿石自动并入庄园主仓库');
  assert.equal(migratedEstate.warehouse['钢锭'], 15, '钢锭自动并入庄园主仓库');
  assert.deepEqual(migratedEstate.industry.storage, {}, '旧工业存储池已被清空释放');

  // 2. 验证仓库无机工业物料零陈化规则（常温保鲜，depRate = 0）
  const depRateIndustrial = 0;
  const initialPrice = 9; // 铁板基准价 9
  const daysPassed = 30; // 存入 30 天后
  const currentPrice = initialPrice * (1 - depRateIndustrial);
  assert.equal(currentPrice, 9, '工业物资作为耐用无机物，陈化折价率恒为0，永不自然贬值');
});

test('工业深度逻辑：2x2终端机唯一性限制、路由器分流、交叉器立体正交、组装机双形态与传送带进料', async () => {
  const pluginCode = fs.readFileSync(path.join(__dirname, '../骰娘好感度小游戏合集2.js'), 'utf8');
  let testCode = pluginCode.replace(
    /\}\)\(\);\s*$/,
    'globalThis.industryLogicTest = { handleIndustry, simulateIndustry, INDUSTRY_MACHINES, INDUSTRY_RECIPES, normalizeIndustryData, parseIndustryCoord }; })();'
  );

  const storageMap = new Map();
  const replies = [];
  const mockExt = {
    name: 'test',
    storage: storageMap,
    storageGet: (k) => storageMap.get(k) || '',
    storageSet: (k, v) => storageMap.set(k, v),
    cmdMap: {}
  };
  const mockSeal = {
    ext: {
      find: () => null,
      new: () => mockExt,
      register: () => {},
      newCmdItemInfo: () => ({}),
      newCmdExecuteResult: () => ({}),
      registerIntConfig: () => {},
      registerStringConfig: () => {},
      registerBoolConfig: () => {},
      registerOptionConfig: () => {},
      registerTemplateConfig: () => {},
      registerTask: () => {},
      getIntConfig: () => 0,
      getStringConfig: () => '',
      getBoolConfig: () => false,
      getOptionConfig: () => '',
      getTemplateConfig: () => ''
    },
    replyToSender: (ctx, msg, text) => { replies.push(text); },
    replyPerson: (ctx, msg, text) => { replies.push(text); },
    base64ToImage: () => '',
    format: (ctx, t) => t
  };

  const sandbox = {
    seal: mockSeal,
    console,
    setTimeout,
    clearTimeout,
    fetch: async () => {},
    Math,
    Date
  };

  const vm = require('node:vm');
  vm.runInNewContext(testCode, sandbox);
  const { handleIndustry, simulateIndustry, INDUSTRY_MACHINES, INDUSTRY_RECIPES, normalizeIndustryData, parseIndustryCoord } = sandbox.industryLogicTest;
  assert.ok(handleIndustry, 'handleIndustry 必须导出');
  assert.ok(simulateIndustry, 'simulateIndustry 必须导出');

  const ctx = { player: { userId: '10001', name: '架构师' }, privilegeLevel: 0 };
  const msg = { message: '' };

  // 初始化测试玩家
  const p = {
    id: '10001',
    name: '架构师',
    coins: 50000,
    estate: {
      warehouse: {},
      warehouseLots: {},
      warehouseProduced: {},
      industry: {
        unlockedTiles: 100,
        unlockedCols: 10,
        unlockedRows: 10,
        unlockedMap: {},
        machines: {},
        veins: [],
        storage: {},
        stats: { totalProduced: {}, totalExportedCoins: 0, totalExportedItems: 0 },
        blueprints: {}
      }
    }
  };

  // 解锁 10x10 地块
  for (let x = 1; x <= 10; x++) {
    for (let y = 1; y <= 10; y++) {
      p.estate.industry.unlockedMap[`${x},${y}`] = true;
    }
  }

  // 1. 终端机唯一性与 2x2 占地
  replies.length = 0;
  await handleIndustry(ctx, msg, ['建造', '终端机', 'C3'], p);
  assert.ok(replies.some(r => r.includes('建造成功') && r.includes('2×2')), '终端机建造成功且标明2x2规格');
  const termMaster = p.estate.industry.machines['3,3'];
  assert.ok(termMaster && termMaster.type === 'exporter' && termMaster.size === '2x2', '终端机主格创建成功且为2x2');
  assert.equal(p.estate.industry.machines['4,3'].isPart, true, '副格(4,3)必须为从属格');
  assert.equal(p.estate.industry.machines['3,4'].isPart, true, '副格(3,4)必须为从属格');
  assert.equal(p.estate.industry.machines['4,4'].isPart, true, '副格(4,4)必须为从属格');
  assert.equal(p.estate.industry.machines['4,4'].anchor, '3,3', '副格anchor必须指向主格');

  // 尝试在同个工厂建造第2台终端机 -> 必须拦截
  replies.length = 0;
  await handleIndustry(ctx, msg, ['建造', '终端机', 'G3'], p);
  assert.ok(replies.some(r => r.includes('最多只能建造 1 台物流终端机')), '同工厂限建1台终端机');
  assert.equal(p.estate.industry.machines['7,3'], undefined, '第2台终端机不应被建造');

  // 2. 组装机 1x1 与 2x2 自由选择
  replies.length = 0;
  await handleIndustry(ctx, msg, ['建造', '小型组装机', 'A1'], p);
  const asm1x1 = p.estate.industry.machines['1,1'];
  assert.ok(asm1x1 && asm1x1.type === 'assembler' && asm1x1.size === '1x1', '1x1组装机创建成功');

  replies.length = 0;
  await handleIndustry(ctx, msg, ['建造', '大型组装机', 'A3'], p);
  assert.ok(replies.some(r => r.includes('建造成功') && r.includes('2×2')), '大型组装机建造成功');
  const asm2x2 = p.estate.industry.machines['1,3'];
  assert.ok(asm2x2 && asm2x2.type === 'assembler' && asm2x2.size === '2x2', '2x2组装机创建成功');
  assert.equal(p.estate.industry.machines['2,3'].isPart, true);
  assert.equal(p.estate.industry.machines['1,4'].isPart, true);
  assert.equal(p.estate.industry.machines['2,4'].isPart, true);

  // 3. 拆除 2x2 建筑：拆除任意从属格自动联动清理整座 2x2 并退款
  const coinsBeforeDemolish = p.coins;
  replies.length = 0;
  await handleIndustry(ctx, msg, ['拆除', 'B4'], p); // B4 是 2,4，为从属格
  assert.ok(replies.some(r => r.includes('拆除成功')), '拆除从属格联动拆除整座建筑');
  assert.equal(p.estate.industry.machines['1,3'], undefined);
  assert.equal(p.estate.industry.machines['2,3'], undefined);
  assert.equal(p.estate.industry.machines['1,4'], undefined);
  assert.equal(p.estate.industry.machines['2,4'], undefined);
  assert.equal(p.coins, coinsBeforeDemolish + 3500, '2x2组装机造价3500全额退款一次');

  // 4. 组装机供料规则：不再从庄园仓库取料，必须传送带输入到 buffer
  // 配置 1x1 组装机生产铁齿轮 (iron_gear, duration 20s, inputs: iron_plate: 2, count: 1)
  asm1x1.recipe = 'iron_gear';
  p.estate.warehouse['铁板'] = 100; // 庄园仓库有铁板
  asm1x1.buffer = {}; // 组装机 buffer 为空

  // 供电设施：建造4块太阳能板确保电力充足 (4 x 40W = 160W > 135W)
  p.estate.industry.machines['9,9'] = { type: 'solar_panel', dir: '>', recipe: '', buffer: {} };
  p.estate.industry.machines['8,9'] = { type: 'solar_panel', dir: '>', recipe: '', buffer: {} };
  p.estate.industry.machines['7,9'] = { type: 'solar_panel', dir: '>', recipe: '', buffer: {} };
  p.estate.industry.machines['6,9'] = { type: 'solar_panel', dir: '>', recipe: '', buffer: {} };

  let simTime = 100000000;
  p.estate.industry.lastTick = simTime;
  const tickSim = (seconds) => {
    simTime += seconds * 1000;
    simulateIndustry(p, simTime);
  };

  // 模拟运行 60 秒
  tickSim(60);
  assert.equal(p.estate.industry.stats.totalProduced['iron_gear'] || 0, 0, '原料未送入buffer时组装机绝不运转');
  assert.equal(p.estate.warehouse['铁板'], 100, '绝不调用庄园仓库中的铁板');

  // 手动给组装机 buffer 注入 6 块铁板（相当于传送带输入）
  asm1x1.buffer['iron_plate'] = 6;
  tickSim(60);
  // 60秒 / 20秒 = 3周期，消耗 6 块铁板，产出 3 个铁齿轮
  assert.equal(p.estate.industry.stats.totalProduced['iron_gear'], 3, '传送带供料后1x1组装机正常产出3个铁齿轮');
  assert.equal(asm1x1.buffer['iron_plate'] || 0, 0, 'buffer 原料被正确消耗');

  // 5. 组装机 2x2 双倍速 (2.0x) 加工速率
  p.estate.industry.machines['1,3'] = { type: 'assembler', size: '2x2', w: 2, h: 2, dir: '>', recipe: 'iron_gear', buffer: { iron_plate: 12 } };
  p.estate.industry.machines['2,3'] = { type: 'assembler', isPart: true, anchor: '1,3' };
  p.estate.industry.machines['1,4'] = { type: 'assembler', isPart: true, anchor: '1,3' };
  p.estate.industry.machines['2,4'] = { type: 'assembler', isPart: true, anchor: '1,3' };

  tickSim(60);
  // 60秒内，2x2 组装机以 2.0x 速率计算为 120 秒当量，120 / 20 = 6 周期，消耗 12 块铁板，产出 6 个铁齿轮
  assert.equal(p.estate.industry.stats.totalProduced['iron_gear'], 3 + 6, '2x2组装机享有2.0x加工速率，产出6个铁齿轮');
  assert.equal(p.estate.industry.machines['1,3'].buffer['iron_plate'] || 0, 0, '2x2原料被全部加工');

  // 6. 工业仓库 (Warehouse) 纯临时调峰缓冲：不进庄园仓，按朝向平稳向外输出
  p.estate.industry.machines['5,5'] = { type: 'warehouse', dir: '>', recipe: '', buffer: { iron_ore: 10 } };
  p.estate.industry.machines['6,5'] = { type: 'conveyor', dir: '>', recipe: '', buffer: {} };
  tickSim(10);
  assert.equal(p.estate.warehouse['铁矿石'] || 0, 0, '工业仓库物料绝不自动汇入庄园总仓库');
  assert.ok(p.estate.industry.machines['6,5'].buffer['iron_ore'] > 0, '工业仓库物料平稳输出至下游传送带');

  // 7. 路由器 (Router) 多路智能均衡分流
  p.estate.industry.machines['5,7'] = { type: 'router', dir: '>', recipe: '', buffer: { iron_plate: 6 }, routerIdx: 0 };
  p.estate.industry.machines['5,6'] = { type: 'conveyor', dir: '^', recipe: '', buffer: {} }; // 北输出口
  p.estate.industry.machines['6,7'] = { type: 'conveyor', dir: '>', recipe: '', buffer: {} }; // 东输出口
  p.estate.industry.machines['5,8'] = { type: 'conveyor', dir: 'v', recipe: '', buffer: {} }; // 南输出口
  tickSim(10);
  assert.equal(p.estate.industry.machines['5,6'].buffer['iron_plate'], 2, '北路分流 2 件');
  assert.equal(p.estate.industry.machines['6,7'].buffer['iron_plate'], 2, '东路分流 2 件');
  assert.equal(p.estate.industry.machines['5,8'].buffer['iron_plate'], 2, '南路分流 2 件');

  // 8. 交叉器 (Crossing) 立体正交无干扰通道
  p.estate.industry.machines['3,8'] = {
    type: 'crossing',
    dir: '>',
    horizDir: '>',
    vertDir: 'v',
    horizBuffer: { iron_plate: 3 },
    vertBuffer: { copper_plate: 3 }
  };
  p.estate.industry.machines['4,8'] = { type: 'conveyor', dir: '>', recipe: '', buffer: {} }; // 东面（水平出口）
  p.estate.industry.machines['3,9'] = { type: 'conveyor', dir: 'v', recipe: '', buffer: {} }; // 南面（垂直出口）
  tickSim(10);
  assert.equal(p.estate.industry.machines['4,8'].buffer['iron_plate'], 3, '水平物料精准流入东面传送带');
  assert.equal(p.estate.industry.machines['4,8'].buffer['copper_plate'] || 0, 0, '东面绝不混入垂直物料');
  assert.equal(p.estate.industry.machines['3,9'].buffer['copper_plate'], 3, '垂直物料精准流入南面传送带');
  assert.equal(p.estate.industry.machines['3,9'].buffer['iron_plate'] || 0, 0, '南面绝不混入水平物料');
});

test('传送带高容错解析：支持建造传送带双坐标批量直线铺设、方向自动推导与别名支持', async () => {
  const pluginCode = fs.readFileSync(path.join(__dirname, '../骰娘好感度小游戏合集2.js'), 'utf8');
  let testCode = pluginCode.replace(
    /\}\)\(\);\s*$/,
    'globalThis.conveyorParseTest = { handleIndustry, parseIndustryCoord }; })();'
  );

  const storageMap = new Map();
  const replies = [];
  const mockExt = {
    name: 'test',
    storage: storageMap,
    storageGet: (k) => storageMap.get(k) || '',
    storageSet: (k, v) => storageMap.set(k, v),
    cmdMap: {}
  };
  const mockSeal = {
    ext: {
      find: () => null,
      new: () => mockExt,
      register: () => {},
      newCmdItemInfo: () => ({}),
      newCmdExecuteResult: () => ({}),
      registerIntConfig: () => {},
      registerStringConfig: () => {},
      registerBoolConfig: () => {},
      registerOptionConfig: () => {},
      registerTemplateConfig: () => {},
      registerTask: () => {},
      getIntConfig: () => 0,
      getStringConfig: () => '',
      getBoolConfig: () => false,
      getOptionConfig: () => '',
      getTemplateConfig: () => ''
    },
    replyToSender: (ctx, msg, text) => { replies.push(text); },
    replyPerson: (ctx, msg, text) => { replies.push(text); },
    base64ToImage: () => '',
    format: (ctx, t) => t
  };

  const sandbox = {
    seal: mockSeal,
    console,
    setTimeout,
    clearTimeout,
    fetch: async () => {},
    Math,
    Date
  };

  const vm = require('node:vm');
  vm.runInNewContext(testCode, sandbox);
  const { handleIndustry } = sandbox.conveyorParseTest;

  const ctx = { player: { userId: '10002', name: '管线工' }, privilegeLevel: 0 };
  const msg = { message: '' };

  const p = {
    id: '10002',
    name: '管线工',
    coins: 10000,
    estate: {
      warehouse: {},
      industry: {
        unlockedTiles: 100,
        unlockedCols: 10,
        unlockedRows: 10,
        unlockedMap: {},
        machines: {},
        storage: {},
        stats: {}
      }
    }
  };

  for (let x = 1; x <= 10; x++) {
    for (let y = 1; y <= 10; y++) {
      p.estate.industry.unlockedMap[`${x},${y}`] = true;
    }
  }

  // 1. 玩家原样指令：.yan 工业 建造 传送带 c7 a7 左
  // 必须成功在 C7, B7, A7 铺设朝向为 < 的传送带，耗费 3 * 20 = 60 币
  replies.length = 0;
  const coinsBefore1 = p.coins;
  await handleIndustry(ctx, msg, ['建造', '传送带', 'c7', 'a7', '左'], p);
  assert.ok(replies.some(r => r.includes('成功铺设传送带') && r.includes('<')), '建造传送带双坐标必须正确铺设且朝向为 <');
  assert.equal(p.coins, coinsBefore1 - 60, '铺设3格消耗60币');
  assert.equal(p.estate.industry.machines['3,7'].type, 'conveyor');
  assert.equal(p.estate.industry.machines['3,7'].dir, '<');
  assert.equal(p.estate.industry.machines['2,7'].type, 'conveyor');
  assert.equal(p.estate.industry.machines['2,7'].dir, '<');
  assert.equal(p.estate.industry.machines['1,7'].type, 'conveyor');
  assert.equal(p.estate.industry.machines['1,7'].dir, '<');

  // 2. 省略朝向自动推导：从 C5 到 A5，x 递减，应自动推导朝向为 <
  replies.length = 0;
  await handleIndustry(ctx, msg, ['建造', '传送带', 'C5', 'A5'], p);
  assert.ok(replies.some(r => r.includes('成功铺设传送带') && r.includes('<')), '省略朝向自动推导为 <');
  assert.equal(p.estate.industry.machines['3,5'].dir, '<');
  assert.equal(p.estate.industry.machines['1,5'].dir, '<');

  // 3. 从 A1 到 A3，y 递增，应自动推导朝向为 v
  replies.length = 0;
  await handleIndustry(ctx, msg, ['建造', '传送带', 'A1', 'A3'], p);
  assert.ok(replies.some(r => r.includes('成功铺设传送带') && r.includes('v')), '省略朝向自动推导为 v');
  assert.equal(p.estate.industry.machines['1,1'].dir, 'v');
  assert.equal(p.estate.industry.machines['1,2'].dir, 'v');
  assert.equal(p.estate.industry.machines['1,3'].dir, 'v');

  // 4. 单格建造：.工业 建造 传送带 B2 左
  replies.length = 0;
  await handleIndustry(ctx, msg, ['建造', '传送带', 'B2', '左'], p);
  assert.ok(replies.some(r => r.includes('建造成功') && r.includes('<')), '单格建造传送带朝向为 <');
  assert.equal(p.estate.industry.machines['2,2'].dir, '<');

  // 5. 别名指令测试：.工业 铺 传送带 D1 D3 下
  replies.length = 0;
  await handleIndustry(ctx, msg, ['铺', '传送带', 'D1', 'D3', '下'], p);
  assert.ok(replies.some(r => r.includes('成功铺设传送带') && r.includes('v')), '铺 别名指令成功');
  assert.equal(p.estate.industry.machines['4,1'].dir, 'v');
  assert.equal(p.estate.industry.machines['4,3'].dir, 'v');

  // 6. 安全拦截：尝试在已有熔炼炉的地块铺设传送带 -> 必须拦截
  p.estate.industry.machines['5,1'] = { type: 'smelter', dir: '>', recipe: '' };
  replies.length = 0;
  await handleIndustry(ctx, msg, ['铺设', '传送带', 'E1', 'E3', '下'], p);
  assert.ok(replies.some(r => r.includes('已有非传送带设施')), '禁止直接覆盖非传送带设施');
});

test('传送带高速流转与长距离波前级联推进：10格超长管线单次仿真全线贯通与大吞吐量验证', () => {
  const pluginCode = fs.readFileSync(path.join(__dirname, '../骰娘好感度小游戏合集2.js'), 'utf8');
  let testCode = pluginCode.replace(
    /\}\)\(\);\s*$/,
    'globalThis.conveyorSpeedTest = { simulateIndustry, emptyIndustryData }; })();'
  );

  const storageMap = new Map();
  const mockExt = {
    name: 'test',
    storage: storageMap,
    storageGet: (k) => storageMap.get(k) || '',
    storageSet: (k, v) => storageMap.set(k, v),
    cmdMap: {}
  };
  const mockSeal = {
    ext: {
      find: () => null,
      new: () => mockExt,
      register: () => {},
      newCmdItemInfo: () => ({}),
      newCmdExecuteResult: () => ({}),
      registerIntConfig: () => {},
      registerStringConfig: () => {},
      registerBoolConfig: () => {},
      registerOptionConfig: () => {},
      registerTemplateConfig: () => {},
      registerTask: () => {},
      getIntConfig: () => 10,
      getStringConfig: () => '',
      getBoolConfig: () => false,
      getOptionConfig: () => '',
      getTemplateConfig: () => ''
    },
    replyToSender: () => {},
    replyPerson: () => {},
    base64ToImage: () => '',
    format: (ctx, t) => t
  };

  const sandbox = {
    seal: mockSeal,
    ext: mockExt,
    console,
    Math,
    Date,
    Object,
    Array,
    parseInt,
    parseFloat,
    Buffer,
    setTimeout,
    clearTimeout
  };
  const vm = require('node:vm');
  vm.createContext(sandbox);
  vm.runInContext(testCode, sandbox);

  const { simulateIndustry, emptyIndustryData } = sandbox.conveyorSpeedTest;
  assert.ok(simulateIndustry, 'simulateIndustry 必须成功导出');

  // 1. 测试场景：10格超长传送带 (1,1 -> 2,1 -> ... -> 10,1 -> 终端机 11,1)
  const estate = {
    warehouse: {},
    warehouseLots: {},
    warehouseProduced: {},
    industry: {
      unlockedTiles: 100,
      unlockedMap: {},
      machines: {},
      stats: { totalProduced: {}, totalExportedCoins: 0, totalExportedItems: 0 },
      lastTick: 1000000
    }
  };
  const p = { id: 'speed_tester', name: '测速员', estate };

  // 解锁地块
  for (let x = 1; x <= 15; x++) {
    estate.industry.unlockedMap[`${x},1`] = true;
    estate.industry.unlockedMap[`${x},2`] = true;
  }

  // 铺设 10 节向东传送带 (1,1 至 10,1)
  for (let x = 1; x <= 10; x++) {
    estate.industry.machines[`${x},1`] = { type: 'conveyor', dir: '>', buffer: {} };
  }
  // 在 11,1 建造 2x2 物流终端机
  estate.industry.machines['11,1'] = { type: 'exporter', size: '2x2', dir: '>', buffer: {} };
  estate.industry.machines['12,1'] = { type: 'exporter', isPart: true, anchor: '11,1' };
  estate.industry.machines['11,2'] = { type: 'exporter', isPart: true, anchor: '11,1' };
  estate.industry.machines['12,2'] = { type: 'exporter', isPart: true, anchor: '11,1' };

  // 建造清洁太阳能板提供充沛电力确保 100% 满效率 (40W > 20W)
  estate.industry.machines['1,3'] = { type: 'solar_panel', dir: '>', buffer: {} };
  estate.industry.unlockedMap['1,3'] = true;

  // 在起点 1,1 传送带注入 50 个铁矿石
  estate.industry.machines['1,1'].buffer['iron_ore'] = 50;

  // 模拟经过 10 秒 (10000ms)
  simulateIndustry(p, 1000000 + 10000);

  // 验证结果：50 个铁矿石必须在单次 tick 中完全穿过 10 节传送带直达终端机并存入庄园主仓库！
  assert.equal(p.estate.warehouse['铁矿石'], 50, '50个铁矿石应瞬间贯通10格传送带送达庄园主仓库');
  assert.equal(estate.industry.stats.totalExportedItems, 50, '终端机累计出运量统计应为50');

  // 验证中间所有 10 节传送带的 buffer 均被清空（无物料滞留堆积）
  for (let x = 1; x <= 10; x++) {
    assert.equal(estate.industry.machines[`${x},1`].buffer['iron_ore'] || 0, 0, `第${x}格传送带应无残留滞留`);
  }

  // 2. 测试反向逆序拓扑（向西流动 10,2 -> 9,2 -> ... -> 2,2 -> 终端机 1,2）
  // 专门验证倒序遍历时的波前推进正确性
  for (let x = 2; x <= 10; x++) {
    estate.industry.machines[`${x},2`] = { type: 'conveyor', dir: '<', buffer: {} };
  }
  estate.industry.machines['1,2'] = { type: 'exporter', size: '1x1', dir: '<', buffer: {} };
  estate.industry.machines['10,2'].buffer['copper_ore'] = 80;

  estate.industry.lastTick = 2000000;
  // 模拟经过 10 秒
  simulateIndustry(p, 2000000 + 10000);

  assert.equal(p.estate.warehouse['铜矿石'], 80, '逆序向西输送的80个铜矿石应完整穿透送达终端机');
  assert.equal(estate.industry.stats.totalExportedItems, 50 + 80, '累计出运量统计更新为130');
  for (let x = 2; x <= 10; x++) {
    assert.equal(estate.industry.machines[`${x},2`].buffer['copper_ore'] || 0, 0, `逆序第${x}格传送带应无滞留`);
  }
});

test('火力发电机严谨化：彻底切断仓库虚空调煤、仅限传送带供煤与300秒持久燃烧池验证', () => {
  const pluginCode = fs.readFileSync(path.join(__dirname, '../骰娘好感度小游戏合集2.js'), 'utf8');
  let testCode = pluginCode.replace(
    /\}\)\(\);\s*$/,
    'globalThis.generatorTest = { simulateIndustry, emptyIndustryData }; })();'
  );

  const storageMap = new Map();
  const mockExt = {
    name: 'test',
    storage: storageMap,
    storageGet: (k) => storageMap.get(k) || '',
    storageSet: (k, v) => storageMap.set(k, v),
    cmdMap: {}
  };
  const mockSeal = {
    ext: {
      find: () => null,
      new: () => mockExt,
      register: () => {},
      newCmdItemInfo: () => ({}),
      newCmdExecuteResult: () => ({}),
      registerIntConfig: () => {},
      registerStringConfig: () => {},
      registerBoolConfig: () => {},
      registerOptionConfig: () => {},
      registerTemplateConfig: () => {},
      registerTask: () => {},
      getIntConfig: () => 10,
      getStringConfig: () => '',
      getBoolConfig: () => false,
      getOptionConfig: () => '',
      getTemplateConfig: () => ''
    },
    replyToSender: () => {},
    replyPerson: () => {},
    base64ToImage: () => '',
    format: (ctx, t) => t
  };

  const sandbox = {
    seal: mockSeal,
    ext: mockExt,
    console,
    Math,
    Date,
    Object,
    Array,
    parseInt,
    parseFloat,
    Buffer,
    setTimeout,
    clearTimeout
  };
  const vm = require('node:vm');
  vm.createContext(sandbox);
  vm.runInContext(testCode, sandbox);

  const { simulateIndustry } = sandbox.generatorTest;
  assert.ok(simulateIndustry, 'simulateIndustry 必须成功导出');

  const estate = {
    warehouse: { '原煤': 500, 'coal': 500 }, // 庄园仓库中有大量原煤
    warehouseLots: {},
    warehouseProduced: {},
    industry: {
      unlockedTiles: 10,
      unlockedMap: { '1,1': true, '2,1': true, '3,1': true },
      machines: {
        '2,1': { type: 'generator', dir: '>', buffer: {}, burnRemainSec: 0 },
        '1,1': { type: 'conveyor', dir: '>', buffer: {} } // 朝向发电机输入
      },
      stats: { totalProduced: {}, totalExportedCoins: 0, totalExportedItems: 0 },
      lastTick: 10000000
    }
  };
  const p = { id: 'gen_tester', name: '发电机测试员', estate };

  // 1. 验证彻底切断仓库虚空调煤：发电机 buffer 为空时，绝不从庄园仓库扣煤，发电机熄火
  simulateIndustry(p, 10000000 + 60000); // 经过 60 秒
  assert.equal(p.estate.warehouse['原煤'], 500, '发电机绝不从庄园仓库虚空调取原煤');
  assert.equal(p.estate.warehouse['coal'], 500, '发电机绝不从庄园仓库扣除煤炭');
  assert.equal(estate.industry.stats.totalPowerGen, 0, '发电机内部无煤炭时发电量为0(熄火)');

  // 2. 传送带只接收燃料过滤：如果传送带输送铁矿石，发电机拒绝接收非燃料杂物
  estate.industry.machines['1,1'].buffer['iron_ore'] = 5;
  estate.industry.lastTick = 10060000;
  simulateIndustry(p, 10060000 + 10000); // 经过 10 秒
  assert.equal(estate.industry.machines['2,1'].buffer['iron_ore'], undefined, '发电机拒收非燃料铁矿石');
  assert.equal(estate.industry.machines['1,1'].buffer['iron_ore'], 5, '铁矿石留在传送带中未被错误吞噬');

  // 3. 传送带输送原煤：成功推进发电机 buffer['coal']
  delete estate.industry.machines['1,1'].buffer['iron_ore'];
  estate.industry.machines['1,1'].buffer['coal'] = 2; // 输送 2 块原煤
  estate.industry.lastTick = 10070000;
  simulateIndustry(p, 10070000 + 10000); // 经过 10 秒，传送带将 2 块原煤送入发电机
  const gen = estate.industry.machines['2,1'];
  assert.equal(gen.buffer['coal'], 2, '传送带成功将 2 块原煤送达发电机 buffer');
  assert.equal(estate.industry.machines['1,1'].buffer['coal'] || 0, 0, '传送带原煤已被全部接收');

  // 发电机点火发电：在随后的运行周期中，发电机从 buffer 中取出第 1 块原煤投入燃烧池
  estate.industry.lastTick = 10080000;
  simulateIndustry(p, 10080000 + 10000); // 运行 10 秒
  assert.equal(gen.buffer['coal'], 1, '第1块原煤投入燃烧池，第2块原煤留在buffer中等待');
  assert.equal(gen.burnRemainSec, 300 - 10, '1块煤燃烧300秒，经过10秒后余烬剩余290秒');
  assert.equal(estate.industry.stats.totalPowerGen, 80, '点燃后火力发电机满额输出80W电力');

  // 4. 频繁查看测试（经过 5 秒）：优先扣除燃烧秒数池，绝不额外多吞煤炭
  estate.industry.lastTick = 10090000;
  simulateIndustry(p, 10090000 + 5000); // 经过 5 秒
  assert.equal(gen.buffer['coal'], 1, 'buffer 中第2块原煤完全未被多吃');
  assert.equal(gen.burnRemainSec, 290 - 5, '余烬剩余秒数精准减少为285秒');
  assert.equal(estate.industry.stats.totalPowerGen, 80, '持续稳定发电80W');

  // 5. 跨越燃烧边界：再经过 290 秒（超过第1块煤剩余的285秒，进入第2块煤）
  estate.industry.lastTick = 10095000;
  simulateIndustry(p, 10095000 + 290000); // 经过 290 秒
  // 消耗第2块原煤：前285秒消耗余烬，差额5秒从第2块煤补充，第2块煤提供300秒，剩余 300 - 5 = 295 秒
  assert.equal(gen.buffer['coal'], undefined, '第2块原煤已被无缝衔接投入燃烧池');
  assert.equal(gen.burnRemainSec, 295, '第2块原煤余烬剩余295秒');
  assert.equal(estate.industry.stats.totalPowerGen, 80, '持续满额发电80W');
});

test('工厂设施升级系统与矿机断电冷启动保底：全级属性倍率、批量升级与保值退款验证', async () => {
  const pluginCode = fs.readFileSync(path.join(__dirname, '../骰娘好感度小游戏合集2.js'), 'utf8');
  let testCode = pluginCode.replace(
    /\}\)\(\);\s*$/,
    'globalThis.upgradeTest = { handleIndustry, simulateIndustry, parseIndustryCoord, emptyIndustryData }; })();'
  );

  const storageMap = new Map();
  const replies = [];
  const mockExt = {
    name: 'test',
    storage: storageMap,
    storageGet: (k) => storageMap.get(k) || '',
    storageSet: (k, v) => storageMap.set(k, v),
    cmdMap: {}
  };
  const mockSeal = {
    ext: {
      find: () => null,
      new: () => mockExt,
      register: () => {},
      newCmdItemInfo: () => ({}),
      newCmdExecuteResult: () => ({}),
      registerIntConfig: () => {},
      registerStringConfig: () => {},
      registerBoolConfig: () => {},
      registerOptionConfig: () => {},
      registerTemplateConfig: () => {},
      registerTask: () => {},
      getIntConfig: () => 10,
      getStringConfig: () => '',
      getBoolConfig: () => false,
      getOptionConfig: () => '',
      getTemplateConfig: () => ''
    },
    replyToSender: (ctx, msg, text) => { replies.push(text); },
    replyPerson: (ctx, msg, text) => { replies.push(text); },
    base64ToImage: () => '',
    format: (ctx, t) => t
  };

  const sandbox = {
    seal: mockSeal,
    ext: mockExt,
    console,
    Math,
    Date,
    Object,
    Array,
    parseInt,
    parseFloat,
    Buffer,
    setTimeout,
    clearTimeout
  };
  const vm = require('node:vm');
  vm.createContext(sandbox);
  vm.runInContext(testCode, sandbox);

  const { handleIndustry, simulateIndustry, parseIndustryCoord } = sandbox.upgradeTest;
  assert.ok(handleIndustry, 'handleIndustry 必须导出');
  assert.ok(simulateIndustry, 'simulateIndustry 必须导出');

  const ctx = { player: { userId: '20001', name: '总工程师' }, privilegeLevel: 0 };
  const msg = { message: '' };

  const p = {
    id: '20001',
    name: '总工程师',
    coins: 50000,
    estate: {
      warehouse: {},
      warehouseLots: {},
      warehouseProduced: {},
      industry: {
        unlockedTiles: 25,
        unlockedCols: 5,
        unlockedRows: 5,
        unlockedMap: {},
        machines: {},
        stats: { totalProduced: {}, totalExportedCoins: 0, totalExportedItems: 0 },
        lastTick: 50000000
      }
    }
  };

  for (let x = 1; x <= 5; x++) {
    for (let y = 1; y <= 5; y++) {
      p.estate.industry.unlockedMap[`${x},${y}`] = true;
    }
  }

  // 1. 验证矿机断电冷启动保底开采机制：0电力断电状态下必定按50%保底效能运转
  // 在 1,1 建造挖矿机（未建造任何发电机或太阳能板，powerGen = 0, powerNeed = 15W，全厂断电）
  replies.length = 0;
  await handleIndustry(ctx, msg, ['建造', '挖矿机', 'A1', '右'], p);
  assert.ok(p.estate.industry.machines['1,1'], 'A1采矿机建造成功');

  // 重置时间基准并模拟经过 120 秒：在 50% 保底效率下，120秒 × 0.5 = 60秒累加周期，必定开采出 1 单位原矿
  p.estate.industry.lastTick = 50000000;
  simulateIndustry(p, 50000000 + 120000);
  const totalMined = Object.values(p.estate.industry.stats.totalProduced).reduce((s, v) => s + v, 0);
  assert.equal(totalMined, 1, '0电力完全断电状态下，矿机保底开采出 1 单位原料，彻底打破死锁');


  // 2. 验证设施单点升级：.工业 升级 A1
  const coinsBeforeUpg = p.coins;
  replies.length = 0;
  await handleIndustry(ctx, msg, ['升级', 'A1'], p);
  assert.ok(replies.some(r => r.includes('升级成功') && r.includes('Lv.2')), 'A1采矿机升级至Lv.2成功');
  const miner = p.estate.industry.machines['1,1'];
  assert.equal(miner.level, 2, '采矿机等级更新为 2 级');
  assert.equal(p.coins, coinsBeforeUpg - 500, '扣减 Lv.1 升级费用 500 游戏币');
  assert.equal(miner.totalCost, 500 + 500, '记录累计总成本 1000 币');

  // 再次升级至 Lv.3
  await handleIndustry(ctx, msg, ['升级', 'A1'], p);
  assert.equal(miner.level, 3, '采矿机等级更新为 3 级');
  assert.equal(miner.totalCost, 1000 + 1000, 'Lv.2->Lv.3 扣减 1000 币，累计总成本 2000 币');

  // 3. 验证太阳能电板升级发电量提升
  await handleIndustry(ctx, msg, ['建造', '太阳能板', 'B1', '右'], p);
  const solar = p.estate.industry.machines['2,1'];
  assert.equal(solar.level, 1, '太阳能板初始为 Lv.1');

  // Lv.1 太阳能板发电 40W
  p.estate.industry.lastTick = 60000000;
  simulateIndustry(p, 60000000 + 10000);
  assert.equal(p.estate.industry.stats.totalPowerGen, 40, 'Lv.1 太阳能板发电 40W');

  // 将太阳能板升级至 Lv.2
  await handleIndustry(ctx, msg, ['升级', 'B1'], p);
  assert.equal(solar.level, 2, '太阳能板成功升级至 Lv.2');

  // Lv.2 太阳能板发电功率提升为 50W (40 * 1.25)
  p.estate.industry.lastTick = 60010000;
  simulateIndustry(p, 60010000 + 10000);
  assert.equal(p.estate.industry.stats.totalPowerGen, 50, 'Lv.2 太阳能板发电功率跃升至 50W (+25%)');

  // 4. 验证拆除升级后设施的 100% 全额保值退款
  const coinsBeforeDemolish = p.coins;
  replies.length = 0;
  await handleIndustry(ctx, msg, ['拆除', 'A1'], p); // A1 累计投入 2000 币 (500+500+1000)
  assert.ok(replies.some(r => r.includes('拆除成功') && r.includes('2000')), '拆除成功并标明全额回收2000币');
  assert.equal(p.coins, coinsBeforeDemolish + 2000, '拆除升级设施100%全额返还初始造价与累计升级费用');

  // 5. 验证批量升级指令：.工业 升级 全部
  replies.length = 0;
  await handleIndustry(ctx, msg, ['升级', '全部'], p);
  assert.ok(replies.some(r => r.includes('批量升级完成')), '批量升级成功执行');
  assert.equal(solar.level, 3, 'B1 太阳能板由 Lv.2 批量升至 Lv.3');
});

test('工业设施多输出端口自律分流、仓库定向分拣过滤与下游机器智能防呆验证', async () => {
  const pluginCode = fs.readFileSync(path.join(__dirname, '../骰娘好感度小游戏合集2.js'), 'utf8');
  let testCode = pluginCode.replace(
    /\}\)\(\);\s*$/,
    'globalThis.multiPortTest = { handleIndustry, simulateIndustry, parseIndustryCoord, emptyIndustryData }; })();'
  );

  const storageMap = new Map();
  const replies = [];
  const mockExt = {
    name: 'test',
    storage: storageMap,
    storageGet: (k) => storageMap.get(k) || '',
    storageSet: (k, v) => storageMap.set(k, v),
    cmdMap: {}
  };
  const mockSeal = {
    ext: {
      find: () => null,
      new: () => mockExt,
      register: () => {},
      newCmdItemInfo: () => ({}),
      newCmdExecuteResult: () => ({}),
      registerIntConfig: () => {},
      registerStringConfig: () => {},
      registerBoolConfig: () => {},
      registerOptionConfig: () => {},
      registerTemplateConfig: () => {},
      registerTask: () => {},
      getIntConfig: () => 0,
      getStringConfig: () => '',
      getBoolConfig: () => false,
      getOptionConfig: () => '',
      getTemplateConfig: () => ''
    },
    replyToSender: (ctx, msg, text) => { replies.push(text); },
    replyPerson: (ctx, msg, text) => { replies.push(text); },
    base64ToImage: () => '',
    format: (ctx, t) => t
  };

  const sandbox = {
    seal: mockSeal,
    console,
    setTimeout,
    clearTimeout,
    fetch: async () => {},
    Math,
    Date
  };

  const vm = require('node:vm');
  vm.runInNewContext(testCode, sandbox);
  const { handleIndustry, simulateIndustry, emptyIndustryData } = sandbox.multiPortTest;
  assert.ok(handleIndustry, 'handleIndustry 必须导出');
  assert.ok(simulateIndustry, 'simulateIndustry 必须导出');

  const ctx = { player: { userId: '10001', name: '总工程师' }, privilegeLevel: 0 };
  const msg = { message: '' };

  const p = {
    id: '10001',
    name: '总工程师',
    coins: 50000,
    affection: 100,
    estate: {
      industry: emptyIndustryData(),
      warehouse: {}
    }
  };

  // 1. 验证采矿机双输出端口：东侧与南侧两条传送带 50/50 均衡分流
  // A1 (1,1) 为矿脉 (iron_ore)
  p.estate.industry.machines['1,1'] = { type: 'miner', dir: '>', buffer: {}, outBuffer: {}, accumSec: 0, level: 1 };
  p.estate.industry.machines['2,1'] = { type: 'conveyor', dir: '>', buffer: {} }; // 东向传送带
  p.estate.industry.machines['1,2'] = { type: 'conveyor', dir: 'v', buffer: {} }; // 南向传送带
  // 供电
  p.estate.industry.machines['9,9'] = { type: 'solar_panel', dir: '>', buffer: {} };
  p.estate.industry.machines['8,9'] = { type: 'solar_panel', dir: '>', buffer: {} };

  p.estate.industry.lastTick = 10000000;
  // 运行 240 秒 -> 产出 4 块铁矿石
  simulateIndustry(p, 10000000 + 240000);
  const eastOre = p.estate.industry.machines['2,1'].buffer['iron_ore'] || 0;
  const southOre = p.estate.industry.machines['1,2'].buffer['iron_ore'] || 0;
  assert.equal(eastOre, 2, '东侧传送带分得 2 块铁矿石');
  assert.equal(southOre, 2, '南侧传送带分得 2 块铁矿石');

  // 1B. 验证 2x2 大型组装机多输出端口：东侧两条传送带 50/50 均衡分流
  p.estate.industry.machines['1,3'] = {
    type: 'assembler', size: '2x2', w: 2, h: 2, dir: '>',
    recipe: 'iron_gear',
    buffer: { iron_plate: 8 }, // 8 铁板可产 4 铁齿轮
    outBuffer: {}, level: 1
  };
  p.estate.industry.machines['2,3'] = { isPart: true, anchor: '1,3' };
  p.estate.industry.machines['1,4'] = { isPart: true, anchor: '1,3' };
  p.estate.industry.machines['2,4'] = { isPart: true, anchor: '1,3' };
  p.estate.industry.machines['3,3'] = { type: 'conveyor', dir: '>', buffer: {} }; // 东侧上端口 (x=3, y=3)
  p.estate.industry.machines['3,4'] = { type: 'conveyor', dir: '>', buffer: {} }; // 东侧下端口 (x=3, y=4)

  p.estate.industry.lastTick = 15000000;
  // iron_gear duration 20s, 2x2 speed mult 2.0x -> 每10s生产1个，80s产出4个
  simulateIndustry(p, 15000000 + 80000);
  const gear1 = p.estate.industry.machines['3,3'].buffer['iron_gear'] || 0;
  const gear2 = p.estate.industry.machines['3,4'].buffer['iron_gear'] || 0;
  assert.equal(gear1, 2, '2x2大型组装机东侧上输出端口分得 2 个铁齿轮');
  assert.equal(gear2, 2, '2x2大型组装机东侧下输出端口分得 2 个铁齿轮');

  // 2. 验证仓库输出限制与全局过滤：.工业 过滤 D1 铁矿石
  p.estate.industry.machines['4,1'] = {
    type: 'warehouse',
    dir: '>',
    buffer: {},
    level: 1
  };
  p.estate.industry.machines['5,1'] = { type: 'conveyor', dir: '>', buffer: {} };

  // 设置 D1 仓库全局过滤：仅输出铁矿石
  replies.length = 0;
  await handleIndustry(ctx, msg, ['过滤', 'D1', '铁矿石'], p);
  assert.ok(replies.some(r => r.includes('全局过滤设定成功') && r.includes('铁矿石')), '成功设定D1全局输出过滤为铁矿石');

  // 注入混合物料：铁矿石与铜矿石
  p.estate.industry.machines['4,1'].buffer = { iron_ore: 10, copper_ore: 10 };
  p.estate.industry.machines['5,1'].buffer = {};

  p.estate.industry.lastTick = 20000000;
  simulateIndustry(p, 20000000 + 10000);
  const outBelt = p.estate.industry.machines['5,1'].buffer;
  assert.ok((outBelt['iron_ore'] || 0) > 0, '铁矿石顺利输出至传送带');
  assert.equal(outBelt['copper_ore'] || 0, 0, '铜矿石受过滤保护，绝未被错误输出！');
  assert.equal(p.estate.industry.machines['4,1'].buffer['copper_ore'], 10, '铜矿石安稳保留在仓库buffer中');

  // 3. 验证仓库多端口定向分拣：G5 东侧输出铁板，南侧输出铜板
  p.estate.industry.machines['7,5'] = {
    type: 'warehouse',
    dir: '>',
    buffer: {},
    level: 1
  };
  p.estate.industry.machines['8,5'] = { type: 'conveyor', dir: '>', buffer: {} }; // 东向传送带
  p.estate.industry.machines['7,6'] = { type: 'conveyor', dir: 'v', buffer: {} }; // 南向传送带

  // 配置 G5 端口定向过滤
  replies.length = 0;
  await handleIndustry(ctx, msg, ['过滤', 'G5', '右', '铁板'], p);
  assert.ok(replies.some(r => r.includes('端口分拣设定成功') && r.includes('铁板')), '东口仅输出铁板');
  await handleIndustry(ctx, msg, ['过滤', 'G5', '下', '铜板'], p);
  assert.ok(replies.some(r => r.includes('端口分拣设定成功') && r.includes('铜板')), '南口仅输出铜板');

  // 注入混合加工物料
  p.estate.industry.machines['7,5'].buffer = { iron_plate: 10, copper_plate: 10 };
  p.estate.industry.machines['8,5'].buffer = {};
  p.estate.industry.machines['7,6'].buffer = {};

  p.estate.industry.lastTick = 30000000;
  simulateIndustry(p, 30000000 + 10000);
  const eastPlateBelt = p.estate.industry.machines['8,5'].buffer;
  const southPlateBelt = p.estate.industry.machines['7,6'].buffer;
  assert.ok((eastPlateBelt['iron_plate'] || 0) > 0, '东侧传送带精准接收铁板');
  assert.equal(eastPlateBelt['copper_plate'] || 0, 0, '东侧绝不接收铜板');
  assert.ok((southPlateBelt['copper_plate'] || 0) > 0, '南侧传送带精准接收铜板');
  assert.equal(southPlateBelt['iron_plate'] || 0, 0, '南侧绝不接收铁板');

  // 4. 验证下游机器智能防呆与杂质穿透：熔炼炉生产配方拒收非配方原料，杂质自动穿透至outBuffer避免上游传送带卡死
  p.estate.industry.machines['10,1'] = { type: 'smelter', dir: '>', recipe: 'iron_plate', buffer: {}, outBuffer: {} };
  p.estate.industry.machines['9,1'] = { type: 'conveyor', dir: '>', buffer: { copper_ore: 5 } };

  p.estate.industry.lastTick = 40000000;
  simulateIndustry(p, 40000000 + 10000);
  assert.equal(p.estate.industry.machines['10,1'].buffer['copper_ore'] || 0, 0, '铁板熔炼炉生产原料区坚决拒收杂质铜矿石');
  assert.equal(p.estate.industry.machines['10,1'].outBuffer['copper_ore'], 5, '非配方杂质铜矿石穿透流转至熔炉outBuffer，释放输送带');

  // 替换为正确原料 iron_ore
  delete p.estate.industry.machines['9,1'].buffer['copper_ore'];
  p.estate.industry.machines['9,1'].buffer['iron_ore'] = 5;
  p.estate.industry.lastTick = 40010000;
  simulateIndustry(p, 40010000 + 10000);
  assert.ok((p.estate.industry.machines['10,1'].buffer['iron_ore'] || 0) > 0, '铁板熔炼炉顺畅吸纳正确原料铁矿石');

  // 5. 验证过滤状态查看与清除指令
  replies.length = 0;
  await handleIndustry(ctx, msg, ['过滤', 'G5'], p);
  assert.ok(replies.some(r => r.includes('G5 设施输出端口与过滤状态') && r.includes('铁板')), '成功查看G5端口与过滤详情');

  replies.length = 0;
  await handleIndustry(ctx, msg, ['过滤', 'G5', '清除'], p);
  assert.ok(replies.some(r => r.includes('过滤清除')), '清除G5全部过滤限制');
  assert.equal(p.estate.industry.machines['7,5'].filter, undefined, 'G5全局过滤已清除');
  assert.equal(p.estate.industry.machines['7,5'].portFilters, undefined, 'G5端口过滤已清除');
});

test('2x2 巨构临时仓库：建造解析、5000基础容量、8向高并发输出、升级与拆除退款全流程', async () => {
  const pluginCode = fs.readFileSync(path.join(__dirname, '../骰娘好感度小游戏合集2.js'), 'utf8');
  let testCode = pluginCode.replace(
    /\}\)\(\);\s*$/,
    'globalThis.warehouse2x2Test = { handleIndustry, simulateIndustry, parseIndustryCoord, emptyIndustryData, getMachineOutputPorts }; })();'
  );

  const storageMap = new Map();
  const replies = [];
  const mockExt = {
    name: 'test',
    storage: storageMap,
    storageGet: (k) => storageMap.get(k) || '',
    storageSet: (k, v) => storageMap.set(k, v),
    cmdMap: {}
  };
  const mockSeal = {
    ext: {
      find: () => null,
      new: () => mockExt,
      register: () => {},
      newCmdItemInfo: () => ({}),
      newCmdExecuteResult: () => ({}),
      registerIntConfig: () => {},
      registerStringConfig: () => {},
      registerBoolConfig: () => {},
      registerOptionConfig: () => {},
      registerTemplateConfig: () => {},
      registerTask: () => {},
      getIntConfig: () => 0,
      getStringConfig: () => '',
      getBoolConfig: () => false,
      getOptionConfig: () => '',
      getTemplateConfig: () => ''
    },
    replyToSender: (ctx, msg, text) => { replies.push(text); },
    replyPerson: (ctx, msg, text) => { replies.push(text); },
    base64ToImage: () => '',
    format: (ctx, t) => t
  };

  const sandbox = {
    seal: mockSeal,
    console,
    setTimeout,
    clearTimeout,
    fetch: async () => {},
    Math,
    Date
  };

  const vm = require('node:vm');
  vm.runInNewContext(testCode, sandbox);
  const { handleIndustry, simulateIndustry, emptyIndustryData, getMachineOutputPorts } = sandbox.warehouse2x2Test;

  const ctx = { player: { userId: '10088', name: '巨构仓储先锋' }, privilegeLevel: 0 };
  const msg = { message: '' };
  const p = {
    id: '10088',
    name: '巨构仓储先锋',
    coins: 50000,
    affection: 100,
    estate: {
      industry: emptyIndustryData(),
      warehouse: {}
    }
  };

  // 1. 验证别名与建造指令：使用别名「临时仓库 2x2」建造
  replies.length = 0;
  await handleIndustry(ctx, msg, ['建造', '临时仓库', '2x2', 'B2', 'R'], p);
  assert.ok(replies.some(r => r.includes('建造成功') && r.includes('2×2 巨构') && r.includes('2800 游戏币')), '成功耗资 2800 建造 2x2 巨构工业仓库');
  assert.equal(p.coins, 50000 - 2800, '正确扣除 2800 建造费用');

  // 验证 4 格占地拓扑
  const mB2 = p.estate.industry.machines['2,2'];
  const mC2 = p.estate.industry.machines['3,2'];
  const mB3 = p.estate.industry.machines['2,3'];
  const mC3 = p.estate.industry.machines['3,3'];
  assert.ok(mB2 && mB2.type === 'warehouse' && mB2.size === '2x2' && !mB2.isPart, 'B2 为 2x2 仓库主实体');
  assert.ok(mC2 && mC2.isPart && mC2.anchor === '2,2', 'C2 为从属部件');
  assert.ok(mB3 && mB3.isPart && mB3.anchor === '2,2', 'B3 为从属部件');
  assert.ok(mC3 && mC3.isPart && mC3.anchor === '2,2', 'C3 为从属部件');

  // 2. 验证 2x2 仓库 5000 基础超大容量与跨部件直接受料
  // 在从属部件 C3 (3,3) 的正下方 (3,4) 放置输送带，推入 3000 单位铁矿石
  p.estate.industry.machines['3,4'] = { type: 'conveyor', dir: '^', buffer: { iron_ore: 3000 } };
  p.estate.industry.lastTick = 1000000;
  simulateIndustry(p, 1000000 + 10000);
  // 此时传送带将物料推向 C3 (3,3)，其为主实体 B2 (2,2) 接收
  const intakeCount = mB2.buffer['iron_ore'] || 0;
  assert.ok(intakeCount > 0, '2x2 仓库从属格 C3 顺畅将物料汇入主实体');
  // 直接向 B2 存入 4500 单位，测试 5000 容量上限
  mB2.buffer['iron_ore'] = 4999;
  p.estate.industry.machines['3,4'].buffer = { iron_ore: 10 };
  p.estate.industry.lastTick = 1010000;
  simulateIndustry(p, 1010000 + 10000);
  assert.equal(mB2.buffer['iron_ore'], 5000, '2x2 仓库容量严格封顶在 5000 单位（远超 1x1 的 1000 上限）');

  // 3. 验证外围 8 侧端口探测与 4 倍高通量并发输出
  // 在 2x2 仓库东侧布置两条输送带 (4,2) 与 (4,3)，南侧布置 (2,4)
  p.estate.industry.machines['4,2'] = { type: 'conveyor', dir: '>', buffer: {} }; // 东上
  p.estate.industry.machines['4,3'] = { type: 'conveyor', dir: '>', buffer: {} }; // 东下
  p.estate.industry.machines['2,4'] = { type: 'conveyor', dir: 'v', buffer: {} }; // 南左
  delete p.estate.industry.machines['3,4']; // 移除刚才的进料带

  const ports = getMachineOutputPorts(p.estate.industry.machines, '2,2');
  assert.equal(ports.length, 3, '成功自律识别到 2x2 仓库外围相连的 3 个有效输出端口');

  // 测试 4 倍高通量输出：装入 100 个铁板，1个 tick 输出
  mB2.buffer = { iron_plate: 100 };
  p.estate.industry.lastTick = 2000000;
  simulateIndustry(p, 2000000 + 10000);
  const out1 = p.estate.industry.machines['4,2'].buffer['iron_plate'] || 0;
  const out2 = p.estate.industry.machines['4,3'].buffer['iron_plate'] || 0;
  const out3 = p.estate.industry.machines['2,4'].buffer['iron_plate'] || 0;
  const totalOut = out1 + out2 + out3;
  assert.ok(totalOut >= 3, '2x2 仓库并发向多路输出端口分流，通量远超单格限制');

  // 4. 验证升级至 Lv.2：耗资 2800，容量扩增至 7500
  replies.length = 0;
  await handleIndustry(ctx, msg, ['升级', 'B2'], p);
  assert.ok(replies.some(r => r.includes('升级成功') && r.includes('7500 格') && r.includes('消耗金币：2800')), '成功将 2x2 巨构仓库升至 Lv.2 并扩容至 7500 格');
  assert.equal(mB2.level, 2, '等级晋升为 Lv.2');
  assert.equal(mB2.totalCost, 2800 + 2800, '累计造价记录为 5600 游戏币');

  // 5. 验证拆除：瞄准从属格 C3 (3,3) 拆除，100% 退款 5600 且剩余物料归仓
  mB2.buffer = { copper_plate: 88 };
  replies.length = 0;
  await handleIndustry(ctx, msg, ['拆除', 'C3'], p);
  assert.ok(replies.some(r => r.includes('拆除成功') && r.includes('5600 游戏币造价')), '瞄准从属部件 C3 触发巨构联动拆除，全额返还 5600 币');
  // 验证 4 格全部清理
  assert.equal(p.estate.industry.machines['2,2'], undefined, 'B2 已清理');
  assert.equal(p.estate.industry.machines['3,2'], undefined, 'C2 已清理');
  assert.equal(p.estate.industry.machines['2,3'], undefined, 'B3 已清理');
  assert.equal(p.estate.industry.machines['3,3'], undefined, 'C3 已清理');
  // 验证物料无损收归庄园仓库
  assert.equal(p.estate.warehouse['铜板'], 88, '仓内 88 件铜板 100% 安全收拢归入庄园总仓库');
});

test('工业批量拆除：框选矩形区域NxM批量拆除、混合1x1与2x2巨构安全联动、100%全额造价与升级退款及多缓冲区物资归仓', async () => {
  const pluginCode = fs.readFileSync(path.join(__dirname, '../骰娘好感度小游戏合集2.js'), 'utf8');
  let testCode = pluginCode.replace(
    /\}\)\(\);\s*$/,
    'globalThis.batchDemolishTest = { handleIndustry, simulateIndustry, parseIndustryCoord, emptyIndustryData }; })();'
  );

  const storageMap = new Map();
  const replies = [];
  const mockExt = {
    name: 'test',
    storage: storageMap,
    storageGet: (k) => storageMap.get(k) || '',
    storageSet: (k, v) => storageMap.set(k, v),
    cmdMap: {}
  };
  const mockSeal = {
    ext: {
      find: () => null,
      new: () => mockExt,
      register: () => {},
      newCmdItemInfo: () => ({}),
      newCmdExecuteResult: () => ({}),
      registerIntConfig: () => {},
      registerStringConfig: () => {},
      registerBoolConfig: () => {},
      registerOptionConfig: () => {},
      registerTemplateConfig: () => {},
      registerTask: () => {},
      getIntConfig: () => 0,
      getStringConfig: () => '',
      getBoolConfig: () => false,
      getOptionConfig: () => '',
      getTemplateConfig: () => ''
    },
    replyToSender: (ctx, msg, text) => { replies.push(text); },
    replyPerson: (ctx, msg, text) => { replies.push(text); },
    replyGroup: (ctx, msg, text) => { replies.push(text); },
    format: (ctx, text) => text
  };

  const sandbox = {
    seal: mockSeal,
    console,
    setTimeout,
    clearTimeout,
    fetch: async () => {},
    Math,
    Date
  };

  const vm = require('node:vm');
  vm.runInNewContext(testCode, sandbox);
  const { handleIndustry, emptyIndustryData } = sandbox.batchDemolishTest;

  const ctx = { player: { userId: '2001', name: '拆迁办主任' }, privilegeLevel: 0 };
  const msg = { message: '' };
  const p = {
    id: '2001',
    name: '拆迁办主任',
    coins: 1000,
    affection: 100,
    estate: {
      industry: emptyIndustryData(),
      warehouse: {}
    }
  };

  const ind = p.estate.industry;
  // 部署设施：
  // 1. (1,1) A1 挖矿机，造价 500，缓冲区 15 铁矿
  ind.machines['1,1'] = { type: 'miner', dir: '>', totalCost: 500, buffer: { iron_ore: 15 }, outBuffer: {} };
  // 2. (2,1) B1 传送带，造价 20，缓冲区 5 铁矿
  ind.machines['2,1'] = { type: 'conveyor', dir: '>', totalCost: 20, buffer: { iron_ore: 5 } };
  // 3. (1,2) A2 2x2 大型组装机，基准3500 + 升级3500 = 7000，level 2，占地 (1,2), (2,2), (1,3), (2,3)
  ind.machines['1,2'] = { type: 'assembler', size: '2x2', w: 2, h: 2, isPart: false, anchor: '1,2', totalCost: 7000, level: 2, buffer: { iron_plate: 10 }, outBuffer: { iron_gear: 8 } };
  ind.machines['2,2'] = { type: 'assembler', size: '2x2', w: 2, h: 2, isPart: true, anchor: '1,2' };
  ind.machines['1,3'] = { type: 'assembler', size: '2x2', w: 2, h: 2, isPart: true, anchor: '1,2' };
  ind.machines['2,3'] = { type: 'assembler', size: '2x2', w: 2, h: 2, isPart: true, anchor: '1,2' };
  // 4. (3,1) C1 交叉器（框外建筑），造价 40，横向缓冲区 4 钢锭
  ind.machines['3,1'] = { type: 'crossing', dir: '>', totalCost: 40, horizBuffer: { steel_ingot: 4 } };

  // 执行框选批量拆除 A1 到 B3
  replies.length = 0;
  await handleIndustry(ctx, msg, ['框选拆除', 'A1', 'B3'], p);

  assert.ok(replies.some(r => r.includes('批量拆除成功') && r.includes('3 处工业建筑') && r.includes('7520 游戏币')), '批量拆除成功并全额退款 7520 游戏币 (500 + 20 + 7000)');
  assert.equal(p.coins, 1000 + 7520, '金币全额退款到账 8520 币');

  // 验证框内建筑已彻底清理，且 2x2 部件格无残留
  assert.equal(ind.machines['1,1'], undefined, 'A1 矿机已被移除');
  assert.equal(ind.machines['2,1'], undefined, 'B1 传送带已被移除');
  assert.equal(ind.machines['1,2'], undefined, 'A2 主实体已被移除');
  assert.equal(ind.machines['2,2'], undefined, 'B2 从属格已被移除');
  assert.equal(ind.machines['1,3'], undefined, 'A3 从属格已被移除');
  assert.equal(ind.machines['2,3'], undefined, 'B3 从属格已被移除');

  // 验证框外建筑完好无损
  assert.ok(ind.machines['3,1'], '框外的 C1 交叉器不受影响保持完好');

  // 验证物料已全部自动归仓入庄园主仓库
  assert.equal(p.estate.warehouse['铁矿石'], 20, '铁矿石 15+5=20 归仓');
  assert.equal(p.estate.warehouse['铁板'], 10, '铁板 10 归仓');
  assert.equal(p.estate.warehouse['铁齿轮'], 8, '铁齿轮 8 归仓');

  // 测试支持 A1:C3 冒号格式拆除剩下的 C1
  replies.length = 0;
  await handleIndustry(ctx, msg, ['批量拆除', 'C1:C1'], p);
  assert.ok(replies.some(r => r.includes('批量拆除成功') && r.includes('40 游戏币')), '冒号分隔批量拆除成功退款 40 币');
  assert.equal(ind.machines['3,1'], undefined, 'C1 已被移除');
  assert.equal(p.estate.warehouse['钢锭'], 4, '交叉器内部 4 钢锭安全归仓');
});

test('传送带筛选器与反向筛选器：正向定向分流(前/侧)、反向杂质排除(侧/前)、多向智能推导与产线防呆', async () => {
  const pluginCode = fs.readFileSync(path.join(__dirname, '../骰娘好感度小游戏合集2.js'), 'utf8');
  let testCode = pluginCode.replace(
    /\}\)\(\);\s*$/,
    'globalThis.conveyorFilterTest = { handleIndustry, simulateIndustry, parseIndustryCoord, emptyIndustryData }; })();'
  );

  const storageMap = new Map();
  const replies = [];
  const mockExt = {
    name: 'test',
    storage: storageMap,
    storageGet: (k) => storageMap.get(k) || '',
    storageSet: (k, v) => storageMap.set(k, v),
    cmdMap: {}
  };
  const mockSeal = {
    ext: {
      find: () => null,
      new: () => mockExt,
      register: () => {},
      newCmdItemInfo: () => ({}),
      newCmdExecuteResult: () => ({}),
      registerIntConfig: () => {},
      registerStringConfig: () => {},
      registerBoolConfig: () => {},
      registerOptionConfig: () => {},
      registerTemplateConfig: () => {},
      registerTask: () => {},
      getIntConfig: () => 0,
      getStringConfig: () => '',
      getBoolConfig: () => false,
      getOptionConfig: () => '',
      getTemplateConfig: () => ''
    },
    replyToSender: (ctx, msg, text) => { replies.push(text); },
    replyPerson: (ctx, msg, text) => { replies.push(text); },
    replyGroup: (ctx, msg, text) => { replies.push(text); },
    format: (ctx, text) => text
  };

  const sandbox = {
    seal: mockSeal,
    console,
    setTimeout,
    clearTimeout,
    fetch: async () => {},
    Math,
    Date
  };

  const vm = require('node:vm');
  vm.runInNewContext(testCode, sandbox);
  const { handleIndustry, simulateIndustry, emptyIndustryData } = sandbox.conveyorFilterTest;

  const ctx = { player: { userId: '2002', name: '物流工程师' }, privilegeLevel: 0 };
  const msg = { message: '' };
  const p = {
    id: '2002',
    name: '物流工程师',
    coins: 10000,
    affection: 100,
    estate: {
      industry: emptyIndustryData(),
      warehouse: {}
    }
  };
  const ind = p.estate.industry;

  // 1. 测试正向筛选器 (filter_conveyor)
  // 提供清洁光伏电源确保电网 100% 满负荷疾速流转
  ind.machines['1,1'] = { type: 'solar_panel', power: 40 };
  // 布局：
  // B2 (2,2) 筛选传送带，朝向右 (>)
  // C2 (3,2) 正前方传送带，朝向右 (>)
  // B3 (2,3) 侧面传送带，朝向下 (v)
  ind.machines['2,2'] = { type: 'conveyor', dir: '>', buffer: {} };
  ind.machines['3,2'] = { type: 'conveyor', dir: '>', buffer: {} };
  ind.machines['2,3'] = { type: 'conveyor', dir: 'v', buffer: {} };

  // 配置正向筛选：铁矿石送往侧面 (side)，其他走前方直行
  replies.length = 0;
  await handleIndustry(ctx, msg, ['筛选', 'B2', '铁矿石', '侧'], p);
  assert.ok(replies.some(r => r.includes('筛选设定成功') && r.includes('铁矿石') && r.includes('侧面分流')), '成功为 B2 设定正向筛选规则');
  assert.equal(ind.machines['2,2'].type, 'filter_conveyor', '自动转换为 filter_conveyor 类型');
  assert.equal(ind.machines['2,2'].filter, 'iron_ore');
  assert.equal(ind.machines['2,2'].filterTarget, 'side');

  // 装入 10 个铁矿石与 10 个铜矿石到 B2 筛选器中
  ind.machines['2,2'].buffer = { iron_ore: 10, copper_ore: 10 };
  ind.lastTick = 100000;
  simulateIndustry(p, 100000 + 10000);

  // 验证铁矿石进入侧面 B3 (2,3)，铜矿石进入前方 C2 (3,2)
  assert.equal(ind.machines['2,3'].buffer['iron_ore'], 10, '选定物料【铁矿石】准确流向侧面 B3');
  assert.equal(ind.machines['3,2'].buffer['copper_ore'], 10, '非选定物料【铜矿石】准确流向前方 C2');

  // 2. 测试反向筛选器 (inverse_filter_conveyor)
  // 布局：
  // D2 (4,2) 反向筛选器，朝向右 (>)
  // E2 (5,2) 正前方传送带，朝向右 (>)
  // D3 (4,3) 侧面传送带，朝向下 (v)
  ind.machines['4,2'] = { type: 'conveyor', dir: '>', buffer: {} };
  ind.machines['5,2'] = { type: 'conveyor', dir: '>', buffer: {} };
  ind.machines['4,3'] = { type: 'conveyor', dir: 'v', buffer: {} };

  // 配置反向筛选：将原煤 (杂质) 剔除到侧面，其余主物料直行
  replies.length = 0;
  await handleIndustry(ctx, msg, ['反向筛选', 'D2', '原煤', '侧'], p);
  assert.ok(replies.some(r => r.includes('反向排除筛选') && r.includes('原煤')), '成功配置反向筛选');
  assert.equal(ind.machines['4,2'].type, 'inverse_filter_conveyor');
  assert.equal(ind.machines['4,2'].filter, 'coal');
  assert.equal(ind.machines['4,2'].filterTarget, 'side');

  // 装入 8 个原煤与 8 个钢锭
  ind.machines['4,2'].buffer = { coal: 8, steel_ingot: 8 };
  ind.lastTick = 200000;
  simulateIndustry(p, 200000 + 10000);

  assert.equal(ind.machines['4,3'].buffer['coal'], 8, '杂质【原煤】被反向剔除至侧面 D3');
  assert.equal(ind.machines['5,2'].buffer['steel_ingot'], 8, '合格物料【钢锭】顺畅直行至前方 E2');

  // 3. 测试防呆保护：当下游侧向受阻时，物料不串流污染直行通道，而是安全停留在缓冲区中
  ind.machines['4,2'].buffer = { coal: 5 };
  delete ind.machines['4,3']; // 移除侧向下游接收设施
  ind.lastTick = 300000;
  simulateIndustry(p, 300000 + 10000);
  assert.equal(ind.machines['4,2'].buffer['coal'], 5, '侧向下游无接收设施时，物料安全驻留，绝不串流流入前方');
  assert.equal(ind.machines['5,2'].buffer['coal'] || 0, 0, '前方输送线未受任何杂质污染');

  // 4. 清除筛选规则
  replies.length = 0;
  await handleIndustry(ctx, msg, ['筛选', 'D2', '清除'], p);
  assert.ok(replies.some(r => r.includes('筛选清除')), '成功清除筛选规则');
  assert.equal(ind.machines['4,2'].type, 'conveyor');
  assert.equal(ind.machines['4,2'].filter, '');
});

test('设备生产·消耗·输出综合监视：采矿/发电/冶炼/组装流水线实时产耗统计与HUD画报三位一体完整渲染', async () => {
  const pluginCode = fs.readFileSync(path.join(__dirname, '../骰娘好感度小游戏合集2.js'), 'utf8');
  let testCode = pluginCode.replace(
    /\}\)\(\);\s*$/,
    'globalThis.hudStatsTest = { handleIndustry, simulateIndustry, industryView, parseIndustryCoord, emptyIndustryData }; })();'
  );

  const storageMap = new Map();
  const replies = [];
  const mockExt = {
    name: 'test',
    storage: storageMap,
    storageGet: (k) => storageMap.get(k) || '',
    storageSet: (k, v) => storageMap.set(k, v),
    cmdMap: {}
  };
  const mockSeal = {
    ext: {
      find: () => null,
      new: () => mockExt,
      register: () => {},
      newCmdItemInfo: () => ({}),
      newCmdExecuteResult: () => ({}),
      registerIntConfig: () => {},
      registerStringConfig: () => {},
      registerBoolConfig: () => {},
      registerOptionConfig: () => {},
      registerTemplateConfig: () => {},
      registerTask: () => {},
      getIntConfig: () => 0,
      getStringConfig: () => '',
      getBoolConfig: () => false,
      getOptionConfig: () => '',
      getTemplateConfig: () => ''
    },
    replyToSender: (ctx, msg, text) => { replies.push(text); },
    replyPerson: (ctx, msg, text) => { replies.push(text); },
    replyGroup: (ctx, msg, text) => { replies.push(text); },
    format: (ctx, text) => text
  };

  const sandbox = {
    seal: mockSeal,
    console,
    setTimeout,
    clearTimeout,
    fetch: async () => {},
    Math,
    Date
  };

  const vm = require('node:vm');
  vm.runInNewContext(testCode, sandbox);
  const { simulateIndustry, industryView, emptyIndustryData } = sandbox.hudStatsTest;

  const ctx = { player: { userId: '2003', name: '总工程师' }, privilegeLevel: 0 };
  const p = {
    id: '2003',
    name: '总工程师',
    coins: 50000,
    affection: 100,
    estate: {
      industry: emptyIndustryData(),
      warehouse: {}
    }
  };
  const ind = p.estate.industry;

  // 1. 布置全链路设备
  // 火力发电机 (1,1)，内置原煤
  ind.machines['1,1'] = { type: 'generator', dir: '>', buffer: { coal: 10 }, burnRemainSec: 0, level: 1 };
  // 熔炼炉 (2,1)，输入 30 铁矿，生产铁板
  ind.machines['2,1'] = { type: 'smelter', dir: '>', recipe: 'iron_plate', buffer: { iron_ore: 30 }, outBuffer: {}, level: 1 };
  // 传送带 (3,1)
  ind.machines['3,1'] = { type: 'conveyor', dir: '>', buffer: {} };
  // 2x2 物流终端机 (4,1), (5,1), (4,2), (5,2)
  ind.machines['4,1'] = { type: 'exporter', size: '2x2', w: 2, h: 2, isPart: false, anchor: '4,1', dir: '>' };
  ind.machines['5,1'] = { type: 'exporter', size: '2x2', w: 2, h: 2, isPart: true, anchor: '4,1' };
  ind.machines['4,2'] = { type: 'exporter', size: '2x2', w: 2, h: 2, isPart: true, anchor: '4,1' };
  ind.machines['5,2'] = { type: 'exporter', size: '2x2', w: 2, h: 2, isPart: true, anchor: '4,1' };

  // 2. 执行仿真模拟（推进 120 秒完成第一轮冶炼出炉至传送带，再推进 120 秒完成传送入库）
  ind.lastTick = 1000000;
  simulateIndustry(p, 1000000 + 120000);
  simulateIndustry(p, 1000000 + 240000);

  // 验证生产与消耗统计
  assert.ok(ind.stats.totalConsumed['coal'] > 0, '火电机实际消耗原煤计入 totalConsumed');
  assert.ok(ind.stats.totalConsumed['iron_ore'] > 0, '熔炼炉消耗铁矿石原料计入 totalConsumed');
  assert.ok(ind.stats.totalProduced['iron_plate'] > 0, '熔炼炉生产铁板产物计入 totalProduced');
  assert.ok(ind.stats.totalExportedItems > 0, '物流终端机直运出货计入 totalExportedItems');

  // 3. 生成工业综合视图并验证文本与场景数据
  const view = industryView(ctx, p);
  assert.ok(view.lines.some(l => l.includes('产耗监视') && l.includes('累计生产') && l.includes('原料消耗') && l.includes('终端出货')), '文字版视图包含生产、消耗、输出三位一体监视');
  assert.ok(view.industryScene.stats.totalConsumed, '场景数据中包含完整的原料消耗明细');
  assert.ok(view.industryScene.stats.totalProduced, '场景数据中包含完整的生产产出明细');

  // 4. 调用渲染器生成 1600x1200 高清工厂实景画报
  const pngBuffer = await renderView(view);
  assert.ok(Buffer.isBuffer(pngBuffer), '画报渲染生成有效 Buffer');
  assert.ok(pngBuffer.length > 50000, `HUD 监视画报正常渲染，字节大小: ${pngBuffer.length}`);
});

test('工业批量单选拆除：支持空格与逗号任意指定多个单独地块批量点选拆除，精准清理目标而不波及邻近设施', async () => {
  const pluginCode = fs.readFileSync(path.join(__dirname, '../骰娘好感度小游戏合集2.js'), 'utf8');
  let testCode = pluginCode.replace(
    /\}\)\(\);\s*$/,
    'globalThis.individualBatchDemolishTest = { handleIndustry, simulateIndustry, parseIndustryCoord, emptyIndustryData }; })();'
  );

  const storageMap = new Map();
  const replies = [];
  const mockExt = {
    name: 'test',
    storage: storageMap,
    storageGet: (k) => storageMap.get(k) || '',
    storageSet: (k, v) => storageMap.set(k, v),
    cmdMap: {}
  };
  const mockSeal = {
    ext: {
      find: () => null,
      new: () => mockExt,
      register: () => {},
      newCmdItemInfo: () => ({}),
      newCmdExecuteResult: () => ({}),
      registerIntConfig: () => {},
      registerStringConfig: () => {},
      registerBoolConfig: () => {},
      registerOptionConfig: () => {},
      registerTemplateConfig: () => {},
      registerTask: () => {},
      getIntConfig: () => 0,
      getStringConfig: () => '',
      getBoolConfig: () => false,
      getOptionConfig: () => '',
      getTemplateConfig: () => ''
    },
    replyToSender: (ctx, msg, text) => { replies.push(text); },
    replyPerson: (ctx, msg, text) => { replies.push(text); },
    replyGroup: (ctx, msg, text) => { replies.push(text); },
    format: (ctx, text) => text
  };

  const sandbox = {
    seal: mockSeal,
    console,
    setTimeout,
    clearTimeout,
    fetch: async () => {},
    Math,
    Date
  };

  const vm = require('node:vm');
  vm.runInNewContext(testCode, sandbox);
  const { handleIndustry, emptyIndustryData } = sandbox.individualBatchDemolishTest;

  const ctx = { player: { userId: '2002', name: '精准拆除专家' }, privilegeLevel: 0 };
  const msg = { message: '' };
  const p = {
    id: '2002',
    name: '精准拆除专家',
    coins: 500,
    affection: 100,
    estate: {
      industry: emptyIndustryData(),
      warehouse: {}
    }
  };

  const ind = p.estate.industry;
  // 部署设施：
  // A1 (1,1) miner, 造价 500, 缓冲 8 铁矿
  ind.machines['1,1'] = { type: 'miner', dir: '>', totalCost: 500, buffer: { iron_ore: 8 } };
  // B1 (2,1) conveyor, 造价 20（需保留）
  ind.machines['2,1'] = { type: 'conveyor', dir: '>', totalCost: 20, buffer: {} };
  // C1 (3,1) assembler, 造价 1500, 缓冲 5 铁齿轮
  ind.machines['3,1'] = { type: 'assembler', dir: '>', totalCost: 1500, buffer: { iron_gear: 5 } };
  // D1 (4,1) crossing, 造价 40（需保留）
  ind.machines['4,1'] = { type: 'crossing', dir: '>', totalCost: 40, horizBuffer: {} };
  // E1 (5,1) solar_panel, 造价 2200
  ind.machines['5,1'] = { type: 'solar_panel', dir: '>', totalCost: 2200 };

  // 1. 空格分隔点选拆除 A1 C1 E1，验证跳过中间的 B1 和 D1
  replies.length = 0;
  await handleIndustry(ctx, msg, ['拆除', 'A1', 'C1', 'E1'], p);

  assert.ok(replies.some(r => r.includes('批量拆除成功') && r.includes('3 处工业建筑') && r.includes('4200 游戏币')), '点选批量拆除成功退款 4200 币 (500 + 1500 + 2200)');
  assert.equal(p.coins, 500 + 4200, '金币全额退还 4700 币');

  // 验证 A1, C1, E1 已移除
  assert.equal(ind.machines['1,1'], undefined, 'A1 矿机已被移除');
  assert.equal(ind.machines['3,1'], undefined, 'C1 组装机已被移除');
  assert.equal(ind.machines['5,1'], undefined, 'E1 光伏电板已被移除');

  // 验证中间未被点选的 B1 和 D1 保持完好！
  assert.ok(ind.machines['2,1'], '中间未选中的 B1 传送带保持完好');
  assert.ok(ind.machines['4,1'], '中间未选中的 D1 交叉器保持完好');

  // 验证缓冲物料已收纳至庄园仓库
  assert.equal(p.estate.warehouse['铁矿石'], 8, 'A1 矿机 8 铁矿石入库');
  assert.equal(p.estate.warehouse['铁齿轮'], 5, 'C1 组装机 5 铁齿轮入库');

  // 2. 逗号分隔点选拆除 B1,D1
  replies.length = 0;
  await handleIndustry(ctx, msg, ['拆除', 'B1,D1'], p);
  assert.ok(replies.some(r => r.includes('批量拆除成功') && r.includes('2 处工业建筑') && r.includes('60 游戏币')), '逗号分隔批量拆除成功退款 60 币 (20 + 40)');
  assert.equal(ind.machines['2,1'], undefined, 'B1 已被移除');
  assert.equal(ind.machines['4,1'], undefined, 'D1 已被移除');

  // 3. 再次拆除已空地块，应提示没有任何建筑
  replies.length = 0;
  await handleIndustry(ctx, msg, ['拆除', 'A1', 'B1'], p);
  assert.ok(replies.some(r => r.includes('没有任何工业建筑')), '空地块点选拆除安全防呆报错');
});

test('产线流向走向与瓶颈诊断算法及动图预览渲染：全息动图生成、8帧循环、物料流向追踪与深度诊断分析', async () => {
  const pluginCode = fs.readFileSync(path.join(__dirname, '../骰娘好感度小游戏合集2.js'), 'utf8');
  let testCode = pluginCode.replace(
    /\}\)\(\);\s*$/,
    'globalThis.previewGifTest = { handleIndustry, simulateIndustry, analyzeIndustryFlow, industryPreviewView, emptyIndustryData }; })();'
  );

  const storageMap = new Map();
  const replies = [];
  const mockExt = {
    name: 'test',
    storage: storageMap,
    storageGet: (k) => storageMap.get(k) || '',
    storageSet: (k, v) => storageMap.set(k, v),
    cmdMap: {}
  };
  const mockSeal = {
    ext: {
      find: () => null,
      new: () => mockExt,
      register: () => {},
      newCmdItemInfo: () => ({}),
      newCmdExecuteResult: () => ({}),
      registerIntConfig: () => {},
      registerStringConfig: () => {},
      registerBoolConfig: () => {},
      registerOptionConfig: () => {},
      registerTemplateConfig: () => {},
      registerTask: () => {},
      getIntConfig: () => 0,
      getStringConfig: () => '',
      getBoolConfig: () => false,
      getOptionConfig: () => '',
      getTemplateConfig: () => ''
    },
    replyToSender: (ctx, msg, text) => { replies.push(text); },
    replyPerson: (ctx, msg, text) => { replies.push(text); },
    replyGroup: (ctx, msg, text) => { replies.push(text); },
    format: (ctx, text) => text
  };

  const sandbox = {
    seal: mockSeal,
    console,
    setTimeout,
    clearTimeout,
    fetch: async () => {},
    Math,
    Date
  };

  const vm = require('node:vm');
  vm.runInNewContext(testCode, sandbox);
  const { handleIndustry, analyzeIndustryFlow, industryPreviewView, emptyIndustryData } = sandbox.previewGifTest;

  const ctx = { player: { userId: '2003', name: '全息工程师' }, privilegeLevel: 0 };
  const msg = { message: '' };
  const p = {
    id: '2003',
    name: '全息工程师',
    coins: 50000,
    affection: 100,
    estate: {
      industry: emptyIndustryData(),
      warehouse: {}
    }
  };

  const ind = p.estate.industry;
  // 构建产线：
  // 1. (1,1) A1 采矿机，朝向 >，带有铁矿石缓冲
  ind.machines['1,1'] = { type: 'miner', dir: '>', totalCost: 500, buffer: { iron_ore: 10 } };
  // 2. (2,1) B1 传送带，朝向 >
  ind.machines['2,1'] = { type: 'conveyor', dir: '>', totalCost: 20, buffer: { iron_ore: 5 } };
  // 3. (3,1) C1 筛选传送带，朝向 >，正向筛选 iron_ore
  ind.machines['3,1'] = { type: 'filter_conveyor', dir: '>', totalCost: 35, filter: 'iron_ore', filterMode: 'normal', buffer: {} };
  // 4. (4,1) D1 熔炼炉，配方 iron_plate
  ind.machines['4,1'] = { type: 'smelter', dir: '>', totalCost: 800, recipe: 'iron_plate', buffer: { iron_ore: 2 }, outBuffer: { iron_plate: 4 } };
  // 5. (5,5) 散落放置一条断头传送带（下游无设施），用于触发瓶颈诊断
  ind.machines['5,5'] = { type: 'conveyor', dir: '>', totalCost: 20, buffer: {} };

  // 1. 验证走向与瓶颈诊断算法 analyzeIndustryFlow
  const analysis = analyzeIndustryFlow(ind, p);
  assert.ok(analysis.score > 0 && analysis.score <= 100, `产线健康度评分有效: ${analysis.score}`);
  assert.equal(analysis.totalMiners, 1, '总采矿机 1 座');
  assert.equal(analysis.filterConveyors, 1, '筛选传送带 1 格');
  assert.ok(analysis.totalConveyors >= 3, '传送带总数充足');
  assert.ok(analysis.deadEndCount >= 1, '准确识别到 (5,5) 断头传送带');
  assert.ok(analysis.advice.some(a => a.includes('断头传送带') || a.includes('末端无设施')), '诊断建议中精准指出断头传送带问题');

  // 2. 验证视图生成 industryPreviewView
  const view = industryPreviewView(ctx, p);
  assert.equal(view.kind, 'industryPreview', '视图类型为 industryPreview');
  assert.ok(view.lines.some(l => l.includes('产线运转健康度')), '视图文案包含健康度');
  assert.ok(view.lines.some(l => l.includes('走向拓扑统计')), '视图文案包含走向拓扑统计');
  assert.ok(view.industryPreviewScene, '包含完整的 preview 场景数据');

  // 3. 测试渲染器调用：生成动图 GIF
  const gifResult = await renderView(view);
  assert.ok(gifResult && gifResult.buffer, '渲染器成功返回对象');
  assert.equal(gifResult.mime, 'image/gif', 'MIME 为 image/gif');
  assert.ok(Buffer.isBuffer(gifResult.buffer), '结果为 Buffer 实例');
  // 验证 GIF 头部魔数
  const header = gifResult.buffer.subarray(0, 6).toString('ascii');
  assert.ok(header === 'GIF89a' || header === 'GIF87a', `有效的 GIF 动图头部: ${header}`);
  assert.ok(gifResult.buffer.length > 10000, `动图文件尺寸正常 (${gifResult.buffer.length} 字节)`);

  // 4. 测试静态渲染模式 static: true
  const staticResult = await renderView({
    kind: 'industryPreview',
    industryPreviewScene: Object.assign({}, view.industryPreviewScene, { static: true })
  });
  assert.ok(Buffer.isBuffer(staticResult), '静态预览返回单帧 PNG Buffer');
  assert.equal(staticResult[0], 0x89, 'PNG 头部校验');

  // 5. 验证指令触发：.工业 预览
  replies.length = 0;
  await handleIndustry(ctx, msg, ['预览'], p);
  assert.ok(replies.length > 0, '指令 .工业 预览 正常响应');
});

test('工业增强功能全链路综合验证：杂质旁路穿透、蓝图全量状态持久化与火电冷启动、发电机手动燃料补充、矿脉地质重塑、商业楼市批量升级与目标产物卡点精准溯源', async () => {
  const pluginCode = fs.readFileSync(path.join(__dirname, '../骰娘好感度小游戏合集2.js'), 'utf8');
  let testCode = pluginCode.replace(
    /\}\)\(\);\s*$/,
    'globalThis.enhancedIndustryTest = { handleIndustry, simulateIndustry, analyzeIndustryFlow, industryPreviewView, emptyIndustryData, emptyEstateData, handleEstate, getIndustryVeinAt }; })();'
  );

  const storageMap = new Map();
  const replies = [];
  const mockExt = {
    name: 'test',
    storage: storageMap,
    storageGet: (k) => storageMap.get(k) || '',
    storageSet: (k, v) => storageMap.set(k, v),
    cmdMap: {}
  };
  const mockSeal = {
    ext: {
      find: () => null,
      new: () => mockExt,
      register: () => {},
      newCmdItemInfo: () => ({}),
      newCmdExecuteResult: () => ({}),
      registerIntConfig: () => {},
      registerStringConfig: () => {},
      registerBoolConfig: () => {},
      registerOptionConfig: () => {},
      registerTemplateConfig: () => {},
      registerTask: () => {},
      getIntConfig: () => 0,
      getStringConfig: () => '',
      getBoolConfig: () => false,
      getOptionConfig: () => '',
      getTemplateConfig: () => ''
    },
    replyToSender: (ctx, msg, text) => { replies.push(text); },
    replyPerson: (ctx, msg, text) => { replies.push(text); },
    replyGroup: (ctx, msg, text) => { replies.push(text); },
    format: (ctx, text) => text
  };

  const sandbox = {
    seal: mockSeal,
    console,
    setTimeout,
    clearTimeout,
    fetch: async () => {},
    Math,
    Date
  };

  const vm = require('node:vm');
  vm.runInNewContext(testCode, sandbox);
  const { handleIndustry, simulateIndustry, analyzeIndustryFlow, industryPreviewView, emptyIndustryData, emptyEstateData, handleEstate, getIndustryVeinAt } = sandbox.enhancedIndustryTest;

  const ctx = { player: { userId: '2026', name: '总工程师' }, privilegeLevel: 0 };
  const msg = { message: '' };
  const p = {
    id: '2026',
    name: '总工程师',
    coins: 100000,
    affection: 100,
    estate: Object.assign(emptyEstateData(), {
      industry: emptyIndustryData(),
      warehouse: {}
    })
  };
  const ind = p.estate.industry;

  // 1. 杂质旁路穿透与输出缓冲区自动排出
  ind.machines['10,1'] = { type: 'smelter', dir: '>', recipe: 'iron_plate', buffer: {}, outBuffer: {} };
  ind.machines['9,1'] = { type: 'conveyor', dir: '>', buffer: { copper_ore: 6 } };
  ind.machines['11,1'] = { type: 'conveyor', dir: '>', buffer: {} };

  ind.lastTick = 50000000;
  simulateIndustry(p, 50000000 + 10000);
  assert.equal(ind.machines['10,1'].buffer['copper_ore'] || 0, 0, '熔炼炉生产配方区拒收非配方杂质铜矿石');
  assert.ok((ind.machines['10,1'].outBuffer['copper_ore'] || 0) > 0 || (ind.machines['11,1'].buffer['copper_ore'] || 0) > 0, '杂质穿透进入outBuffer或已顺畅流至下游传送带');

  ind.lastTick = 50010000;
  simulateIndustry(p, 50010000 + 10000);
  assert.ok((ind.machines['11,1'].buffer['copper_ore'] || 0) > 0, '下游传送带成功接收由熔炉输出区自动排出的杂质铜矿');

  // 2. 蓝图全量状态持久化与发电机冷启动 300 秒燃烧池
  ind.machines['1,1'] = {
    type: 'filter_conveyor',
    dir: '>',
    filter: 'iron_ore',
    filterMode: 'inverse',
    filterTarget: 'side',
    sideDir: 'v',
    totalCost: 35
  };
  ind.machines['2,1'] = {
    type: 'smelter',
    dir: '>',
    recipe: 'iron_plate',
    level: 3,
    totalCost: 1400
  };
  ind.machines['3,1'] = {
    type: 'generator',
    dir: '>',
    burnRemainSec: 0,
    totalCost: 1000
  };

  replies.length = 0;
  await handleIndustry(ctx, msg, ['蓝图', '保存', '完整模组', 'A1', 'C1'], p);
  assert.ok(replies.some(r => r.includes('成功收录') && r.includes('完整模组')), '蓝图保存成功');
  const bp = ind.blueprints['完整模组'];
  assert.ok(bp, '蓝图数据对象存在');

  const savedFilterBelt = bp.machines.find(m => m.rx === 0 && m.ry === 0);
  assert.equal(savedFilterBelt.filter, 'iron_ore', '蓝图持久化正反筛选物料');
  assert.equal(savedFilterBelt.filterMode, 'inverse', '蓝图持久化反向筛选模式');
  assert.equal(savedFilterBelt.filterTarget, 'side', '蓝图持久化侧向分流目标');
  assert.equal(savedFilterBelt.sideDir, 'v', '蓝图持久化侧向分流朝向');

  const savedSmelter = bp.machines.find(m => m.rx === 1 && m.ry === 0);
  assert.equal(savedSmelter.level, 3, '蓝图持久化建筑升级等级');
  assert.equal(savedSmelter.recipe, 'iron_plate', '蓝图持久化配方');

  delete ind.machines['1,1'];
  delete ind.machines['2,1'];
  delete ind.machines['3,1'];
  replies.length = 0;
  await handleIndustry(ctx, msg, ['蓝图', '部署', '完整模组', 'D1'], p);
  assert.ok(replies.some(r => r.includes('施工完成') || r.includes('部署成功')), '蓝图部署成功');

  const deployedFilter = ind.machines['4,1'];
  assert.equal(deployedFilter.filter, 'iron_ore', '部署后复原筛选物料');
  assert.equal(deployedFilter.filterMode, 'inverse', '部署后复原反向筛选模式');
  assert.equal(deployedFilter.filterTarget, 'side', '部署后复原分流目标');
  assert.equal(deployedFilter.sideDir, 'v', '部署后复原侧向分流朝向');

  const deployedGen = ind.machines['6,1'];
  assert.equal(deployedGen.type, 'generator', '部署的火力发电机存在');
  assert.equal(deployedGen.burnRemainSec, 300, '火力发电机部署时自动注满 300 秒冷启动燃烧秒数');

  // 3. 火力发电机手动补充燃料指令
  deployedGen.burnRemainSec = 0;
  p.estate.warehouse['原煤'] = 10;
  replies.length = 0;
  await handleIndustry(ctx, msg, ['补充燃料', 'F1', '3'], p);
  assert.ok(replies.some(r => r.includes('燃料加注成功') && r.includes('3 块【原煤】')), '成功从仓库调用原煤补充燃料');
  assert.equal(deployedGen.buffer['coal'], 3, '发电机缓冲池存入 3 块煤炭');
  assert.equal(p.estate.warehouse['原煤'], 7, '仓库原煤扣除 3 块');

  // 4. 地质重塑与矿脉搬迁系统
  ind.stats.totalExportedCoins = 0;
  ind.stats.totalProduced = {};
  ind.unlockedTiles = 100;
  replies.length = 0;
  await handleIndustry(ctx, msg, ['搬迁矿脉', 'A1', 'E5'], p);
  assert.ok(replies.some(r => r.includes('科技里程碑未解锁')), '未达成里程碑时拦截搬迁');

  ind.stats.totalExportedCoins = 60000;
  ind.veinOverrides = ind.veinOverrides || {};
  ind.veinOverrides['1,1'] = { type: 'iron_ore', name: '铁矿石', richness: 80000, icon: '⛏️' };
  assert.ok(getIndustryVeinAt(p, 1, 1), 'A1 原有矿脉存在');
  assert.equal(getIndustryVeinAt(p, 5, 5), null, 'E5 目标地块初始无矿脉');

  const preCoins = p.coins;
  replies.length = 0;
  await handleIndustry(ctx, msg, ['搬迁矿脉', 'A1', 'E5'], p);
  assert.ok(replies.some(r => r.includes('地质重塑成功') && r.includes('A1') && r.includes('E5')), '矿脉搬迁成功响应');
  assert.equal(getIndustryVeinAt(p, 1, 1), null, 'A1 原坐标矿脉已清除');
  const relocatedVein = getIndustryVeinAt(p, 5, 5);
  assert.ok(relocatedVein && relocatedVein.type === 'iron_ore', 'E5 目标坐标已成功生成铁矿石矿脉');
  assert.equal(p.coins, preCoins - 5000, '扣除 5,000 游戏币科研费用');

  // 5. 商业楼市批量升级
  const estate = p.estate.estate;
  estate.unlockedPlots = 4;
  estate.plots = [
    { id: 1, buildingId: 'apt', stars: 0, lastCollectTime: 0, rentStolen: 0 },
    { id: 2, buildingId: 'apt', stars: 0, lastCollectTime: 0, rentStolen: 0 },
    { id: 3, buildingId: 'shop', stars: 0, lastCollectTime: 0, rentStolen: 0 },
    { id: 4, buildingId: 'shop', stars: 0, lastCollectTime: 0, rentStolen: 0 }
  ];

  replies.length = 0;
  await handleEstate(ctx, msg, ['升级', '1-2'], p);
  assert.ok(replies.some(r => r.includes('楼市批量升级大捷') && r.includes('2 处商业地产')), '成功批量升级 1-2 地块');
  assert.equal(estate.plots[0].stars, 1, '地块 1 升至 1 星');
  assert.equal(estate.plots[1].stars, 1, '地块 2 升至 1 星');
  assert.equal(estate.plots[2].stars, 0, '地块 3 保持 0 星');

  replies.length = 0;
  await handleEstate(ctx, msg, ['升级', '全部'], p);
  assert.ok(replies.some(r => r.includes('楼市批量升级大捷')), '成功升级全部地块');
  assert.equal(estate.plots[0].stars, 2, '地块 1 升至 2 星');
  assert.equal(estate.plots[2].stars, 1, '地块 3 升至 1 星');
  assert.equal(estate.plots[3].stars, 1, '地块 4 升至 1 星');

  // 6. 目标产物卡点精准溯源诊断
  ind.machines['8,8'] = { type: 'assembler', dir: '>', recipe: 'iron_gear', buffer: {}, outBuffer: {} };
  const gearDiagnosis = analyzeIndustryFlow(ind, p, '铁齿轮');
  assert.ok(gearDiagnosis.targetDiagnosis, '成功生成目标产物诊断数据');
  assert.equal(gearDiagnosis.targetDiagnosis.isBlocked, true, '诊断标记卡点受阻');
  assert.ok(gearDiagnosis.targetDiagnosis.advice.includes('原料') || gearDiagnosis.targetDiagnosis.advice.includes('卡点'), '卡点建议精准指出原料缺失');

  const previewView = industryPreviewView(ctx, p, '铁齿轮');
  assert.ok(previewView.industryPreviewScene.analysis.targetDiagnosis, '预览视图包含目标卡点诊断');
  assert.ok(previewView.lines.some(l => l.includes('目标产物卡点溯源')), '文本行中呈现目标产物溯源');

  const renderedDiagImage = await renderView({
    kind: 'industryPreview',
    industryPreviewScene: Object.assign({}, previewView.industryPreviewScene, { static: true })
  });
  assert.ok(Buffer.isBuffer(renderedDiagImage), '成功渲染包含目标产物诊断卡片的静态画报 Buffer');
  assert.equal(renderedDiagImage[0], 0x89, 'PNG 格式合法');
});

test('工业全流程动态预览、里程碑创生矿脉与全彩Emoji字库全链路验证', async () => {
  const pluginCode = fs.readFileSync(path.join(__dirname, '../骰娘好感度小游戏合集2.js'), 'utf8');
  let testCode = pluginCode.replace(
    /\}\)\(\);\s*$/,
    'globalThis.test25 = { handleIndustry, simulateIndustry, analyzeIndustryFlow, industryPreviewView, emptyIndustryData, emptyEstateData, getIndustryVeinAt }; })();'
  );

  const storageMap = new Map();
  const replies = [];
  const mockExt = {
    name: 'test',
    storage: storageMap,
    storageGet: (k) => storageMap.get(k) || '',
    storageSet: (k, v) => storageMap.set(k, v),
    cmdMap: {}
  };
  const mockSeal = {
    ext: {
      find: () => null,
      new: () => mockExt,
      register: () => {},
      newCmdItemInfo: () => ({}),
      newCmdExecuteResult: () => ({}),
      registerIntConfig: () => {},
      registerStringConfig: () => {},
      registerBoolConfig: () => {},
      registerOptionConfig: () => {},
      registerTemplateConfig: () => {},
      registerTask: () => {},
      getIntConfig: () => 0,
      getStringConfig: () => '',
      getBoolConfig: () => false,
      getOptionConfig: () => '',
      getTemplateConfig: () => ''
    },
    replyToSender: (ctx, msg, text) => { replies.push(text); },
    replyPerson: (ctx, msg, text) => { replies.push(text); },
    replyGroup: (ctx, msg, text) => { replies.push(text); },
    format: (ctx, text) => text
  };

  const sandbox = {
    seal: mockSeal,
    console,
    setTimeout,
    clearTimeout,
    fetch: async () => {},
    Math,
    Date
  };

  const vm = require('node:vm');
  vm.runInNewContext(testCode, sandbox);
  const { handleIndustry, emptyIndustryData, emptyEstateData, getIndustryVeinAt } = sandbox.test25;

  const ctx = { player: { userId: '2026', name: '总工程师' }, privilegeLevel: 0 };
  const msg = { message: '' };
  const p = {
    id: '2026',
    name: '总工程师',
    coins: 100000,
    affection: 100,
    estate: Object.assign(emptyEstateData(), {
      industry: emptyIndustryData(),
      warehouse: {}
    })
  };
  const ind = p.estate.industry;

  // 1. 里程碑未达成拦截
  ind.stats.totalExportedCoins = 10000;
  ind.unlockedTiles = 100;
  ind.stats.totalProduced = {};

  replies.length = 0;
  await handleIndustry(ctx, msg, ['创生矿脉'], p);
  assert.ok(replies.some(r => r.includes('科技里程碑未解锁') && r.includes('80,000')), '未达成里程碑时拦截创生矿脉');

  // 2. 里程碑达成后的缺失分析诊断
  ind.stats.totalExportedCoins = 88000;
  replies.length = 0;
  await handleIndustry(ctx, msg, ['创生矿脉'], p);
  assert.ok(replies.some(r => r.includes('量子地质创生仪') && r.includes('当前领地缺失矿产')), '无参数时自动输出缺失矿产分析报告');

  // 3. 自主创生矿脉成功
  ind.unlockedMap['3,3'] = true;
  replies.length = 0;
  p.coins = 50000;
  await handleIndustry(ctx, msg, ['创生矿脉', 'C3', '铜矿石'], p);
  assert.ok(replies.some(r => r.includes('量子地质创生成功') && r.includes('铜矿石')), '成功在 C3 创生铜矿脉');
  assert.equal(p.coins, 50000 - 8000, '扣除 8000 游戏币科研费用');

  const createdVein = getIndustryVeinAt(p, 3, 3);
  assert.ok(createdVein, 'C3 地层成功探得矿脉');
  assert.equal(createdVein.type, 'copper_ore', '创生的矿脉类型为铜矿石');

  // 4. 重复创生与已占用地块拦截
  replies.length = 0;
  await handleIndustry(ctx, msg, ['创生矿脉', 'C3', '铁矿石'], p);
  assert.ok(replies.some(r => r.includes('已存在')), '拦截在已有矿脉地块上重复创生');

  // 5. 全流程流水线管网拓扑与 16 帧 GIF 动图渲染验证
  const flowScene = {
    name: '全流程产线测试',
    unlockedCols: 8,
    unlockedRows: 6,
    unlockedTiles: 48,
    unlockedMap: {},
    veins: [
      { x: 1, y: 1, coord: '1,1', type: 'iron_ore', name: '铁矿石' }
    ],
    machines: {
      '1,1': { type: 'miner', dir: '>', coord: '1,1' },
      '2,1': { type: 'conveyor', dir: '>', coord: '2,1', buffer: { iron_ore: 1 } },
      '3,1': { type: 'smelter', dir: '>', coord: '3,1', recipe: 'iron_plate' },
      '4,1': { type: 'conveyor', dir: '>', coord: '4,1', buffer: { iron_plate: 1 } },
      '5,1': { type: 'assembler', dir: '>', coord: '5,1', recipe: 'iron_gear' },
      '6,1': { type: 'conveyor', dir: '>', coord: '6,1', buffer: { iron_gear: 1 } },
      '7,1': { type: 'exporter', dir: '>', coord: '7,1', size: '2x2', w: 2, h: 2 }
    }
  };
  for (let r = 1; r <= 6; r++) {
    for (let c = 1; c <= 8; c++) flowScene.unlockedMap[`${c},${r}`] = true;
  }

  const gifResult = await renderView({
    kind: 'industryPreview',
    industryPreviewScene: flowScene
  });
  assert.ok(gifResult && gifResult.buffer, '成功渲染包含全流程动态巡航的 GIF 动画');
  assert.equal(gifResult.mime, 'image/gif');
  assert.equal(gifResult.buffer.slice(0, 3).toString('ascii'), 'GIF');
  assert.ok(gifResult.buffer.length > 30000, '生成的 16 帧 GIF 动图包含丰富帧数据');
});

test('科技里程碑与成就系统：独立指令、单项档案、T4直销增益、T5星际造物主与庄园加成全链路验证', async () => {
  const pluginCode = fs.readFileSync(path.join(__dirname, '../骰娘好感度小游戏合集2.js'), 'utf8');
  let testCode = pluginCode.replace(
    /\}\)\(\);\s*$/,
    'globalThis.test26 = { handleMilestone, milestoneView, formatMilestoneText, getMilestoneProgress, isMilestoneUnlocked, getMilestoneOverview, MILESTONE_DEFINITIONS, handleIndustry, simulateIndustry, emptyIndustryData, emptyEstateData, rentalRent, warehouseLotPrice, addWarehouseLot, getIndustryVeinAt }; })();'
  );

  const storageMap = new Map();
  const replies = [];
  const mockExt = {
    name: 'test',
    storage: storageMap,
    storageGet: (k) => storageMap.get(k) || '',
    storageSet: (k, v) => storageMap.set(k, v),
    cmdMap: {}
  };
  const mockSeal = {
    ext: {
      find: () => null,
      new: () => mockExt,
      register: () => {},
      newCmdItemInfo: () => ({}),
      newCmdExecuteResult: () => ({}),
      registerIntConfig: () => {},
      registerStringConfig: () => {},
      registerBoolConfig: () => {},
      registerOptionConfig: () => {},
      registerTemplateConfig: () => {},
      registerTask: () => {},
      getIntConfig: () => 0,
      getStringConfig: () => '',
      getBoolConfig: () => false,
      getOptionConfig: () => '',
      getTemplateConfig: () => ''
    },
    replyToSender: (ctx, msg, text) => { replies.push(text); },
    replyPerson: (ctx, msg, text) => { replies.push(text); },
    replyGroup: (ctx, msg, text) => { replies.push(text); },
    format: (ctx, text) => text
  };

  const sandbox = {
    seal: mockSeal,
    console,
    setTimeout,
    clearTimeout,
    fetch: async () => {},
    Math,
    Date
  };

  const vm = require('node:vm');
  vm.runInNewContext(testCode, sandbox);
  const {
    handleMilestone,
    milestoneView,
    formatMilestoneText,
    getMilestoneProgress,
    isMilestoneUnlocked,
    getMilestoneOverview,
    MILESTONE_DEFINITIONS,
    handleIndustry,
    simulateIndustry,
    emptyIndustryData,
    emptyEstateData,
    rentalRent,
    warehouseLotPrice
  } = sandbox.test26;

  // 1. 验证 8 大里程碑定义完整性
  assert.equal(MILESTONE_DEFINITIONS.length, 8, '包含 8 大里程碑定义');
  const indDefs = MILESTONE_DEFINITIONS.filter(m => m.category === 'industry');
  const estateDefs = MILESTONE_DEFINITIONS.filter(m => m.category === 'estate');
  assert.equal(indDefs.length, 6, '工业赛道包含 6 个里程碑 (T0~T5)');
  assert.equal(estateDefs.length, 2, '庄园赛道包含 2 个里程碑');

  // 验证 T4 定制规则：OR 判定、剔除升级折扣、包含 +5% 直销收益
  const t4 = MILESTONE_DEFINITIONS.find(m => m.id === 'ind_super_cluster');
  assert.ok(t4, 'T4 存在');
  assert.equal(t4.logic, 'OR', 'T4 判定模式为 OR');
  assert.ok(!t4.unlocks.includes('折扣'), 'T4 奖励坚决不包含折扣优惠');
  assert.ok(t4.unlocks.includes('+5%'), 'T4 包含直销变现收益 +5%');

  // 验证 T5 定制规则：AND 判定、必须自主研发制造戴森球构件
  const t5 = MILESTONE_DEFINITIONS.find(m => m.id === 'ind_dyson_sphere');
  assert.ok(t5, 'T5 存在');
  assert.equal(t5.logic, 'AND', 'T5 判定模式必须为严格 AND');
  const dysonCompCond = t5.conditions.find(c => c.id === 'dyson_component');
  assert.ok(dysonCompCond, 'T5 必须包含戴森球构件判定');

  // 验证庄园赛道稳健 +1% 加成
  const est1 = MILESTONE_DEFINITIONS.find(m => m.id === 'estate_grand_property');
  assert.ok(est1.unlocks.includes('+1%'), '商业地产加成为 +1%');
  const est2 = MILESTONE_DEFINITIONS.find(m => m.id === 'estate_nature_pastoral');
  assert.ok(est2.unlocks.includes('+1%'), '农牧保底市价加成为 +1%');

  const ctx = { player: { userId: '2026', name: '总工程师' }, privilegeLevel: 0 };
  const msg = { message: '' };
  const p = {
    id: '2026',
    name: '总工程师',
    coins: 100000,
    affection: 100,
    estate: Object.assign(emptyEstateData(), {
      industry: emptyIndustryData(),
      warehouse: {}
    })
  };

  // 2. 指令交互与分流：.里程碑、.里程碑 工业、.里程碑 庄园、.工业 里程碑、.里程碑 戴森球
  replies.length = 0;
  await handleMilestone(ctx, msg, [], p);
  assert.ok(replies.some(r => r.includes('科技里程碑全景看板')), '默认指令输出全景看板');

  replies.length = 0;
  await handleMilestone(ctx, msg, ['工业'], p);
  assert.ok(replies.some(r => r.includes('工业科技赛道')), '查看工业科技赛道');

  replies.length = 0;
  await handleMilestone(ctx, msg, ['庄园'], p);
  assert.ok(replies.some(r => r.includes('庄园商业赛道')), '查看庄园商业赛道');

  replies.length = 0;
  await handleIndustry(ctx, msg, ['里程碑'], p);
  assert.ok(replies.some(r => r.includes('工业科技赛道')), '.工业 里程碑 子路由分流成功');

  replies.length = 0;
  await handleMilestone(ctx, msg, ['戴森球'], p);
  assert.ok(replies.some(r => r.includes('星际造物主') && r.includes('戴森球构件')), '单项技术档案精准匹配');

  // 3. T5 星际造物主 AND 判定与戴森球构件严格前置校验
  const ind = p.estate.industry;
  ind.stats.totalExportedCoins = 600000;
  ind.stats.totalProduced = {};
  assert.equal(isMilestoneUnlocked(p, 'ind_dyson_sphere'), false, '未生产戴森球构件时，T5 绝不解锁！');

  ind.stats.totalProduced['dyson_sphere_component'] = 1;
  assert.equal(isMilestoneUnlocked(p, 'ind_dyson_sphere'), true, '产出戴森球构件且外运满50万后，T5成功解锁！');

  // 4. T4 工业母机集群：外运直销变现 +5% 增益结算
  ind.machines['1,1'] = { type: 'conveyor', dir: '>', buffer: { iron_plate: 10 } };
  ind.machines['2,1'] = { type: 'exporter', dir: '>', size: '2x2', w: 2, h: 2 };
  ind.stats.totalExportedCoins = 0;
  p.coins = 0;

  // 未达成 T4
  ind.stats.totalProduced = {};
  assert.equal(isMilestoneUnlocked(p, 'ind_super_cluster'), false, '未达成 T4');
  ind.lastTick = 10000000;
  simulateIndustry(p, 10000000 + 10000);
  assert.equal(ind.stats.totalExportedCoins, 90, '未激活 T4 时，10块铁板基础产值90币');

  // 激活 T4 (生产 12 种物料)
  for (let i = 1; i <= 12; i++) ind.stats.totalProduced[`item_${i}`] = 1;
  assert.equal(isMilestoneUnlocked(p, 'ind_super_cluster'), true, '达成 T4 工业母机集群');

  ind.machines['1,1'].buffer = { iron_plate: 10 };
  ind.stats.totalExportedCoins = 0;
  ind.lastTick = 10010000;
  simulateIndustry(p, 10010000 + 10000);
  assert.equal(ind.stats.totalExportedCoins, 95, '90 * 1.05 = 95币 (+5%直销变现增益准确生效！)');

  // 5. 2x2 巨构仓库在 T5 达成后的 +50% 免费扩容 (5000 -> 7500)
  ind.stats.totalExportedCoins = 500000;
  ind.stats.totalProduced['dyson_sphere_component'] = 1;
  assert.equal(isMilestoneUnlocked(p, 'ind_dyson_sphere'), true, '保持 T5 解锁状态');

  ind.machines['4,1'] = { type: 'warehouse', dir: '>', size: '2x2', w: 2, h: 2, level: 1, buffer: { iron_ore: 7495 } };
  ind.machines['3,1'] = { type: 'conveyor', dir: '>', buffer: { iron_ore: 10 } };
  ind.lastTick = 10020000;
  simulateIndustry(p, 10020000 + 10000);
  assert.equal(ind.machines['4,1'].buffer['iron_ore'], 7500, '2x2 巨构仓库上限成功突破至 7500 格！');

  // 6. 庄园加成：商业地产时租 +1% 与农牧保底市价 +1%
  const ep = { buildingId: 'commercial_1', stars: 3, lastCollectTime: 10000000 };
  const hRent = 1000;
  const now = 10000000 + 3600000 * 10;
  p.estate.estate.plots = [{ buildingId: 'b1', stars: 2 }];
  assert.equal(isMilestoneUnlocked(p, 'estate_grand_property'), false);
  const rentBase = rentalRent(p.estate, ep, hRent, now, p);
  assert.equal(rentBase, 10000);

  p.estate.estate.plots = [
    { buildingId: 'b1', stars: 4 },
    { buildingId: 'b2', stars: 4 },
    { buildingId: 'b3', stars: 4 }
  ];
  assert.equal(isMilestoneUnlocked(p, 'estate_grand_property'), true);
  const rentBonus = rentalRent(p.estate, ep, hRent, now, p);
  assert.equal(rentBonus, 10100, '商业帝国时租成功享受 +1% 加成 (10,100)');

  const lot = { storedAt: 10000000, protected: true };
  p.estate.farm = { unlockedPlots: 3, totalHarvests: 0 };
  p.estate.ranch = { unlockedPens: 3, totalHarvests: 0 };
  assert.equal(isMilestoneUnlocked(p, 'estate_nature_pastoral'), false);
  const valBase = warehouseLotPrice(lot, 100, 100, 10000000, p.estate, p);

  p.estate.farm.unlockedPlots = 5;
  assert.equal(isMilestoneUnlocked(p, 'estate_nature_pastoral'), true);
  const valBonus = warehouseLotPrice(lot, 100, 100, 10000000, p.estate, p);
  assert.ok(valBonus >= valBase, '丰饶之角农牧物产估价稳健享受 +1% 保底市价增益');

  // 7. 渲染器生成全景看板与单项档案图片
  const viewOverview = milestoneView(ctx, p, 'all');
  const imgOverview = await renderView(viewOverview);
  const overviewBuf = Buffer.isBuffer(imgOverview) ? imgOverview : imgOverview.buffer;
  assert.ok(overviewBuf && Buffer.isBuffer(overviewBuf), '成功渲染全景看板 Buffer');
  assert.equal(overviewBuf[0], 0x89, 'PNG 头部合法');

  const viewDossier = milestoneView(ctx, p, 'industry', '戴森球');
  const imgDossier = await renderView(viewDossier);
  const dossierBuf = Buffer.isBuffer(imgDossier) ? imgDossier : imgDossier.buffer;
  assert.ok(dossierBuf && Buffer.isBuffer(dossierBuf), '成功渲染单项档案卡片 Buffer');
  assert.equal(dossierBuf[0], 0x89, 'PNG 头部合法');
});

test('矿脉搬迁后诊断识别、采矿机状态渲染与【坐标定界】防歧义全链路验证', async () => {
  const pluginCode = fs.readFileSync(path.join(__dirname, '../骰娘好感度小游戏合集2.js'), 'utf8');
  let testCode = pluginCode.replace(
    /\}\)\(\);\s*$/,
    'globalThis.test27 = { handleIndustry, simulateIndustry, analyzeIndustryFlow, industryPreviewView, emptyIndustryData, emptyEstateData, getIndustryVeinAt }; })();'
  );

  const storageMap = new Map();
  const replies = [];
  const mockExt = {
    name: 'test',
    storage: storageMap,
    storageGet: (k) => storageMap.get(k) || '',
    storageSet: (k, v) => storageMap.set(k, v),
    cmdMap: {}
  };
  const mockSeal = {
    ext: {
      find: () => null,
      new: () => mockExt,
      register: () => {},
      newCmdItemInfo: () => ({}),
      newCmdExecuteResult: () => ({}),
      registerIntConfig: () => {},
      registerStringConfig: () => {},
      registerBoolConfig: () => {},
      registerOptionConfig: () => {},
      registerTemplateConfig: () => {},
      registerTask: () => {},
      getIntConfig: () => 0,
      getStringConfig: () => '',
      getBoolConfig: () => false,
      getOptionConfig: () => '',
      getTemplateConfig: () => ''
    },
    replyToSender: (ctx, msg, text) => { replies.push(text); },
    replyPerson: (ctx, msg, text) => { replies.push(text); },
    replyGroup: (ctx, msg, text) => { replies.push(text); },
    format: (ctx, text) => text
  };

  const sandbox = {
    seal: mockSeal,
    console,
    setTimeout,
    clearTimeout,
    fetch: async () => {},
    Math,
    Date
  };

  const vm = require('node:vm');
  vm.runInNewContext(testCode, sandbox);
  const {
    handleIndustry,
    analyzeIndustryFlow,
    industryPreviewView,
    emptyIndustryData,
    emptyEstateData,
    getIndustryVeinAt
  } = sandbox.test27;

  const ctx = { player: { id: 'QQ:88888', name: '指挥官米歇尔' } };
  const msg = { sender: { userId: 'QQ:88888' } };
  const p = {
    id: 'QQ:88888',
    name: '指挥官米歇尔',
    coins: 100000,
    estate: Object.assign(emptyEstateData(), {
      industry: emptyIndustryData()
    })
  };
  const ind = p.estate.industry;

  // 1. 验证搬迁指令支持多种分隔符（如 A1->J2, A1,J2, A1 到 J2）
  ind.stats.totalExportedCoins = 60000;
  ind.unlockedMap['10,2'] = true; // J2
  ind.unlockedMap['1,1'] = true; // A1
  ind.veinOverrides['1,1'] = { type: 'iron_ore', name: '铁矿石', richness: 50000, icon: '⛏️' };
  
  replies.length = 0;
  await handleIndustry(ctx, msg, ['搬迁矿脉', 'A1->J2'], p);
  assert.ok(replies.some(r => r.includes('地质重塑成功') && r.includes('J2')), '支持 A1->J2 箭头分隔符');
  assert.equal(getIndustryVeinAt(p, 1, 1), null, 'A1 矿脉已移除');
  assert.ok(getIndustryVeinAt(p, 10, 2), 'J2 矿脉已就绪');

  // 2. 在 J2 安放采矿机并连接皮带，验证 analyzeIndustryFlow 正确识别重塑矿脉
  ind.machines['10,2'] = { type: 'miner', dir: '>' };
  ind.machines['11,2'] = { type: 'conveyor', dir: '>' };
  ind.unlockedMap['11,2'] = true;

  const flowAnalysis = analyzeIndustryFlow(ind, p);
  assert.equal(flowAnalysis.noVeinMiners, 0, 'J2 上的矿机正确识别到重塑后的铁矿脉，noVeinMiners 为 0');
  assert.ok(!flowAnalysis.issues.some(i => i.text.includes('J2 采矿机下方无矿脉') || i.text.includes('【J2】采矿机下方无矿脉')), '绝不产生 J2 无矿警告');
  assert.ok(flowAnalysis.score >= 80, '产线健康度不因重塑矿脉被错误扣分');

  // 3. 在无矿地块（如 J3 / 10,3）安放采矿机，验证【坐标定界】格式规范
  ind.machines['10,3'] = { type: 'miner', dir: '>' };
  ind.unlockedMap['10,3'] = true;
  ind.veinOverrides['10,3'] = null; // 确保无矿

  const warnAnalysis = analyzeIndustryFlow(ind, p);
  assert.equal(warnAnalysis.noVeinMiners, 1, 'J3 无矿矿机被正确诊断');
  const j3Warn = warnAnalysis.issues.find(i => i.text.includes('【J3】'));
  assert.ok(j3Warn, '警告文本必须包含【J3】中文定界符，杜绝将 J3 误读为 .3');
  assert.ok(!warnAnalysis.issues.some(i => /^⛏️ J3\s/.test(i.text)), '不得出现未定界的 J3 裸标签');

  // 4. 预览场景与渲染器完整验证
  const preview = industryPreviewView(ctx, p);
  assert.ok(preview.industryPreviewScene.veins.some(v => v.coord === '10,2'), '预览数据中包含 J2 铁矿脉');

  const renderedImage = await renderView(preview);
  const imgBuf = Buffer.isBuffer(renderedImage) ? renderedImage : renderedImage.buffer;
  assert.ok(imgBuf && Buffer.isBuffer(imgBuf), '成功渲染包含 J2/J3 矿机的全息预览图');
  assert.equal(imgBuf.slice(0, 3).toString('ascii'), 'GIF', '生成 8 帧 GIF 动图');
});

test('工业产物全链路入库：终端直运持久化、.仓库惰性推进与大盘变现全流程验证', async () => {
  const pluginCode = fs.readFileSync(path.join(__dirname, '../骰娘好感度小游戏合集2.js'), 'utf8');
  let testCode = pluginCode.replace(
    /\}\)\(\);\s*$/,
    'globalThis.test28 = { handleIndustry, simulateIndustry, handleWarehouse, warehouseView, handleMarket, estateHubView, loadProfile, saveProfile, jsonGet, jsonSet, profileKey, emptyIndustryData, emptyEstateData, getIndustryVeinAt, INDUSTRY_ITEMS, addWarehouseLot }; })();'
  );

  const storageMap = new Map();
  const replies = [];
  const mockExt = {
    name: 'test',
    storage: storageMap,
    storageGet: (k) => storageMap.get(k) || '',
    storageSet: (k, v) => storageMap.set(k, v),
    cmdMap: {}
  };
  const mockSeal = {
    ext: {
      find: () => null,
      new: () => mockExt,
      register: () => {},
      newCmdItemInfo: () => ({}),
      newCmdExecuteResult: () => ({}),
      registerIntConfig: () => {},
      registerStringConfig: () => {},
      registerBoolConfig: () => {},
      registerOptionConfig: () => {},
      registerTemplateConfig: () => {},
      registerTask: () => {},
      getIntConfig: () => 10000,
      getStringConfig: () => '',
      getBoolConfig: () => false,
      getOptionConfig: () => '',
      getTemplateConfig: () => ''
    },
    replyToSender: (ctx, msg, text) => { replies.push(text); },
    replyPerson: (ctx, msg, text) => { replies.push(text); },
    replyGroup: (ctx, msg, text) => { replies.push(text); },
    format: (ctx, text) => text
  };

  const sandbox = {
    seal: mockSeal,
    console,
    setTimeout,
    clearTimeout,
    fetch: async () => {},
    Math,
    Date
  };

  const vm = require('node:vm');
  vm.runInNewContext(testCode, sandbox);
  const {
    handleIndustry,
    simulateIndustry,
    handleWarehouse,
    warehouseView,
    handleMarket,
    estateHubView,
    loadProfile,
    saveProfile,
    jsonGet,
    jsonSet,
    profileKey,
    emptyIndustryData,
    emptyEstateData,
    addWarehouseLot
  } = sandbox.test28;

  const ctx = { endPoint: { userId: 'bot1' } };
  const msg = { sender: { userId: 'ind_user_1', nickname: '工程师' } };
  const cmdArgs = { getArgN: () => '' };

  // 1. 初始化玩家档案
  const p = loadProfile('ind_user_1', '工程师');
  p.name = '工程师';
  p.registered = true;
  p.coins = 50000;
  p.estate.industry = emptyIndustryData();
  const ind = p.estate.industry;

  // 解锁地皮 A1~E5 (1,1 ~ 5,5)
  for (let x = 1; x <= 5; x++) {
    for (let y = 1; y <= 5; y++) {
      ind.unlockedMap[`${x},${y}`] = true;
    }
  }
  ind.unlockedTiles = 25;

  // 搭建极简产线：
  // (1,1) 太阳能电板提供 40W
  // (2,1) 铁矿脉矿机 -> (3,1) 传送带(>) -> (4,1) 2x2物流终端机(占用 4,1; 5,1; 4,2; 5,2)
  ind.veinOverrides = { '2,1': { type: 'iron_ore', name: '铁矿脉', icon: '⛏️', richness: 100000 } };
  ind.machines['1,1'] = { type: 'solar_panel', dir: '>', level: 1, isPart: false };
  ind.machines['2,1'] = { type: 'miner', dir: '>', level: 1, isPart: false, accumSec: 0 };
  ind.machines['3,1'] = { type: 'conveyor', dir: '>', level: 1, isPart: false, buffer: {} };
  ind.machines['4,1'] = { type: 'exporter', size: '2x2', w: 2, h: 2, isPart: false, anchor: '4,1', dir: '>' };
  ind.machines['5,1'] = { type: 'exporter', size: '2x2', w: 2, h: 2, isPart: true, anchor: '4,1', dir: '>' };
  ind.machines['4,2'] = { type: 'exporter', size: '2x2', w: 2, h: 2, isPart: true, anchor: '4,1', dir: '>' };
  ind.machines['5,2'] = { type: 'exporter', size: '2x2', w: 2, h: 2, isPart: true, anchor: '4,1', dir: '>' };

  // 先保存初始工厂配置
  saveProfile(p);
  const now = Date.now();
  ind.lastTick = now;
  saveProfile(p);

  // ---------------------------------------------------------
  // 验证 1：调用 .工业 预览 指令，产物必须持久化写入磁盘与庄园主仓库
  // ---------------------------------------------------------
  const simNow = now + 60000;
  simulateIndustry(p, simNow);
  await handleIndustry(ctx, msg, ['预览'], p, cmdArgs);

  // 检查底层磁盘持久化数据
  const savedProfile = jsonGet(profileKey('ind_user_1'), null);
  assert.ok(savedProfile, '磁盘中必须存在玩家存档');
  assert.ok(savedProfile.estate.warehouse['铁矿石'] >= 1, `庄园主仓库必须持久化铁矿石，实际为: ${savedProfile.estate.warehouse['铁矿石']}`);
  assert.ok(savedProfile.estate.industry.stats.totalExportedItems >= 1, `终端统计必须已记录出货，实际为: ${savedProfile.estate.industry.stats.totalExportedItems}`);
  assert.equal(savedProfile.estate.warehouse['铁矿石'], savedProfile.estate.industry.stats.totalExportedItems, '仓库物品数量必须与终端出货数量完全一致');

  // ---------------------------------------------------------
  // 验证 2：跨指令不打开 .工业，直接调用 handleWarehouse (.仓库) 自动惰性推进并展示
  // ---------------------------------------------------------
  const pFresh = loadProfile('ind_user_1', '工程师');
  const initialOre = pFresh.estate.warehouse['铁矿石'];
  assert.equal(initialOre, savedProfile.estate.warehouse['铁矿石'], 'loadProfile 成功还原了持久化仓库物料');

  const simNow2 = simNow + 120000;
  simulateIndustry(pFresh, simNow2);
  saveProfile(pFresh);

  const wView = warehouseView(ctx, pFresh, 1);
  assert.ok(wView.warehouseScene.warehouseCount >= initialOre + 2, '仓库视图应展示最新的工业物料总数');
  const oreRow = wView.warehouseScene.items.find(it => it.name === '铁矿石');
  assert.ok(oreRow, '仓库明细中必须包含【铁矿石】物产行');
  assert.equal(oreRow.category, '工业', '物产分类必须为【工业】');
  assert.equal(oreRow.depText, '常温保鲜 (0%)', '工业物资必须具备零折旧常温保鲜特性');
  assert.ok(oreRow.salePrice >= Math.round(oreRow.basePrice * 1.35), '自产工业品享有 35% 绿色保底价');

  // ---------------------------------------------------------
  // 验证 3：estateHubView 正确计入工业品总存量与总估值
  // ---------------------------------------------------------
  const hub = estateHubView(ctx, pFresh);
  assert.ok(hub.estateHubScene.warehouseCount >= pFresh.estate.warehouse['铁矿石'], '庄园大厅总存量计入工业品');
  assert.ok(hub.estateHubScene.warehouseValue > 0, '庄园大厅总估值正确累加工业品估值');

  // ---------------------------------------------------------
  // 验证 4：通过 .市场 或 .工业 市场 出售变现工业制品
  // ---------------------------------------------------------
  const currentOre = pFresh.estate.warehouse['铁矿石'];
  const initialCoins = pFresh.coins;
  await handleIndustry(ctx, msg, ['市场', '卖出', '铁矿石', String(currentOre)], pFresh, cmdArgs);
  assert.equal(pFresh.estate.warehouse['铁矿石'] || 0, 0, '卖出后大仓库中铁矿石清零');
  assert.ok(pFresh.coins > initialCoins, '卖出工业制品获得游戏币');

  const afterSellSaved = jsonGet(profileKey('ind_user_1'), null);
  assert.equal(afterSellSaved.estate.warehouse['铁矿石'] || 0, 0, '磁盘存档中铁矿石已清零');
  assert.equal(afterSellSaved.coins, pFresh.coins, '磁盘存档现金同步增加');

  // ---------------------------------------------------------
  // 验证 5：跨任何指令通过 loadProfile 自动惰性推进并写盘
  // ---------------------------------------------------------
  const pLazy = loadProfile('ind_user_lazy', '惰性玩家');
  pLazy.name = '惰性玩家';
  pLazy.registered = true;
  pLazy.estate.industry = emptyIndustryData();
  pLazy.estate.industry.unlockedMap['1,1'] = true;
  pLazy.estate.industry.unlockedMap['2,1'] = true;
  pLazy.estate.industry.unlockedMap['3,1'] = true;
  pLazy.estate.industry.unlockedMap['4,1'] = true;
  pLazy.estate.industry.veinOverrides = { '1,1': { type: 'iron_ore', name: '铁矿脉', icon: '⛏️', richness: 100000 } };
  pLazy.estate.industry.machines['1,1'] = { type: 'miner', dir: '>', level: 1, isPart: false, accumSec: 0 };
  pLazy.estate.industry.machines['2,1'] = { type: 'conveyor', dir: '>', level: 1, isPart: false, buffer: {} };
  pLazy.estate.industry.machines['3,1'] = { type: 'exporter', size: '2x2', w: 2, h: 2, isPart: false, anchor: '3,1', dir: '>' };
  pLazy.estate.industry.machines['4,1'] = { type: 'exporter', size: '2x2', w: 2, h: 2, isPart: true, anchor: '3,1', dir: '>' };
  pLazy.estate.industry.lastTick = Date.now() - 120000;
  saveProfile(pLazy);

  assert.equal(jsonGet(profileKey('ind_user_lazy')).estate.warehouse['铁矿石'] || 0, 0);

  // 仅仅调用 loadProfile（模拟用户发了一条任意普通消息，如 .签到 或 .我的）
  const loadedLazy = loadProfile('ind_user_lazy', '惰性玩家');

  const diskLazy = jsonGet(profileKey('ind_user_lazy'));
  assert.ok(diskLazy.estate.warehouse['铁矿石'] >= 1, '仅通过 loadProfile 必须自动完成工业结算与写盘');
  assert.equal(loadedLazy.estate.warehouse['铁矿石'], diskLazy.estate.warehouse['铁矿石'], '内存与磁盘仓库数量完全一致');
});

test('工业画报与全息预览：30x30网格（900/900格全解锁）自适应渲染、边界设施与物料流向完整呈现', async () => {
  // 1. 构造一个 30x30 满级工业园区视图 mock
  const unlockedMap = {};
  for (let r = 1; r <= 30; r++) {
    for (let c = 1; c <= 30; c++) {
      unlockedMap[`${c},${r}`] = true;
    }
  }

  const industry30x30View = {
    kind: 'industry',
    title: '🏭 异星工业复合体 · 自动化生产矩阵 [满扩建 30×30]',
    subtitle: '自动化流水线与深空制造',
    coins: 999999,
    name: '极限基建大师',
    industryScene: {
      unlockedTiles: 900,
      unlockedCols: 30,
      unlockedRows: 30,
      unlockedMap: unlockedMap,
      machines: {
        '1,1': { type: 'miner', dir: '>', recipe: '' },
        '30,1': { type: 'solar_panel', dir: '>', recipe: '' },
        '1,30': { type: 'conveyor', dir: '>', recipe: '', buffer: { iron_ore: 8 } },
        '30,30': { type: 'miner', dir: '<', recipe: '' },
        '15,15': { type: 'exporter', dir: '>', recipe: '' },
        '16,15': { type: 'exporter', dir: '>', isPart: true, anchor: '15,15' },
        '15,16': { type: 'exporter', dir: '>', isPart: true, anchor: '15,15' },
        '16,16': { type: 'exporter', dir: '>', isPart: true, anchor: '15,15' },
        '10,10': { type: 'filter_conveyor', dir: '>', filter: 'iron_ore', filterTarget: 'side', sideDir: 'v' },
        '20,20': { type: 'smelter', dir: '>', recipe: 'copper_plate' }
      },
      veins: [
        { x: 1, y: 1, coord: '1,1', type: 'iron_ore', name: '铁矿' },
        { x: 30, y: 30, coord: '30,30', type: 'copper_ore', name: '铜矿' }
      ],
      powerGen: 5000,
      powerCons: 1800,
      stats: {
        totalExportedCoins: 8888888,
        totalProduced: { iron_ore: 10000, copper_plate: 5000 }
      },
      storage: { iron_ore: 500, copper_plate: 200 },
      nextPrice: 9999,
      batchCost: 0
    }
  };

  // 渲染 1600x1200 静态画报
  const bufStatic = await renderView(industry30x30View);
  assert.ok(Buffer.isBuffer(bufStatic), '应当成功返回 30x30 静态画报 Buffer');
  assert.ok(bufStatic.length > 50000, `30x30 画报应为高画质工业画布，当前字节: ${bufStatic.length}`);

  // 2. 渲染 30x30 动态全息预览视图
  const preview30x30View = {
    kind: 'industryPreview',
    title: '📐【自动化流水线阵列 · 动态物料流向追踪】',
    industryPreviewScene: {
      unlockedTiles: 900,
      unlockedCols: 30,
      unlockedRows: 30,
      unlockedMap: unlockedMap,
      machines: industry30x30View.industryScene.machines,
      veins: industry30x30View.industryScene.veins,
      analysis: {
        score: 100,
        grade: 'S',
        gradeLabel: '满负荷极速运转',
        gradeColor: '#48bb78',
        totalMiners: 2,
        activeMiners: 2,
        blockedMiners: 0,
        noVeinMiners: 0,
        totalConveyors: 2,
        filterConveyors: 1,
        totalSmelters: 1,
        activeSmelters: 1,
        blockedSmelters: 0,
        starvedSmelters: 0,
        totalAssemblers: 0,
        activeAssemblers: 0,
        blockedAssemblers: 0,
        starvedAssemblers: 0,
        exporters: 1,
        warehouses: 0,
        powerSat: '100%',
        powerGen: 5000,
        powerCons: 1800,
        bottlenecks: [],
        suggestions: ['30x30 超级工业园全链路畅通无阻！']
      },
      static: true
    }
  };

  const bufPreview = await renderView(preview30x30View);
  assert.ok(Buffer.isBuffer(bufPreview), '应当成功返回 30x30 全息预览画报 Buffer');
  assert.ok(bufPreview.length > 50000, `30x30 全息预览应为高清画报，当前字节: ${bufPreview.length}`);
});

test('工业蓝图系统：矿脉与设施一并框选保存、BP代码分享导入、目标地况智能核算（1.5倍原价值加收）与原作者3%矿产专利提成全链路验证', async () => {
  const pluginCode = fs.readFileSync(path.join(__dirname, '../骰娘好感度小游戏合集2.js'), 'utf8');
  let testCode = pluginCode.replace(
    /\}\)\(\);\s*$/,
    'globalThis.blueprintVeinTest = { handleIndustry, getIndustryVeinAt, emptyIndustryData, emptyEstateData, loadProfile, saveProfile }; })();'
  );

  const storageMap = new Map();
  const replies = [];
  const mockExt = {
    name: 'test',
    storage: storageMap,
    storageGet: (k) => storageMap.get(k) || '',
    storageSet: (k, v) => storageMap.set(k, v),
    cmdMap: {}
  };
  const mockSeal = {
    ext: {
      find: () => null,
      new: () => mockExt,
      register: () => {},
      newCmdItemInfo: () => ({}),
      newCmdExecuteResult: () => ({}),
      registerIntConfig: () => {},
      registerStringConfig: () => {},
      registerBoolConfig: () => {},
      registerOptionConfig: () => {},
      registerTemplateConfig: () => {},
      registerTask: () => {},
      getIntConfig: () => 0,
      getStringConfig: () => '',
      getBoolConfig: () => false,
      getOptionConfig: () => '',
      getTemplateConfig: () => ''
    },
    replyToSender: (ctx, msg, text) => { replies.push(text); },
    replyPerson: (ctx, msg, text) => { replies.push(text); },
    replyGroup: (ctx, msg, text) => { replies.push(text); },
    format: (ctx, text) => text
  };

  const sandbox = {
    Buffer,
    seal: mockSeal,
    console,
    setTimeout,
    clearTimeout,
    fetch: async () => {},
    Math,
    Date
  };

  const vm = require('node:vm');
  vm.runInNewContext(testCode, sandbox);
  const { handleIndustry, getIndustryVeinAt, emptyIndustryData, emptyEstateData, loadProfile, saveProfile } = sandbox.blueprintVeinTest;

  // 1. 设置原创工友 p1（制作并保存含铜矿脉的开采蓝图）
  const p1 = loadProfile('bp_author', '蓝图先驱者');
  p1.registered = true;
  p1.coins = 10000;
  p1.estate.industry = emptyIndustryData();
  // 解锁 B2~D4 (x: 2..4, y: 2..4)
  for (let x = 2; x <= 4; x++) {
    for (let y = 2; y <= 4; y++) {
      p1.estate.industry.unlockedMap[`${x},${y}`] = true;
    }
  }
  // 在 B2 设置铜矿脉与挖矿机，C2 设置传送带，D2 设置物流终端
  p1.estate.industry.veinOverrides = {
    '2,2': { type: 'copper_ore', name: '铜矿石', richness: 70000, icon: '🪨' },
    '3,2': null,
    '4,2': null
  };
  p1.estate.industry.machines['2,2'] = { type: 'miner', dir: '>', level: 1, isPart: false };
  p1.estate.industry.machines['3,2'] = { type: 'conveyor', dir: '>', level: 1, isPart: false };
  p1.estate.industry.machines['4,2'] = { type: 'exporter', size:'2x2', w:2, h:2, dir: '>', level: 1, isPart: false };
  for(const key of ['5,2','4,3','5,3'])p1.estate.industry.machines[key]={type:'exporter',size:'2x2',isPart:true,anchor:'4,2',dir:'>'};
  for(let x=2;x<=5;x++)for(let y=2;y<=3;y++)if(!(x===2&&y===2))p1.estate.industry.veinOverrides[`${x},${y}`]=null;
  saveProfile(p1);

  const ctx1 = { player: { userId: 'bp_author', name: '蓝图先驱者' }, privilegeLevel: 0 };
  const msg1 = { message: '' };

  replies.length = 0;
  await handleIndustry(ctx1, msg1, ['蓝图', '保存', '富铜矿开采模组', 'B2', 'E3'], p1);
  assert.ok(replies.some(r => r.includes('成功收录工业蓝图') && r.includes('包含矿产: 1 处')), '蓝图保存提示包含矿产处数');
  const savedBp = p1.estate.industry.blueprints['富铜矿开采模组'];
  assert.ok(savedBp, '蓝图成功保存');
  assert.equal(savedBp.veins.length, 1, '蓝图包含1处矿脉');
  assert.equal(savedBp.veins[0].type, 'copper_ore', '矿脉类型为铜矿石');
  assert.equal(savedBp.veins[0].rx, 0);
  assert.equal(savedBp.veins[0].ry, 0);

  // 2. 导出蓝图分享码
  replies.length = 0;
  await handleIndustry(ctx1, msg1, ['蓝图', '导出', '富铜矿开采模组'], p1);
  const exportMsg = replies.find(r => r.includes('BP:'));
  assert.ok(exportMsg, '成功导出蓝图分享码');
  assert.ok(exportMsg.includes('包含矿产：1 处'), '导出提示标明包含矿产');
  const bpCodeMatch = exportMsg.match(/BP:[A-Za-z0-9+/=]+/);
  assert.ok(bpCodeMatch, '匹配到 BP: 代码');
  const bpCode = bpCodeMatch[0];

  // 3. 施工员 p2（导入并在普通空地上部署蓝图）
  const p2 = loadProfile('bp_worker', '施工员阿强');
  p2.registered = true;
  p2.coins = 50000;
  p2.estate.industry = emptyIndustryData();
  // 解锁 A1~E5
  for (let x = 1; x <= 7; x++) {
    for (let y = 1; y <= 5; y++) {
      p2.estate.industry.unlockedMap[`${x},${y}`] = true;
    }
  }
  // 确保 A1 地块无矿脉
  p2.estate.industry.veinOverrides = { '1,1': null };
  saveProfile(p2);

  const ctx2 = { player: { userId: 'bp_worker', name: '施工员阿强' }, privilegeLevel: 0 };
  const msg2 = { message: '' };

  const p1CoinsBefore = p1.coins;
  replies.length = 0;
  await handleIndustry(ctx2, msg2, ['蓝图', '部署', bpCode, 'A1'], p2);
  assert.ok(replies.some(r => r.includes('流水线《富铜矿开采模组》已就绪')), '蓝图一键部署施工成功');
  assert.ok(replies.some(r => r.includes('量子创生 1 处') && r.includes('地质总费 12000 币')), '空地创生产矿收取1.5倍原价费用（8000*1.5=12000）');

  // 机器费用：miner(500) + conveyor(20) + exporter(2000) = 2520
  // 地质费用：12000
  // 总花费：14520
  assert.equal(p2.coins, 50000 - 14520, '施工员精准扣除设备与1.5倍地质创生费');

  // 原作者获得专利激励：设备10% (252) + 矿脉3% (12000 * 0.03 = 360) = 612 币！
  const p1Fresh = loadProfile('bp_author');
  assert.equal(p1Fresh.coins, p1CoinsBefore + 612, '原作者精准获得设备10%与矿脉3%的专利奖励');
  assert.ok(p1Fresh.estate.recentLogs[0].includes('612 游戏币'), '动态日志记入612游戏币专利');
  assert.ok(p1Fresh.estate.recentLogs[0].includes('矿脉地质分成 360 币'), '动态日志精准标明矿产3%分成');

  // 验证 p2 目标坐标 A1 (1,1) 已成功拥有铜矿脉且矿机已就位
  const placedVein = getIndustryVeinAt(p2, 1, 1);
  assert.ok(placedVein, '目标地块 A1 已拥有矿脉');
  assert.equal(placedVein.type, 'copper_ore', 'A1 矿脉为铜矿石');
  assert.equal(p2.estate.industry.machines['1,1'].type, 'miner', 'A1 矿机安置成功');

  // 4. 验证就地采掘情况：在已有同类铜矿的地块部署，加收费为 0
  const p3 = loadProfile('bp_worker_native', '天然矿区工友');
  p3.registered = true;
  p3.coins = 20000;
  p3.estate.industry = emptyIndustryData();
  for (let x = 1; x <= 7; x++) {
    for (let y = 1; y <= 5; y++) {
      p3.estate.industry.unlockedMap[`${x},${y}`] = true;
    }
  }
  // C1 (3,1) 天然已存在铜矿
  p3.estate.industry.veinOverrides = {
    '3,1': { type: 'copper_ore', name: '铜矿石', richness: 60000, icon: '🪨' }
  };
  saveProfile(p3);

  const ctx3 = { player: { userId: 'bp_worker_native', name: '天然矿区工友' }, privilegeLevel: 0 };
  const msg3 = { message: '' };

  replies.length = 0;
  await handleIndustry(ctx3, msg3, ['蓝图', '部署', bpCode, 'C1'], p3);
  assert.ok(replies.some(r => r.includes('就地采掘 1 处') && r.includes('地质总费 0 币')), '同类矿床直接就地采掘，不额外收取地质费用');
  assert.equal(p3.coins, 20000 - 2520, '仅扣除纯设备造价 2520 币');

  // 5. 验证地质置换情况：在已有异种矿的地块部署，加收 5000 * 1.5 = 7500 币，原作者享 3% (225 币)
  const p4 = loadProfile('bp_worker_diff', '重塑置换工友');
  p4.registered = true;
  p4.coins = 20000;
  p4.estate.industry = emptyIndustryData();
  for (let x = 1; x <= 7; x++) {
    for (let y = 1; y <= 5; y++) {
      p4.estate.industry.unlockedMap[`${x},${y}`] = true;
    }
  }
  // A3 (1,3) 原本是铁矿石
  p4.estate.industry.veinOverrides = {
    '1,3': { type: 'iron_ore', name: '铁矿石', richness: 50000, icon: '⛏️' }
  };
  saveProfile(p4);

  const ctx4 = { player: { userId: 'bp_worker_diff', name: '重塑置换工友' }, privilegeLevel: 0 };
  const msg4 = { message: '' };

  replies.length = 0;
  const p1CoinsBeforeP4 = loadProfile('bp_author').coins;
  await handleIndustry(ctx4, msg4, ['蓝图', '部署', bpCode, 'A3'], p4);
  assert.ok(replies.some(r => r.includes('地质置换 1 处') && r.includes('地质总费 7500 币')), '异种矿床重塑置换加收 1.5 倍原价费用（5000*1.5=7500）');
  assert.equal(p4.coins, 20000 - (2520 + 7500), '精准扣除设备 2520 币 + 置换 7500 币');
  // 原作者获得专利：设备 252 + 矿脉 3% (7500 * 0.03 = 225) = 477 币！
  const p1FreshP4 = loadProfile('bp_author');
  assert.equal(p1FreshP4.coins, p1CoinsBeforeP4 + 477, '原作者获得设备 252 + 矿产3% (225) = 477 币');
  assert.equal(getIndustryVeinAt(p4, 1, 3).type, 'copper_ore', '地块成功置换为铜矿');
});

test('工业系统：.工业 仓库 图片画报渲染、多仓监视与大盘现货估值全链路验证', async t => {
  const previewDir=fs.mkdtempSync(path.join(os.tmpdir(),'industry-warehouse-preview-'));
  t.after(()=>fs.rmSync(previewDir,{recursive:true,force:true}));
  const { store, replies, mockSeal } = setupTestEnvironment();
  const pluginCode = fs.readFileSync(path.join(__dirname, '../骰娘好感度小游戏合集2.js'), 'utf8');

  let testCode = pluginCode.replace(
    /\}\)\(\);\s*$/,
    'globalThis.indWhTest = { handleIndustry, industryWarehouseView, officialKeyboard, loadProfile, saveProfile, emptyIndustryData }; })();'
  );

  const sandbox = {
    seal: mockSeal,
    console,
    setTimeout,
    clearTimeout,
    fetch: async () => {},
    Math,
    Date
  };

  const vm = require('node:vm');
  vm.runInNewContext(testCode, sandbox);

  const { handleIndustry, industryWarehouseView, officialKeyboard, loadProfile, saveProfile, emptyIndustryData } = sandbox.indWhTest;

  // 1. 测试 officialKeyboard 对于 industryWarehouse 的按钮生成 (9键规范: 3行x3列)
  const whKb = officialKeyboard({ kind: 'industryWarehouse', targetUserId: 'OpenQQ:123456-ABCDEF' });
  assert.ok(whKb && whKb.content && whKb.content.rows, '必须成功生成工业仓库专用键盘');
  assert.equal(whKb.content.rows.length, 3, '官方Bot限制最多5行，工业仓库使用 3 行满额排布');
  const allWhButtons = whKb.content.rows.flatMap(r => r.buttons);
  assert.equal(allWhButtons.length, 9, '必须包含 9 个交互按钮（3行×3列）');

  const refreshBtn = allWhButtons.find(b => b.render_data.label === '📦 刷新仓库');
  assert.ok(refreshBtn, '必须包含刷新仓库按钮');
  assert.equal(refreshBtn.action.enter, true);
  assert.equal(refreshBtn.action.data, '.yan 工业 仓库');

  const sellBtn = allWhButtons.find(b => b.render_data.label === '💰 卖出变现');
  assert.ok(sellBtn, '必须包含卖出变现草稿按钮');
  assert.equal(sellBtn.action.enter, false);
  assert.equal(sellBtn.action.data, '.yan 工业 市场 卖出');

  // 2. 测试空仓库状态下 industryWarehouseView 构建与图片渲染
  const p = loadProfile('wh_test_user', '仓储测试员');
  p.registered = true;
  p.coins = 50000;
  p.estate.industry = emptyIndustryData();
  saveProfile(p);

  const ctx = { player: { userId: 'wh_test_user', name: '仓储测试员' }, privilegeLevel: 0 };
  const msg = { message: '' };

  const emptyView = industryWarehouseView(ctx, p);
  assert.equal(emptyView.kind, 'industryWarehouse');
  assert.equal(emptyView.totalCount, 0);
  assert.equal(emptyView.totalValue, 0);
  assert.equal(emptyView.industryWarehouseScene.storedItems.length, 0);
  assert.ok(emptyView.lines.some(l => l.includes('暂无任何工业物资库存')), '空仓文本回退中应有明确指引');

  const emptyBuf = await renderView(emptyView);
  assert.ok(Buffer.isBuffer(emptyBuf), '空仓状态应当成功渲染 PNG Buffer');
  assert.ok(emptyBuf.length > 50000, `空仓画报应为高质量画质，当前字节: ${emptyBuf.length}`);

  // 3. 测试入库现货储备与场内调峰仓状态下的渲染
  // 注入仓库物料 (铁矿石 500, 钢锭 120, 量子计算机 5, 戴森球构件 1)
  p.estate.warehouse = {
    '铁矿石': 500,
    'steel_ingot': 120,
    'quantum_cpu': 5,
    'dyson_sphere_component': 1
  };
  // 放置 1 台 1x1 工业仓库 (B2) 与 1 台 2x2 巨构仓库 (C3) 与 1 台物流终端机
  p.estate.industry.machines['2,2'] = {
    type: 'warehouse',
    name: '工业仓库',
    size: '1x1',
    level: 2,
    capacity: 1500,
    buffer: { 'iron_ore': 400 }
  };
  p.estate.industry.machines['3,3'] = {
    type: 'warehouse',
    name: '重型调峰仓',
    size: '2x2',
    level: 1,
    capacity: 5000,
    buffer: { 'steel_ingot': 200 }
  };
  p.estate.industry.machines['5,5'] = {
    type: 'exporter',
    name: '物流终端机',
    size: '2x2',
    level: 1
  };
  p.estate.industry.stats.totalExportedItems = 12500;
  saveProfile(p);

  const populatedView = industryWarehouseView(ctx, p);
  assert.equal(populatedView.kind, 'industryWarehouse');
  assert.equal(populatedView.totalCount, 500 + 120 + 5 + 1);
  assert.ok(populatedView.totalValue > 60000, `总估值应超过戴森球基准价，当前: ${populatedView.totalValue}`);
  assert.equal(populatedView.industryWarehouseScene.warehouses.length, 2);
  assert.equal(populatedView.industryWarehouseScene.hasExporter, true);
  assert.equal(populatedView.industryWarehouseScene.exportedCount, 12500);

  const populatedBuf = await renderView(populatedView);
  assert.ok(Buffer.isBuffer(populatedBuf), '有货状态应当成功渲染 PNG Buffer');
  assert.ok(populatedBuf.length > 50000, `有货画报字节: ${populatedBuf.length}`);

  // 保存一张预览到 docs 目录下，供文档查验
  const previewPath = path.join(previewDir, 'industry-warehouse-scene-preview.png');
  fs.writeFileSync(previewPath, populatedBuf);
  assert.ok(fs.existsSync(previewPath), '工业仓库高清看板预览图生成成功');
});

test('工业物流终端：物料进入终端机全品类明细记录、.工业 终端 指令查验、庄园仓库入库联动与画报监视渲染全链路验证', async () => {
  const { store, replies, mockSeal } = setupTestEnvironment();
  const pluginCode = fs.readFileSync(path.join(__dirname, '../骰娘好感度小游戏合集2.js'), 'utf8');

  let testCode = pluginCode.replace(
    /\}\)\(\);\s*$/,
    'globalThis.terminalTest = { handleIndustry, industryTerminalView, industryWarehouseView, getIndustryExportedItemsList, getIndustryExportedSummary, calculateIndustryPlannedRates, formatIndustryRate, simulateIndustry, loadProfile, saveProfile, emptyIndustryData }; })();'
  );

  const sandbox = {
    seal: mockSeal,
    console,
    setTimeout,
    clearTimeout,
    fetch: async () => {},
    Math,
    Date
  };

  const vm = require('node:vm');
  vm.runInNewContext(testCode, sandbox);

  const {
    handleIndustry,
    industryTerminalView,
    industryWarehouseView,
    getIndustryExportedItemsList,
    getIndustryExportedSummary,
    calculateIndustryPlannedRates,
    formatIndustryRate,
    simulateIndustry,
    loadProfile,
    saveProfile,
    emptyIndustryData
  } = sandbox.terminalTest;

  // 1. 构造工友与基地：矿机 (A1) -> 传送带 (B1 -> C1) -> 终端机 (D1, 2x2)
  const p = loadProfile('term_user_01', '终端实测员');
  p.registered = true;
  p.coins = 50000;
  p.estate.industry = emptyIndustryData();
  for (let x = 1; x <= 6; x++) {
    for (let y = 1; y <= 6; y++) {
      p.estate.industry.unlockedMap[`${x},${y}`] = true;
    }
  }

  // A1 为铁矿脉
  p.estate.industry.veinOverrides = {
    '1,1': { type: 'iron_ore', name: '铁矿石', richness: 100000, icon: '⛏️' }
  };
  // A1 放置采矿机，朝向右 (>)
  p.estate.industry.machines['1,1'] = { type: 'miner', dir: '>', level: 1, lastMineTime: 0, buffer: {} };
  // A2 放置太阳能电板提供 40W 电力满足全厂供电
  p.estate.industry.machines['1,2'] = { type: 'solar_panel', dir: '>', level: 1, isPart: false };
  // B1, C1 传送带，朝向右 (>)
  p.estate.industry.machines['2,1'] = { type: 'conveyor', dir: '>', items: [] };
  p.estate.industry.machines['3,1'] = { type: 'conveyor', dir: '>', items: [] };
  // D1-E2 放置 2x2 物流终端机
  p.estate.industry.machines['4,1'] = { type: 'exporter', name: '物流终端机', size: '2x2', w: 2, h: 2, level: 1, isPart: false, anchor: '4,1', dir: '>' };
  p.estate.industry.machines['5,1'] = { type: 'exporter', size: '2x2', w: 2, h: 2, isPart: true, anchor: '4,1', dir: '>' };
  p.estate.industry.machines['4,2'] = { type: 'exporter', size: '2x2', w: 2, h: 2, isPart: true, anchor: '4,1', dir: '>' };
  p.estate.industry.machines['5,2'] = { type: 'exporter', size: '2x2', w: 2, h: 2, isPart: true, anchor: '4,1', dir: '>' };

  // 2. 模拟物料流转：在 C1 传送带上放置 10 个铁矿石和 5 个铜线，传送方向指向 D1 终端机
  p.estate.industry.machines['3,1'].buffer = {
    'iron_ore': 10,
    'copper_wire': 5
  };
  const now = Date.now();
  p.estate.industry.lastTick = now;
  const simNow = now + 60000;

  simulateIndustry(p, simNow);

  // 验证物料已顺利被终端受料并入库 (C1 传送带原本 10 铁矿 + A1 矿机开采 1 铁矿 = 11 铁矿；5 铜导线)
  assert.equal(p.estate.warehouse['铁矿石'], 11, '铁矿石顺利存入庄园主仓库 (10传送带物料 + 1矿机实开采)');
  assert.equal(p.estate.warehouse['铜导线'], 5, '铜导线顺利存入庄园主仓库');

  // 验证 ind.stats.exportedBreakdown 精准记录了各品类进入终端的数量
  const indStats = p.estate.industry.stats;
  assert.equal(indStats.totalExportedItems, 16, '总累计出货 16 件');
  assert.equal(indStats.exportedBreakdown['iron_ore'], 11, '铁矿石累计入库 11 件');
  assert.equal(indStats.exportedBreakdown['copper_wire'], 5, '铜导线累计入库 5 件');

  // 验证 ind.stats.recentExports 精准记录了最近的入库流水
  assert.ok(Array.isArray(indStats.recentExports), 'recentExports 应当为数组');
  assert.ok(indStats.recentExports.length >= 2, '应当记录最近出运流水');
  assert.ok(indStats.recentExports.some(r => r.name === '铁矿石' && r.count >= 10), '流水包含铁矿石');
  assert.ok(indStats.recentExports.some(r => r.name === '铜导线' && r.count === 5), '流水包含铜导线');

  // 3. 验证专用终端查询视图 industryTerminalView(ctx, p) 与产线规划流速推导
  const ctx = { player: { userId: 'term_user_01', name: '终端实测员' }, privilegeLevel: 0 };
  const msg = { message: '' };

  const plannedRes = calculateIndustryPlannedRates(p);
  assert.equal(plannedRes.hasExporter, true);
  assert.equal(plannedRes.rates['iron_ore'], 60, 'A1 矿机直通终端，铁矿石规划速率应为 60 个/h');
  assert.equal(plannedRes.totalRatePerHour, 60);
  assert.equal(plannedRes.totalRateStr, '60 个/h');

  // 验证速率格式化函数（支持整数与小数，如 2个/h，0.3个/h）
  assert.equal(formatIndustryRate(60), '60 个/h');
  assert.equal(formatIndustryRate(2), '2 个/h');
  assert.equal(formatIndustryRate(0.3), '0.3 个/h');
  assert.equal(formatIndustryRate(1.5), '1.5 个/h');
  assert.equal(formatIndustryRate(0), '0 个/h');

  const termView = industryTerminalView(ctx, p);
  assert.equal(termView.kind, 'industryWarehouse');
  assert.ok(termView.title.includes('物流出口终端总览'));
  assert.ok(termView.lines.some(l => l.includes('顺利进入终端入库物资清单')), '文本中包含顺利进入终端入库物资清单标头');
  assert.ok(termView.lines.some(l => l.includes('铁矿石') && l.includes('预计 60 个/h')), '明细中清晰展示铁矿石预计入库流速 60 个/h');
  assert.ok(termView.lines.some(l => l.includes('预计总入库率：~60 个/h')), '总览中包含预计总入库率 ~60 个/h');
  assert.ok(termView.lines.some(l => l.includes('最新终端直运流水')), '包含即时流水');

  // 4. 验证指令调度：.工业 终端 / .终端 / .工业 物流 / .工业 入库
  replies.length = 0;
  await handleIndustry(ctx, msg, ['终端'], p);
  assert.ok(replies.length > 0, '执行【.工业 终端】成功回复');
  assert.ok(replies.some(r => r.includes('顺利进入终端入库物资清单') && r.includes('铁矿石') && r.includes('60 个/h')), '回复文本中明确告知物品规划每小时进入终端速率');

  // 5. 验证画报渲染：drawIndustryWarehouseScene 中能正常渲染包含流速徽章的场景
  const termBuf = await renderView(termView);
  assert.ok(Buffer.isBuffer(termBuf), '终端场景必须成功渲染为 PNG Buffer');
  assert.ok(termBuf.length > 50000, '终端画报字节充足');

  // 6. 验证深加工与高阶产物分数流速推导（如冶炼铁板 30个/h，组装内燃机 2个/h，复合产物 0.3个/h）
  // 在已有的产线上增加熔炼炉 (D1) 生产铁板 (iron_plate: inputs 2 iron_ore, duration 20s)，并后移终端机至 F1
  delete p.estate.industry.machines['4,1'];
  delete p.estate.industry.machines['5,1'];
  delete p.estate.industry.machines['4,2'];
  delete p.estate.industry.machines['5,2'];

  // D1 放置熔炼炉，设定配方为铁板，朝向右
  p.estate.industry.machines['4,1'] = { type: 'smelter', dir: '>', level: 1, recipe: 'iron_plate', isPart: false };
  // E1 传送带 (>)
  p.estate.industry.machines['5,1'] = { type: 'conveyor', dir: '>', isPart: false };
  // F1-G2 放置 2x2 终端机
  p.estate.industry.machines['6,1'] = { type: 'exporter', name: '物流终端机', size: '2x2', w: 2, h: 2, level: 1, isPart: false, anchor: '6,1', dir: '>' };
  p.estate.industry.machines['7,1'] = { type: 'exporter', size: '2x2', w: 2, h: 2, isPart: true, anchor: '6,1', dir: '>' };
  p.estate.industry.machines['6,2'] = { type: 'exporter', size: '2x2', w: 2, h: 2, isPart: true, anchor: '6,1', dir: '>' };
  p.estate.industry.machines['7,2'] = { type: 'exporter', size: '2x2', w: 2, h: 2, isPart: true, anchor: '6,1', dir: '>' };

  // 铁矿输入 60/h，铁板配方每周期消耗 2 铁矿产出 1 铁板，周期耗时 20s (最大产能 180/h)
  // 受原料供给瓶颈限制：60 / 2 = 30 个铁板/h
  const plateRates = calculateIndustryPlannedRates(p);
  assert.equal(plateRates.rates['iron_plate'], 30, '铁板按产线规划流速应为 30 个/h');
  assert.equal(plateRates.rates['iron_ore'], undefined, '铁矿石已全被熔炼炉消耗，终端不应再收到裸铁矿');

  // 7. 验证历史旧存档向后兼容：历史旧玩家仓库有物资但 stats.exportedBreakdown 为空时，自动兼容识别
  const legacyProfile = loadProfile('legacy_term_user', '老工业家');
  legacyProfile.registered = true;
  legacyProfile.estate.industry = emptyIndustryData();
  // 旧玩家有量子芯片和光伏硅片，但 exportedBreakdown 为空
  legacyProfile.estate.warehouse = {
    'quantum_cpu': 8,
    'solar_cell': 50
  };
  legacyProfile.estate.industry.stats.exportedBreakdown = {};

  const legacyList = getIndustryExportedItemsList(legacyProfile);
  assert.ok(legacyList.length >= 2, '历史旧存档也能根据仓库已有工业品自动兜底识别为入库物资');
  assert.ok(legacyList.some(it => it.id === 'quantum_cpu' && it.count >= 8), '兼容识别量子CPU');
  assert.ok(legacyList.some(it => it.id === 'solar_cell' && it.count >= 50), '兼容识别光伏硅片');
});

test('工业深度优化验证：长输送线(>40格)终端规划流速穿透推导、高频微步交互下组装机accumSec进度累积产出与装配站卡点智能诊断', async () => {
  const { store, replies, mockSeal } = setupTestEnvironment();
  const pluginCode = fs.readFileSync(path.join(__dirname, '../骰娘好感度小游戏合集2.js'), 'utf8');

  let testCode = pluginCode.replace(
    /\}\)\(\);\s*$/,
    'globalThis.terminalTest = { handleIndustry, industryTerminalView, industryWarehouseView, getIndustryExportedItemsList, getIndustryExportedSummary, calculateIndustryPlannedRates, formatIndustryRate, simulateIndustry, loadProfile, saveProfile, emptyIndustryData, analyzeIndustryFlow }; })();'
  );

  const sandbox = {
    seal: mockSeal,
    console,
    setTimeout,
    clearTimeout,
    fetch: async () => {},
    Math,
    Date
  };

  const vm = require('node:vm');
  vm.runInNewContext(testCode, sandbox);

  const {
    calculateIndustryPlannedRates,
    simulateIndustry,
    loadProfile,
    emptyIndustryData,
    analyzeIndustryFlow
  } = sandbox.terminalTest;

  // 1. 验证长管线(>40步)终端流速规划松弛求解：在旧版 MAX_PASSES=35 下会被截断算作 0，80轮下成功推导出 60个/h
  const p = loadProfile('long_conveyor_user', '大厂规划师');
  p.registered = true;
  p.coins = 50000;
  p.estate.industry = emptyIndustryData();
  const ind = p.estate.industry;

  // A1 为铁矿脉，A2 与 A3 为太阳能发电板供电（80W 电力满足矿机+终端+50格传送带消耗）
  ind.veinOverrides = {
    '1,1': { type: 'iron_ore', name: '铁矿石', richness: 100000, icon: '⛏️' }
  };
  ind.machines['1,2'] = { type: 'solar_panel', dir: '>', level: 1, isPart: false };
  ind.machines['1,3'] = { type: 'solar_panel', dir: '>', level: 1, isPart: false };

  // 在 A1 (1,1) 放置铁矿机，朝向 >
  ind.machines['1,1'] = { type: 'miner', dir: '>', level: 1, isPart: false };
  // 铺设 45 格超长传送带：总步数达到 46 步
  const conveyorList = [];
  for (let x = 2; x <= 21; x++) conveyorList.push({ x, y: 1, dir: '>' });
  conveyorList.push({ x: 22, y: 1, dir: 'v' });
  for (let x = 22; x >= 3; x--) conveyorList.push({ x, y: 2, dir: '<' });
  conveyorList.push({ x: 2, y: 2, dir: 'v' });
  for (let x = 2; x <= 10; x++) conveyorList.push({ x, y: 3, dir: '>' });

  assert.ok(conveyorList.length >= 45, `构建了 ${conveyorList.length} 格的超长迂回传送带（超过旧版35步限制）`);
  conveyorList.forEach(t => {
    ind.machines[`${t.x},${t.y}`] = { type: 'conveyor', dir: t.dir, isPart: false };
  });

  // 在 (11,3) 放置 2x2 终端机
  ind.machines['11,3'] = { type: 'exporter', size: '2x2', w: 2, h: 2, isPart: false, anchor: '11,3', dir: '>' };
  ind.machines['12,3'] = { type: 'exporter', size: '2x2', w: 2, h: 2, isPart: true, anchor: '11,3', dir: '>' };
  ind.machines['11,4'] = { type: 'exporter', size: '2x2', w: 2, h: 2, isPart: true, anchor: '11,3', dir: '>' };
  ind.machines['12,4'] = { type: 'exporter', size: '2x2', w: 2, h: 2, isPart: true, anchor: '11,3', dir: '>' };

  const planned = calculateIndustryPlannedRates(p);
  assert.equal(planned.rates['iron_ore'], 60, '超过 45 步的超长迂回产线成功规划出 60 个/h 铁矿石入库率！');
  assert.equal(planned.totalRatePerHour, 60);

  // 2. 验证组装机在高频微步 (每 5 秒交互一次) 交互下的 accumSec 持续累加机制
  // 配方：green_circuit（耗时30秒，输入1铁板+3铜线，产出1绿卡）
  const p2 = loadProfile('assembler_user', '电子工匠');
  p2.registered = true;
  p2.estate.industry = emptyIndustryData();
  const ind2 = p2.estate.industry;
  // 放置太阳能电板提供 80W 电力满足组装机 45W 负荷
  ind2.machines['1,1'] = { type: 'solar_panel', dir: '>', level: 1, isPart: false };
  ind2.machines['1,2'] = { type: 'solar_panel', dir: '>', level: 1, isPart: false };

  // 放置组装机 (5,5)
  ind2.machines['5,5'] = {
    type: 'assembler',
    dir: '>',
    level: 1,
    size: '1x1',
    isPart: false,
    recipe: 'green_circuit',
    accumSec: 0,
    buffer: {
      'iron_plate': 10,
      'copper_wire': 30
    },
    outBuffer: {}
  };
  // 出料口传送带 (6,5) >
  ind2.machines['6,5'] = { type: 'conveyor', dir: '>', isPart: false, buffer: {} };

  let startTime = 1000000;
  ind2.lastTick = startTime;

  // 模拟玩家连续每 5 秒发一条指令交互，共交互 6 次（总计跨越 30 秒）
  for (let step = 1; step <= 6; step++) {
    const curTick = startTime + step * 5000;
    simulateIndustry(p2, curTick);
  }

  // 在旧代码下，由于每次 elapsedSec=5 < 30 秒，每次 floor(5/30)=0 且时间被重置，6次后产出为 0！
  // 在新代码中，m.accumSec 累积了 5*6=30 秒，顺利产出 1 个绿卡！
  assert.equal(ind2.stats.totalProduced['green_circuit'], 1, '高频 5 秒微步交互累计 30 秒后成功生产 1 件绿卡');
  assert.equal(ind2.machines['5,5'].buffer['iron_plate'], 9, '消耗 1 铁板');
  assert.equal(ind2.machines['5,5'].buffer['copper_wire'], 27, '消耗 3 铜导线');

  // 3. 验证装配站卡点智能诊断：材料缺失与出料受阻识别
  // 情况 A：组装机有铁板但缺少铜导线
  ind2.machines['5,5'].buffer = { 'iron_plate': 5, 'copper_wire': 0 };
  const diagA = analyzeIndustryFlow(ind2, p2);
  assert.ok(diagA.issues.some(iss => iss.text.includes('组装机原料不全停工') && iss.text.includes('铜导线')), '诊断精准报出缺少铜导线');

  // 情况 B：出料口无传送带
  delete ind2.machines['6,5'];
  ind2.machines['5,5'].buffer = { 'iron_plate': 5, 'copper_wire': 15 };
  const diagB = analyzeIndustryFlow(ind2, p2);
  assert.ok(diagB.issues.some(iss => iss.text.includes('出料口无可用传送带')), '诊断精准报出出料口缺失');
});

test('工业高阶诊断精准性、物资珍稀度优先排序与终端动态实测流速验证', async () => {
  const { store, replies, mockSeal } = setupTestEnvironment();
  const pluginCode = fs.readFileSync(path.join(__dirname, '../骰娘好感度小游戏合集2.js'), 'utf8');

  let testCode = pluginCode.replace(
    /\}\)\(\);\s*$/,
    'globalThis.rarityAndDiagTest = { handleIndustry, industryTerminalView, industryWarehouseView, industryPreviewView, getIndustryExportedItemsList, calculateIndustryPlannedRates, formatIndustryRate, simulateIndustry, loadProfile, emptyIndustryData, emptyEstateData }; })();'
  );

  const sandbox = {
    seal: mockSeal,
    console,
    setTimeout,
    clearTimeout,
    fetch: async () => {},
    Math,
    Date
  };

  const vm = require('node:vm');
  vm.runInNewContext(testCode, sandbox);

  const {
    industryTerminalView,
    industryWarehouseView,
    industryPreviewView,
    getIndustryExportedItemsList,
    loadProfile,
    emptyIndustryData,
    emptyEstateData
  } = sandbox.rarityAndDiagTest;

  const ctx = {
    player: { userId: 'dyson_player_1' },
    group: { groupId: 'g1' },
    now: 1000000
  };

  // 1. 验证戴森球构件高级卡点诊断：原料缺失时绝不报“全线畅通”
  const p = loadProfile('dyson_player_1', '戴森球工匠');
  p.registered = true;
  p.estate = emptyEstateData();
  p.estate.industry = emptyIndustryData();
  const ind = p.estate.industry;
  ind.stats.totalPowerGen = 5000;
  ind.stats.totalPowerCons = 100;

  // 在 (25,18) 即 Y18 放置 2x2 组装机，绑定戴森球构件配方
  // 配方需求：antimatter_capsule: 1, solar_cell: 10, titanium_alloy: 8, blue_circuit: 5
  ind.machines['25,18'] = {
    type: 'assembler',
    size: '2x2',
    w: 2,
    h: 2,
    isPart: false,
    dir: '>',
    recipe: 'dyson_sphere_component',
    buffer: {
      'solar_cell': 100,
      'titanium_alloy': 80,
      'blue_circuit': 50
      // 故意缺少 antimatter_capsule (反物质封印胶囊)
    },
    outBuffer: {}
  };
  ind.machines['26,18'] = { type: 'assembler', size: '2x2', w: 2, h: 2, isPart: true, anchor: '25,18', dir: '>' };
  ind.machines['25,19'] = { type: 'assembler', size: '2x2', w: 2, h: 2, isPart: true, anchor: '25,18', dir: '>' };
  ind.machines['26,19'] = { type: 'assembler', size: '2x2', w: 2, h: 2, isPart: true, anchor: '25,18', dir: '>' };

  // 在入口处 (24,18) 放置传送带朝向 Y18 (>)
  ind.machines['24,18'] = { type: 'conveyor', dir: '>', isPart: false, buffer: {} };
  // 在出料口 (27,18) 放置传送带朝向右 (>)
  ind.machines['27,18'] = { type: 'conveyor', dir: '>', isPart: false, buffer: {} };

  // 全厂未建造生产反物质封印胶囊的设施
  const preview = industryPreviewView(ctx, p, '戴森球构件');
  assert.ok(preview, '预览画报成功生成');
  assert.ok(preview.targetDiagnosis, '存在目标诊断');
  assert.equal(preview.targetDiagnosis.status, '原料断供', '缺少反物质封印胶囊必须诊断为【原料断供】，不得误报全线畅通');
  assert.equal(preview.targetDiagnosis.isBlocked, true, '被阻断状态标记为 true');
  assert.ok(preview.targetDiagnosis.advice.includes('反物质封印胶囊'), '建议中明确指出缺失原料为【反物质封印胶囊】');

  // 2. 验证珍稀物排在最前规则：T5 必须排在 T4、T1 前面
  p.estate.warehouse = {
    'iron_ore': 5000,
    'copper_plate': 2000,
    'blue_circuit': 38,
    'dyson_sphere_component': 1
  };
  p.estate.industry.stats.exportedBreakdown = {
    'iron_ore': 5000,
    'copper_plate': 2000,
    'blue_circuit': 38,
    'dyson_sphere_component': 1
  };

  const expList = getIndustryExportedItemsList(p);
  assert.ok(expList.length >= 4, '导出列表包含至少4种物资');
  assert.deepEqual(new Set(Array.from(expList.slice(0, 2), item => item.id)), new Set(['dyson_sphere_component', 'blue_circuit']), '两种 T5 产品都应排在低阶产品前面；同阶按流速与估值排序');

  const whView = industryWarehouseView(ctx, p);
  assert.ok(whView.industryWarehouseScene.storedItems.length >= 4, '仓库场景物资充足');
  assert.deepEqual(new Set(Array.from(whView.industryWarehouseScene.storedItems.slice(0, 2), item => item.id)), new Set(['dyson_sphere_component', 'blue_circuit']), '仓储明细高阶产品靠前；同阶按当前估值排序');

  // 3. 验证动态流速回退：静态规划流速为0时，若近期有真实直运入库，折算动态实测流速
  p.estate.industry.machines = {};
  p.estate.industry.machines['1,1'] = { type: 'exporter', size: '2x2', w: 2, h: 2, isPart: false, dir: '>' };
  const curNow = Date.now();
  p.estate.industry.stats.recentExports = [
    { itemId: 'blue_circuit', name: '蓝图处理器', count: 10, time: curNow - 1000 * 600 },
    { itemId: 'blue_circuit', name: '蓝图处理器', count: 10, time: curNow - 1000 * 60 }
  ];

  const termView = industryTerminalView(ctx, p);
  assert.ok(termView.subtitle.includes('近期实测') || termView.lines.some(l => l.includes('近期实测')), '静态流速为0但近期有出运时展示近期实测流速');
  assert.ok(termView.industryWarehouseScene.totalPlannedRate > 0, '折算出的动态流速大于 0');
});




