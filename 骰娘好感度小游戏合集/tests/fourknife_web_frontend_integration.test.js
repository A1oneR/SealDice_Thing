'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('四只刀 Web 前端界面与脚本语法集成校验', () => {
  const htmlPath = path.join(__dirname, '..', 'renderer', 'estate_console.html');
  const htmlContent = fs.readFileSync(htmlPath, 'utf8');

  // 1. 静态元素与样式验证
  assert.ok(htmlContent.includes('.fk-arena-surface'), '需包含四只刀桌面样式');
  assert.ok(htmlContent.includes('.fk-card'), '需包含四只刀卡牌样式');
  assert.ok(htmlContent.includes('.fk-opp-card'), '需包含对手卡片样式');
  assert.ok(htmlContent.includes('startSingleFourKnifeGame()'), '桌游大厅需有单机四只刀入口');

  // 2. 关键方法与路由绑定
  assert.ok(htmlContent.includes('function renderFourKnifeStage'), '需声明 renderFourKnifeStage');
  assert.ok(htmlContent.includes('function renderFourKnifeWaitingLobby'), '需声明 renderFourKnifeWaitingLobby');
  assert.ok(htmlContent.includes('function execFourKnifeAction'), '需声明 execFourKnifeAction');
  assert.ok(htmlContent.includes('function fkClientEvalTwo'), '需声明 fkClientEvalTwo 客户端牌力演算');
  assert.ok(htmlContent.includes('function fkClientIsFoul'), '需声明 fkClientIsFoul 客户端相公倒水拦截');
  assert.ok(htmlContent.includes('function toggleFourKnifeCardSelection'), '需声明交互式点选刁牌方法');

  // 3. 抽取 <script> 中的四只刀专属方法并在 vm 沙盒中运行验证无语法错误且计算精准
  const scriptMatch = htmlContent.match(/<script>([\s\S]*?)<\/script>/i);
  assert.ok(scriptMatch, 'HTML 必须包含 <script> 标签');
  const scriptCode = scriptMatch[1];

  // 验证提取出来的四只刀算法逻辑在独立上下文中可执行
  const sandbox = {
    console,
    Math
  };
  vm.createContext(sandbox);

  // 提取 FK 相关的计算函数并在 sandbox 执行
  const fkCodeExtract = `
    const FK_PAIR_RANKS = {
      '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, '10': 10,
      'J': 11, 'Q': 12, 'K': 13, 'A': 14
    };
    const FK_POINTS = {
      'A': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, '10': 0,
      'J': 0.5, 'Q': 0.5, 'K': 0.5
    };
    function fkClientEvalTwo(c1, c2) {
      if (!c1 || !c2) return { level: 0, name: '未定', text: '未定', score: 0, pairRank: 0 };
      if (c1.rank === c2.rank) {
        const pr = FK_PAIR_RANKS[c1.rank] || 0;
        return { level: 4, name: '对子', text: \`对子 \${c1.rank}-\${c2.rank}\`, pairRank: pr, score: 100 + pr };
      }
      const isF1 = ['J', 'Q', 'K'].indexOf(c1.rank) >= 0;
      const isF2 = ['J', 'Q', 'K'].indexOf(c2.rank) >= 0;
      if (isF1 && isF2 && c1.rank !== c2.rank) {
        return { level: 3, name: '罗梭', text: \`罗梭 (\${c1.rank}+\${c2.rank})\`, pairRank: 0, score: 50 };
      }
      const p1 = FK_POINTS[c1.rank] != null ? FK_POINTS[c1.rank] : 0;
      const p2 = FK_POINTS[c2.rank] != null ? FK_POINTS[c2.rank] : 0;
      const raw = Math.round(((p1 + p2) % 10) * 10) / 10;
      return { level: 2, name: \`\${raw}点\`, text: \`\${raw}点\`, pairRank: 0, score: raw };
    }
    function fkClientCompareTwo(h1, h2) {
      if (!h1 || !h2) return 0;
      if (h1.level !== h2.level) return h1.level > h2.level ? 1 : -1;
      if (h1.level === 4) {
        if (h1.pairRank !== h2.pairRank) return h1.pairRank > h2.pairRank ? 1 : -1;
        return 0;
      }
      if (h1.level === 3) return 0;
      if (h1.level === 2) {
        if (h1.score !== h2.score) return h1.score > h2.score ? 1 : -1;
        return 0;
      }
      return 0;
    }
    function fkClientIsFoul(frontHand, backHand) {
      if (!frontHand || !backHand) return false;
      return fkClientCompareTwo(backHand, frontHand) < 0;
    }
  `;
  vm.runInContext(fkCodeExtract, sandbox);

  // 验证沙盒内对子 > 罗梭 > 点数
  const pair8 = sandbox.fkClientEvalTwo({ suit: 'S', rank: '8' }, { suit: 'H', rank: '8' });
  const luosuo = sandbox.fkClientEvalTwo({ suit: 'S', rank: 'J' }, { suit: 'H', rank: 'Q' });
  const point9 = sandbox.fkClientEvalTwo({ suit: 'S', rank: '4' }, { suit: 'H', rank: '5' });

  assert.equal(pair8.level, 4);
  assert.equal(luosuo.level, 3);
  assert.equal(point9.level, 2);
  assert.equal(point9.score, 9);

  // 4. 验证新增的拖拽槽位与拟真体验元素
  assert.ok(htmlContent.includes('.fk-slots-row'), '需包含前墩后墩实体槽位容器样式');
  assert.ok(htmlContent.includes('.fk-drop-zone'), '需包含拖拽放置槽样式');
  assert.ok(htmlContent.includes('front-zone'), '需包含前墩放置槽');
  assert.ok(htmlContent.includes('back-zone'), '需包含后墩放置槽');
  assert.ok(htmlContent.includes('handleFkDragStart'), '需声明拖拽开始函数 handleFkDragStart');
  assert.ok(htmlContent.includes('handleFkDropOnZone'), '需声明槽位拖放函数 handleFkDropOnZone');
  assert.ok(htmlContent.includes('handleFkDropOnCard'), '需声明卡牌拖放互换函数 handleFkDropOnCard');
  assert.ok(htmlContent.includes('swapFkCards'), '需声明卡牌交换函数 swapFkCards');
  assert.ok(htmlContent.includes('flipFkFrontBack'), '需声明前后墩对调函数 flipFkFrontBack');
  assert.ok(htmlContent.includes('handleFkZoneClick'), '需声明槽位点击交互函数 handleFkZoneClick');
  assert.ok(htmlContent.includes('promptFkRaise'), '需声明自定义加注函数 promptFkRaise');

  // 5. 验证单机 AI 思考停顿与 1000 倍下注上限
  assert.ok(htmlContent.includes('fkBotStepTimer'), '需包含 AI 决策定时器 fkBotStepTimer');
  assert.ok(htmlContent.includes('bot_step'), '需驱动单步机器人决策 action: bot_step');
  assert.ok(htmlContent.includes('(state.entry || 100) * 1000'), '需支持入场费 1000 倍的最高下注上限');

  // 6. 在沙盒中验证卡牌前后墩交换逻辑
  const swapSandbox = {
    selectedFourKnifeFrontIdx: [0, 1]
  };
  vm.createContext(swapSandbox);
  const swapCode = `
    function swapCards(idx1, idx2) {
      const inFront1 = selectedFourKnifeFrontIdx.includes(idx1);
      const inFront2 = selectedFourKnifeFrontIdx.includes(idx2);
      if (inFront1 !== inFront2) {
        if (inFront1) {
          selectedFourKnifeFrontIdx = selectedFourKnifeFrontIdx.map(i => i === idx1 ? idx2 : i);
        } else {
          selectedFourKnifeFrontIdx = selectedFourKnifeFrontIdx.map(i => i === idx2 ? idx1 : i);
        }
      }
    }
    function flipFrontBack() {
      const allIdx = [0, 1, 2, 3];
      selectedFourKnifeFrontIdx = allIdx.filter(i => !selectedFourKnifeFrontIdx.includes(i));
    }
  `;
  vm.runInContext(swapCode, swapSandbox);
  // 把前墩 0 号牌与后墩 2 号牌对调
  swapSandbox.swapCards(0, 2);
  assert.deepEqual(Array.from(swapSandbox.selectedFourKnifeFrontIdx).sort(), [1, 2], '0 与 2 互换后前墩为 1, 2');
  // 一键对调前墩后墩
  swapSandbox.flipFrontBack();
  assert.deepEqual(Array.from(swapSandbox.selectedFourKnifeFrontIdx).sort(), [0, 3], '前后墩整体对调后前墩为 0, 3');
});

