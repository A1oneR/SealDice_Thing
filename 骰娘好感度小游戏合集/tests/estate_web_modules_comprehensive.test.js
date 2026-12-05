'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
process.env.AFF_ESTATE_DATA_DIR = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'estate-module-test-'));

const { server, estateSessions, estateProfiles, executeEstateAction } = require('../renderer/server.js');

function httpRequest(serverInstance, options, postData) {
  return new Promise((resolve, reject) => {
    const addr = serverInstance.address();
    const opt = Object.assign({
      host: '127.0.0.1',
      port: addr.port,
      headers: {}
    }, options);

    if (postData) {
      if (typeof postData === 'object') {
        postData = JSON.stringify(postData);
        opt.headers['Content-Type'] = 'application/json';
      }
      opt.headers['Content-Length'] = Buffer.byteLength(postData);
    }

    const req = http.request(opt, (res) => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(body); } catch (_) {}
        resolve({ status: res.statusCode, headers: res.headers, body, json });
      });
    });
    req.on('error', reject);
    if (postData) req.write(postData);
    req.end();
  });
}

test('Web 控制台视图层与CSS排版校验：消除界面挤压与穿透、修复.toast未闭合', async () => {
  const htmlPath = path.resolve(__dirname, '../renderer/estate_console.html');
  const html = fs.readFileSync(htmlPath, 'utf8');

  // 1. Verify CSS .toast rule is properly closed
  assert.ok(!html.includes('border-radius: 6px;\n    /* Full Viewport'), '.toast 样式规则必须正确以括号闭合，不可出现未闭合导致后续样式失效');
  assert.ok(html.includes('#view-lobby.active {'), '必须定义 #view-lobby.active 的独立flex布局规则');
  assert.ok(html.includes('#view-stage.active {'), '必须定义 #view-stage.active 的独立flex布局规则');

  // 2. Verify all non-hub views have display: none inline to avoid startup bleed
  assert.ok(html.includes('id="view-warehouse" class="view-content full-pane" style="display: none;"'), 'view-warehouse 必须默认隐藏');
  assert.ok(html.includes('id="view-logs" class="view-content full-pane" style="display: none;"'), 'view-logs 必须默认隐藏');
  assert.ok(html.includes('id="view-lobby" class="view-content" style="padding: 0; display: none;"'), 'view-lobby 必须默认隐藏且不带full-pane类挤压');
  assert.ok(html.includes('id="view-stage" class="view-content" style="padding: 0; display: none;"'), 'view-stage 必须默认隐藏');
  assert.ok(html.includes('id="view-exchange" class="view-content full-scroll-pane" style="display: none;"'), 'view-exchange 必须默认隐藏');
  assert.ok(html.includes('id="view-dex" class="view-content full-scroll-pane" style="display: none;"'), 'view-dex 必须默认隐藏');
  assert.ok(html.includes('id="view-fut-club" class="view-content full-scroll-pane" style="display: none;"'), 'view-fut-club 必须默认隐藏');
});

test('个人全息中枢与多系统底层互通测试：农牧庄园、商业楼市、金融证券、万物图鉴、FUT俱乐部与房间系统', async (t) => {
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  const testPlayerId = 'test_user_master_99';
  const testToken = 'token_test_master_99';

  // Seed profile
  estateProfiles.set(testPlayerId, {
    id: testPlayerId,
    name: '星际探险家',
    coins: 500000,
    affection: 850,
    estate: {
      landLevel: 6,
      farms: [],
      ranches: [],
      houses: [],
      warehouse: {},
      recentLogs: [],
      pendingRent: 0
    }
  });

  estateSessions.set(testToken, {
    token: testToken,
    playerId: testPlayerId,
    playerName: '星际探险家',
    createdAt: Date.now(),
    expiresAt: Date.now() + 86400000
  });

  // 1. 测试个人中枢数据同步接口 (/api/profile/full)
  const fullRes = await httpRequest(server, {
    method: 'GET',
    path: '/api/profile/full',
    headers: { 'Authorization': `Bearer ${testToken}` }
  });
  assert.equal(fullRes.status, 200);
  assert.ok(fullRes.json && fullRes.json.ok);
  const prof = fullRes.json.profile;
  assert.equal(prof.name, '星际探险家');
  assert.ok(prof.exchange && prof.exchange.stocks, '个人档案中必须自动注入证券数据');
  assert.ok(prof.stats && prof.stats.demon, '个人档案中必须注入桌游战绩');
  assert.ok(prof.fut && prof.fut.players && prof.fut.players.length > 0, '个人档案中必须联动注入真实FUT卡牌数据');

  // 2. 测试农牧庄园动作联通 (开垦、播种、施肥、圈舍、引种、投喂、收获)
  const cultRes = await executeEstateAction(testPlayerId, 'cultivateFarm');
  assert.ok(cultRes.message.includes('开垦成功'));

  const plantRes = await executeEstateAction(testPlayerId, 'plantCrop', { slot: 0, crop: 'corn' });
  assert.ok(plantRes.message.includes('播种成功'));

  const liveProf = estateProfiles.get(testPlayerId);
  liveProf.estate.rental.inventory.fertilizer = 1;
  const fertRes = await executeEstateAction(testPlayerId, 'fertilizeFarm', { slot: 0 });
  assert.ok(fertRes.message.includes('已加速'));
  const premature = await executeEstateAction(testPlayerId,'harvestFarmSlot',{slot:0});
  assert.equal(premature.profile.estate.warehouse['金黄甜玉米'],undefined,'未成熟不允许抢收');
  liveProf.estate.farm.plots[0].matureTime=Date.now()-1;

  const hSlotRes = await executeEstateAction(testPlayerId, 'harvestFarmSlot', { slot: 0 });
  assert.ok(hSlotRes.message.includes('收获成功'));
  assert.ok(liveProf.estate.warehouse['金黄甜玉米'] > 0, '收获后原作物必须存入仓库');

  const bRanchRes = await executeEstateAction(testPlayerId, 'buildRanch');
  assert.ok(bRanchRes.message.includes('扩建成功'));

  const bLiveRes = await executeEstateAction(testPlayerId, 'buyLivestock', { slot: 0, type: 'dairy_cow' });
  assert.ok(bLiveRes.message.includes('养殖成功'));

  liveProf.estate.rental.inventory.feed=1;
  const feedRes = await executeEstateAction(testPlayerId, 'feedLivestock', { slot: 0 });
  assert.ok(feedRes.message.includes('已加速'));
  assert.equal(liveProf.estate.warehouse['纯正高钙鲜牛奶'],undefined,'投喂不会跳过成熟时间');
  liveProf.estate.ranch.pens[0].matureTime=Date.now()-1;
  await executeEstateAction(testPlayerId,'harvestRanchSlot',{slot:0});
  assert.ok(liveProf.estate.warehouse['纯正高钙鲜牛奶']>0);

  // 3. 测试商业楼市购房与收租
  const buyHouseRes = await executeEstateAction(testPlayerId, 'buyHouse', { type: 'apt' });
  assert.ok(buyHouseRes.message.includes('地产落成'));
  assert.equal(buyHouseRes.state.housing.totalAccruedRent,0,'新公寓无即刻赠送租金');
  liveProf.estate.estate.plots[0].lastCollectTime=Date.now()-2*3600000;

  const rentRes = await executeEstateAction(testPlayerId, 'collectRent');
  assert.ok(rentRes.message.includes('收租大获全胜'));
  assert.equal(rentRes.state.housing.totalAccruedRent, 0, '一键收租后待收租金归零');

  // 4. 测试金融证券股票买卖与外汇杠杆操盘
  const buyStockRes = await executeEstateAction(testPlayerId, 'buyStock', { symbol: '6001', shares: 100 });
  assert.equal(buyStockRes.profile.exchange.stocks['6001'].shares,100);

  const sellStockRes = await executeEstateAction(testPlayerId, 'sellStock', { symbol: '6001', shares: 50 });
  assert.equal(sellStockRes.profile.exchange.stocks['6001'].shares,50);

  const openFxRes = await executeEstateAction(testPlayerId, 'openForex', { pair: 'MUC/ARK', direction: 'long', margin: 1000,leverage:10 });
  assert.equal(openFxRes.profile.exchange.positions.length,1);
  const fxId = liveProf.exchange.positions[0].id;

  const closeFxRes = await executeEstateAction(testPlayerId, 'closeForex', { id: fxId });
  assert.equal(closeFxRes.profile.exchange.positions.length,0);

  // 5. 测试 FUT 俱乐部开包、阵型切换与庄园牛肉补给
  const packRes = executeEstateAction(testPlayerId, 'futOpenPack', { pack: 'gold' });
  assert.ok(packRes.message.includes('恭喜开出'));
  assert.ok(packRes.card && packRes.card.name, '开包必须返回真实球员卡信息');

  const formRes = executeEstateAction(testPlayerId, 'futSetFormation', { formation: '3-5-2' });
  assert.ok(formRes.message.includes('战术阵型已调整为') || formRes.message.includes('3-5-2'));
  assert.equal(liveProf.fut.formation, '3-5-2');

  // The legacy FUT endpoint still accepts its own material names. Its canonical
  // farm-product adapter is a later phase; this fixture only checks that endpoint.
  liveProf.estate.warehouse['小麦']=2;
  const repRes = executeEstateAction(testPlayerId, 'futReplenish');
  assert.ok(repRes.message.includes('恢复至 100%') || repRes.message.includes('已消耗'));
  assert.equal(liveProf.fut.stamina, 100);

  // 6. 测试桌游房间创建与密码免阻断进入
  const createRoomRes = await httpRequest(server, {
    method: 'POST',
    path: '/api/room/create',
    headers: { 'Authorization': `Bearer ${testToken}` }
  }, {
    title: '恶魔对决测试房',
    gameType: 'demon',
    gameMode: '道具模式',
    entryFee: 100,
    maxPlayers: 2,
    password: 'secret_pin_code',
    hostId: testPlayerId,
    hostName: '星际探险家'
  });
  assert.equal(createRoomRes.status, 200);
  assert.ok(createRoomRes.json && createRoomRes.json.ok);
  const roomId = createRoomRes.json.room.id;

  // 房主以同一 playerId 加入加密房间（即使没填密码）也不应被403阻断
  const joinRes = await httpRequest(server, {
    method: 'POST',
    path: '/api/room/join',
    headers: { 'Authorization': `Bearer ${testToken}` }
  }, {
    roomId,
    role: 'player'
  });
  assert.equal(joinRes.status, 200, '房主进入自己创建的房间必须允许准入，不能返回 403 密码错误');
  assert.ok(joinRes.json && joinRes.json.ok);
});
