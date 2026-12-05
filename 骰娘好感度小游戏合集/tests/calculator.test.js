const assert = require('assert');
const path = require('path');
const fs = require('fs');

console.log('=== 开始计算器模块全面测试 ===');

// 加载插件代码环境
const pluginPath = path.resolve(__dirname, '../骰娘好感度小游戏合集2.js');
const pluginCode = fs.readFileSync(pluginPath, 'utf8');

// 提取需要的内部函数与数据结构
const sandbox = {
  console,
  Math,
  Number,
  String,
  Array,
  Object,
  seal: {
    ext: {
      new: () => ({}),
      registerStringConfig: () => {},
      registerIntConfig: () => {},
      registerBoolConfig: () => {},
      registerTemplateConfig: () => {},
      registerFloatConfig: () => {},
      find: () => null,
      register: () => {},
      registerCmd: () => {}
    }
  }
};

// 提取函数体进行独立与集成校验
function extractFunction(name) {
  const regex = new RegExp(`function\\s+${name}\\s*\\([^{]*\\)\\s*\\{`);
  const match = pluginCode.match(regex);
  if (!match) throw new Error(`找不到函数: ${name}`);
  const start = match.index;
  let depth = 0;
  let end = start;
  for (let i = start; i < pluginCode.length; i++) {
    if (pluginCode[i] === '{') depth++;
    else if (pluginCode[i] === '}') {
      depth--;
      if (depth === 0) {
        end = i + 1;
        break;
      }
    }
  }
  return pluginCode.slice(start, end);
}

const helpersCode = `
  function int(v, d) { const n = Number(v); return Number.isFinite(n) ? Math.trunc(n) : (d || 0); }
  function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
  function tutorialPage(value, total) { return clamp(int(value, 1), 1, total); }
  ${extractFunction('calculatorOptionsFromLabels')}
  ${extractFunction('calculatorNormalizeValue')}
  ${extractFunction('calculatorOptionHint')}
  ${extractFunction('calculatorStateValue')}
  ${extractFunction('calculatorDigits')}
  ${extractFunction('calculatorInt')}
  ${extractFunction('calculatorApplyPortal')}
  ${extractFunction('calculatorApplyLock')}
  ${extractFunction('calculatorApply')}
  ${extractFunction('workCalculatorActions')}
  ${extractFunction('workCalculatorMatch')}
  ${extractFunction('workTutorialView')}
`;

const fn = new Function('sandbox', `
  with(sandbox) {
    ${helpersCode}
    return {
      calculatorNormalizeValue,
      calculatorOptionHint,
      calculatorStateValue,
      calculatorDigits,
      calculatorInt,
      calculatorApplyPortal,
      calculatorApplyLock,
      calculatorApply,
      workCalculatorActions,
      workCalculatorMatch,
      workTutorialView,
      calculatorOptionsFromLabels
    };
  }
`);

const {
  calculatorNormalizeValue,
  calculatorOptionHint,
  calculatorStateValue,
  calculatorDigits,
  calculatorInt,
  calculatorApplyPortal,
  calculatorApplyLock,
  calculatorApply,
  workCalculatorActions,
  workCalculatorMatch,
  workTutorialView,
  calculatorOptionsFromLabels
} = fn(sandbox);

// 1. 数值规范化测试
console.log('1. 测试数值规范化 (calculatorNormalizeValue)...');
assert.strictEqual(calculatorNormalizeValue('0033'), '33', '0033 应该规范化为 33');
assert.strictEqual(calculatorNormalizeValue('00033'), '33', '00033 应该规范化为 33');
assert.strictEqual(calculatorNormalizeValue('-0033'), '-33', '-0033 应该规范化为 -33');
assert.strictEqual(calculatorNormalizeValue('000'), '0', '000 应该规范化为 0');
assert.strictEqual(calculatorNormalizeValue('-0'), '0', '-0 应该规范化为 0');
assert.strictEqual(calculatorNormalizeValue('0'), '0', '0 保持 0');
assert.strictEqual(calculatorNormalizeValue(''), '0', '空字符串应该为 0');
assert.strictEqual(calculatorNormalizeValue(null), '0', 'null 应该为 0');
assert.strictEqual(calculatorNormalizeValue('05'), '5', '05 应该规范化为 5');
assert.strictEqual(calculatorNormalizeValue(33), '33', '数字 33 应该为 33');
assert.strictEqual(calculatorNormalizeValue('100'), '100', '100 保持 100');

// 2. 按钮运算消除前导零测试
console.log('2. 测试按钮运算前导零消除...');
// pushN 在 0 上
{
  const state = { value: '0', options: calculatorOptionsFromLabels(['push5', 'push2']), stepsLeft: 5 };
  const res1 = calculatorApply(state, 1);
  assert.strictEqual(res1.state.value, '5', '0 + push5 应该为 5 而不是 05');
  const res2 = calculatorApply(res1.state, 2);
  assert.strictEqual(res2.state.value, '52', '5 + push2 应该为 52');
}
// sort< 排序消除前导零
{
  const state = { value: '3030', options: calculatorOptionsFromLabels(['sort<']), stepsLeft: 5 };
  const res = calculatorApply(state, 1);
  assert.strictEqual(res.state.value, '33', '3030 升序排列应消除前导0变为 33');
}
// rev 反转消除前导零
{
  const state = { value: '3300', options: calculatorOptionsFromLabels(['rev']), stepsLeft: 5 };
  const res = calculatorApply(state, 1);
  assert.strictEqual(res.state.value, '33', '3300 反转应消除前导0变为 33');
}
// cutN 剔除消除前导零
{
  const state = { value: '10033', options: calculatorOptionsFromLabels(['cut1']), stepsLeft: 5 };
  const res = calculatorApply(state, 1);
  assert.strictEqual(res.state.value, '33', '10033 cut1 应消除前导0变为 33');
}
// (del) 删除消除前导零
{
  const state = { value: '10033', options: calculatorOptionsFromLabels(['(del)']), stepsLeft: 5 };
  const res = calculatorApply(state, 1, 5); // 删第5位（万位1）
  assert.strictEqual(res.state.value, '33', '10033 删万位1应消除前导0变为 33');
}

// 3. 经典第 21 关端到端解题测试 (此前因 019 无法匹配 19 而失败)
console.log('3. 测试第 21 关通关匹配 (303 -> 19)...');
{
  const session = {
    puzzle: {
      level: 21,
      target: 19,
      stepLimit: 3,
      stepsLeft: 3,
      value: '303',
      options: calculatorOptionsFromLabels(['sort<', '+1', '*3']),
      portal: [0, 0]
    }
  };
  // 方案：*3 (909) -> +1 (910) -> sort< (019 自动规范为 19)
  // 连续按键：3 2 1
  const matchRes = workCalculatorMatch(session, '321');
  assert.strictEqual(matchRes.ok, true, '第21关连续按 321 应顺利通关');
  assert.strictEqual(matchRes.solved, true, 'solved 应为 true');
  assert.strictEqual(matchRes.state.value, '19', '最终数值应为规范化的 19');
}

// 4. 带参按钮语法解析测试 (workCalculatorActions)
console.log('4. 测试带参指令词法与语法解析 (workCalculatorActions)...');
{
  const options = calculatorOptionsFromLabels(['(round)', '+5', 'store', '(move)', '(del)']);
  const session = { puzzle: { options } };

  // 单数字按钮配参数: 1 2
  const act1 = workCalculatorActions(session, '1 2');
  assert.deepStrictEqual(act1, [{ index: 1, extra: 2 }], '按 1 2 必须解析出 extra: 2');

  // 负数参数: 4 -1
  const act2 = workCalculatorActions(session, '4 -1');
  assert.deepStrictEqual(act2, [{ index: 4, extra: -1 }], '按 4 -1 必须解析出 extra: -1');

  // 自然语言 store 存取
  const actStoreSave = workCalculatorActions(session, '3 存');
  assert.deepStrictEqual(actStoreSave, [{ index: 3, extra: '存' }], '按 3 存 必须解析出 extra: 存');
  const actStoreLoad = workCalculatorActions(session, '3 取');
  assert.deepStrictEqual(actStoreLoad, [{ index: 3, extra: '取' }], '按 3 取 必须解析出 extra: 取');

  // store 免参直接按
  const actStoreDirect = workCalculatorActions(session, '3');
  assert.deepStrictEqual(actStoreDirect, [{ index: 3, extra: null }], '直接按 3 extra 为 null');

  // 混合连续按键: 2 1 2 2
  const actMixed = workCalculatorActions(session, '2 1 2 2');
  assert.deepStrictEqual(actMixed, [
    { index: 2, extra: null },
    { index: 1, extra: 2 },
    { index: 2, extra: null }
  ], '混合指令应正确将 2 分配给按钮 1');

  // 纯免参连按
  const actChain = workCalculatorActions(session, '222');
  assert.deepStrictEqual(actChain, [
    { index: 2, extra: null },
    { index: 2, extra: null },
    { index: 2, extra: null }
  ], '免参连续按键 222 正常识别');
}

// 5. 带参按钮各项功能正确性测试
console.log('5. 测试所有带参按钮的执行效果...');
// (round)
{
  const state = { value: '487', options: calculatorOptionsFromLabels(['(round)']), stepsLeft: 3 };
  const res = calculatorApply(state, 1, 2);
  assert.strictEqual(res.state.value, '490', '487 填位置2四舍五入应为 490');
}
// (insertN)
{
  const state = { value: '45', options: calculatorOptionsFromLabels(['(insert7)']), stepsLeft: 3 };
  const res1 = calculatorApply(state, 1, 1);
  assert.strictEqual(res1.state.value, '475', '45 在个位前插入7应为 475');
  const res0 = calculatorApply(state, 1, 0);
  assert.strictEqual(res0.state.value, '457', '45 在末尾插入7应为 457');
}
// (repN)
{
  const state = { value: '482', options: calculatorOptionsFromLabels(['(rep6)']), stepsLeft: 3 };
  const res = calculatorApply(state, 1, 2);
  assert.strictEqual(res.state.value, '462', '482 十位替换为6应为 462');
}
// (+N) / (-N)
{
  const state = { value: '2024', options: calculatorOptionsFromLabels(['(+2)', '(-3)']), stepsLeft: 3 };
  const res1 = calculatorApply(state, 1, 2);
  assert.strictEqual(res1.state.value, '2044', '2024 十位+2应为 2044');
  const res2 = calculatorApply(state, 2, 4);
  assert.strictEqual(res2.state.value, '9024', '2024 千位2-3循环模10应为 9024');
}
// (move)
{
  const state = { value: '1234', options: calculatorOptionsFromLabels(['(move)']), stepsLeft: 3 };
  const resLeft = calculatorApply(state, 1, 1);
  assert.strictEqual(resLeft.state.value, '2341', '1234 左移1应为 2341');
  const resRight = calculatorApply(state, 1, -1);
  assert.strictEqual(resRight.state.value, '4123', '1234 右移1应为 4123');
}
// (lock)
{
  const state = { value: '125', options: calculatorOptionsFromLabels(['(lock)', '+12']), stepsLeft: 3 };
  const lockRes = calculatorApply(state, 1, 3); // 锁百位1
  assert.strictEqual(lockRes.state.lockPosition, 3, '百位锁定位置为 3');
  const calcRes = calculatorApply(lockRes.state, 2); // 加12 (正常125+12=137，百位锁1，故仍为137)
  assert.strictEqual(calcRes.state.value, '137', '锁住百位后仍保持');
}
// store 存取
{
  const state = { value: '12', options: calculatorOptionsFromLabels(['store']), stepsLeft: 3, stored: null };
  // 空状态直接按 store 自动存
  const saveRes = calculatorApply(state, 1);
  assert.strictEqual(saveRes.state.stored, '12', '空暂存直接按 store 自动保存当前值');
  // 改变当前数值
  saveRes.state.value = '99';
  // 有值时直接按 store 自动粘贴
  const loadRes = calculatorApply(saveRes.state, 1);
  assert.strictEqual(loadRes.state.value, '9912', '已有暂存直接按 store 自动粘贴到末尾');
  // 显式存取
  const explicitSave = calculatorApply(loadRes.state, 1, '存');
  assert.strictEqual(explicitSave.state.stored, '9912', '显式存保存新数值');
  explicitSave.state.value = '5';
  const explicitLoad = calculatorApply(explicitSave.state, 1, '取');
  assert.strictEqual(explicitLoad.state.value, '59912', '显式取粘贴数值');
}

// 6. 按钮参数提示 (calculatorOptionHint) 测试
console.log('6. 测试题面按钮参数友好提示 (calculatorOptionHint)...');
assert.ok(calculatorOptionHint('(del)').includes('1=个位'), 'del 提示包含 1=个位');
assert.ok(calculatorOptionHint('(round)').includes('2=十位'), 'round 提示包含 2=十位');
assert.ok(calculatorOptionHint('store').includes('按 编号 存'), 'store 提示包含按编号存');
assert.ok(calculatorOptionHint('(move)').includes('正数左移/负数右移'), 'move 提示包含位移方向');

// 7. 教程分页与别名跳转测试
console.log('7. 测试教程分页与别名跳转 (workTutorialView)...');
const tut1 = workTutorialView(1);
assert.strictEqual(tut1.tutorial.total, 6, '教程总页数应为 6 页');
assert.strictEqual(tut1.tutorial.page, 1, '第一页为打工流程');

const tutCalc = workTutorialView('计算器');
assert.strictEqual(tutCalc.tutorial.page, 3, '“计算器”关键字应直达第 3 页');

const tutBtn = workTutorialView('按钮');
assert.strictEqual(tutBtn.tutorial.page, 3, '“按钮”关键字应直达第 3 页');

const tutArg = workTutorialView('参数');
assert.strictEqual(tutArg.tutorial.page, 4, '“参数”关键字应直达第 4 页');

const tutAdv = workTutorialView('进阶');
assert.strictEqual(tutAdv.tutorial.page, 5, '“进阶”关键字应直达第 5 页');

const tutSpecial = workTutorialView('机关');
assert.strictEqual(tutSpecial.tutorial.page, 5, '“机关”关键字应直达第 5 页');

// 验证所有 6 页的卡片数量完整性（每页 4 张）
for (let p = 1; p <= 6; p++) {
  const view = workTutorialView(p);
  assert.strictEqual(view.tutorial.entries.length, 4, `第 ${p} 页卡片数量应为 4`);
  view.tutorial.entries.forEach((e, idx) => {
    assert.ok(e.title, `第 ${p} 页第 ${idx+1} 张卡片必须有标题`);
    assert.ok(e.description, `第 ${p} 页第 ${idx+1} 张卡片必须有描述`);
    assert.ok(e.tag, `第 ${p} 页第 ${idx+1} 张卡片必须有标签`);
  });
}

console.log('=== 所有计算器测试均已通过！===');
