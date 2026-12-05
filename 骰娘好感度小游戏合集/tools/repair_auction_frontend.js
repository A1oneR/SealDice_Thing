'use strict';
const fs = require('node:fs'), path = require('node:path');
const engine = require('../renderer/auction_engine');
const file = path.join(__dirname, '../renderer/estate_console.html');
let source = fs.readFileSync(file, 'utf8');
const start = source.indexOf('    function renderAuctionStage('), end = source.indexOf('    function renderDmdStage(', start);
if (start < 0 || end < 0) throw new Error('找不到竞拍页面边界');
const ui = String.raw`    const AUCTION_WEB_CATALOGUE = __CATALOGUE__;
    function auctionOptions(list, current) {
      return list.map(a => '<option value="' + escapeHtml(a.name) + '" ' + (a.name === current ? 'selected' : '') + '>' + escapeHtml(a.name + (a.skill ? ' · ' + a.skill : '')) + '</option>').join('');
    }
    function restartAuctionPractice() {
      return execWebGameAction('auction', 'restart', { assistant: document.getElementById('auction-assistant').value, venue: document.getElementById('auction-venue').value });
    }
    function renderAuctionStage(state, isSingle = false) {
      const over = state.status === 'finished', waiting = !state.cells, esc = escapeHtml;
      const surface = setupStageCommon('📦 竞拍之王 · 12×10战争迷雾',
        waiting ? '等待开局 · 至少三位Bot' : '第 ' + state.round + '/5 轮' + (state.round > 5 ? '（同价加赛）' : '') + ' · 1游戏币=10000竞拍币',
        isSingle ? '单人练习，不结算资产' : '#' + state.id, state.logs || []);
      const user = getEffectiveUser(), owner = isSingle || activeStageRoom?.hostId === user.id;
      const players = state.players || [], me = players.find(p => p.isViewer || p.id === user.id);
      document.getElementById('stage-player-name').textContent = me?.name || '观战';
      document.getElementById('stage-player-hp').textContent = '自己的暗标 ' + (state.ownBid || 0);
      document.getElementById('stage-opp-name').textContent = state.marketHeat || '等待';
      document.getElementById('stage-opp-hp').textContent = state.spread || '金额保密';
      const buttons = document.getElementById('stage-action-btns');
      const assistant = state.assistant?.name || me?.assistant || activeStageRoom?.auctionAssistant || '加布里埃拉';
      const venue = state.selectedVenue || activeStageRoom?.gameMode || '新手仓';
      const choices = '<label>助手 <select id="auction-assistant">' + auctionOptions(AUCTION_WEB_CATALOGUE.assistants, assistant) + '</select></label>'
        + '<label>场地 <select id="auction-venue">' + auctionOptions(AUCTION_WEB_CATALOGUE.venues, venue) + '</select></label>';
      if (waiting) {
        surface.innerHTML = '<div>' + choices + '<p>最多五位真人、八个席位；开局自动补足三位Bot。入场免费，出价时锁定游戏币。</p>'
          + players.map(p => '<p>' + esc(p.name) + (p.isBot ? ' 🤖' : '') + ' · 助手 ' + esc(p.assistant || '待选择') + '</p>').join('') + '</div>';
        buttons.innerHTML = '<button onclick="execWebGameAction(\'auction\', \'select_assistant\', {assistant: document.getElementById(\'auction-assistant\').value})">选择我的助手</button>'
          + (owner ? '<button onclick="execWebGameAction(\'auction\', \'start\', {assistant: document.getElementById(\'auction-assistant\').value, venue: document.getElementById(\'auction-venue\').value})">开始竞拍并补齐Bot</button>' : '等待房主开始');
        return;
      }
      const active = state.ownActive && !over, disable = active ? '' : 'disabled';
      const report = state.assistantReport;
      const colors = ['#8296a8','#5aae78','#63b3ed','#b794f4','#ecc94b'];
      let content = '<div style="display:flex;flex-direction:column;gap:10px;width:100%">'
        + '<p>' + esc(state.container?.theme || '') + ' · ' + esc(state.container?.clue || '') + '</p>'
        + '<p>已探索 ' + state.exploredCount + '/120 格 · 本轮个人探索 ' + (state.personalExploreUsed ? '已用' : '可用') + ' · ' + esc(state.publicIntel) + '</p>'
        + '<p>报价位于' + esc(state.playerBand) + ' · 市场' + esc(state.marketHeat) + ' · ' + esc(state.spread) + ' · 最低估价 ' + state.minimumEstimate + ' 竞拍币</p>'
        + '<div style="display:grid;grid-template-columns:repeat(12,minmax(22px,1fr));gap:3px;max-width:660px;width:100%">'
        + state.cells.map(c => '<button ' + (!active || state.personalExploreUsed || c.revealed ? 'disabled' : '') + ' title="' + esc(c.label + ' · ' + (c.revealed ? c.occupied ? c.rarityName : '空格' : '迷雾')) + '" style="min-width:0;padding:5px 1px;background:' + (c.revealed ? c.occupied ? colors[c.rarity] : '#202b36' : '#091521') + ';color:white" onclick="execWebGameAction(\'auction\', \'explore\', {cell: this.dataset.cell})" data-cell="' + c.label + '">' + c.label + '</button>').join('') + '</div>'
        + '<p>助手：' + esc(assistant) + ' · ' + esc(state.assistant?.description || '') + '</p>'
        + (report ? '<div>' + esc(report.summary) + '<br>' + (report.stats || []).map(s => esc(s.label) + ' ' + s.value).join(' · ') + (report.valuation ? '<br>' + esc(report.valuation.label) + ' ' + report.valuation.low + '—' + report.valuation.high + ' 竞拍币（' + esc(report.valuation.confidence) + '）' : '') + '</div>' : '')
        + '<p>' + esc(state.intel || '') + '</p><label>工具目标坐标 <input id="auction-tool-cell" value="A1" maxlength="3" style="width:70px"></label><div>'
        + state.tools.map(t => '<button ' + disable + ' title="' + esc(t.description) + '" data-tool="' + esc(t.name) + '" onclick="execWebGameAction(\'auction\', \'use_tool\', {tool: this.dataset.tool, cell: document.getElementById(\'auction-tool-cell\').value})">' + esc(t.name) + '</button>').join('') + '</div>'
        + '<div>' + players.map(p => '<p>' + esc(p.name) + (p.isBot ? ' 🤖' : '') + (p.isGuest ? '（游客）' : '') + ' · ' + esc(p.status) + ' · 五轮名次 ' + p.rankHistory.map(r => r || '—').join('/') + '</p>').join('') + '</div>'
        + '<p>' + state.feedback.map(esc).join('<br>') + '</p>'
        + '<div>' + state.items.map(i => '<p>' + esc(i.rarityName + ' · ' + i.name + ' · ' + i.condition + ' · ' + i.authenticity) + (over ? ' · ' + i.value + '竞拍币' : '') + '</p>').join('') + '</div>';
      if (over) content += '<strong>🏁 ' + (state.sold ? esc(state.winnerName) + ' 成交 ' + state.winningBid + ' · 出售 ' + state.saleValue + ' · 利润 ' + state.profit + '竞拍币' : '流拍，托管已退回') + '</strong>';
      else content += '<label>我的暗标（竞拍币）<input id="auction-bid" type="number" min="10000" step="10000" value="' + (state.ownBid || 10000) + '"></label>'
        + '<p>可锁定预算 ' + state.budget + '竞拍币 · 已托管 ' + state.ownHeldCoins + '游戏币 · ' + (state.autoConfirm ? '单机出价自动确认本轮' : '调整后请确认；结算前可撤回确认') + '</p>';
      if (isSingle) content += choices;
      surface.innerHTML = content + '</div>';
      buttons.innerHTML = over ? (owner ? '<button onclick="' + (isSingle ? 'restartAuctionPractice()' : "execWebGameAction('auction', 'restart')") + '">再来一箱</button>' : '')
        : '<button ' + (!active || state.ownConfirmed ? 'disabled' : '') + ' onclick="execWebGameAction(\'auction\', \'bid\', {amount: Number(document.getElementById(\'auction-bid\').value)})">提交我的暗标</button>'
          + (state.autoConfirm ? '' : '<button ' + (!active || state.ownConfirmed || !state.ownBid ? 'disabled' : '') + ' onclick="execWebGameAction(\'auction\', \'confirm\')">确认本轮暗标</button><button ' + (!active || !state.ownConfirmed ? 'disabled' : '') + ' onclick="execWebGameAction(\'auction\', \'withdraw\')">撤回确认</button>')
          + '<button ' + (!active || state.ownConfirmed ? 'disabled' : '') + ' onclick="execWebGameAction(\'auction\', \'pass\')">放弃本箱并退款</button>'
          + '<button ' + (!active || state.assistant?.used ? 'disabled' : '') + ' onclick="execWebGameAction(\'auction\', \'use_skill\')">发动助手技能</button>';
      if (isSingle && !over) buttons.innerHTML += '<button onclick="restartAuctionPractice()">按所选助手和场地重开练习</button>';
    }

`;
source = source.slice(0, start) + ui.replace('__CATALOGUE__', JSON.stringify({ assistants: engine.assistants, venues: engine.venues })) + source.slice(end);
source = source.replace("feeInput.readOnly = g === 'demon' || g === 'fishingCard';", "feeInput.readOnly = ['demon','fishingCard','auction'].includes(g);");
source = source.replace("} else if (g === 'fishingCard') feeInput.value = 100;", "} else if (g === 'fishingCard') feeInput.value = 100; else if (g === 'auction') feeInput.value = 0;");
source = source.replace("else if (g === 'auction') { modeInput.innerHTML = '<option value=\"120格迷雾探查\" selected>120格迷雾探查 (5轮暗标)</option>'; maxInput.value = '6'; }", "else if (g === 'auction') { modeInput.innerHTML = auctionOptions(AUCTION_WEB_CATALOGUE.venues, '新手仓'); maxInput.value = '8'; }");
fs.writeFileSync(file, source);
