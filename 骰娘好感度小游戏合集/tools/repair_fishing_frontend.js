'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const file = path.join(__dirname, '../renderer/estate_console.html');
let s = fs.readFileSync(file, 'utf8');
const start = s.indexOf('    function renderFishingCardStage('), end = s.indexOf('    function renderAuctionStage(', start);
if (start < 0 || end < 0) throw new Error('钓鱼牌舞台基准不匹配');
const replacement = `    function fishingDealSelection() {
      const selected = [...document.querySelectorAll('#fishing-deal-piles input:checked')].map(el => Number(el.value));
      const order = document.getElementById('fishing-deal-order').value.split(/[,，\\s]+/).filter(Boolean).map(Number);
      return execWebGameAction('fishingCard', 'deal', { selected, order });
    }
    function fishingSelectCard(index) {
      window.selectedFishingCardIndex = index;
      renderFishingCardStage(singleWebGameState && isSingleWebGameActive ? singleWebGameState : activeStageRoom.fishingCardState, isSingleWebGameActive);
    }
    function renderFishingCardStage(state, isSingle = false) {
      const surface = setupStageCommon('🀄 福建56张象棋钓鱼牌', '第 ' + (state.round || 0) + '/' + (state.totalRounds || 1) + ' 局 · 逆时针行动',
        isSingle ? '单人练习，不结算资产' : '#' + state.id, state.logs);
      const players = state.players || [], me = players.find(p => p.isSelf);
      document.getElementById('stage-player-name').textContent = me?.name || '观战';
      document.getElementById('stage-player-hp').textContent = '累计 ' + (me?.score || 0) + ' 分';
      document.getElementById('stage-opp-name').textContent = state.currentTurn || '等待开局';
      document.getElementById('stage-opp-hp').textContent = '牌堆 ' + (state.deckCount || 0) + ' 张';
      const esc = escapeHtml;
      const buttons = document.getElementById('stage-action-btns');
      if (!players.length) {
        surface.textContent = '等待房主开始四人牌局。';
        buttons.innerHTML = '<button onclick="execWebGameAction(\\'fishingCard\\', \\'start\\')">开始对局并补齐AI</button>';
        return;
      }
      const hand = me?.hand || [];
      if (!hand[window.selectedFishingCardIndex]) window.selectedFishingCardIndex = 0;
      let content = '<p>当前：' + esc(state.currentTurn) + ' · ' + esc(state.phase) + '</p>'
        + '<div>' + players.map(p => '<div>' + esc(p.name) + (p.isBot ? ' 🤖' : '') + ' · 手牌 ' + p.hand.length + ' 张 · 本局 ' + p.roundScore + ' 分 · 累计 ' + p.score + ' 分' + (p.guest ? '（游客）' : '') + '</div>').join('') + '</div>';
      if (state.status === 'dealing') {
        content += '<p>分牌仪式：十份五张牌堆与一份六张定庄牌堆。</p><div>已亮抽：' + state.deal.dealerDraws.map(c => esc(c.text)).join('、') + '</div>';
        if (state.phase === 'choose_piles') content += '<div id="fishing-deal-piles">' + state.deal.piles.map(p => '<label style="display:inline-block;margin:8px"><input type="checkbox" value="' + p.index + '">第 ' + (p.index + 1) + ' 堆 (' + p.count + '张)</label>').join('') + '</div><label>剩余六堆排列 <input id="fishing-deal-order" value="1,2,3,4,5,6"></label>';
      } else {
        content += '<p>公共牌池：' + state.publicPool.map(c => esc(c.text)).join(' · ') + '</p>'
          + '<p>香牌：' + esc(state.scent?.text || '未定') + ' · 牌堆余 ' + state.deckCount + ' 张</p>'
          + '<div style="display:flex;gap:8px;flex-wrap:wrap">' + hand.map((c, i) => '<button style="border:2px solid ' + (i === window.selectedFishingCardIndex ? '#ecc94b' : '#718096') + ';color:' + (c?.color === 'red' ? '#fc8181' : '#e2e8f0') + '" onclick="fishingSelectCard(' + i + ')">' + (i + 1) + '. ' + esc(c?.text || '?') + '</button>').join('') + '</div>';
      }
      if (isSingle) content += '<label>练习局数 <select onchange="execWebGameAction(\\'fishingCard\\', \\'restart\\', {mode: this.value})">'
        + [['single', 1], ['short', 3], ['medium', 6], ['long', 12]].map(([key, n]) => '<option value="' + key + '" ' + (n === state.totalRounds ? 'selected' : '') + '>' + n + ' 局</option>').join('') + '</select></label>';
      surface.innerHTML = '<div style="display:flex;flex-direction:column;gap:12px">' + content + '</div>';
      const disabled = state.isMyTurn ? '' : 'disabled';
      if (state.status === 'dealing') buttons.innerHTML = state.phase === 'dealer_draw'
        ? '<button ' + disabled + ' onclick="execWebGameAction(\\'fishingCard\\', \\'dealer_draw\\')">抽牌定分牌</button>'
        : '<button ' + disabled + ' onclick="fishingDealSelection()">确认四堆与排列</button>';
      else if (state.status === 'round_result') buttons.innerHTML = '<button onclick="execWebGameAction(\\'fishingCard\\', \\'next_round\\')">开始下一局</button>';
      else if (state.status === 'finished') buttons.innerHTML = '<span>🏁 冠军：' + esc(state.winner) + '</span><button onclick="execWebGameAction(\\'fishingCard\\', \\'restart\\')">重新开局</button>';
      else if (state.phase === 'draw') buttons.innerHTML = '<button ' + disabled + ' onclick="execWebGameAction(\\'fishingCard\\', \\'draw\\')">手动摸牌（第二次翻牌）</button>';
      else buttons.innerHTML = '<button ' + disabled + ' onclick="execWebGameAction(\\'fishingCard\\', \\'eat\\', {cardIndex: window.selectedFishingCardIndex})">吃牌</button><button ' + disabled + ' onclick="execWebGameAction(\\'fishingCard\\', \\'discard\\', {cardIndex: window.selectedFishingCardIndex})">弃牌</button>';
      if (!state.isMyTurn && state.status !== 'finished') buttons.innerHTML += '<button onclick="execWebGameAction(\\'fishingCard\\', \\'step_bots\\')">推进AI</button>';
    }

`;
s = s.slice(0, start) + replacement + s.slice(end);
for (const script of s.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) new vm.Script(script[1]);
fs.writeFileSync(file, s);
