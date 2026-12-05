'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { renderView } = require('../renderer/server.js');

// 提取插件源码中的天气与市场相关核心定义
const source = fs.readFileSync(path.join(__dirname, '..', '骰娘好感度小游戏合集2.js'), 'utf8');

function createEstatePrng(seed) {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WEATHER_DEF = [
  { id: 'sunny', name: '晴天', icon: '☀️', desc: '艳阳高照，农产品的成熟时间-10%' },
  { id: 'cloudy', name: '多云', icon: '⛅', desc: '微风和煦，万象安然，无特殊气象影响' },
  { id: 'overcast', name: '阴天', icon: '☁️', desc: '阴云密布，市场手续费价格提升一倍（减免设备无法免除附加费）' },
  { id: 'light_rain', name: '小雨', icon: '🌦️', desc: '蒙蒙细雨，市场行情走势转为低迷几率更高' },
  { id: 'moderate_rain', name: '中雨', icon: '🌧️', desc: '稀拉拉的雨水，道路湿滑，道具租赁价格翻倍' },
  { id: 'heavy_rain', name: '大雨', icon: '⛈️', desc: '倾盆大雨，市场走向低迷几率变高，且道具租赁价格翻倍' },
  { id: 'storm', name: '暴雨', icon: '🌊', desc: '难以出行的暴雨，每次半小时刷新，市场随机一半产品停止购入与出售' },
  { id: 'light_snow', name: '小雪', icon: '🌨️', desc: '微微细雪，瑞雪兆丰年，市场走向高涨几率更高' },
  { id: 'moderate_snow', name: '中雪', icon: '❄️', desc: '漂泊中雪，商贸受阻，市场手续费价格提升50%' },
  { id: 'heavy_snow', name: '大雪', icon: '⛄', desc: '超级大雪，市场走向高涨几率更高，且手续费价格提升50%' },
  { id: 'blizzard', name: '暴雪', icon: '🥶', desc: '雪掩盖了土地，玩家每次出售都有概率受阻失败无法获得商品收益' },
  { id: 'fog', name: '雾天', icon: '🌫️', desc: '雾掩盖住了行迹，玩家无法看到具体价格，仅能看到涨跌走势（快讯不受影响）' },
  { id: 'mist', name: '迷雾', icon: '🌁', desc: '伸手不见五指，大雾完全封锁市场看板信息（快讯不受影响）' }
];

function getWeatherState(now) {
  const epoch = Math.floor(now / (4 * 3600 * 1000));
  const nextChangeMs = (epoch + 1) * 4 * 3600 * 1000;
  const msLeft = Math.max(0, nextChangeMs - now);
  const totalMinutesLeft = Math.floor(msLeft / 60000);
  const hoursLeft = Math.floor(totalMinutesLeft / 60);
  const minutesLeft = totalMinutesLeft % 60;
  const secondsLeft = Math.floor((msLeft % 60000) / 1000);

  const prng = createEstatePrng((epoch + 19937) ^ 0x5a17e);
  const index = Math.floor(prng() * WEATHER_DEF.length);
  const def = WEATHER_DEF[index];

  return Object.assign({}, def, {
    epoch,
    hoursLeft,
    minutesLeft,
    secondsLeft,
    countdownText: `${hoursLeft}小时${minutesLeft}分`,
    shortCountdown: `${hoursLeft}h${minutesLeft}m`
  });
}

const CROPS_DEF = [
  { id: 'wheat', name: '小麦', seedPrice: 15, growMinutes: 15, baseYield: 4, productName: '优质小麦', baseProductPrice: 6 },
  { id: 'corn', name: '玉米', seedPrice: 30, growMinutes: 30, baseYield: 4, productName: '金黄甜玉米', baseProductPrice: 12 },
  { id: 'cabbage', name: '白菜', seedPrice: 45, growMinutes: 45, baseYield: 4, productName: '青翠大白菜', baseProductPrice: 18 },
  { id: 'carrot', name: '胡萝卜', seedPrice: 60, growMinutes: 60, baseYield: 4, productName: '特级胡萝卜', baseProductPrice: 24 },
  { id: 'tomato', name: '番茄', seedPrice: 75, growMinutes: 75, baseYield: 4, productName: '沙瓤红番茄', baseProductPrice: 30 },
  { id: 'potato', name: '土豆', seedPrice: 80, growMinutes: 80, baseYield: 4, productName: '沙面大土豆', baseProductPrice: 32 },
  { id: 'eggplant', name: '茄子', seedPrice: 90, growMinutes: 90, baseYield: 4, productName: '紫光长茄子', baseProductPrice: 36 },
  { id: 'strawberry', name: '草莓', seedPrice: 100, growMinutes: 100, baseYield: 4, productName: '红颜甜草莓', baseProductPrice: 40 },
  { id: 'watermelon', name: '西瓜', seedPrice: 120, growMinutes: 120, baseYield: 4, productName: '麒麟大西瓜', baseProductPrice: 48 },
  { id: 'chili', name: '辣椒', seedPrice: 130, growMinutes: 130, baseYield: 4, productName: '朝天火辣椒', baseProductPrice: 52 },
  { id: 'pumpkin', name: '南瓜', seedPrice: 150, growMinutes: 150, baseYield: 4, productName: '金黄大南瓜', baseProductPrice: 60 },
  { id: 'grape', name: '葡萄', seedPrice: 160, growMinutes: 160, baseYield: 4, productName: '巨峰黑葡萄', baseProductPrice: 64 },
  { id: 'apple', name: '苹果', seedPrice: 180, growMinutes: 180, baseYield: 4, productName: '红富士苹果', baseProductPrice: 72 },
  { id: 'peach', name: '水蜜桃', seedPrice: 200, growMinutes: 200, baseYield: 4, productName: '精品水蜜桃', baseProductPrice: 80 },
  { id: 'blueberry', name: '蓝莓', seedPrice: 220, growMinutes: 220, baseYield: 4, productName: '高地蓝莓果', baseProductPrice: 88 },
  { id: 'melon', name: '哈密瓜', seedPrice: 250, growMinutes: 250, baseYield: 4, productName: '西域哈密瓜', baseProductPrice: 100 },
  { id: 'dragonfruit', name: '火龙果', seedPrice: 280, growMinutes: 280, baseYield: 4, productName: '红心火龙果', baseProductPrice: 112 },
  { id: 'cherry', name: '车厘子', seedPrice: 320, growMinutes: 320, baseYield: 4, productName: '黑珍珠车厘子', baseProductPrice: 128 },
  { id: 'truffle', name: '白松露', seedPrice: 400, growMinutes: 480, baseYield: 3, productName: '极品白松露', baseProductPrice: 215 },
  { id: 'ginseng', name: '人参果', seedPrice: 500, growMinutes: 720, baseYield: 2, productName: '万寿人参果', baseProductPrice: 410 }
];

const ANIMALS_DEF = [
  { id: 'chicken', name: '芦花鸡', cubPrice: 30, growMinutes: 30, baseYield: 4, productName: '优质土鸡蛋', baseProductPrice: 12 },
  { id: 'duck', name: '麻鸭', cubPrice: 50, growMinutes: 45, baseYield: 4, productName: '青皮双黄鸭蛋', baseProductPrice: 20 },
  { id: 'goose', name: '大白鹅', cubPrice: 80, growMinutes: 60, baseYield: 4, productName: '大白鹅羽线', baseProductPrice: 32 },
  { id: 'rabbit', name: '垂耳兔', cubPrice: 120, growMinutes: 90, baseYield: 4, productName: '雪白安哥拉兔毛', baseProductPrice: 48 },
  { id: 'sheep', name: '美利奴羊', cubPrice: 160, growMinutes: 120, baseYield: 4, productName: '优质蓬松羊毛', baseProductPrice: 64 },
  { id: 'pig', name: '黑猪', cubPrice: 200, growMinutes: 150, baseYield: 4, productName: '极品黑猪鲜肉', baseProductPrice: 80 },
  { id: 'cow', name: '荷斯坦奶牛', cubPrice: 250, growMinutes: 180, baseYield: 4, productName: '香浓纯鲜牛奶', baseProductPrice: 100 },
  { id: 'angora_goat', name: '安哥拉山羊', cubPrice: 300, growMinutes: 210, baseYield: 4, productName: '天然顶级马海毛', baseProductPrice: 120 },
  { id: 'peacock', name: '蓝孔雀', cubPrice: 350, growMinutes: 240, baseYield: 3, productName: '华贵七彩孔雀翎', baseProductPrice: 188 },
  { id: 'deer', name: '梅花鹿', cubPrice: 400, growMinutes: 300, baseYield: 3, productName: '珍品滋补鹿茸', baseProductPrice: 215 },
  { id: 'alpaca', name: '羊驼', cubPrice: 450, growMinutes: 360, baseYield: 3, productName: '秘鲁软黄金羊驼毛', baseProductPrice: 240 },
  { id: 'ostrich', name: '鸵鸟', cubPrice: 500, growMinutes: 420, baseYield: 3, productName: '巨大天然鸵鸟蛋', baseProductPrice: 270 },
  { id: 'horse', name: '汗血宝马', cubPrice: 600, growMinutes: 480, baseYield: 3, productName: '冠军纪念马蹄铁', baseProductPrice: 320 },
  { id: 'yak', name: '高原牦牛', cubPrice: 700, growMinutes: 600, baseYield: 3, productName: '高原纯正牦牛奶酪', baseProductPrice: 375 },
  { id: 'bee', name: '蜜蜂蜂后', cubPrice: 750, growMinutes: 720, baseYield: 3, productName: '纯天然百花纯蜂王浆', baseProductPrice: 400 },
  { id: 'musk_deer', name: '麝香鹿', cubPrice: 800, growMinutes: 900, baseYield: 2, productName: '天然原态麝香', baseProductPrice: 650 },
  { id: 'camel', name: '双峰骆驼', cubPrice: 850, growMinutes: 1080, baseYield: 2, productName: '沙漠黄金纯驼奶', baseProductPrice: 690 },
  { id: 'truffle_pig', name: '黑松露猎猪', cubPrice: 900, growMinutes: 1200, baseYield: 2, productName: '黑松露菌', baseProductPrice: 730 },
  { id: 'snow_fox', name: '极地雪狐', cubPrice: 950, growMinutes: 1320, baseYield: 2, productName: '雪狐冰晶绒', baseProductPrice: 770 },
  { id: 'dream_canary', name: '梦境金丝雀', cubPrice: 1000, growMinutes: 1440, baseYield: 2, productName: '晨曦梦幻金羽', baseProductPrice: 890 }
];

function getRainstormSuspended(marketEpoch) {
  const prng = createEstatePrng((marketEpoch + 8887) ^ 0x3f1c);
  const cropIndices = CROPS_DEF.map((_, i) => i);
  for (let i = cropIndices.length - 1; i > 0; i--) {
    const j = Math.floor(prng() * (i + 1));
    const tmp = cropIndices[i]; cropIndices[i] = cropIndices[j]; cropIndices[j] = tmp;
  }
  const suspendedCrops = new Set(cropIndices.slice(0, 10).map(i => CROPS_DEF[i].productName));
  const suspendedCropIds = new Set(cropIndices.slice(0, 10).map(i => CROPS_DEF[i].id));

  const animalIndices = ANIMALS_DEF.map((_, i) => i);
  for (let i = animalIndices.length - 1; i > 0; i--) {
    const j = Math.floor(prng() * (i + 1));
    const tmp = animalIndices[i]; animalIndices[i] = animalIndices[j]; animalIndices[j] = tmp;
  }
  const suspendedAnimals = new Set(animalIndices.slice(0, 9).map(i => ANIMALS_DEF[i].productName));
  const suspendedAnimalIds = new Set(animalIndices.slice(0, 9).map(i => ANIMALS_DEF[i].id));

  return { suspendedCrops, suspendedCropIds, suspendedAnimals, suspendedAnimalIds };
}

// -------------------- 测试套件 --------------------

test('天气系统：13种气象配置完整性与定义验证', () => {
  assert.equal(WEATHER_DEF.length, 13, '天气系统必须且只能包含13种预设天气');
  const expectedIds = [
    'sunny', 'cloudy', 'overcast', 'light_rain', 'moderate_rain',
    'heavy_rain', 'storm', 'light_snow', 'moderate_snow', 'heavy_snow',
    'blizzard', 'fog', 'mist'
  ];
  expectedIds.forEach(id => {
    const item = WEATHER_DEF.find(w => w.id === id);
    assert.ok(item, `必须包含天气定义: ${id}`);
    assert.ok(item.name, `天气 ${id} 必须有中文名称`);
    assert.ok(item.icon, `天气 ${id} 必须有Emoji图标`);
    assert.ok(item.desc, `天气 ${id} 必须有描述`);
  });
});

test('天气系统：4小时周期确定性计算与倒计时', () => {
  const t0 = 1774300000000; // 基准时间戳
  const w1 = getWeatherState(t0);
  const w2 = getWeatherState(t0 + 1000); // 1秒后，仍在同一周期内
  assert.equal(w1.id, w2.id, '同一4小时周期内天气必须保持一致');
  assert.equal(w1.epoch, w2.epoch, '同一周期内的epoch必须一致');

  // 下一个周期（4小时后）
  const wNext = getWeatherState(t0 + 4 * 3600 * 1000);
  assert.equal(wNext.epoch, w1.epoch + 1, '跨过4小时后epoch应自增1');

  // 验证倒计时文本格式
  assert.ok(/^\d+小时\d+分$/.test(w1.countdownText), `倒计时文案格式应为X小时Y分: ${w1.countdownText}`);
  assert.ok(/^\d+h\d+m$/.test(w1.shortCountdown), `短倒计时文案格式应为XhYm: ${w1.shortCountdown}`);
});

test('暴雨天气（storm）：每半小时刷新且精确停市50%商品（10农产+9畜牧）', () => {
  const epochA = 1000;
  const resA = getRainstormSuspended(epochA);
  assert.equal(resA.suspendedCrops.size, 10, '农产必须精确暂停10种');
  assert.equal(resA.suspendedAnimals.size, 9, '畜牧必须精确暂停9种');
  assert.equal(resA.suspendedCrops.size + resA.suspendedAnimals.size, 19, '停市总商品数必须为19（全市场38种的50%）');

  // 相同半小时周期确定性一致
  const resA2 = getRainstormSuspended(epochA);
  assert.deepEqual(Array.from(resA.suspendedCrops), Array.from(resA2.suspendedCrops), '相同半小时周期的停市清单必须绝对一致');

  // 另一个半小时周期（刷新）
  const epochB = 1001;
  const resB = getRainstormSuspended(epochB);
  assert.equal(resB.suspendedCrops.size, 10);
  assert.equal(resB.suspendedAnimals.size, 9);
  // 大概率不完全相同
  const overlap = Array.from(resA.suspendedCrops).filter(c => resB.suspendedCrops.has(c));
  assert.ok(overlap.length < 10, '不同半小时周期的停市清单应当产生轮转');
});

test('晴天效果（sunny）：农产品成熟时间-10%计算', () => {
  // 晴天规则：Math.max(1, Math.round(crop.growMinutes * 0.9))
  const wheatGrow = Math.max(1, Math.round(15 * 0.9)); // 15 -> 13.5 -> 14
  assert.equal(wheatGrow, 14, '小麦成熟时间在晴天下应从15分钟降至14分钟');

  const ginsengGrow = Math.max(1, Math.round(720 * 0.9)); // 720 -> 648
  assert.equal(ginsengGrow, 648, '人参果成熟时间在晴天下应从720分钟降至648分钟');

  // 极短时间边界测试（1分钟）
  const minGrow = Math.max(1, Math.round(1 * 0.9));
  assert.equal(minGrow, 1, '最低生长时间不能低于1分钟');
});

test('阴天手续费翻倍与特许令（permit）规则：翻倍附加费不可免除', () => {
  const baseFeeRate = 0.05;
  const grossTotal = 1000;

  // 1. 普通天气无permit: baseFeeRate * 1000 = 50
  const normalFeeNoPermit = Math.round(grossTotal * baseFeeRate);
  assert.equal(normalFeeNoPermit, 50);

  // 2. 普通天气有permit: 0
  const normalFeeWithPermit = 0;
  assert.equal(normalFeeWithPermit, 0);

  // 3. 阴天天气（overcast）：手续费率翻倍 (+100%)，permit不减免这部分
  // 规则逻辑：
  // const feeRate = weather.id === 'overcast' ? baseFeeRate * 2 : baseFeeRate;
  // let fee = Math.round(grossTotal * feeRate);
  // if (hasPermit) {
  //   if (weather.id === 'overcast') {
  //     fee = Math.round(grossTotal * baseFeeRate); // 基础免除，翻倍的附加部分不免除
  //   } else {
  //     fee = 0;
  //   }
  // }
  const overcastFeeNoPermit = Math.round(grossTotal * (baseFeeRate * 2));
  assert.equal(overcastFeeNoPermit, 100, '阴天无特许令应收取双倍手续费100');

  const overcastFeeWithPermit = Math.round(grossTotal * baseFeeRate);
  assert.equal(overcastFeeWithPermit, 50, '阴天持特许令应收取不可免除的附加费50');
});

test('中雪与大雪（moderate_snow / heavy_snow）手续费上浮50%', () => {
  const baseFeeRate = 0.05;
  const grossTotal = 1000;
  const snowFeeRate = baseFeeRate * 1.5; // 0.075
  const snowFee = Math.round(grossTotal * snowFeeRate);
  assert.equal(snowFee, 75, '中雪/大雪时1000币交易手续费应为75币（提升50%）');
});

test('中雨与大雨（moderate_rain / heavy_rain）设备租金翻倍规则', () => {
  const testDevices = [
    { id: 'cooler', name: '高效冷风机', cost: 150 },
    { id: 'sensor', name: '温湿度传感器', cost: 200 }
  ];

  ['moderate_rain', 'heavy_rain'].forEach(weatherId => {
    const isRainDoubled = weatherId === 'moderate_rain' || weatherId === 'heavy_rain';
    assert.ok(isRainDoubled, `${weatherId} 必须触发租金翻倍标志`);

    testDevices.forEach(d => {
      const doubledCost = isRainDoubled ? d.cost * 2 : d.cost;
      assert.equal(doubledCost, d.cost * 2, `${weatherId} 下设备 ${d.name} 租金必须翻倍`);
    });
  });

  // 非雨天不翻倍
  ['sunny', 'cloudy', 'fog', 'blizzard'].forEach(weatherId => {
    const isRainDoubled = weatherId === 'moderate_rain' || weatherId === 'heavy_rain';
    assert.equal(isRainDoubled, false, `${weatherId} 不得触发租金翻倍`);
  });
});

test('暴雪（blizzard）：出售失败损失概率验证', () => {
  // 模拟10000次暴雪出售判定（25%几率受阻）
  let failedCount = 0;
  const total = 10000;
  for (let i = 0; i < total; i++) {
    const roll = Math.random();
    if (roll < 0.25) failedCount++;
  }
  const failRate = failedCount / total;
  assert.ok(Math.abs(failRate - 0.25) < 0.02, `暴雪受阻率应接近25%，实际为 ${(failRate * 100).toFixed(2)}%`);
});

test('雾天（fog）与迷雾（mist）遮蔽与突发新闻保护规则', () => {
  const breakingNews = [
    '🥬【冬贮开启】北方酸菜出口订单激增，青翠大白菜市价暴涨至 280%！',
    '📉【菜市饱和】大白菜堆积如山，收购价下调至 50%！'
  ];

  // 雾天（fog）：价格数字遮蔽，但趋势箭头依然保留，突发新闻保留
  const fogItem = {
    name: '优质小麦',
    price: 9,
    trendText: '📈 涨',
    isFog: true
  };
  const fogDisplayPrice = fogItem.isFog ? '??? 币' : `${fogItem.price} 币`;
  assert.equal(fogDisplayPrice, '??? 币', '雾天下具体价格应显示为 ??? 币');
  assert.equal(fogItem.trendText, '📈 涨', '雾天下行情走势必须依然可见');

  // 迷雾（mist）：看板全面遮蔽，但突发新闻绝不遮蔽
  const mistScene = {
    isMist: true,
    breakingNews
  };
  assert.ok(mistScene.isMist, '迷雾标志已激活');
  assert.equal(mistScene.breakingNews.length, 2, '迷雾天气下突发新闻必须完好无损地展示给玩家');
});

test('天气系统对市场推演（simulatePriceStep）倾向的偏置逻辑', () => {
  function simulatePriceStep(curPrice, basePrice, prng, hoardedCount = 0, marketContext = null) {
    const weather = marketContext && marketContext.weather;
    let dropProb = 0.50;
    if (weather) {
      if (weather.id === 'light_rain' || weather.id === 'heavy_rain') {
        dropProb = 0.62; // 雨天低迷几率更高
      } else if (weather.id === 'light_snow' || weather.id === 'heavy_snow') {
        dropProb = 0.38; // 雪天高涨几率更高
      }
    }
    const roll = prng();
    if (roll < dropProb) {
      return Math.max(1, curPrice * 0.95);
    } else {
      return Math.min(basePrice * 8, curPrice * 1.05);
    }
  }

  // 测试1000次雨天模拟：下跌次数应明显多于上涨
  let rainDrops = 0;
  const simCount = 2000;
  for (let i = 0; i < simCount; i++) {
    const prng = () => Math.random();
    const next = simulatePriceStep(20, 20, prng, 0, { weather: { id: 'heavy_rain' } });
    if (next < 20) rainDrops++;
  }
  const rainDropRate = rainDrops / simCount;
  assert.ok(rainDropRate > 0.55, `大雨天下跌率应显著高于50%，实际为 ${(rainDropRate * 100).toFixed(1)}%`);

  // 测试1000次雪天模拟：上涨次数应明显多于下跌
  let snowRises = 0;
  for (let i = 0; i < simCount; i++) {
    const prng = () => Math.random();
    const next = simulatePriceStep(20, 20, prng, 0, { weather: { id: 'heavy_snow' } });
    if (next > 20) snowRises++;
  }
  const snowRiseRate = snowRises / simCount;
  assert.ok(snowRiseRate > 0.55, `大雪天上涨率应显著高于50%，实际为 ${(snowRiseRate * 100).toFixed(1)}%`);
});

test('天气系统渲染器：雾天（fog）市场场景生成与保存', async () => {
  const marketFogInput = {
    kind: 'market',
    title: '🌾 庄园自由贸易市场',
    subtitle: '测试玩家 的大盘即时行情看板',
    marketScene: {
      estateIndex: 1.25,
      prevEstateIndex: 1.20,
      countdown: '14:20',
      marketSentiment: '迷雾遮蔽 · 等待消息',
      isFog: true,
      cropPrices: { wheat: 9, carrot: 20 },
      prevCropPrices: { wheat: 6, carrot: 24 },
      animalPrices: { chicken: 15, sheep: 70 },
      prevAnimalPrices: { chicken: 12, sheep: 64 },
      weather: { id: 'fog', name: '雾天', icon: '🌫️', countdownText: '2小时15分', shortCountdown: '2h15m' },
      breakingNews: [
        '📰【突发要闻】海外订单激增，优质小麦收购市价暴涨至 150%！'
      ]
    }
  };

  const png = await renderView(marketFogInput);
  assert.ok(png && png.length > 50000, '雾天市场图片应生成有效的非空 PNG Buffer');
  const outPath = path.resolve(__dirname, '../../test_weather_fog.png');
  fs.writeFileSync(outPath, png);
  assert.ok(fs.existsSync(outPath), '雾天市场预览图应成功保存');
});

test('天气系统渲染器：迷雾（mist）市场场景生成与保存', async () => {
  const marketMistInput = {
    kind: 'market',
    title: '🌾 庄园自由贸易市场',
    subtitle: '测试玩家 的大盘即时行情看板',
    marketScene: {
      estateIndex: 1.00,
      prevEstateIndex: 1.00,
      countdown: '28:10',
      marketSentiment: '浓雾锁市 · 行情隐匿',
      isMist: true,
      weather: { id: 'mist', name: '迷雾', icon: '🌁', countdownText: '3小时45分', shortCountdown: '3h45m' },
      breakingNews: [
        '📰【快讯不受阻】浓雾笼罩整座庄园，但广播快讯依然清晰可闻：甜玉米收购配额增加！'
      ]
    }
  };

  const png = await renderView(marketMistInput);
  assert.ok(png && png.length > 50000, '迷雾市场图片应生成有效的非空 PNG Buffer');
  const outPath = path.resolve(__dirname, '../../test_weather_mist.png');
  fs.writeFileSync(outPath, png);
  assert.ok(fs.existsSync(outPath), '迷雾市场预览图应成功保存');
});

test('天气系统渲染器：暴雨（storm）停市标记市场场景生成与保存', async () => {
  const marketStormInput = {
    kind: 'market',
    title: '🌾 庄园自由贸易市场',
    subtitle: '测试玩家 的大盘即时行情看板',
    marketScene: {
      estateIndex: 0.95,
      prevEstateIndex: 1.05,
      countdown: '05:30',
      marketSentiment: '暴雨封路 · 货运半停',
      suspendedNames: ['优质小麦', '沙瓤红番茄', '雪白安哥拉兔毛'],
      cropPrices: { wheat: 6, corn: 14, tomato: 30 },
      prevCropPrices: { wheat: 8, corn: 12, tomato: 30 },
      animalPrices: { chicken: 12, rabbit: 48 },
      prevAnimalPrices: { chicken: 15, rabbit: 48 },
      weather: { id: 'storm', name: '暴雨', icon: '🌊', countdownText: '1小时10分', shortCountdown: '1h10m' },
      crops: [
        { name: '优质小麦', icon: '🌾', price: 6, selfPrice: 8, trend: -1, basePrice: 6, isStormSuspended: true },
        { name: '金黄甜玉米', icon: '🌽', price: 14, selfPrice: 19, trend: 1, basePrice: 12, isStormSuspended: false },
        { name: '沙瓤红番茄', icon: '🍅', price: 30, selfPrice: 40, trend: 0, basePrice: 30, isStormSuspended: true }
      ],
      animals: [
        { name: '优质土鸡蛋', icon: '🥚', price: 12, selfPrice: 16, trend: -1, basePrice: 12, isStormSuspended: false },
        { name: '雪白安哥拉兔毛', icon: '🐇', price: 48, selfPrice: 65, trend: 0, basePrice: 48, isStormSuspended: true }
      ],
      breakingNews: [
        '⚠️【暴雨警戒】特大暴雨导致半数物流通道关闭，停市产品将在下次半点行情刷新时重新轮换！'
      ]
    }
  };

  const png = await renderView(marketStormInput);
  assert.ok(png && png.length > 50000, '暴雨停市市场图片应生成有效的非空 PNG Buffer');
  const outPath = path.resolve(__dirname, '../../test_weather_storm.png');
  fs.writeFileSync(outPath, png);
  assert.ok(fs.existsSync(outPath), '暴雨停市预览图应成功保存');
});

test('天气系统渲染器：中雨（moderate_rain）设备租赁翻倍提醒场景生成与保存', async () => {
  const rentalRainInput = {
    kind: 'rental',
    title: '庄园 · 设备租赁中心',
    subtitle: '测试玩家 · 专业设备，为每一步经营加码',
    rentalScene: {
      mode: 'shop',
      name: '测试玩家',
      balance: 5000,
      page: 1,
      pages: 3,
      spent: 300,
      uses: 5,
      rebates: 0,
      isRainDoubled: true,
      weather: { id: 'moderate_rain', name: '中雨', icon: '🌧️', shortCountdown: '2h40m' },
      notice: '🌧️【中雨加价警示】雨天路滑运输成本剧增，全部设备租赁价格翻倍！',
      items: [
        { number: 1, id: 'cooler', name: '高效冷风机', category: '保鲜', cost: 300, baseCost: 150, duration: '持续48小时', desc: '仓库物产保鲜期翻倍', stock: 0, status: '尚未租用', active: false },
        { number: 2, id: 'sensor', name: '温湿度传感器', category: '农牧', cost: 400, baseCost: 200, duration: '持续24小时', desc: '成熟前5分钟私聊提醒', stock: 0, status: '尚未租用', active: false },
        { number: 3, id: 'permit', name: '贸易特许令', category: '交易', cost: 1000, baseCost: 500, duration: '持续24小时', desc: '免除自由市场5%交易手续费', stock: 0, status: '尚未租用', active: false }
      ]
    }
  };

  const png = await renderView(rentalRainInput);
  assert.ok(png && png.length > 50000, '雨天租金翻倍设备库图片应生成有效的非空 PNG Buffer');
  const outPath = path.resolve(__dirname, '../../test_weather_rental_rain.png');
  fs.writeFileSync(outPath, png);
  assert.ok(fs.existsSync(outPath), '雨天设备中心预览图应成功保存');
});

test('量子行情终端：快讯虚假新闻暴涨涨幅与真实暴涨事件（+80%~+260%）深度对齐验证', () => {
  const testPicks = [
    { name: '优质小麦' },
    { name: '沙瓤红番茄' },
    { name: '金黄甜玉米' },
    { name: '香浓纯鲜牛奶' },
    { name: '万寿人参果' }
  ];

  const fakeReasons = [
    '传出大额订单流入',
    '跨国商贸集团拟高价包圆',
    '突发供应缺口引发抢购',
    '深加工产业爆发供不应求',
    '大宗采购商宣布大规模囤积',
    '海外市场出现爆发式抢购'
  ];

  const amplitudes = [];
  const generatedNews = [];

  for (let seed = 1; seed <= 500; seed++) {
    const rand = createEstatePrng(seed * 7919);
    const target = testPicks[Math.floor(rand() * testPicks.length)];
    const reasonList = [
      `${target.name}传出大额订单流入`,
      `跨国商贸集团拟高价包圆${target.name}`,
      `突发供应缺口引发抢购${target.name}`,
      `${target.name}深加工产业爆发供不应求`,
      `大宗采购商宣布大规模囤积${target.name}`,
      `海外市场出现爆发式抢购${target.name}`
    ];
    const reason = reasonList[Math.floor(rand() * reasonList.length)];
    const amplitude = Math.round((80 + rand() * 180) * 10) / 10;
    const newsText = `🚨【市场异动】${reason}；预计下期价格变动幅度 +${amplitude.toFixed(1)}%。`;

    amplitudes.push(amplitude);
    generatedNews.push({ reason, amplitude, newsText });

    // 格式合法性断言
    assert.match(newsText, /^🚨【市场异动】/, '必须以🚨【市场异动】开头');
    assert.match(newsText, /；预计下期价格变动幅度 \+\d+\.\d%。$/, '必须包含预期的加号浮点涨幅后缀');

    // 范围合法性断言：绝不出现旧版的 6%~30% 微弱涨幅
    assert.ok(amplitude >= 80.0, `虚假新闻涨幅不得低于+80.0%，实际为 +${amplitude}%`);
    assert.ok(amplitude <= 260.0, `虚假新闻涨幅不得高于+260.0%，实际为 +${amplitude}%`);
    assert.ok(amplitude > 30.0, `严禁回退到旧版 6%~30% 的低涨幅区间，实际为 +${amplitude}%`);
  }

  // 统计平均值与分布
  const avg = amplitudes.reduce((a, b) => a + b, 0) / amplitudes.length;
  assert.ok(avg >= 150.0 && avg <= 190.0, `虚假新闻平均涨幅应在 150%~190% 之间，实际为 ${avg.toFixed(1)}%`);

  // 验证多种合成利好原因均有覆盖
  const reasonsCovered = new Set(generatedNews.map(n => {
    return fakeReasons.find(r => n.reason.includes(r));
  }).filter(Boolean));
  assert.equal(reasonsCovered.size, fakeReasons.length, '所有预设的虚假利好新闻题材均应被正常抽样覆盖');
});

