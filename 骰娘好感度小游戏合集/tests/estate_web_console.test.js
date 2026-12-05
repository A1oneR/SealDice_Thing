'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
process.env.AFF_ESTATE_DATA_DIR = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'estate-legacy-api-'));

const { server, estateTickets, estateSessions, estateProfiles, executeEstateAction } = require('../renderer/server.js');

// These fixtures emulate reloads of one plugin against the same server. Keep
// its established key, rather than silently accepting a rejected login ticket.
function inheritPluginKey(storage){
  const file=path.join(process.env.AFF_ESTATE_DATA_DIR,'plugin_config.json');
  if(fs.existsSync(file)){
    const key=JSON.parse(fs.readFileSync(file,'utf8')).estatePluginSecret;
    if(key)storage.set('aff.estate.webSecret.v1',key);
  }
}

// Helper to make local HTTP requests to the running server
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

test('庄园与工业 Web 控制台全链路测试：2分钟准入凭证、姓名登录鉴权、免指令建造与双向数据同步', async (t) => {
  // Start server on dynamic port
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  // 1. 验证静态 Web 控制台网页服务
  const pageRes = await httpRequest(server, { method: 'GET', path: '/estate/' });
  assert.equal(pageRes.status, 200, '控制台首页必须返回 HTTP 200');
  assert.ok(pageRes.headers['content-type'].includes('text/html'), '首页响应 Content-Type 必须为 text/html');
  assert.ok(pageRes.body.includes('庄园与工业在线控制台'), '网页中必须包含控制台标题');
  assert.ok(pageRes.body.includes('准入临时密码'), '网页中必须包含临时密码登录框');

  // 2. 模拟玩家从群聊/私聊申请 2 分钟临时登录凭证
  const testPlayer = {
    id: 'test_user_888',
    name: '先驱厂长小李',
    registered: true,
    coins: 50000,
    syncVersion: 1,
    estate: {
      farm: {unlockedPlots:3,plots:[{id:1,cropId:'wheat',plantTime:Date.now()-3600000,matureTime:Date.now()-60000,yield:30,seedCost:15,harvestType:'normal',stolen:0},{id:2,cropId:''},{id:3,cropId:''}]},
      estate: {unlockedPlots:1,plots:[{id:1,buildingId:'apt',stars:0,lastCollectTime:Date.now()-2*3600000,rentStolen:0,buildCost:600}]},
      warehouse: { '铁板': 20 },
      recentLogs: [],
      industry: {
        unlockedMap: { '1,1': true, '2,2': true, '3,2': true, '4,4': true },
        machines: {},
        veinOverrides: {}
      }
    }
  };

  const tempCode = '654321';
  const now = Date.now();
  const expiresAt = now + 120_000; // exactly 2 minutes

  const ticketRes = await httpRequest(server, { method: 'POST', path: '/api/estate/ticket' }, {
    playerId: testPlayer.id,
    playerName: testPlayer.name,
    code: tempCode,
    expiresAt,
    profile: testPlayer
  });

  assert.equal(ticketRes.status, 200, '注册准入凭证必须成功');
  assert.equal(ticketRes.json.ok, true);

  // 3. 登录校验：错误密码拦截
  const wrongCodeRes = await httpRequest(server, { method: 'POST', path: '/api/estate/login' }, {
    name: testPlayer.name,
    code: '999999'
  });
  assert.equal(wrongCodeRes.status, 401, '错误密码必须被 401 拦截');
  assert.ok(wrongCodeRes.json.error.includes('不正确'), '提示密码错误');

  // 4. 登录校验：超时 2 分钟失效拦截
  const expiredTicketName = '过期工友老张';
  await httpRequest(server, { method: 'POST', path: '/api/estate/ticket' }, {
    playerId: 'expired_user',
    playerName: expiredTicketName,
    code: '112233',
    expiresAt: Date.now() - 1000 // 已经过期
  });
  const expiredLoginRes = await httpRequest(server, { method: 'POST', path: '/api/estate/login' }, {
    name: expiredTicketName,
    code: '112233'
  });
  assert.equal(expiredLoginRes.status, 401, '超过 2 分钟时效必须被拦截');
  assert.ok(expiredLoginRes.json.error.includes('2 分钟'), '明确提示超过 2 分钟时效');

  // 5. 登录校验：正确姓名与 2 分钟有效临时密码登录成功
  const loginRes = await httpRequest(server, { method: 'POST', path: '/api/estate/login' }, {
    name: testPlayer.name,
    code: tempCode
  });
  assert.equal(loginRes.status, 200, '凭证在有效期内且密码正确必须登录成功');
  assert.equal(loginRes.json.ok, true);
  assert.ok(loginRes.json.token, '必须签发 Session Token');
  assert.equal(loginRes.json.player.name, testPlayer.name);
  assert.ok(loginRes.json.player.estate.industry.veins, '登录返回的数据必须包含同步的矿产资源分布');
  assert.ok(Object.keys(loginRes.json.player.estate.industry.veins).length > 0, '探明矿脉数量必须大于 0');

  const token = loginRes.json.token;

  // 6. 验证已认证拉取玩家档案（携带自然矿产资源）
  const profileRes = await httpRequest(server, {
    method: 'GET',
    path: `/api/estate/profile?token=${encodeURIComponent(token)}`
  });
  assert.equal(profileRes.status, 200);
  assert.equal(profileRes.json.profile.id, testPlayer.id);
  assert.ok(profileRes.json.profile.estate.industry.veins, '档案接口必须返回同步的矿产资源字典');

  // 7. 网页端操作：免指令建造采矿机（同时测试从 body 携带 token 鉴权，解决无头代理与前端未传 header 导致的401）
  const buildMinerRes = await httpRequest(server, {
    method: 'POST',
    path: '/api/estate/action'
  }, {
    token: token,
    action: 'buildMachine',
    payload: { coord: '2,2', type: 'miner', dir: '>' }
  });
  assert.equal(buildMinerRes.status, 200, '即使 headers 未传 token，通过请求体 body 传 token 也必须鉴权成功并完成建造');
  assert.equal(buildMinerRes.json.ok, true);
  assert.equal(buildMinerRes.json.profile.coins, 50000 - 500, '精准扣除矿机造价 500 游戏币');
  assert.equal(buildMinerRes.json.profile.estate.industry.machines['2,2'].type, 'miner', '地块 2,2 矿机落成');
  assert.ok(buildMinerRes.json.profile.estate.industry.veins, '操作完成后返回的最新 profile 也包含矿脉分布');
  assert.match(buildMinerRes.json.message,/建造成功.*挖矿机/,'建造结果使用原插件回执');

  // 8. 网页端操作：免指令装配熔炼炉配方
  await httpRequest(server, {
    method: 'POST',
    path: '/api/estate/action',
    headers: { 'x-session-token': token }
  }, {
    action: 'buildMachine',
    payload: { coord: '3,2', type: 'smelter', dir: 'v', recipe: 'iron_plate' }
  });

  const setRecipeRes = await httpRequest(server, {
    method: 'POST',
    path: '/api/estate/action',
    headers: { 'x-session-token': token }
  }, {
    action: 'setRecipe',
    payload: { coord: '3,2', recipe: 'steel_ingot' }
  });
  assert.equal(setRecipeRes.status, 200);
  assert.equal(setRecipeRes.json.profile.estate.industry.machines['3,2'].recipe, 'steel_ingot', '配方成功更新为钢锭');

  // 9. 网页端操作：设施升级
  const upgradeRes = await httpRequest(server, {
    method: 'POST',
    path: '/api/estate/action',
    headers: { 'x-session-token': token }
  }, {
    action: 'upgradeMachine',
    payload: { coord: '3,2' }
  });
  assert.equal(upgradeRes.status, 200);
  assert.equal(upgradeRes.json.profile.estate.industry.machines['3,2'].level, 2, '熔炼炉升至 Lv.2');

  // 10. 网页端操作：设施拆除保值退款
  const coinsBeforeDemo = upgradeRes.json.profile.coins;
  const demoRes = await httpRequest(server, {
    method: 'POST',
    path: '/api/estate/action',
    headers: { 'x-session-token': token }
  }, {
    action: 'demolishMachine',
    payload: { coord: '2,2' }
  });
  assert.equal(demoRes.status, 200);
  assert.equal(demoRes.json.profile.coins, coinsBeforeDemo + 500, '拆除采矿机 100% 全额退款 500 游戏币');
  assert.equal(demoRes.json.profile.estate.industry.machines['2,2'], undefined, '设施已安全清理');

  // 11. 网页端操作：空地创生矿脉
  const veinRes = await httpRequest(server, {
    method: 'POST',
    path: '/api/estate/action',
    headers: { 'x-session-token': token }
  }, {
    action: 'createVein',
    payload: { coord: '4,4', type: 'copper_ore', name: '铜矿石' }
  });
  assert.equal(veinRes.status, 200);
  assert.match(veinRes.json.message,/里程碑未解锁/,'原插件科技未解锁不能创生矿脉');
  assert.equal(veinRes.json.profile.estate.industry.veinOverrides['4,4'],undefined);

  // 12. 网页端操作：商业楼市一键收租
  const rentRes = await httpRequest(server, {
    method: 'POST',
    path: '/api/estate/action',
    headers: { 'x-session-token': token }
  }, {
    action: 'collectRent'
  });
  assert.equal(rentRes.status, 200);
  assert.equal(rentRes.json.state.housing.totalAccruedRent, 0, '原房产应计租金领取后清零');
  assert.ok(rentRes.json.message.includes('10'), '两小时公寓租金到账 10 币');

  // 13. 网页端操作：农田一键收获入库
  const farmRes = await httpRequest(server, {
    method: 'POST',
    path: '/api/estate/action',
    headers: { 'x-session-token': token }
  }, {
    action: 'harvestAllFarm'
  });
  assert.equal(farmRes.status, 200);
  assert.equal(farmRes.json.profile.estate.warehouse['优质小麦'], 30, '30 捆优质小麦已自动归仓');

  // 14. 验证双向同步（Sync API）：群聊数据拉取网页端变动
  const syncRes = await httpRequest(server, {
    method: 'GET',
    path: `/api/estate/sync?playerId=${encodeURIComponent(testPlayer.id)}&version=1`,headers:{'x-session-token':token}
  });
  assert.equal(syncRes.status, 200);
  assert.equal(syncRes.json.updated, true, '版本号递增，指示群聊端有待同步数据');
  assert.equal(syncRes.json.profile.estate.warehouse['优质小麦'], 30, '同步得到农场收获成果');
  assert.equal(syncRes.json.profile.estate.industry.machines['3,2'].recipe, 'steel_ingot', '同步得到网页建造与配方');
});

test('插件指令联动：私聊发送【.庄园 网页】与【.工业 网页】下发准入卡片与双向同频更新验证', async (t) => {
  // Start server on dynamic port
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  const addr = server.address();
  const serverBaseUrl = `http://127.0.0.1:${addr.port}`;

  // Load plugin code in sandbox
  const pluginCode = fs.readFileSync(path.join(__dirname, '../骰娘好感度小游戏合集2.js'), 'utf8');
  let testCode = pluginCode.replace(
    /\}\)\(\);\s*$/,
    'globalThis.estateWebTest = { handleIndustry, handleEstate, handleEstateHub, syncProfileFromWebServer, handleEstateWebLogin, emptyIndustryData, emptyEstateData, loadProfile, saveProfile }; })();'
  );

  const storageMap = new Map();
  inheritPluginKey(storageMap);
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
      getStringConfig: (ext, key) => (key === '图片服务地址' ? serverBaseUrl : ''),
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
    fetch,
    Math,
    Date
  };

  const vm = require('node:vm');
  vm.runInNewContext(testCode, sandbox);
  const { handleIndustry, handleEstate, syncProfileFromWebServer, loadProfile, saveProfile } = sandbox.estateWebTest;

  // 1. 设置玩家
  const testUserId = 'chat_user_cmd_test_' + Date.now();
  const testUserName = '阿强厂长_' + Date.now();
  const p = loadProfile(testUserId);
  p.name = testUserName;
  p.registered = true;
  p.coins = 20000;
  p.estate.industry = sandbox.estateWebTest.emptyIndustryData();
  p.estate.industry.unlockedMap['1,1'] = true;
  p.estate.industry.unlockedMap['2,2'] = true;
  saveProfile(p);

  const ctx = { player: { userId: testUserId, name: testUserName }, privilegeLevel: 0 };
  const msg = { message: '' };

  // 2. 在私聊或群聊发送【.工业 网页】
  replies.length = 0;
  await handleIndustry(ctx, msg, ['网页'], p);
  assert.ok(replies.length > 0, '必须下发回复');
  const replyText = replies[0];
  assert.ok(replyText.includes('庄园 Web 控制台 · 准入凭证'), '必须包含准入凭证卡片标题');
  assert.ok(replyText.includes(testUserName), '卡片中必须标明玩家姓名');
  assert.ok(replyText.includes('2 分钟'), '卡片中必须标明 2 分钟有效');
  assert.ok(replyText.includes(`${serverBaseUrl}/estate/`), '卡片中必须包含直达控制台网址');

  // 从回复中提取 6 位临时密码
  const codeMatch = replyText.match(/准入临时密码：([A-Za-z0-9]+)/);
  assert.ok(codeMatch, '必须能提取到准入临时密码');
  const tempPass = codeMatch[1];

  // 3. 在网页端使用姓名与该密码登录
  const webLoginRes = await httpRequest(server, { method: 'POST', path: '/api/estate/login' }, {
    name: testUserName,
    code: tempPass
  });
  assert.equal(webLoginRes.status, 200, '提取的临时密码登录必须成功');
  const token = webLoginRes.json.token;
  assert.ok(token);

  // 4. 在网页端建造一台采矿机
  const webBuildRes = await httpRequest(server, {
    method: 'POST',
    path: '/api/estate/action',
    headers: { 'x-session-token': token }
  }, {
    action: 'buildMachine',
    payload: { coord: '1,1', type: 'miner', dir: '>' }
  });
  assert.equal(webBuildRes.status, 200);
  assert.equal(webBuildRes.json.profile.coins, 20000 - 500);

  // 5. 模拟工友在群聊中输入【.工业】，验证自动同频拉取网页上的建造与扣款
  await handleIndustry(ctx, msg, ['查看'], p);
  const pFresh = loadProfile(testUserId);
  assert.equal(pFresh.coins, 20000 - 500, '群内数据自动同步网页建造扣减的游戏币');
  assert.equal(pFresh.estate.industry.machines['1,1'].type, 'miner', '群内数据自动同步网页落地的采矿机');
});

test('NAT服务器部署适配：配置【Web控制台公网地址】后卡片下发外网映射链接，内部数据同频仍走内网', async (t) => {
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  const addr = server.address();
  const serverBaseUrl = `http://127.0.0.1:${addr.port}`;
  const natPublicUrl = 'http://nat-node1.vps-service.net:28910';

  const pluginCode = fs.readFileSync(path.join(__dirname, '../骰娘好感度小游戏合集2.js'), 'utf8');
  let testCode = pluginCode.replace(
    /\}\)\(\);\s*$/,
    'globalThis.estateWebTest = { handleIndustry, handleEstateWebLogin, emptyIndustryData, loadProfile, saveProfile }; })();'
  );

  const storageMap = new Map();
  inheritPluginKey(storageMap);
  const replies = [];
  const mockSeal = {
    ext: {
      find: () => null,
      new: () => ({ name: 'test', storage: storageMap, storageGet: (k) => storageMap.get(k) || '', storageSet: (k, v) => storageMap.set(k, v), cmdMap: {} }),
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
      getStringConfig: (ext, key) => {
        if (key === '图片服务地址') return serverBaseUrl; // 内网直连
        if (key === 'Web控制台公网地址') return natPublicUrl; // 外网NAT端口
        return '';
      },
      getBoolConfig: () => false,
      getOptionConfig: () => '',
      getTemplateConfig: () => ''
    },
    replyToSender: (ctx, msg, text) => { replies.push(text); },
    replyPerson: (ctx, msg, text) => { replies.push(text); },
    replyGroup: (ctx, msg, text) => { replies.push(text); },
    format: (ctx, text) => text
  };

  const sandbox = { Buffer, seal: mockSeal, console, setTimeout, clearTimeout, fetch, Math, Date };
  const vm = require('node:vm');
  vm.runInNewContext(testCode, sandbox);
  const { handleIndustry, loadProfile, saveProfile } = sandbox.estateWebTest;

  const testUserId = 'nat_user_' + Date.now();
  const testUserName = 'NAT工头_' + Date.now();
  const p = loadProfile(testUserId);
  p.name = testUserName;
  p.registered = true;
  p.coins = 10000;
  p.estate.industry = sandbox.estateWebTest.emptyIndustryData();
  saveProfile(p);

  const ctx = { player: { userId: testUserId, name: testUserName }, privilegeLevel: 0 };
  const msg = { message: '' };

  await handleIndustry(ctx, msg, ['网页'], p);
  assert.ok(replies.length > 0);
  const replyText = replies[0];
  // 必须下发NAT外网映射地址，而非内网地址
  assert.ok(replyText.includes(`${natPublicUrl}/estate/`), '下发的直达链接必须是外网NAT地址');
  const ticket=estateTickets.get(testUserName.toLowerCase());assert.ok(ticket,'The displayed NAT link must have an accepted ticket');
  const loggedIn=await httpRequest(server,{method:'POST',path:'/api/estate/login'},{name:testUserName,code:ticket.code});
  assert.equal(loggedIn.status,200);assert.equal(loggedIn.json.player.id,testUserId);
  assert.ok(!replyText.includes(`${serverBaseUrl}/estate/`), '下发的直达链接不能是内网IP');
});

test('Web 控制台UI升级：物资顶层渲染、实时工况诊断、WASD快捷键、全25种官方配方与地块解锁防误判验证', async () => {
  const htmlPath = path.join(__dirname, '../renderer/estate_console.html');
  const htmlContent = fs.readFileSync(htmlPath, 'utf8');

  // 1. 验证快捷键与方向指示
  assert.ok(htmlContent.includes('▲ 上 (W/↑)'), '必须包含上方向 WASD 快捷键提示');
  assert.ok(htmlContent.includes('▼ 下 (S/↓)'), '必须包含下方向 WASD 快捷键提示');
  assert.ok(htmlContent.includes('◄ 左 (A/←)'), '必须包含左方向 WASD 快捷键提示');
  assert.ok(htmlContent.includes('► 右 (D/→)'), '必须包含右方向 WASD 快捷键提示');
  assert.ok(htmlContent.includes("setDirection('^')"), '必须包含W/ArrowUp按键绑定');
  assert.ok(htmlContent.includes("setDirection('v')"), '必须包含S/ArrowDown按键绑定');
  assert.ok(htmlContent.includes("setDirection('<')"), '必须包含A/ArrowLeft按键绑定');
  assert.ok(htmlContent.includes("setDirection('>')"), '必须包含D/ArrowRight按键绑定');

  // 2. 验证全 25 种官方配方预设
  const expectedRecipes = [
    'iron_plate', 'copper_plate', 'steel_ingot', 'plastic', 'glass', 'titanium_alloy', 'enriched_uranium',
    'iron_gear', 'copper_wire', 'green_circuit', 'engine_unit', 'solar_cell', 'battery', 'concrete',
    'red_circuit', 'electric_engine', 'construction_robot', 'logistic_robot', 'uranium_fuel_cell',
    'fiber_optic', 'blue_circuit', 'quantum_cpu', 'fusion_reactor_core', 'antimatter_capsule',
    'dyson_sphere_component'
  ];
  assert.equal(expectedRecipes.length, 25, '官方配方总数应为25种');
  expectedRecipes.forEach(rId => {
    assert.ok(htmlContent.includes(`value="${rId}"`), `默认配方选择器中必须包含配方 ${rId}`);
    assert.ok(htmlContent.includes(`id: '${rId}'`), `JS RECIPES 数组中必须包含配方 ${rId}`);
  });

  // 3. 验证实时工况诊断与物料链路面板
  assert.ok(htmlContent.includes('id="diag-box"'), '必须包含产线工况与拓扑诊断容器');
  assert.ok(htmlContent.includes('id="diag-list"'), '必须包含诊断条目列表');
  assert.ok(htmlContent.includes('id="routes-box"'), '必须包含物料链路容器');
  assert.ok(htmlContent.includes('id="routes-list"'), '必须包含物料流通巡航链路列表');
  assert.ok(htmlContent.includes('function updateDiagnosticsUI()'), '必须包含 updateDiagnosticsUI 函数');

  // 4. 验证物料粒子渲染通道层级：Pass 4 浮于 Pass 3 机器之上
  const pass3Idx = htmlContent.indexOf('Pass 3: Machine Layer');
  const pass4Idx = htmlContent.indexOf('Pass 4: Floating Cargo Packets & Traveling Materials');
  const pass5Idx = htmlContent.indexOf('Pass 5: Hover & Selection Highlighting');
  assert.ok(pass3Idx > 0, '必须包含 Pass 3 机器层');
  assert.ok(pass4Idx > 0, '必须包含 Pass 4 浮空物资层');
  assert.ok(pass5Idx > 0, '必须包含 Pass 5 高亮选中层');
  assert.ok(pass4Idx > pass3Idx, 'Pass 4 浮空物资层必须在 Pass 3 机器层之后绘制（浮在设施之上）');
  assert.ok(pass5Idx > pass4Idx, 'Pass 5 框选层必须在 Pass 4 之后绘制');

  // 5. 验证地块解锁防误判机制 (isTileUnlocked)
  assert.ok(htmlContent.includes('function isTileUnlocked('), '控制台必须提供 isTileUnlocked 兜底判断函数');
  assert.ok(htmlContent.includes('x >= 1 && x <= 10 && y >= 1 && y <= 10'), '10x10初始领地必须默认已解锁');

  // 6. 验证 server.js 中的对应渲染逻辑
  const serverPath = path.join(__dirname, '../renderer/server.js');
  const serverContent = fs.readFileSync(serverPath, 'utf8');
  assert.ok(serverContent.includes('drawContinuousPipelineTracks'), 'server.js 必须包含管道轨道绘制函数');
  assert.ok(serverContent.includes('drawContinuousPipelineCargoPackets'), 'server.js 必须包含浮空物料绘制函数');
  const srvPass3Idx = serverContent.indexOf('// Pass 3: Machine Rendering Layer');
  const srvPass4Idx = serverContent.indexOf('// Pass 4: Continuous Pipeline Floating Cargo Packets');
  assert.ok(srvPass3Idx > 0 && srvPass4Idx > 0, 'server.js 必须分离机器层与顶层物料层');
  assert.ok(srvPass4Idx > srvPass3Idx, 'server.js 中物料层必须在机器层之后绘制');
});


