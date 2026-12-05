const fs = require('fs');
const path = require('path');
const { renderView } = require('../renderer/server.js');

async function main() {
  // 1. Stock sell preview
  const sellView = {
    kind: 'exchange',
    title: '股票卖出成功 · 深潜重工 (6001)',
    subtitle: '🚀【翻倍暴利·神级逃顶】  最终盈利: +12,500 币 (+113.64%)',
    exchangeScene: {
      mode: 'trade_result',
      tradeType: 'stock_sell',
      stock: { name: '深潜重工', code: '6001', price: 235.0 },
      name: '操盘手久留美',
      coins: 88500,
      debt: 0,
      shares: 100,
      costBasis: 11000,
      totalProceeds: 23500,
      realizedPnL: 12500,
      pnlPercent: 113.64,
      holdingRemaining: 0,
      evaluation: {
        badge: '🚀【翻倍暴利·神级逃顶】',
        rating: 'SSS',
        comment: '神之一手！你精准逃顶兑现了翻倍神话，华尔街投行与深海巨鳄全在山顶为你站岗！'
      }
    },
    lines: [
      '🏷️ 卖出标的: 深潜重工 (6001)  |  成交数量: 100 股',
      '💵 买入均价: 110 币/股  ->  卖出成交: 235 币/股',
      '💰 持股成本: 11,000 币  |  变现入账: 23,500 币',
      '🏆 最终战果: 🟢 净赚 +12,500 游戏币 (盈亏率: +113.64%)',
      '🎖️ 操盘评价: 🚀【翻倍暴利·神级逃顶】 - 神之一手！你精准逃顶兑现了翻倍神话！',
      '💼 剩余持股: 0 股  |  当前可用余额: 88,500 币'
    ],
    quote: '久留美点评：“神之一手！你精准逃顶兑现了翻倍神话，华尔街投行与深海巨鳄全在山顶为你站岗！”'
  };

  const sellBuf = await renderView(sellView);
  fs.writeFileSync(path.join(__dirname, '../docs/exchange-stock-sell-result-preview.png'), sellBuf);
  console.log('Stock sell preview generated successfully, size:', sellBuf.length);

  // 2. FX Close preview
  const fxView = {
    kind: 'exchange',
    title: '平仓完成 · 结算战报 (MUC/ARK)',
    subtitle: '🚀【神级暴利·巨鲸收割】  最终盈利: +7,500 币 (+150.0%)',
    exchangeScene: {
      mode: 'trade_result',
      tradeType: 'fx_close',
      evaluation: {
        badge: '🚀【神级暴利·巨鲸收割】',
        rating: 'SSS',
        comment: '绝杀离场！你在最疯狂的波峰果断提刀收割，整座交易所的做市商都在为你买单！'
      },
      totalMargin: 5000,
      totalReturned: 12500,
      totalRealized: 7500,
      roiPercent: 150.0,
      name: '外汇巨鲸',
      coins: 95000
    },
    lines: [
      '🎯 平仓标的: #1 MUC/ARK 做多 (20x)',
      '💵 开仓点位: 1.2000  ->  平仓点位: 1.2500 (点差已结算)',
      '💰 投入保证金: 5,000 币  |  结清返还: 12,500 币',
      '🏆 最终战果: 🟢 净赚 +7,500 游戏币 (盈亏率: +150.0%)',
      '🎖️ 操盘评价: 🚀【神级暴利·巨鲸收割】 - 绝杀离场！你在最疯狂的波峰果断提刀收割！',
      '💼 当前账户余额: 95,000 币  |  穿仓负债: 0 币'
    ],
    quote: '久留美点评：“绝杀离场！你在最疯狂的波峰果断提刀收割，整座交易所的做市商都在为你买单！”'
  };

  const fxBuf = await renderView(fxView);
  fs.writeFileSync(path.join(__dirname, '../docs/exchange-trade-result-preview.png'), fxBuf);
  console.log('FX close preview generated successfully, size:', fxBuf.length);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
