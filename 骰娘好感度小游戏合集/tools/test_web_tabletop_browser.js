'use strict';
// Headless browser verification, with an ephemeral server and isolated profiles.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict');
process.env.AFF_ESTATE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-tabletop-browser-'));
const { chromium } = require('C:/Users/11209/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const { server } = require('../renderer/server');
const demon = require('../renderer/demon_engine');
const output = path.join(__dirname, '../tmp/web-tabletop-validation-20261009');
fs.mkdirSync(output, { recursive: true });
async function main() {
  let browser;
  const errors = [];
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    browser = await chromium.launch({ channel: 'msedge', headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    page.on('pageerror', error => errors.push(error.message));
    const base = 'http://127.0.0.1:' + server.address().port;
    await page.goto(base + '/estate/');
 // Turn/action coverage runs without display delays; the feedback browser suite measures the real 1500ms replay separately.
 await page.evaluate(()=>{showBotReplay=async()=>{};});
    await page.getByRole('button', { name: '🎮 暂不登录，直接以访客身份畅玩桌游', exact: true }).click();
    await page.locator('[data-view="view-lobby"]').click();
    let response = page.waitForResponse(r => r.url().includes('/api/demon/single/state') && r.ok());
    await page.getByRole('button', { name: '🔫 恶魔轮盘', exact: true }).click();
    let state = (await (await response).json()).state;
    await page.locator('#demon-mode-select').waitFor();
    assert.equal(await page.locator('#demon-mode-select option').count(), 11);
    for (const mode of Object.keys(demon.DEMON_MODES)) {
      response = page.waitForResponse(r => r.url().includes('/api/demon/single/action'));
      await page.locator('#demon-mode-select').selectOption(mode);
      const result = await (await response).json(); assert.equal(result.ok, true); assert.equal(result.state.modeKey, mode);
    }
    // Install a deterministic rule fixture, then refresh through a real action.
    const game = demon.singleGames.get(state.p1.id);
    game.turn = game.players.findIndex(p => p.id === state.p1.id);
    game.status = 'playing'; game.current().hp = game.current().maxHp;
    game.current().runes = []; game.shells = [0, 1, 1];
    game.current().items = ['放大镜', '锯子', '红牛'];
    response = page.waitForResponse(r => r.url().includes('/api/demon/single/action'));
    await page.getByRole('button', { name: '推进 Bot', exact: true }).click(); await response;
    await page.locator('[data-item="放大镜"]').click();
    await page.getByText('🔍 下一发：空包', { exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: '🎯 射向自己', exact: true }).isEnabled(), true);
    await page.locator('[data-item="锯子"]').click();
    await page.getByText('🪚 当前伤害 +1', { exact: true }).waitFor();
    await page.screenshot({ path: path.join(output, 'demon-source-rules.png'), fullPage: true });
    await page.locator('[data-view="view-lobby"]').click();
    response = page.waitForResponse(r => r.url().includes('/api/fishingCard/single/state') && r.ok());
    await page.locator('select').filter({ has: page.locator('option[value="fishingCard"]') }).first().selectOption('fishingCard');
    await response;
    await page.getByRole('button', { name: '弃牌', exact: true }).click();
    await page.getByRole('button', { name: '手动摸牌（第二次翻牌）', exact: true }).waitFor();
    await page.screenshot({ path: path.join(output, 'fishingcard-manual-draw.png'), fullPage: true });
    await page.getByRole('button', { name: '手动摸牌（第二次翻牌）', exact: true }).click();
    await page.getByRole('button', { name: '弃牌', exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: '弃牌', exact: true }).isEnabled(), true);
    await page.locator('[data-view="view-lobby"]').click();
    await page.getByRole('button', { name: '➕ 创建新房间', exact: true }).click();
    await page.locator('#cr-game').selectOption('fishingCard');
    await page.locator('#cr-mode').selectOption('single');
    await page.waitForFunction(() => document.getElementById('cr-fee').value === '100');
    assert.equal(await page.locator('#cr-max').inputValue(), '4');
    assert.equal(await page.locator('#cr-max').isDisabled(), true);
    response = page.waitForResponse(r => r.url().includes('/api/room/create'));
    await page.getByRole('button', { name: '🚀 立即创建房间', exact: true }).click();
    const created = await (await response).json(); assert.equal(created.ok, true); assert.equal(created.room.entryFee, 100);
    response = page.waitForResponse(r => r.url().includes('/api/room/action'));
    await page.getByRole('button', { name: '开始对局并补齐AI', exact: true }).click(); await response;
    response = page.waitForResponse(r => r.url().includes('/api/room/action'));
    await page.getByRole('button', { name: '抽牌定分牌', exact: true }).click();
    const dealt = await (await response).json(); assert.equal(dealt.ok, true);
    if (dealt.state.phase === 'choose_piles') {
      for (const i of [0, 1, 2, 3]) await page.locator('#fishing-deal-piles input[value="' + i + '"]').check();
      response = page.waitForResponse(r => r.url().includes('/api/room/action'));
      await page.getByRole('button', { name: '确认四堆与排列', exact: true }).click(); assert.equal((await (await response).json()).ok, true);
    }
    await page.getByRole('button', { name: '弃牌', exact: true }).waitFor();
    await page.screenshot({ path: path.join(output, 'fishingcard-multiplayer-deal.png'), fullPage: true });
    assert.deepEqual(errors, []);
    const report = { modes: 11, demonItems: 'magnifying glass and saw preserve player turn', fishingCard: 'discard -> manual draw -> AI turns -> player', multiplayer: 'create room -> four seats -> dealer draw -> select piles -> player turn', pageErrors: errors, output };
    fs.writeFileSync(path.join(output, 'browser-report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report));
  } finally {
    await browser?.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
