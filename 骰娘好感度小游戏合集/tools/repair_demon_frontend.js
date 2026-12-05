'use strict';
const fs = require('node:fs'), path = require('node:path');
const file = path.join(__dirname, '../renderer/estate_console.html');
let source = fs.readFileSync(file, 'utf8');
function splice(startText, endText, replacement) {
  const start = source.indexOf(startText), end = source.indexOf(endText, start);
  if (start < 0 || end < 0) throw new Error('前端迁移基准不匹配：' + startText);
  source = source.slice(0, start) + replacement + source.slice(end);
}
splice('    const DEMON_ITEM_NAMES = {', '    async function startSingleWebGame(', `    const DEMON_ITEM_NAMES = {
      '锯子': '🪚 锯子', '手铐': '⛓️ 手铐', '放大镜': '🔍 放大镜', '香烟': '🚬 香烟',
      '红牛': '🥤 红牛', '巧克力': '🍫 巧克力', '花生': '🥜 花生', '邀请函': '💌 邀请函',
      '口红': '💄 口红', '扑克': '🃏 扑克', '转盘': '🎡 转盘', '牛奶': '🥛 牛奶', '金币': '🪙 金币'
    };

`);
splice("      if (!fetchedSuccess && gameType === 'demon') {", '    async function execWebGameAction(', `      if (!fetchedSuccess) showToast('未能连接桌游服务，请检查后端后重试。', 'error');
    }

`);
splice('    async function execWebGameAction(', '    function setupStageCommon(', `    let webActionPending = false;
    async function execWebGameAction(gameType, action, params = {}) {
      if (webActionPending) return;
      webActionPending = true;
      const user = getEffectiveUser();
      const headers = { 'Content-Type': 'application/json' };
      if (currentSession) headers.Authorization = 'Bearer ' + currentSession.token;
      const single = isSingleWebGameActive && singleWebGameType === gameType;
      const controls = document.querySelectorAll('#stage-game-surface button, #stage-action-btns button, #demon-mode-select');
      controls.forEach(button => { button.dataset.wasDisabled = button.disabled ? '1' : '0'; button.disabled = true; });
      try {
        if (!single && !activeStageRoom) return;
        const url = single ? '/api/' + gameType + '/single/action' : '/api/room/action';
        const payload = single ? { playerId: user.id, playerName: user.name, action }
          : { roomId: activeStageRoom.id, actorId: user.id, actorName: user.name, action, stepBots: true };
        const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify({ ...payload, ...params }) });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || data.msg || '操作未执行');
        if (!single && data.room) activeStageRoom = data.room;
        const state = data.state || data[gameType + 'State'];
        if (state && activeStageRoom) {
          activeStageRoom[gameType + 'State'] = state;
          activeStageRoom.logs = state.logs || data.logs || [];
          if (single) singleWebGameState = state;
        }
        renderStageView(activeStageRoom);
        if (!single && state && state.status === 'finished' && currentSession) checkAuth();
      } catch (error) {
        showToast(error.message || '无法连接桌游服务，请稍后重试', 'error');
      } finally {
        webActionPending = false;
        controls.forEach(button => { if (button.isConnected) button.disabled = button.dataset.wasDisabled === '1'; });
      }
    }

`);
splice('    function renderDemonStage(', '    function renderFishingCardStage(', `    function demonActionParams(extra = {}) {
      const target = document.getElementById('demon-target-select');
      return { ...(target ? { targetId: target.value } : {}), ...extra };
    }
    function renderDemonStage(state, isSingle = false) {
      const surface = setupStageCommon(isSingle ? '🔫 恶魔轮盘赌 · 单人练习' : '🔫 恶魔轮盘赌',
        '模式：' + (state.modeKey || '经典') + (isSingle ? ' · 练习不结算资产' : ' · 入场 ' + (state.entryFee ?? 100) + ' 币'),
        isSingle ? '单机练习' : '#' + state.id, state.logs);
      if (!state.players) {
        surface.textContent = '等待房主开始对局或召唤骰娘。';
        document.getElementById('stage-action-btns').innerHTML = '<button onclick="execWebGameAction(\\'demon\\', \\'start\\')">开始对局</button><button onclick="execWebGameAction(\\'demon\\', \\'add_bot\\')">召唤骰娘</button>';
        return;
      }
      const me = state.p1, opp = state.p2, over = state.status === 'finished';
      const disabled = !state.isMyTurn || webActionPending ? 'disabled' : '';
      const user = getEffectiveUser();
      const owner = isSingle || (activeStageRoom && activeStageRoom.hostId === user.id);
      document.getElementById('stage-player-name').textContent = me.name + (me.id ? '（你）' : '');
      document.getElementById('stage-player-hp').textContent = me.hp + '/' + me.maxHp + ' HP';
      document.getElementById('stage-opp-name').textContent = opp.name || '对手';
      document.getElementById('stage-opp-hp').textContent = (opp.hp ?? 0) + '/' + (opp.maxHp ?? 0) + ' HP';
      const esc = escapeHtml;
      const modes = (state.availableModes || []).map(m => '<option value="' + esc(m.key) + '" ' + (m.key === state.modeKey ? 'selected' : '') + '>' + esc(m.key) + ' · x' + m.multiplier + '</option>').join('');
      const targets = state.players.filter(p => p.id !== me.id && p.hp > 0).map(p => '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>').join('');
      const items = (me.items || []).map(item => '<button class="portal-btn" ' + disabled + ' title="' + esc(state.itemDescriptions[item]?.desc || '') + '" onclick="execWebGameAction(\\'demon\\', \\'use_item\\', demonActionParams({item: this.dataset.item, buyItem: document.getElementById(\\'demon-buy-select\\').value}))" data-item="' + esc(item) + '">' + esc(DEMON_ITEM_NAMES[item] || item) + '</button>').join('');
      const buys = Object.keys(state.itemDescriptions || {}).filter(n => n !== '金币').map(n => '<option>' + esc(n) + '</option>').join('');
      surface.innerHTML = '<div style="display:flex;flex-direction:column;gap:12px;width:100%">'
        + '<label>规则子模式 <select id="demon-mode-select" ' + (!isSingle && (!owner || !over) ? 'disabled' : '') + ' onchange="switchDemonMode(this.value)">' + modes + '</select></label>'
        + '<p>' + esc(state.modeDesc) + '</p>'
        + '<div>弹仓 ' + state.shellsCount + ' 发 · 实弹 ' + state.displayLive + ' · 空包 ' + state.displayBlank + '</div>'
        + '<strong>' + esc(state.currentTurn) + '</strong>'
        + (state.sawBuff ? '<div>🪚 当前伤害 +' + (state.damageMod - 1) + '</div>' : '')
        + (state.glassActive ? '<div>🔍 下一发：' + esc(state.glassResult) + '</div>' : '')
        + '<div>' + state.players.map(p => '<div>' + esc(p.name) + (p.isBot ? ' 🤖' : '') + ' · ' + p.hp + '/' + p.maxHp + ' HP · 护符 ' + p.amulets + (p.frozen ? ' ⛓️' : '') + (p.guest ? '（游客，不结算）' : '') + '<br>符文：' + esc(p.runes.join('、') || '无') + '</div>').join('') + '</div>'
        + (targets ? '<label>行动目标 <select id="demon-target-select">' + targets + '</select></label>' : '')
        + '<label>金币兑换 <select id="demon-buy-select">' + buys + '</select></label>'
        + '<div style="display:flex;flex-wrap:wrap;gap:8px">' + (items || '暂无道具；补给按当前子模式执行。') + '</div>'
        + (over ? '<strong>🏁 对局结束：' + esc(state.winner || '无人存活') + '</strong>' : '') + '</div>';
      const buttons = document.getElementById('stage-action-btns');
      buttons.innerHTML = over ? (owner ? '<button onclick="execWebGameAction(\\'demon\\', \\'restart\\')">重新开局</button>' : '')
        : '<button ' + disabled + ' onclick="execWebGameAction(\\'demon\\', \\'shoot\\', {target: \\'self\\'})">🎯 射向自己</button>'
          + '<button ' + disabled + ' onclick="execWebGameAction(\\'demon\\', \\'shoot\\', demonActionParams())">🔫 射向目标</button>'
          + (state.isMyTurn ? '' : '<span>⏳ 等待对方行动</span>')
          + '<button onclick="execWebGameAction(\\'demon\\', \\'step_bots\\')">推进 Bot</button>';
      if (isSingle && !over) buttons.innerHTML += '<button onclick="execWebGameAction(\\'demon\\', \\'restart\\')">重开练习</button>';
    }

`);
// Include the session when starting a practice game, just as when acting.
source = source.replace('const res = await fetch(`/api/${gameType}/single/state?playerId=${encodeURIComponent(user.id)}&playerName=${encodeURIComponent(user.name)}`);',
  'const res = await fetch(`/api/${gameType}/single/state?playerId=${encodeURIComponent(user.id)}&playerName=${encodeURIComponent(user.name)}`, { headers: currentSession ? { Authorization: `Bearer ${currentSession.token}` } : {} });');
fs.writeFileSync(file, source);
const scripts = [...source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]);
for (const code of scripts) new (require('node:vm').Script)(code);
