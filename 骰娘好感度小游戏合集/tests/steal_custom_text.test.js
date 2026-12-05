'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const stealTestSource = fs.readFileSync(path.join(__dirname, 'steal.test.js'), 'utf8');

test('安保自定义文案与偷窃时回复文案跟踪', async () => {
  // 提取 steal.test.js 里的 createStealHarness
  const harnessFnCode = stealTestSource.slice(
    stealTestSource.indexOf('function createStealHarness('),
    stealTestSource.indexOf('test(\'呼叫骰子的提及标记')
  );
  const sandbox = {
    require, console, Buffer, Date, setTimeout, clearTimeout, setInterval, clearInterval,
    __dirname, process, path, fs, vm
  };
  vm.createContext(sandbox);
  vm.runInContext(harnessFnCode, sandbox);

  // 1. 抓捕情况
  const harness1 = sandbox.createStealHarness({ random: () => 0.05 });
  await harness1.dispatch('yan', ['注册', '庄园主A'], { id: 'QQ:1001', name: '庄园主A' });
  await harness1.dispatch('yan', ['注册', '盗贼B'], { id: 'QQ:1002', name: '盗贼B' });

  const pA = JSON.parse(harness1.ext.storageGet('aff.profile.v1:' + encodeURIComponent('QQ:1001')));
  pA.coins = 50000;
  harness1.ext.storageSet('aff.profile.v1:' + encodeURIComponent('QQ:1001'), JSON.stringify(pA));

  await harness1.dispatch('yan', ['安保', '雇佣', '5'], { id: 'QQ:1001', name: '庄园主A' });
  await harness1.dispatch('yan', ['安保', '自定义', '名称', '超能机甲'], { id: 'QQ:1001', name: '庄园主A' });
  await harness1.dispatch('yan', ['安保', '自定义', '成功', '【抓捕警报】{guard}在{area}活捉了{thief}，罚款{fine}！'], { id: 'QQ:1001', name: '庄园主A' });
  await harness1.dispatch('yan', ['安保', '自定义', '失败', '【警报失效】{thief}突破了{guard}，洗劫了{area}并卷走{loot}！'], { id: 'QQ:1001', name: '庄园主A' });

  await harness1.dispatch('yan', ['农场', '播种', '1', '小麦'], { id: 'QQ:1001', name: '庄园主A' });
  harness1.clock.now += 2 * 3600 * 1000;

  // 偷菜判定 (random 0.05 < 0.40 -> 抓捕成功)
  const stealRes1 = await harness1.dispatch('yan', ['偷菜', '庄园主A'], { id: 'QQ:1002', name: '盗贼B' });
  const text1 = (stealRes1.replies.at(-1) || stealRes1.keyboardReplies.at(-1)).text;
  assert.ok(text1.includes('🚨【警报拉响！偷菜被抓！】'), '应包含偷菜被抓标题');
  assert.ok(text1.includes('【抓捕警报】Lv.5 超能机甲在农田活捉了盗贼B，罚款'), '偷窃公开发言中应包含庄园主自定义的抓捕文案');
  assert.ok(text1.includes('实际罚金：'), '应包含实际罚金说明');

  // 查看庄园主A的动态简报
  const logRes1 = await harness1.dispatch('yan', ['庄园', '动态'], { id: 'QQ:1001', name: '庄园主A' });
  const logText1 = (logRes1.replies.at(-1) || logRes1.keyboardReplies.at(-1)).text;
  assert.ok(logText1.includes('🛡️【防守成功】【抓捕警报】Lv.5 超能机甲在农田活捉了盗贼B'), '庄园战报中应记录自定义成功文案');

  // 2. 逃脱情况 (random 0.95 >= 0.40 -> 偷窃得手)
  const harness2 = sandbox.createStealHarness({ random: () => 0.95 });
  for (const [k, v] of harness1.ext.storage) harness2.ext.storageSet(k, v);
  harness2.clock.now = harness1.clock.now;

  const stealRes2 = await harness2.dispatch('yan', ['偷菜', '庄园主A'], { id: 'QQ:1002', name: '盗贼B' });
  const text2 = (stealRes2.replies.at(-1) || stealRes2.keyboardReplies.at(-1)).text;
  assert.ok(text2.includes('💥【安保防线失守】'), '偷窃公开发言中应包含防线失守标题');
  assert.ok(text2.includes('【警报失效】盗贼B突破了Lv.5 超能机甲，洗劫了农田并卷走优质小麦 × 1！'), '偷窃公开发言中应包含替换了{loot}的自定义失败文案');
  assert.ok(text2.includes('🥷【一键偷菜大获全胜】'), '应包含偷菜结算大获全胜主体');

  // 3. 牧场抓捕与逃脱测试
  await harness1.dispatch('yan', ['牧场', '养殖', '1', '芦花鸡'], { id: 'QQ:1001', name: '庄园主A' });
  harness1.clock.now += 3 * 3600 * 1000;
  const ranchStealRes = await harness1.dispatch('yan', ['偷牧场', '庄园主A'], { id: 'QQ:1002', name: '盗贼B' });
  const ranchText = (ranchStealRes.replies.at(-1) || ranchStealRes.keyboardReplies.at(-1)).text;
  assert.ok(ranchText.includes('🚨【警报拉响！偷牧场被抓！】'), '偷牧场被抓标题应正确');
  assert.ok(ranchText.includes('Lv.5 超能机甲在牧场活捉了盗贼B'), '自定义文案在牧场中应正确替换{area}为牧场');

  // 4. 商业偷租抓捕测试
  const pA2 = JSON.parse(harness1.ext.storageGet('aff.profile.v1:' + encodeURIComponent('QQ:1001')));
  pA2.estate.estate.plots[0].buildingId = 'shop';
  pA2.estate.estate.plots[0].stars = 1;
  pA2.estate.estate.plots[0].lastCollectTime = harness1.clock.now - 5 * 3600 * 1000;
  harness1.ext.storageSet('aff.profile.v1:' + encodeURIComponent('QQ:1001'), JSON.stringify(pA2));

  const rentStealRes = await harness1.dispatch('yan', ['偷租', '庄园主A'], { id: 'QQ:1002', name: '盗贼B' });
  const rentText = (rentStealRes.replies.at(-1) || rentStealRes.keyboardReplies.at(-1)).text;
  assert.ok(rentText.includes('🚨【警报拉响！商业摸金被抓！】'), '商业偷租被抓标题应正确');
  assert.ok(rentText.includes('Lv.5 超能机甲在商业楼市活捉了盗贼B'), '自定义文案在商业楼市中应正确替换{area}');
});
