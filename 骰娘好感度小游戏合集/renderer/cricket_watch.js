'use strict';

(() => {
  const params = new URLSearchParams(location.search);
  const id = params.get('id');
  const requestedRound = params.get('round');
  const byId = name => document.getElementById(name);
  const canvas = byId('arena');
  const ctx = canvas.getContext('2d');
  const terrainCtx = byId('arenaTerrain').getContext('2d', { alpha: false });
  const TOKEN_KEY = 'sealdice_estate_token';
  const boardLayout = (data = state) => {
    const w = data?.width || 14;
    const h = data?.height || 8;
    const cell = Math.floor(Math.min(840 / w, 480 / h));
    const ox = Math.floor((840 - w * cell) / 2);
    const oy = Math.floor((480 - h * cell) / 2);
    return { w, h, cell, ox, oy };
  };
  const PAINT_INTERVAL = 1000 / 30;
  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const colors = { red: '#ff6b6b', blue: '#57c1ff' };
  const arenaPalettes = {
    'rlyeh-pillars': { floorA: '#0b1018', floorB: '#0f1620', grid: '#1c2635', wall: '#283546', wallEdge: '#3e536b', ley: '#4cc9a0' },
    'carcosa-mirror': { floorA: '#110e18', floorB: '#161221', grid: '#28203a', wall: '#382c4f', wallEdge: '#f0b857', ley: '#f0b857' },
    'kadath-frost': { floorA: '#0a121b', floorB: '#0f1a26', grid: '#1b2c3d', wall: '#274159', wallEdge: '#6dc8ff', ley: '#6dc8ff' },
    'yuggoth-spire': { floorA: '#100d17', floorB: '#161121', grid: '#271e38', wall: '#382952', wallEdge: '#b98cff', ley: '#b98cff' },
    'tindalos-angles': { floorA: '#130b11', floorB: '#1a0f18', grid: '#311d2b', wall: '#46283d', wallEdge: '#ff7a8a', ley: '#ff7a8a' },
    'ulthar-sanctuary': { floorA: '#0a1214', floorB: '#0e191c', grid: '#1b2e33', wall: '#28424a', wallEdge: '#69e2b0', ley: '#69e2b0' },
    'cthugha-forge': { floorA: '#140c0a', floorB: '#1b110d', grid: '#332018', wall: '#4a2e22', wallEdge: '#ff944d', ley: '#ff944d' },
    'azathoth-court': { floorA: '#0f0b17', floorB: '#161022', grid: '#2b1e3f', wall: '#3e2c5c', ley: '#c78cff', wallEdge: '#c78cff' },
    'innsmouth-reef': { floorA: '#091315', floorB: '#0d1b1e', grid: '#172d32', wall: '#223e44', wallEdge: '#5de0c8', ley: '#5de0c8' }
  };
  const phases = {
    registration: '淘汰赛报名中',
    betting: '竞猜下注中',
    battle: '激战进行中',
    intermission: '下轮筹备中',
    finished: '赛事已结算',
    cancelled: '赛事已取消'
  };

  let state = null;
  let viewedRoundId = null;
  let roundRequest = 0;
  let source = null;
  let healthTimer = null;
  let pollTimer = null;
  let polling = false;
  let rafId = 0;
  let nextPaintAt = 0;
  let frameAt = 0;
  let moving = false;
  let terrainRound;
  let previousUnits = new Map();
  let ghostHp = new Map();
  let unitCards = new Map();
  let roundTabsKey, replaysKey, rankingKey, betDockKey;
  let seenRound = null;
  let renderedSettlementRound = null;
  let monsterStatsData = null;
  let funBoardsData = null;
  let monsterSortField = 'rating';
  let monsterSortAsc = false;
  let monsterOnlyPlayed = true;
  let monsterSearch = '';
  const expandedMonsters = new Set();
  let funBoardCat = 'all';
  let renderedCombatRound = null;
  let seenTick = 0;
  let streamOpenedAt = 0;
  let lastStreamMessage = 0;
  let warnings = [];
  let beams = [];
  let floaters = [];
  let flashes = new Map();
  let webSession = { token: '', player: null, authorized: false };
  let personalCricketRequest = 0;
  let actionBusy = false;

  const isEnded = () => ['finished', 'cancelled'].includes(state?.phase);
  const sideLabel = s => s === 'red' ? '红方' : '蓝方';
  const genReqId = () => 'web_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);

  function setText(el, text) {
    if (el && el.textContent !== text) el.textContent = text;
  }

  function showFeedback(el, msg, kind = '') {
    if (!el) return;
    if (!msg) { el.hidden = true; el.textContent = ''; el.className = 'feedback'; return; }
    el.hidden = false;
    el.textContent = msg;
    el.className = 'feedback' + (kind ? ' ' + kind : '');
  }

  function updateConnection(text, live) {
    setText(byId('connText'), text);
    const pill = byId('connection');
    const statusClass='pill ' + (live ? 'pill-live' : 'pill-warn');
    if (pill.className!==statusClass) pill.className=statusClass;
    const dot = pill.querySelector('.dot');
    if (dot) dot.classList.toggle('pulsing', !!live && !isEnded());
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, w, h, radius);
      return;
    }
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function ensureDrawLoop() {
    if (!rafId && !document.hidden) rafId = requestAnimationFrame(draw);
  }

  function getStoredToken() {
    try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (_) { return ''; }
  }

  function setStoredToken(token) {
    try {
      if (token) localStorage.setItem(TOKEN_KEY, token);
      else localStorage.removeItem(TOKEN_KEY);
    } catch (_) {}
  }

  async function refreshWebSession() {
    const token = getStoredToken();
    webSession.token = token;
    if (!token || !/^[a-f0-9]{24}$/.test(id || '')) {
      webSession = { token: '', player: null, authorized: false };
      renderAuthControls();
      return;
    }
    try {
      const res = await fetch('/api/cricket/web/me?' + new URLSearchParams({ id }), {
        headers: { 'x-session-token': token },
        cache: 'no-store'
      });
      if (res.status === 401) {
        setStoredToken('');
        webSession = { token: '', player: null, authorized: false };
      } else {
        const data = await res.json();
        if (data.ok) {
          webSession = { token, player: data.player, authorized: !!data.authorized };
          if (data.match && state) {
            state.my = data.match.my;
          }
        }
      }
    } catch (_) {}
    renderAuthControls();
  }

  function renderAuthControls() {
    const loggedIn = !!webSession.player;
    byId('coinBadge').hidden = !loggedIn;
    byId('playerNamePill').hidden = !loggedIn;
    byId('logoutBtn').hidden = !loggedIn;
    byId('toggleLoginBtn').hidden = loggedIn;
    if (loggedIn) {
      setText(byId('playerCoins'), Number(webSession.player.coins || 0).toLocaleString('zh-CN'));
      setText(byId('playerNamePill'), webSession.player.name || '庄园主');
      byId('loginPanel').hidden = true;
    }
    renderBetDock();
  }

  function setPersonalCricketOpen(open) {
    byId('personalCricketPanel').hidden = !open;
    byId('personalCricketBtn').setAttribute('aria-expanded', String(open));
  }

  async function refreshPersonalCricket() {
    const token = getStoredToken();
    const request = ++personalCricketRequest;
    const notice = byId('personalCricketNotice');
    const metrics = byId('personalCricketMetrics');
    const favorites = byId('personalCricketFavorites');
    metrics.replaceChildren();
    favorites.replaceChildren();
    if (!token) {
      setText(notice, '请登录庄园账号后查看战绩。');
      byId('loginPanel').hidden = false;
      byId('loginName').focus();
      return;
    }
    setText(notice, '正在加载战绩…');
    try {
      const res = await fetch('/api/cricket/web/stats', { headers: { 'x-session-token': token }, cache: 'no-store' });
      const data = await res.json();
      if (request !== personalCricketRequest || token !== getStoredToken()) return;
      if (!res.ok || !data.ok) throw Error(data.error || '暂时无法查询斗蛐蛐战绩');
      const stats = data.stats;
      const odds = value => value > 0 ? (value / 100).toFixed(2) + '×' : '—';
      const net = stats.netCoins || 0;
      const sideRecord = side => (stats.bySide?.[side]?.bets || 0) + ' / ' + (stats.bySide?.[side]?.wins || 0);
      for (const [label,value,tone] of [
        ['胜场',stats.wins], ['败场',stats.losses],
        ['最高连胜',stats.maxWinStreak||0,'net-gain'], ['最高连败',stats.maxLossStreak||0,'net-loss'],
        ['中奖率',stats.hitRate == null ? '—' : (stats.hitRate * 100).toFixed(1) + '%'],
        ['最高押注赔率',odds(stats.maxOdds)], ['最高中奖赔率',odds(stats.maxWinningOdds)],
        ['净赢游戏币',(net>0?'+':'')+net.toLocaleString('zh-CN'),net>0?'net-gain':net<0?'net-loss':''],
        ['红队 · 押注 / 胜利',sideRecord('red')], ['蓝队 · 押注 / 胜利',sideRecord('blue')]
      ]) {
        const box = document.createElement('div');
        const term = document.createElement('dt');
        const valueEl = document.createElement('dd');
        setText(term,label);
        setText(valueEl,String(value));
        if (tone) valueEl.className=tone;
        box.append(term,valueEl);
        metrics.append(box);
      }
      setText(notice, (stats.plays ? '已结算竞猜 '+stats.plays+' 场 · 最常押注的怪物如下' : '暂无已结算竞猜')
        +(stats.detailsPartial?'。净赢与分队数据仅计可核对的记录':'')
        +(stats.streakPartial?'。连胜与连败仅计可核对的记录':''));
      for (const item of stats.favorites) {
        const row = document.createElement('li');
        setText(row,item.name+' · '+item.count+' 次');
        favorites.append(row);
      }
    } catch (error) {
      if (request === personalCricketRequest && token === getStoredToken()) setText(notice,error.message);
    }
  }

  function renderBetDock() {
    const my = state?.my;
    const key = JSON.stringify([state?.phase, state?.mode, state?.fee, state?.round?.id, !!viewedRoundId,
      state?.round?.winner, my, !!webSession.player, webSession.authorized]);
    if (key === betDockKey) return;
    betDockKey = key;
    const myPill = byId('myPositionPill');
    const authNotice = byId('authNotice');
    const joinControls = byId('joinControls');
    const betControls = byId('betControls');
    const claimControls = byId('claimControls');
    const withdrawBtn = byId('withdrawBtn');
    const presets = byId('stakePresets');
    const stakeInput = byId('stakeInput');

    joinControls.hidden = true;
    betControls.hidden = true;
    claimControls.hidden = true;
    authNotice.hidden = true;

    if (my?.side) {
      myPill.className = 'pill num ' + (my.side === 'red' ? 'pill-red' : 'pill-blue');
      setText(myPill, '已支持' + sideLabel(my.side) + ' · ' + my.stake + (state?.mode === 'tournament' ? ' 筹码' : ' 币'));
    } else if (state?.mode === 'tournament' && my?.alive) {
      myPill.className = 'pill num pill-gold';
      setText(myPill, '参赛中 · ' + my.chips + ' 筹码' + (my.revived ? '（已复活）' : ''));
    } else {
      myPill.className = 'pill num';
      setText(myPill, '未参与本轮');
    }

    if (!state) return;

    if (!webSession.player) {
      showFeedback(authNotice, '当前为公开观战模式。点击右上角「庄园登录」，输入 .庄园 网页 凭证即可直接在网页报名与押注。');
      return;
    }

    if (!webSession.authorized) {
      authNotice.hidden = false;
      authNotice.className = 'feedback error';
      authNotice.replaceChildren(
        document.createTextNode('已登录庄园，但尚未验证本场 QQ 群成员权限。请先在比赛群发送一次【.斗蛐蛐 观战】后 '),
        (() => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'btn-ghost';
          btn.style.minHeight = '26px';
          btn.style.padding = '0 8px';
          btn.textContent = '刷新权限';
          btn.onclick = () => refreshWebSession();
          return btn;
        })()
      );
      return;
    }

    if (my?.owed > 0) {
      claimControls.hidden = false;
      setText(byId('claimBtn'), '领取待发奖金（' + my.owed + ' 币）');
    }

    if (viewedRoundId && state.round?.winner && !isEnded()) {
      showFeedback(authNotice, '正在查看已结算回合。返回实时观战后可参加当前轮竞猜。');
      return;
    }

    if (state.phase === 'registration' && state.mode === 'tournament') {
      if (my?.alive) {
        showFeedback(authNotice, '你已成功报名本届淘汰赛，等待封盘开启首轮对阵。', 'ok');
      } else {
        joinControls.hidden = false;
        setText(byId('joinBtn'), '报名淘汰赛（入场费 ' + state.fee + ' 币）');
      }
      return;
    }

    if (state.phase === 'betting') {
      if (state.mode === 'tournament') {
        if (!my?.alive) {
          showFeedback(authNotice, '本届淘汰赛正在进行中，仅已报名且未淘汰选手可押注。');
          return;
        }
        betControls.hidden = false;
        presets.hidden = true;
        stakeInput.hidden = true;
        withdrawBtn.hidden = true;
        setText(byId('betRedBtn'), '全押红方（' + my.chips + ' 筹码）');
        setText(byId('betBlueBtn'), '全押蓝方（' + my.chips + ' 筹码）');
        const round = state.round;
        if (round) {
          const redOut = Math.floor(my.chips * round.odds.red / 100);
          const blueOut = Math.floor(my.chips * round.odds.blue / 100);
          setText(byId('payoutHint'), '淘汰赛全押：猜中红方得 ' + redOut + ' 筹码 · 猜中蓝方得 ' + blueOut + ' 筹码');
        }
      } else {
        betControls.hidden = false;
        presets.hidden = false;
        stakeInput.hidden = false;
        withdrawBtn.hidden = !my?.stake;
        setText(byId('betRedBtn'), my?.side === 'red' ? '改押红方' : '支持红方');
        setText(byId('betBlueBtn'), my?.side === 'blue' ? '改押蓝方' : '支持蓝方');
        updatePayoutHint();
      }
      return;
    }

    if (state.phase === 'battle') {
      showFeedback(authNotice, '本轮已封盘交战中，请等待本回合结算。');
    } else if (state.phase === 'intermission') {
      showFeedback(authNotice, '本回合已结算，正在匹配下一轮跨维赛场与阵容。');
    }
  }

  function updatePayoutHint() {
    const round = state?.round;
    const amt = Number(byId('stakeInput').value);
    if (!round || !Number.isSafeInteger(amt) || amt<=0) {
      setText(byId('payoutHint'), '输入正整数游戏币以查看预计返还');
      return;
    }
    const rWin = Math.floor(amt * round.odds.red / 100);
    const bWin = Math.floor(amt * round.odds.blue / 100);
    setText(byId('payoutHint'), '若胜：押红返还 ' + rWin + ' 币 · 押蓝返还 ' + bWin + ' 币（差额多退少补）');
  }

  async function submitWebAction(action, options = {}) {
    if (actionBusy || !webSession.token) return;
    actionBusy = true;
    const feedback = byId('actionFeedback');
    showFeedback(feedback, '正在提交交易…');
    try {
      const payloadOptions = action === 'support' && state?.round?.id
        ? { ...options, expectedRound: state.round.id }
        : options;
      const res = await fetch('/api/cricket/web/action', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-session-token': webSession.token
        },
        body: JSON.stringify({ id, action, options: payloadOptions, requestId: genReqId() })
      });
      const data = await res.json();
      if (res.status === 401) {
        setStoredToken('');
        webSession = { token: '', player: null, authorized: false };
        renderAuthControls();
      }
      if (!res.ok || !data.ok) throw Error(data.error || '操作失败');
      if (data.player) webSession.player = data.player;
      if (data.match) {
        render({ ...state, ...data.match });
      }
      const msg = action === 'join' ? '已成功报名淘汰赛'
        : action === 'claim' ? '已处理领取，待领取 ' + (data.remaining || 0) + ' 币'
        : options.side === 'withdraw' ? '已撤注并退还本金'
        : '已确认支持' + sideLabel(options.side);
      showFeedback(feedback, msg, 'ok');
      renderAuthControls();
    } catch (err) {
      showFeedback(feedback, err.message || '请求失败', 'error');
    } finally {
      actionBusy = false;
    }
  }

  function renderUnitCards(round, frame) {
    const unitsEl = byId('units');
    const combatants = round?.combatants || [];
    const liveUnits = frame?.units;

    if (!liveUnits && round) {
      const buildPre = (ids, side) => ids.map((mobId, idx) => {
        const mob = combatants.find(m => m.id === mobId) || { id: mobId, name: String(mobId), hp: '?', armor: 0, dodge: 0, traits: {} };
        return {
          id: (side === 'red' ? 'R' : 'B') + (idx + 1),
          side,
          monster: mob.id,
          name: mob.name,
          hp: Number(mob.hp) || 0,
          maxHp: Number(mob.hp) || 1,
          remainingPower: mob.pow || 0,
          maxPower: mob.pow || 0,
          isBoss: !!mob.traits?.isBoss,
          controlled: false,
          casting: null,
          spells: []
        };
      });
      renderUnitList([...buildPre(round.red || [], 'red'), ...buildPre(round.blue || [], 'blue')], combatants);
      setText(byId('aliveSummary'), '待开战');
      return;
    }

    if (!liveUnits) {
      if (unitsEl.firstChild) unitsEl.replaceChildren();
      unitCards.clear();
      setText(byId('aliveSummary'), '--');
      return;
    }
    const redAlive = liveUnits.filter(u => u.side === 'red' && u.hp > 0).length;
    const blueAlive = liveUnits.filter(u => u.side === 'blue' && u.hp > 0).length;
    setText(byId('aliveSummary'), '红 ' + redAlive + ' 存活 · 蓝 ' + blueAlive + ' 存活');
    renderUnitList(liveUnits, combatants);
  }

  function renderUnitList(units, combatants) {
    const unitsEl = byId('units');
    const cards = units.map(unit => {
      const key = JSON.stringify([unit.monster, unit.hp, unit.controlled, unit.casting, unit.remainingPower, unit.spells]);
      const prior = unitCards.get(unit.id);
      if (prior?.key === key) return prior.card;
      const mob = combatants.find(m => m.id === unit.monster);
      const card = document.createElement('div');
      card.className = 'unit-card ' + unit.side + (unit.hp <= 0 ? ' down' : '');

      const top = document.createElement('div');
      top.className = 'unit-row';
      const idName = document.createElement('div');
      idName.className = 'unit-id-name';
      const tag = document.createElement('span');
      tag.className = 'unit-tag ' + unit.side;
      tag.textContent = unit.id;
      const nameSpan = document.createElement('span');
      nameSpan.textContent = unit.name;
      idName.append(tag, nameSpan);

      const hpText = document.createElement('span');
      hpText.className = 'num';
      hpText.style.fontSize = '12px';
      hpText.style.flexShrink = '0';
      hpText.style.color = unit.hp > 0 ? 'var(--ink)' : 'var(--mute)';
      hpText.textContent = (unit.hp > 0 ? Number(unit.hp.toFixed(1)) + '/' + unit.maxHp : '已倒下');
      top.append(idName, hpText);

      const track = document.createElement('div');
      track.className = 'hp-track';
      const fill = document.createElement('div');
      fill.className = 'hp-fill ' + unit.side;
      fill.style.width = Math.max(0, Math.min(100, (unit.hp / Math.max(1, unit.maxHp)) * 100)) + '%';
      track.append(fill);

      const traits = document.createElement('div');
      traits.className = 'unit-traits';
      const addChip = (label, cls = '') => {
        const s = document.createElement('span');
        s.className = 'trait-chip' + (cls ? ' ' + cls : '');
        s.textContent = label;
        traits.append(s);
      };
      if (unit.hp > 0 && unit.controlled) addChip('受控中', 'spell');
      if (unit.hp > 0 && unit.casting) addChip('咏唱: ' + unit.casting, 'spell');
      if (unit.isBoss || mob?.traits?.isBoss) addChip('👑 传奇 Boss', 'spell');
      if (mob) {
        addChip('甲 ' + mob.armor);
        addChip('闪 ' + mob.dodge + '%');
        if (mob.favoriteArena && mob.favoriteArena === state?.arena?.id) addChip('🏠 主场智慧+25', 'spell');
        if (mob.traits?.flight) addChip('飞行越障');
        if (mob.traits?.large) addChip('大型');
        if (mob.traits?.regen) addChip('再生+' + mob.traits.regen);
        if (mob.traits?.ordinaryCap === 0) addChip('免疫物理');
        else if (mob.traits?.ordinaryCap === 1) addChip('物理抗性');
        if (mob.traits?.flameWeak) addChip('火弱');
        if (mob.traits?.electricWeak) addChip('电弱');
      }
      if (unit.spells?.length) {
        for (const sp of unit.spells) addChip('法术: ' + sp, 'spell');
      }
      if (unit.maxPower > 0) addChip('MP ' + unit.remainingPower + '/' + unit.maxPower);

      card.append(top, track, traits);
      if (prior) prior.card.replaceWith(card);
      unitCards.set(unit.id, { key, card });
      return card;
    });
    if (unitsEl.children.length !== cards.length || cards.some((card, i) => unitsEl.children[i] !== card)) {
      unitsEl.replaceChildren(...cards);
    }
  }

  function formatEventSummary(ev, nameLookup) {
    if (ev.type === 'attack') {
      const badgeCls = ev.outcome === 'counter' ? 'counter' : (ev.outcome === 'dodge' || ev.outcome === 'miss') ? 'dodge' : ev.isSpell ? 'spell' : 'hit';
      const badgeLabel = ev.outcome === 'counter' ? '反击' : ev.outcome === 'dodge' ? '闪避' : ev.outcome === 'miss' ? '未中' : ev.offenseLevel >= 4 ? '大成功' : ev.offenseLevel === 3 ? '极限' : ev.isSpell ? '法术' : '命中';
      const detail = ev.outcome === 'miss' ? '未中' : ev.outcome === 'dodge' ? '被闪避' : ev.damage + ' 伤害';
      return {
        badgeCls,
        badgeLabel,
        text: nameLookup(ev.actor) + ' → ' + nameLookup(ev.target) + ' · ' + ev.skill + ' (' + ev.hit + '/' + ev.skillChance + ') · ' + detail
      };
    }
    if (ev.type === 'heal') {
      return { badgeCls: 'heal', badgeLabel: '治疗', text: nameLookup(ev.actor) + ' 施放 ' + ev.skill + '，恢复 ' + ev.amount + ' 生命' };
    }
    if (ev.type === 'leyline') {
      return { badgeCls: 'spell', badgeLabel: '灵脉', text: nameLookup(ev.actor) + ' 汲取灵脉恢复 ' + ev.amount + ' MP' };
    }
    if (ev.type === 'sanctum') {
      return { badgeCls: 'heal', badgeLabel: '神龛', text: nameLookup(ev.target) + ' 受神龛祝福恢复 ' + ev.amount + ' 生命' };
    }
    if (ev.type === 'hazard') {
      const elem = ev.element === 'fire' ? '星焰灼烧' : ev.element === 'frost' ? '极寒冻伤' : '虚空侵蚀';
      return { badgeCls: 'hit', badgeLabel: '地形', text: nameLookup(ev.target) + ' 受到' + elem + ' ' + ev.damage + ' 伤害' };
    }
    if (ev.type === 'portal') {
      return { badgeCls: 'control', badgeLabel: '折跃', text: nameLookup(ev.actor) + ' 穿过折跃门 (' + ev.from.join(',') + ' → ' + ev.to.join(',') + ')' };
    }
    if (ev.type === 'flight') {
      return { badgeCls: 'control', badgeLabel: '越障', text: nameLookup(ev.actor) + ' 凌空飞越障碍 (' + ev.from.join(',') + ' → ' + ev.to.join(',') + ')' };
    }
    if (ev.type === 'control') {
      return { badgeCls: 'control', badgeLabel: '控制', text: nameLookup(ev.actor) + ' 用 ' + ev.skill + ' 控制了 ' + nameLookup(ev.target) };
    }
    if (ev.type === 'down') {
      return { badgeCls: 'hit', badgeLabel: '倒下', text: nameLookup(ev.target) + ' 失去全部生命倒下' };
    }
    if (ev.type === 'overtime') {
      return { badgeCls: 'counter', badgeLabel: '超时', text: '进入超时决胜：全员持续损血，所有伤害 ×1.5' };
    }
    return null;
  }

  function makeLogItem(ev, nameLookup) {
    const formatted = formatEventSummary(ev, nameLookup);
    if (!formatted) return null;

    const li = document.createElement('li');
    li.className = 'log-item';

    const tick = document.createElement('span');
    tick.className = 'log-tick num';
    tick.textContent = (ev.tick / 10).toFixed(1) + 's';

    const badge = document.createElement('span');
    badge.className = 'log-badge ' + formatted.badgeCls;
    badge.textContent = formatted.badgeLabel;

    const msg = document.createElement('span');
    msg.textContent = formatted.text;

    li.append(tick, badge, msg);
    return li;
  }

  function appendEventLog(entries) {
    if (!entries.length) return;
    const list = byId('log');
    list.append(...entries);
    while (list.children.length > 100) list.firstElementChild.remove();
    list.scrollTop = list.scrollHeight;
    setText(byId('eventCount'), list.children.length + ' 条');

    const ticker = byId('liveTicker');
    if (ticker) ticker.replaceChildren(...Array.from(entries.at(-1).children, node => node.cloneNode(true)));
  }

  function spawnCombatVfx(ev, units) {
    const findU = uid => units.get(uid);
    const { cell: CELL, ox, oy } = boardLayout();
    if (ev.type === 'attack') {
      const actor = findU(ev.actor);
      const target = findU(ev.target);
      if (actor && target) {
        const ax = ox + (actor.x + 0.5) * CELL;
        const ay = oy + (actor.y + (actor.large ? 1 : 0.5)) * CELL;
        const tx = ox + (target.x + 0.5) * CELL;
        const ty = oy + (target.y + (target.large ? 1 : 0.5)) * CELL;
        const color = ev.skillType === 'fire' ? '#ff9d4d' : ev.skillType === 'electric' ? '#63d8ff' : ev.isSpell ? '#c799ff' : colors[actor.side];
        beams.push({ ax, ay, tx, ty, color, born: performance.now(), ttl: 260 });
      }
      if (target) {
        const tx = ox + (target.x + 0.5) * CELL;
        const ty = Math.max(24, oy + target.y * CELL + 10);
        if (ev.damage > 0) {
          flashes.set(target.id, performance.now());
          const label = (ev.offenseLevel >= 3 ? '极 ' : '') + '-' + ev.damage;
          floaters.push({ x: tx, y: ty, text: label, color: ev.outcome === 'counter' ? '#f5b942' : '#ff8e8e', born: performance.now(), ttl: 800 });
        } else if (ev.outcome === 'dodge') {
          floaters.push({ x: tx, y: ty, text: '闪避', color: '#a5b1c4', born: performance.now(), ttl: 650 });
        }
      }
    } else if (ev.type === 'heal' || ev.type === 'sanctum') {
      const target = findU(ev.target);
      if (target) {
        floaters.push({ x: ox + (target.x + 0.5) * CELL, y: Math.max(24, oy + target.y * CELL + 10), text: '+' + ev.amount, color: '#59d499', born: performance.now(), ttl: 800 });
      }
    } else if (ev.type === 'hazard') {
      const target = findU(ev.target);
      if (target) {
        const col = ev.element === 'fire' ? '#ff944d' : ev.element === 'frost' ? '#6dc8ff' : '#c78cff';
        floaters.push({ x: ox + (target.x + 0.5) * CELL, y: Math.max(24, oy + target.y * CELL + 10), text: '-' + ev.damage, color: col, born: performance.now(), ttl: 700 });
      }
    } else if (ev.type === 'portal') {
      const actor = findU(ev.actor);
      if (actor) {
        floaters.push({ x: ox + (actor.x + 0.5) * CELL, y: Math.max(24, oy + actor.y * CELL + 10), text: '折跃', color: '#6dc8ff', born: performance.now(), ttl: 650 });
      }
    } else if (ev.type === 'flight') {
      const actor = findU(ev.actor);
      if (actor) {
        floaters.push({ x: ox + (actor.x + 0.5) * CELL, y: Math.max(24, oy + actor.y * CELL + 10), text: '飞越', color: '#9adbc8', born: performance.now(), ttl: 650 });
      }
    }
  }

  function render(data) {
    const prior = state;
    state = data;
    if (prior?.phase !== data.phase) document.body.dataset.phase = data.phase || 'loading';
    const round = data.round;
    const frame = round?.frame;
    const roundChanged = round?.id !== seenRound;
    const former = roundChanged ? null : prior?.round?.frame;
    if (roundChanged) {
      seenRound = round?.id;
      seenTick = 0;
      byId('log').replaceChildren();
      setText(byId('eventCount'), '0 条');
      setText(byId('liveTicker'), data.phase === 'battle' ? '双方正在接战…' : '等待本轮开战…');
      ghostHp.clear();
      unitCards.clear();
      warnings = [];
      beams = [];
      floaters = [];
      flashes.clear();
      showFeedback(byId('verifyResult'), '');
    }

    const frameChanged = frame?.tick !== former?.tick;
    if (frameChanged || roundChanged) {
      previousUnits.clear();
      for (const u of former?.units || []) {
        previousUnits.set(u.id, u);
        if (!ghostHp.has(u.id)) ghostHp.set(u.id, u.hp);
      }
      moving = !reducedMotion && (frame?.units || []).some(unit => {
        const prev = previousUnits.get(unit.id);
        return prev && (prev.x !== unit.x || prev.y !== unit.y);
      });
      frameAt = performance.now();
    }
    const sceneKey = [data.arena?.id, round?.id].join('/');
    const terrainChanged = sceneKey !== terrainRound;
    if (terrainChanged) {
      terrainRound = sceneKey;
      drawTerrain(data);
    }

    const modeText = data.mode === 'tournament' ? '多轮淘汰赛 · 最多 ' + data.maxRounds + ' 轮' : '单场竞猜';
    setText(byId('modeBadge'), round?.bossChallenge ? '🔥 Boss 讨伐战 · ' + modeText : modeText);
    if (data.arena?.name) {
      setText(byId('arenaBadge'), data.arena.name);
      setText(byId('arenaTitle'), data.arena.name);
      const subText = [data.arena.subtitle, data.arena.trait].filter(Boolean).join(' · ');
      setText(byId('arenaSub'), subText || '跨维战术竞技场');
    }
    setText(byId('matchMeta'), '参与 ' + data.count + ' 人' + (data.mode === 'tournament' ? ' · 入场费 ' + data.fee + ' 币' : ''));

    renderRoundTabs(data, round);

    if (round) {
      setText(byId('redOdds'), (round.odds.red / 100).toFixed(2) + '×');
      setText(byId('blueOdds'), (round.odds.blue / 100).toFixed(2) + '×');
      setText(byId('redLineup'), (round.lineups?.red || []).join('、'));
      setText(byId('blueLineup'), (round.lineups?.blue || []).join('、'));
      const redPct = Math.round((round.odds.redChance ?? 0.5) * 100);
      const bluePct = 100 - redPct;
      setText(byId('probRatio'), redPct + '% / ' + bluePct + '%');
      setText(byId('powerRatio'), '战力比 ' + (round.ratio || 1).toFixed(2));
      byId('probBar').style.width = Math.max(8, Math.min(92, redPct)) + '%';

      setText(byId('commitHash'), round.commit || '--');
      byId('seedRow').hidden = !round.seed;
      byId('verifySeedBtn').hidden = !round.seed;
      if (round.seed) setText(byId('seedValue'), round.seed);
    }

    if (frameChanged || roundChanged) renderUnitCards(round, frame);

    const events = round?.events || [];
    if (events.length) {
      const units = new Map((frame?.units || []).map(unit => [unit.id, unit]));
      const lookup = id => units.has(id) ? id + ' ' + units.get(id).name : id;
      const showEffects = !reducedMotion && !document.hidden && !viewedRoundId && frame && (!round.winner || former);
      const entries = [];
      for (const ev of events) {
        if (ev.type === 'cast' && ev.tiles?.length && ev.at > (frame?.tick || 0)) {
          if (!warnings.some(w => w.actor === ev.actor && w.at === ev.at)) warnings.push(ev);
        }
        if (ev.tick <= seenTick) continue;
        const entry = makeLogItem(ev, lookup);
        if (!entry) continue;
        entries.push(entry);
        if (showEffects && frame.tick - ev.tick <= 6) {
          spawnCombatVfx(ev, units);
        }
      }
      appendEventLog(entries);
      if (beams.length > 18) beams = beams.slice(-18);
      if (floaters.length > 24) floaters = floaters.slice(-24);
    }
    if (frame) seenTick = Math.max(seenTick, frame.tick);
    warnings = warnings.filter(ev => ev.at > (frame?.tick || 0));

    renderSettlement(round);
    renderRoundCombat(round);
    renderRanking(data.ranking || []);
    renderReplays(data.history || []);
    renderBetDock();
    updateClock();
    if (terrainChanged || roundChanged || frameChanged || events.length) ensureDrawLoop();

    if (isEnded() && !viewedRoundId) {
      source?.close();
      clearInterval(pollTimer);
      clearInterval(healthTimer);
      updateConnection('已归档', false);
    }
  }

  function renderRoundTabs(data, round) {
    const roundTabs = byId('roundTabs');
    const key = JSON.stringify([round?.id, round?.winner, data.history, viewedRoundId, isEnded()]);
    if (key === roundTabsKey) return;
    roundTabsKey = key;
    const historyIds = (data.history || []).map(h => ({ id: h.id, index: h.index }));
    if (round && !historyIds.some(h => h.id === round.id)) {
      historyIds.push({ id: round.id, index: round.index });
    }
    if (historyIds.length > 1) {
      roundTabs.replaceChildren(...historyIds.map(h => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'round-tab' + (h.id === round?.id ? ' active' : '');
        btn.textContent = '第 ' + h.index + ' 回合';
        btn.onclick = () => switchRound(!viewedRoundId && !round?.winner && h.id === round?.id ? null : h.id);
        return btn;
      }));
    } else if (round) {
      roundTabs.replaceChildren((() => {
        const span = document.createElement('span');
        span.className = 'pill';
        span.textContent = '第 ' + round.index + ' 回合';
        return span;
      })());
    } else {
      roundTabs.replaceChildren();
    }
    if (viewedRoundId && !isEnded()) {
      const current = document.createElement('button');
      current.type = 'button';
      current.className = 'round-tab';
      current.textContent = '返回实时观战';
      current.onclick = () => switchRound(null);
      roundTabs.append(current);
    }
  }

  function renderRanking(ranking) {
    const key = JSON.stringify(ranking);
    if (key === rankingKey) return;
    rankingKey = key;
    byId('rankingPanel').hidden = !ranking.length;
    byId('ranking').replaceChildren(...ranking.map(row => {
      const li = document.createElement('li');
      li.className = 'rank-row';
      const left = document.createElement('span');
      left.textContent = '第 ' + row.place + ' 名 · ' + row.name;
      const right = document.createElement('span');
      right.className = 'num';
      right.style.color = 'var(--gold)';
      right.textContent = row.reward + ' 游戏币';
      li.append(left, right);
      return li;
    }));
  }

  function renderReplays(history) {
    const key = JSON.stringify(history);
    if (key === replaysKey) return;
    replaysKey = key;
    byId('replays').replaceChildren(...history.map(row => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = row.winner === 'red' ? 'btn-red' : 'btn-blue';
      btn.textContent = '第 ' + row.index + ' 回合 GIF（' + sideLabel(row.winner) + '胜）';
      btn.onclick = () => {
        const gifUrl = '/api/cricket/gif?' + new URLSearchParams({ id, round: row.id });
        byId('gifPreviewWrap').hidden = false;
        byId('gifPreviewImg').src = gifUrl;
      };
      return btn;
    }));
  }

  function updateClock() {
    if (!state) return;
    const next = state.closesAt && !isEnded() ? Math.max(0, Math.ceil((state.closesAt - Date.now()) / 1000)) : null;
    const round = state.round, frame = round?.frame;
    const result = round?.winner ? ' · ' + sideLabel(round.winner) + '获胜' : '';
    const phaseLabel = frame?.phase === 'overtime' ? '超时决胜' : phases[state.phase] || '';
    setText(byId('status'), (round ? '第 ' + round.index + ' 回合 · ' : '') + phaseLabel + (next !== null ? ' · ' + next + 's' : '') + result);
    setText(byId('tickBadge'), frame ? 'Tick ' + frame.tick + ' · ' + (frame.tick / 10).toFixed(1) + ' s' : 'Tick —');
    if (round?.winner) {
      setText(byId('liveTicker'), '第 ' + round.index + ' 回合已结算 · ' + sideLabel(round.winner) + '获胜');
    } else if (state.phase === 'betting' && next !== null) {
      setText(byId('liveTicker'), '第 ' + (round?.index || 1) + ' 回合竞猜中，约 ' + next + ' 秒后开战');
    } else if (state.phase === 'registration' && next !== null) {
      setText(byId('liveTicker'), '淘汰赛报名中（已报 ' + state.count + ' 人），约 ' + next + ' 秒后开启首轮对阵');
    }
  }

  function renderSettlement(round) {
    const data = round?.result?.settlement;
    const panel = byId('settlementPanel');
    panel.hidden = !data;
    if (!data || renderedSettlementRound === round.id) return;
    renderedSettlementRound = round.id;
    const unit = data.unit === 'chips' ? '筹码' : '游戏币';
    for (const [side, suffix] of [['red', 'Red'], ['blue', 'Blue']]) {
      const list = data[side] || [];
      const won = round.winner === side;
      setText(byId('settlement' + suffix + 'Title'), sideLabel(side) + ' · ' + (won ? '胜方' : '败方') + ' · ' + list.length + ' 人');
      const rows = list.length ? list : [null];
      byId('settlement' + suffix).replaceChildren(...rows.map(row => {
        const li = document.createElement('li');
        li.className = 'rank-row';
        const left = document.createElement('span');
        left.textContent = row ? row.name : '无人下注';
        left.style.overflowWrap = 'anywhere';
        li.append(left);
        if (row) {
          const right = document.createElement('span');
          right.className = 'num';
          const change = won ? ' · 返 ' + row.payout + ' · 净赢 ' + (row.payout - row.stake) + ' ' + unit : (row.revived ? ' · 已复活' : '');
          right.textContent = '押 ' + row.stake + ' ' + unit + change;
          li.append(right);
        }
        return li;
      }));
    }
  }

  const el = (tag, props = {}, children = []) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'className') node.className = v;
      else if (k === 'text') node.textContent = v;
      else node.setAttribute(k, v);
    }
    for (const c of children) if (c != null) node.append(c);
    return node;
  };

  function ratingClass(val) {
    if (val == null) return 'rating-pill';
    if (val >= 1.25) return 'rating-pill high';
    if (val >= 0.9) return 'rating-pill mid';
    return 'rating-pill';
  }

  function monsterRatingClass(rating) {
    if (rating == null) return 'rating-pill';
    if (rating >= 2.5) return 'rating-pill high';
    if (rating >= 2) return 'rating-pill purple';
    if (rating >= 1.5) return 'rating-pill blue';
    if (rating >= 1) return 'rating-pill mid';
    if (rating <= 0.6) return 'rating-pill low';
    return 'rating-pill';
  }

  function replaceStatsTable(table,columns,rows) {
    const head=document.createElement('thead');
    const body=document.createElement('tbody');
    const line=(values,tag)=>{
      const row=document.createElement('tr');
      for (const value of values) {
        const cell=document.createElement(tag);
        if (value instanceof Node) cell.append(value);
        else cell.textContent=String(value);
        if (tag==='th') cell.scope='col';
        row.append(cell);
      }
      return row;
    };
    head.append(line(columns,'th'));
    for (const row of rows) body.append(line(row,'td'));
    table.replaceChildren(head,body);
  }

  const statSeconds=value=>value==null?'—':(value/1000).toFixed(1)+' 秒';
  const statPercent=value=>value==null?'—':(value*100).toFixed(1)+'%';
  const statRating=(value,decimals=2)=>value==null?'—':Number(value).toFixed(decimals);

  function renderRoundCombat(round) {
    const panel=byId('roundCombatPanel');
    panel.hidden=!round?.winner;
    if (panel.hidden) return;
    const combat=round.result?.combat;
    const fingerprint=[round.id,combat?.version||0,!!round.result?.combatUnavailable].join('/');
    if (renderedCombatRound===fingerprint) return;
    renderedCombatRound=fingerprint;
    const mvpStrip=byId('roundMvpStrip');
    if (!combat) {
      setText(byId('roundCombatStatus'),round.result?.combatUnavailable?'本局旧战报缺少可验证的统计数据。':'单局统计生成中，稍后可刷新查看。');
      if (mvpStrip) mvpStrip.replaceChildren();
      byId('roundCombatTable').replaceChildren();
      return;
    }
    setText(byId('roundCombatStatus'),'鏖战 '+statSeconds(combat.durationMs)+' · '+sideLabel(combat.winner)+'胜出');
    const units=combat.units||[];
    const maxDmg=Math.max(1,...units.map(u=>Number(u.damage)||0));
    if (mvpStrip) {
      const mvp=[...units].sort((a,b)=>(Number(b.rating)||0)-(Number(a.rating)||0))[0];
      const topDmg=[...units].sort((a,b)=>(Number(b.damage)||0)-(Number(a.damage)||0))[0];
      const clutch=[...units].filter(u=>u.clutchWon).sort((a,b)=>b.clutchOpponents-a.clutchOpponents)[0]
        ||[...units].sort((a,b)=>(Number(b.survivalMs)||0)-(Number(a.survivalMs)||0))[0];
      const makeMvpCard=(label,unit,detail)=>el('div',{className:'mvp-card'},[
        el('div',{className:'stats-kpi-label',text:label}),
        el('strong',{text:unit?`${sideLabel(unit.side)} · ${unit.name}`:'—'}),
        el('div',{className:'arena-sub num',text:detail})
      ]);
      mvpStrip.replaceChildren(
        makeMvpCard('🏅 本局 MVP',mvp,mvp?`Rating ${statRating(mvp.rating)} · KDA ${statRating(mvp.kda)}`:'—'),
        makeMvpCard('💥 输出天花板',topDmg,topDmg?`有效伤害 ${topDmg.damage} · 击杀 ${topDmg.kills}`:'—'),
        makeMvpCard(clutch?.clutchWon?'🐺 残局逆转':'🛡️ 屹立不倒',clutch,
          clutch?(clutch.clutchWon?`1v${clutch.clutchOpponents} 残局翻盘胜`:`存活 ${statSeconds(clutch.survivalMs)}`):'—')
      );
    }
    replaceStatsTable(byId('roundCombatTable'),['阵营 / 单位','怪物','K / D / A（KDA）','有效伤害','存活','残局','Rating'],units.map(unit=>{
      const sideBadge=el('span',{className:'pill '+(unit.side==='red'?'pill-warn':'pill-live'),text:sideLabel(unit.side)+' '+unit.unitId});
      const dmgVal=Number(unit.damage)||0;
      const dmgNode=el('div',{className:'dmg-bar-wrap num'},[
        el('span',{text:String(dmgVal)}),
        el('div',{className:'dmg-bar-track'},[el('div',{className:'dmg-bar-fill',style:'width:'+Math.max(4,Math.round(dmgVal/maxDmg*100))+'%'})])
      ]);
      const clutchText=unit.clutchOpponents?'1v'+unit.clutchOpponents+(unit.clutchWon?' 胜':' 负'):'—';
      return [
        sideBadge,
        unit.name,
        `${unit.kills} / ${unit.deaths} / ${unit.assists}（${statRating(unit.kda)}）`,
        dmgNode,
        statSeconds(unit.survivalMs),
        clutchText,
        el('span',{className:ratingClass(unit.rating)+' num',text:statRating(unit.rating)})
      ];
    }));
  }

  function renderMonsterStatsTable() {
    const table=byId('monsterStatsTable');
    if (!monsterStatsData||!table) return;
    const kpiBox=byId('monsterStatsKpis');
    const playedCount=monsterStatsData.monsters.filter(m=>m.appearances>0).length;
    if (kpiBox) {
      const kpi=(label,val)=>el('div',{className:'stats-kpi'},[
        el('div',{className:'stats-kpi-label',text:label}),
        el('div',{className:'stats-kpi-val num',text:String(val)})
      ]);
      kpiBox.replaceChildren(
        kpi('已统计回合',monsterStatsData.rounds||0),
        kpi('累计参战人次',monsterStatsData.appearances||0),
        kpi('活跃物种',playedCount+' / '+monsterStatsData.monsters.length),
        kpi('全服均 Rating',statRating(monsterStatsData.averageRating))
      );
    }
    const query=monsterSearch.trim().toLowerCase();
    const list=monsterStatsData.monsters.filter(m=>{
      if (monsterOnlyPlayed&&!m.appearances) return false;
      if (query&&!String(m.name).toLowerCase().includes(query)&&!String(m.id).includes(query)) return false;
      return true;
    });
    const sortVal=m=>{
      if (monsterSortField==='winRate') return m.appearances?m.wins/m.appearances:-1;
      if (monsterSortField==='appearances') return m.appearances||0;
      if (monsterSortField==='kills') return m.kills||0;
      if (monsterSortField==='kda') return m.kda??-1;
      if (monsterSortField==='avgDamage') return m.avgDamage??-1;
      if (monsterSortField==='maxDamage') return m.maxDamage??-1;
      if (monsterSortField==='avgSurvivalMs') return m.avgSurvivalMs??-1;
      if (monsterSortField==='clutchWins') return (m.clutchWins||0)*100+(m.maxClutchOpponents||0);
      return m.rating??-1;
    };
    list.sort((a,b)=>{
      const diff=sortVal(b)-sortVal(a);
      return (monsterSortAsc?-diff:diff)||(b.appearances-a.appearances)||(a.id-b.id);
    });
    const maxAvgDmg=Math.max(1,...list.map(m=>Number(m.avgDamage)||0));
    const head=document.createElement('thead');
    const body=document.createElement('tbody');
    const hdrRow=document.createElement('tr');
    for (const col of ['# / 怪物','出场/胜率','K / D / A (KDA)','均伤 / 最高','平均 / 最长存活','最佳赛场','残局胜/次','Rating']) {
      const th=document.createElement('th');
      th.scope='col';
      th.textContent=col;
      hdrRow.append(th);
    }
    head.append(hdrRow);
    if (!list.length) {
      const emptyTr=document.createElement('tr');
      const td=el('td',{colspan:'8',text:monsterOnlyPlayed&&!query?'暂无已出场战斗记录，打完一场赛博斗蛐蛐后自动生成！':'没有符合筛选条件的怪物'});
      td.style.color='var(--mute)';
      emptyTr.append(td);
      body.append(emptyTr);
      table.replaceChildren(head,body);
      return;
    }
    for (const mob of list) {
      const tr=document.createElement('tr');
      tr.className=mob.maps?.length?'is-expandable':'';
      const wr=mob.appearances?statPercent(mob.wins/mob.appearances):'—';
      const nameBtn=el('div',{style:'display:flex;align-items:center;gap:6px'},[
        el('span',{className:'arena-sub num',text:'#'+mob.id}),
        el('strong',{style:'color:var(--ink)',text:mob.name}),
        mob.maps?.length?el('span',{className:'trait-chip',text:expandedMonsters.has(mob.id)?'收起地图 ▲':'地图 ▼'}):null
      ]);
      const dmgNode=mob.avgDamage==null?'—':el('div',{className:'dmg-bar-wrap num'},[
        el('span',{text:`${mob.avgDamage} / ${mob.maxDamage}`}),
        el('div',{className:'dmg-bar-track'},[el('div',{className:'dmg-bar-fill',style:'width:'+Math.max(5,Math.round(mob.avgDamage/maxAvgDmg*100))+'%'})])
      ]);
      const cells=[
        nameBtn,
        el('span',{className:'num',text:`${mob.appearances}场 · ${wr}`}),
        el('span',{className:'num',text:`${mob.kills}/${mob.deaths}/${mob.assists} (${mob.kda??'—'})`}),
        dmgNode,
        el('span',{className:'num',text:`${statSeconds(mob.avgSurvivalMs)} / ${statSeconds(mob.maxSurvivalMs)}`}),
        mob.bestMap?el('span',{text:`${mob.bestMap.name} ${statPercent(mob.bestMap.winRate)}`}):'—',
        el('span',{className:'num',text:mob.clutchAttempts?`${mob.clutchWins}/${mob.clutchAttempts} (1v${mob.maxClutchOpponents||0})`:'—'}),
        el('span',{className:monsterRatingClass(mob.rating)+' num',text:statRating(mob.rating,3)})
      ];
      for (const cellVal of cells) {
        const td=document.createElement('td');
        if (cellVal instanceof Node) td.append(cellVal);
        else td.textContent=String(cellVal);
        tr.append(td);
      }
      if (mob.maps?.length) {
        tr.onclick=()=>{
          if (expandedMonsters.has(mob.id)) expandedMonsters.delete(mob.id);
          else expandedMonsters.add(mob.id);
          renderMonsterStatsTable();
        };
      }
      body.append(tr);
      if (mob.maps?.length&&expandedMonsters.has(mob.id)) {
        const subTr=document.createElement('tr');
        const subTd=el('td',{colspan:'8',className:'map-breakdown-cell'});
        const grid=el('div',{className:'map-chip-grid'},mob.maps.map(mp=>el('div',{className:'map-mini-card'},[
          el('div',{style:'display:flex;justify-content:space-between;gap:6px'},[
            el('strong',{style:'color:var(--ink)',text:mp.name}),
            el('span',{className:'num',style:'color:var(--green)',text:statPercent(mp.winRate)})
          ]),
          el('div',{className:'arena-sub num',text:`${mp.wins}/${mp.appearances} 胜`}),
          el('div',{className:'map-mini-bar'},[el('div',{className:'map-mini-fill',style:'width:'+Math.round((mp.winRate||0)*100)+'%'})])
        ])));
        subTd.append(grid);
        subTr.append(subTd);
        body.append(subTr);
      }
    }
    table.replaceChildren(head,body);
  }

  function renderFunBoards() {
    const grid=byId('funBoardGrid'),status=byId('funBoardsStatus');
    if (!grid||!funBoardsData) return;
    const sum=funBoardsData.summary||{};
    if (status) {
      setText(status,`已汇集 ${sum.rounds||0} 场对局 · ${sum.appearances||0} 人次 · 活跃怪物 ${sum.activeMonsters||0}/${sum.totalMonsters||0}`
        +(sum.mvpMonster?` · 当前榜首：${sum.mvpMonster.name}`:''));
    }
    const cards=[];
    const boards=(funBoardsData.boards||[]).filter(b=>funBoardCat==='all'||b.category===funBoardCat);
    for (const board of boards) {
      const list=el('ol',{className:'fun-rank-list'});
      if (!board.items?.length) {
        list.append(el('li',{className:'fun-rank-row'},[el('span',{className:'arena-sub',text:board.emptyText||'暂无上榜数据'})]));
      } else {
        for (const item of board.items) {
          const medalCls='fun-medal num'+(item.rank<=3?' r'+item.rank:'');
          list.append(el('li',{className:'fun-rank-row'},[
            el('div',{style:'display:flex;align-items:center;gap:6px;min-width:0'},[
              el('span',{className:medalCls,text:'#'+item.rank}),
              el('span',{className:'fun-name',text:item.name})
            ]),
            el('div',{className:'fun-metric num'},[
              el('div',{className:'fun-metric-main',text:item.primaryLabel}),
              el('div',{className:'fun-metric-sub',text:item.secondaryLabel})
            ])
          ]));
        }
      }
      cards.push(el('section',{className:'fun-card'},[
        el('div',{className:'fun-card-head'},[
          el('span',{className:'fun-card-title',text:`${board.badge||''} ${board.title}`})
        ]),
        el('div',{className:'fun-card-sub',text:board.tagline}),
        list
      ]));
    }
    if (funBoardCat==='all'||funBoardCat==='boss') {
      const bb=funBoardsData.bossBoard||{};
      const bossList=el('ol',{className:'fun-rank-list'});
      bossList.append(el('li',{className:'fun-rank-row'},[
        el('span',{className:'fun-name',text:'💀 Boss 被击败总次数'}),
        el('div',{className:'fun-metric num'},[
          el('div',{className:'fun-metric-main',text:`${bb.defeated||0} 次`}),
          el('div',{className:'fun-metric-sub',text:`共 ${bb.rounds||0} 场 · Boss胜 ${bb.wins||0} 场`})
        ])
      ]));
      bossList.append(el('li',{className:'fun-rank-row'},[
        el('span',{className:'fun-name',text:'🔥 Boss 最高连胜次数'}),
        el('div',{className:'fun-metric num'},[
          el('div',{className:'fun-metric-main',text:`${bb.maxWinStreak||0} 连胜`}),
          el('div',{className:'fun-metric-sub',text:bb.topStreakBoss?`单体最高：${bb.topStreakBoss.name} (${bb.topStreakBoss.maxWinStreak}连胜)`:`当前全局连胜 ${bb.currentWinStreak||0}`})
        ])
      ]));
      if (!bb.items?.length) {
        bossList.append(el('li',{className:'fun-rank-row'},[el('span',{className:'arena-sub',text:bb.emptyText||'尚未触发传奇 Boss 挑战赛'})]));
      } else {
        for (const item of bb.items.slice(0,4)) {
          const medalCls='fun-medal num'+(item.rank<=3?' r'+item.rank:'');
          bossList.append(el('li',{className:'fun-rank-row'},[
            el('div',{style:'display:flex;align-items:center;gap:6px;min-width:0'},[
              el('span',{className:medalCls,text:'#'+item.rank}),
              el('span',{className:'fun-name',text:item.name})
            ]),
            el('div',{className:'fun-metric num'},[
              el('div',{className:'fun-metric-main',text:item.primaryLabel}),
              el('div',{className:'fun-metric-sub',text:item.secondaryLabel})
            ])
          ]));
        }
      }
      cards.push(el('section',{className:'fun-card'},[
        el('div',{className:'fun-card-head'},[
          el('span',{className:'fun-card-title',text:`${bb.badge||'👑'} ${bb.title||'传奇 Boss 讨伐录'}`})
        ]),
        el('div',{className:'fun-card-sub',text:bb.tagline||'独立统计 Boss 战绩，不计入常规榜单'}),
        bossList
      ]));
    }
    if (funBoardCat==='all'||funBoardCat==='maps') {
      const mapList=el('ol',{className:'fun-rank-list'});
      const kings=funBoardsData.mapKings||[];
      if (!kings.length) {
        mapList.append(el('li',{className:'fun-rank-row'},[el('span',{className:'arena-sub',text:'完成各跨维赛场对局后解锁'})]));
      } else {
        for (const mk of kings) {
          mapList.append(el('li',{className:'fun-rank-row'},[
            el('div',{style:'min-width:0'},[
              el('div',{className:'fun-name',text:mk.arenaName}),
              el('div',{className:'fun-metric-sub',text:'地头蛇：'+mk.monsterName})
            ]),
            el('div',{className:'fun-metric num'},[
              el('div',{className:'fun-metric-main',text:statPercent(mk.winRate)}),
              el('div',{className:'fun-metric-sub',text:`${mk.wins}/${mk.appearances} 胜`})
            ])
          ]));
        }
      }
      cards.push(el('section',{className:'fun-card'},[
        el('div',{className:'fun-card-head'},[
          el('span',{className:'fun-card-title',text:'🗺️ 九大跨维赛场霸主'})
        ]),
        el('div',{className:'fun-card-sub',text:'每座跨维地图胜率最稳的地域地头蛇'}),
        mapList
      ]));
    }
    grid.replaceChildren(...cards);
  }

  async function refreshMonsterStats() {
    const button=byId('monsterStatsRefresh'),funBtn=byId('funBoardsRefresh'),status=byId('monsterStatsStatus');
    const funStatus=byId('funBoardsStatus');
    if (button.disabled) return;
    button.disabled=true;
    if (funBtn) funBtn.disabled=true;
    setText(status,'正在加载全服怪物统计与趣味榜单…');
    setText(funStatus,'正在加载趣味榜单…');
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),8000);
    try {
      const response=await fetch('/api/cricket/monster-stats',{cache:'no-store',signal:controller.signal});
      const data=await response.json();
      if (!response.ok||!data.ok||!data.stats) throw Error(data.error||'统计暂不可用');
      monsterStatsData=data.stats;
      funBoardsData=data.boards||null;
      setText(status,monsterStatsData.rounds+' 个已统计回合'+(monsterStatsData.legacyPending?' · 另有 '+monsterStatsData.legacyPending+' 场旧回合待补录':'')+'（点击怪物行可展开 8 大赛场胜率）');
      renderMonsterStatsTable();
      if (funBoardsData) renderFunBoards();
      else setText(funStatus,'趣味榜单数据暂不可用，请刷新重试');
    } catch (error) {
      const message=error.name==='AbortError'?'统计请求超时，请刷新重试':(error.message||'统计暂不可用');
      setText(status,message);
      setText(funStatus,message);
    } finally {
      clearTimeout(timeout);
      button.disabled=false;
      if (funBtn) funBtn.disabled=false;
    }
  }

  async function switchRound(roundId) {
    const request = ++roundRequest;
    viewedRoundId = roundId;
    try {
      const qs = { id, since: '0' };
      if (roundId) qs.round = roundId;
      const res = await fetch('/api/cricket/state?' + new URLSearchParams(qs), { cache: 'no-store' });
      const data = await res.json();
      if (!data.ok || request !== roundRequest) return;
      if (roundId) render(data);
      else acceptLiveState(data);
    } catch (_) {}
  }

  function drawTerrain(data) {
    const ctx = terrainCtx;
    const palette = arenaPalettes[data.arena?.id] || arenaPalettes['rlyeh-pillars'];
    const { w: mapW, h: mapH, cell: CELL, ox, oy } = boardLayout(data);

    ctx.fillStyle = '#07080a';
    ctx.fillRect(0, 0, 840, 480);

    // Checkerboard arena floor
    for (let y = 0; y < mapH; y++) {
      for (let x = 0; x < mapW; x++) {
        ctx.fillStyle = (x + y) % 2 === 0 ? palette.floorA : palette.floorB;
        ctx.fillRect(ox + x * CELL, oy + y * CELL, CELL, CELL);
      }
    }

    // Grid lines
    ctx.strokeStyle = palette.grid;
    ctx.lineWidth = 1;
    for (let y = 0; y <= mapH; y++) {
      ctx.beginPath(); ctx.moveTo(ox, oy + y * CELL); ctx.lineTo(ox + mapW * CELL, oy + y * CELL); ctx.stroke();
    }
    for (let x = 0; x <= mapW; x++) {
      ctx.beginPath(); ctx.moveTo(ox + x * CELL, oy); ctx.lineTo(ox + x * CELL, oy + mapH * CELL); ctx.stroke();
    }

    // Leyline nodes
    for (const [lx, ly] of data.leylines || []) {
      const cx = ox + (lx + 0.5) * CELL;
      const cy = oy + (ly + 0.5) * CELL;
      const r = Math.max(11, Math.round(CELL * 0.3));
      ctx.save();
      ctx.strokeStyle = palette.ley;
      ctx.globalAlpha = 0.6;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r, cy); ctx.lineTo(cx, cy + r); ctx.lineTo(cx - r, cy); ctx.closePath();
      ctx.stroke();
      ctx.fillStyle = palette.ley;
      ctx.globalAlpha = 0.14;
      ctx.fill();
      ctx.restore();
    }

    // Sanctum healing tiles
    for (const [sx, sy] of data.sanctums || []) {
      const cx = ox + (sx + 0.5) * CELL;
      const cy = oy + (sy + 0.5) * CELL;
      const pad = Math.max(5, Math.round(CELL * 0.13));
      ctx.save();
      ctx.fillStyle = 'rgba(89, 212, 153, 0.16)';
      ctx.strokeStyle = '#59d499';
      ctx.lineWidth = 1.6;
      roundRectPath(ctx, ox + sx * CELL + pad, oy + sy * CELL + pad, CELL - pad * 2, CELL - pad * 2, 8);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - 7, cy); ctx.lineTo(cx + 7, cy);
      ctx.moveTo(cx, cy - 7); ctx.lineTo(cx, cy + 7);
      ctx.stroke();
      ctx.restore();
    }

    // Hazard tiles
    for (const haz of data.hazards || []) {
      const col = haz.element === 'fire' ? '#ff7a4d' : haz.element === 'frost' ? '#6dc8ff' : '#c78cff';
      const fill = haz.element === 'fire' ? 'rgba(255, 122, 77, 0.22)' : haz.element === 'frost' ? 'rgba(109, 200, 255, 0.20)' : 'rgba(199, 140, 255, 0.22)';
      const pad = Math.max(4, Math.round(CELL * 0.09));
      ctx.save();
      ctx.fillStyle = fill;
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.4;
      ctx.fillRect(ox + haz.x * CELL + pad, oy + haz.y * CELL + pad, CELL - pad * 2, CELL - pad * 2);
      ctx.strokeRect(ox + haz.x * CELL + pad, oy + haz.y * CELL + pad, CELL - pad * 2, CELL - pad * 2);
      ctx.restore();
    }

    // Paired portal nodes
    for (const [a, b] of data.portals || []) {
      const ax = ox + (a[0] + 0.5) * CELL, ay = oy + (a[1] + 0.5) * CELL;
      const bx = ox + (b[0] + 0.5) * CELL, by = oy + (b[1] + 0.5) * CELL;
      const rad = Math.max(10, Math.round(CELL * 0.27));
      ctx.save();
      ctx.strokeStyle = 'rgba(109, 200, 255, 0.24)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([5, 5]);
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
      ctx.setLineDash([]);
      for (const [px, py] of [[ax, ay], [bx, by]]) {
        ctx.strokeStyle = '#6dc8ff';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(px, py, rad, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = 'rgba(109, 200, 255, 0.16)';
        ctx.fill();
      }
      ctx.restore();
    }

    // Obstacles
    const wpad = Math.max(3, Math.round(CELL * 0.07));
    for (const [wx, wy] of data.terrain || []) {
      const x = ox + wx * CELL + wpad, y = oy + wy * CELL + wpad, s = CELL - wpad * 2;
      ctx.fillStyle = palette.wall;
      ctx.fillRect(x, y, s, s);
      ctx.strokeStyle = palette.wallEdge;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x + 0.5, y + 0.5, s - 1, s - 1);
    }
  }

  function draw(now) {
    rafId = 0;
    if (document.hidden) return;
    if (!reducedMotion && now < nextPaintAt - 1) {
      ensureDrawLoop();
      return;
    }
    const elapsed = Math.max(1, (now - nextPaintAt + PAINT_INTERVAL) / (1000 / 60));
    const ghostDecay = 1 - Math.pow(0.88, elapsed);
    nextPaintAt = now + PAINT_INTERVAL;
    const frame = state?.round?.frame;
    const alpha = moving ? Math.min(1, Math.max(0, (now - frameAt) / 110)) : 1;
    const { cell: CELL, ox, oy } = boardLayout();
    let animating = alpha < 1;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // AoE Warnings
    for (const warning of warnings) {
      const isRed = warning.actor.startsWith('R');
      ctx.save();
      ctx.fillStyle = isRed ? 'rgba(255, 107, 107, 0.22)' : 'rgba(87, 193, 255, 0.22)';
      ctx.strokeStyle = isRed ? '#ff6b6b' : '#57c1ff';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      for (const [wx, wy] of warning.tiles) {
        ctx.fillRect(ox + wx * CELL + 2, oy + wy * CELL + 2, CELL - 4, CELL - 4);
        ctx.strokeRect(ox + wx * CELL + 2, oy + wy * CELL + 2, CELL - 4, CELL - 4);
      }
      ctx.restore();
    }

    // Units
    for (const unit of frame?.units || []) {
      const prev = previousUnits.get(unit.id) || unit;
      const ux = ox + (prev.x + (unit.x - prev.x) * alpha) * CELL;
      const uy = oy + (prev.y + (unit.y - prev.y) * alpha) * CELL;
      const pad = Math.max(4, Math.round(CELL * 0.1));
      const w = CELL - pad * 2;
      const h = (unit.large ? CELL * 2 : CELL) - pad * 2 - 4;
      const x = ux + pad;
      const y = uy + pad - 1;

      // Decay ghost HP
      const oldGhost = ghostHp.get(unit.id) ?? unit.hp;
      const nextGhost = !reducedMotion && oldGhost > unit.hp
        ? Math.max(unit.hp, oldGhost - Math.max(0.15 * elapsed, (oldGhost - unit.hp) * ghostDecay))
        : unit.hp;
      ghostHp.set(unit.id, nextGhost);
      if (nextGhost > unit.hp) animating = true;

      ctx.save();
      ctx.globalAlpha = unit.hp > 0 ? 1 : 0.26;
      const flashStart = flashes.get(unit.id);
      const isFlashing = flashStart && now - flashStart < 140;
      if (isFlashing) animating = true;

      ctx.fillStyle = isFlashing ? '#ffffff' : (unit.side === 'red' ? '#2c161a' : '#132333');
      ctx.strokeStyle = isFlashing ? '#ffffff' : (unit.isBoss ? '#f5b942' : colors[unit.side]);
      ctx.lineWidth = unit.casting ? 2.5 : (unit.isBoss ? 2.4 : 1.5);
      roundRectPath(ctx, x, y, w, h, 7);
      ctx.fill();
      ctx.stroke();

      // Header tag & Name
      ctx.fillStyle = isFlashing ? '#121822' : (unit.isBoss ? '#f5b942' : colors[unit.side]);
      ctx.font = '700 ' + (CELL < 50 ? 9 : 10) + 'px ui-monospace, monospace';
      ctx.fillText((unit.isBoss ? '👑' : '') + unit.id + (unit.favArena ? '★' : ''), x + 4, y + 12);

      ctx.fillStyle = isFlashing ? '#121822' : '#f4f4f6';
      ctx.font = '600 ' + (CELL < 50 ? 10 : 11) + 'px "PingFang SC", "Microsoft YaHei", system-ui';
      ctx.fillText(unit.name, x + 4, y + (CELL < 50 ? 23 : 27), w - 8);

      if (unit.hp > 0 && (unit.controlled || unit.casting)) {
        ctx.fillStyle = unit.controlled ? '#6dc8ff' : '#dfc7ff';
        ctx.font = '600 9.5px system-ui';
        ctx.fillText(unit.controlled ? '受控' : '咏:' + unit.casting, x + 4, y + h - 10, w - 8);
      }

      // HP bar with ghost trail
      const barY = uy + (unit.large ? CELL * 2 : CELL) - 8;
      ctx.fillStyle = '#151c27';
      ctx.fillRect(x, barY, w, 5);
      ctx.fillStyle = '#f5b942';
      ctx.fillRect(x, barY, w * Math.max(0, nextGhost / Math.max(1, unit.maxHp)), 5);
      ctx.fillStyle = unit.side === 'red' ? '#ff6b6b' : '#57c1ff';
      ctx.fillRect(x, barY, w * Math.max(0, unit.hp / Math.max(1, unit.maxHp)), 5);
      ctx.restore();
    }

    // Beams / attack lines
    beams = beams.filter(b => now - b.born < b.ttl);
    for (const b of beams) {
      const t = 1 - (now - b.born) / b.ttl;
      ctx.save();
      ctx.globalAlpha = t * 0.85;
      ctx.strokeStyle = b.color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(b.ax, b.ay);
      ctx.lineTo(b.tx, b.ty);
      ctx.stroke();
      ctx.restore();
    }

    // Floating combat text
    floaters = floaters.filter(f => now - f.born < f.ttl);
    for (const f of floaters) {
      const p = (now - f.born) / f.ttl;
      const ease = 1 - Math.pow(1 - p, 3);
      ctx.save();
      ctx.globalAlpha = 1 - p;
      ctx.fillStyle = f.color;
      ctx.font = '700 13px "PingFang SC", system-ui';
      ctx.textAlign = 'center';
      ctx.fillText(f.text, f.x, f.y - ease * 18);
      ctx.restore();
    }

    if (animating || beams.length || floaters.length) ensureDrawLoop();
  }

  async function refresh() {
    if (polling || viewedRoundId || isEnded()) return;
    polling = true;
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const abortTimer = ctrl ? setTimeout(() => ctrl.abort(), 4500) : null;
    try {
      const qs = { id, since: String(seenTick) };
      const response = await fetch('/api/cricket/state?' + new URLSearchParams(qs), {
        cache: 'no-store',
        ...(ctrl ? { signal: ctrl.signal } : {})
      });
      const data = await response.json();
      if (!data.ok) throw Error(data.error);
      acceptLiveState(data);
    } catch (error) {
      if (error?.name !== 'AbortError') {
        updateConnection(error.message || '重连中', false);
      }
    } finally {
      if (abortTimer) clearTimeout(abortTimer);
      polling = false;
    }
  }

  function acceptLiveState(data) {
    if (viewedRoundId) return;
    const current = state?.round, next = data.round;
    if (current && (!next || next.index < current.index)) return;
    if (current?.id === next?.id && next &&
        ((current.winner && !next.winner) || (next.frame?.tick ?? -1) < (current.frame?.tick ?? -1))) return;
    render(data);
  }

  function fallback() {
    if (pollTimer || isEnded()) return;
    source?.close();
    source = null;
    updateConnection('轮询观战', true);
    refresh();
    pollTimer = setInterval(refresh, 800);
  }

  function connectStream() {
    if (typeof EventSource !== 'function' || pollTimer || isEnded()) {
      fallback();
      return;
    }
    source?.close();
    source = new EventSource('/api/cricket/events?' + new URLSearchParams({ id }));
    streamOpenedAt = Date.now();
    lastStreamMessage = 0;
    source.onmessage = e => {
      const data = JSON.parse(e.data);
      lastStreamMessage = Date.now();
      updateConnection('实时观战', true);
      acceptLiveState(data);
    };
    source.onerror = fallback;
  }

  // Event bindings
  byId('personalCricketBtn').onclick = () => {
    const open = byId('personalCricketPanel').hidden;
    setPersonalCricketOpen(open);
    if (open) void refreshPersonalCricket();
  };
  byId('monsterStatsRefresh').onclick=refreshMonsterStats;
  if (byId('funBoardsRefresh')) byId('funBoardsRefresh').onclick=refreshMonsterStats;
  for (const [buttonId,panelId,loaded] of [
    ['monsterStatsNavBtn','monsterStatsPanel',()=>monsterStatsData],
    ['funBoardsNavBtn','funLeaderboardPanel',()=>funBoardsData]
  ]) {
    const button=byId(buttonId),panel=byId(panelId);
    if (!panel) continue;
    panel.ontoggle=()=>{
      button?.setAttribute('aria-expanded',String(panel.open));
      if (panel.open&&!loaded()) void refreshMonsterStats();
    };
    const open=()=>{
      panel.open=true;
      panel.scrollIntoView({behavior:reducedMotion?'auto':'smooth',block:'start'});
    };
    if (button) button.onclick=open;
    const openLinkedPanel=()=>{if (location.hash==='#'+panelId) open();};
    window.addEventListener('hashchange',openLinkedPanel);
    openLinkedPanel();
  }
  if (byId('monsterStatsSearch')) {
    byId('monsterStatsSearch').oninput=e=>{
      monsterSearch=e.target.value||'';
      renderMonsterStatsTable();
    };
  }
  if (byId('monsterOnlyPlayedBtn')) {
    byId('monsterOnlyPlayedBtn').onclick=e=>{
      monsterOnlyPlayed=!monsterOnlyPlayed;
      e.currentTarget.classList.toggle('active',monsterOnlyPlayed);
      renderMonsterStatsTable();
    };
  }
  for (const btn of document.querySelectorAll('#monsterStatsSorts .sort-pill[data-sort]')) {
    btn.onclick=()=>{
      const f=btn.dataset.sort;
      if (monsterSortField===f) monsterSortAsc=!monsterSortAsc;
      else {monsterSortField=f;monsterSortAsc=false;}
      document.querySelectorAll('#monsterStatsSorts .sort-pill[data-sort]').forEach(b=>b.classList.toggle('active',b===btn));
      renderMonsterStatsTable();
    };
  }
  for (const btn of document.querySelectorAll('#funBoardTabs .sort-pill[data-cat]')) {
    btn.onclick=()=>{
      funBoardCat=btn.dataset.cat||'all';
      document.querySelectorAll('#funBoardTabs .sort-pill[data-cat]').forEach(b=>b.classList.toggle('active',b===btn));
      renderFunBoards();
    };
  }
  byId('toggleLoginBtn').onclick = () => {
    byId('loginPanel').hidden = !byId('loginPanel').hidden;
    if (!byId('loginPanel').hidden) byId('loginName').focus();
  };
  byId('loginCancelBtn').onclick = () => { byId('loginPanel').hidden = true; };
  byId('logoutBtn').onclick = async () => {
    const token = getStoredToken();
    if (token) {
      try { await fetch('/api/estate/logout', { method: 'POST', headers: { 'x-session-token': token } }); } catch (_) {}
    }
    setStoredToken('');
    webSession = { token: '', player: null, authorized: false };
    setPersonalCricketOpen(false);
    byId('personalCricketMetrics').replaceChildren();
    byId('personalCricketFavorites').replaceChildren();
    renderAuthControls();
  };
  byId('loginSubmitBtn').onclick = async () => {
    const name = byId('loginName').value.trim();
    const code = byId('loginCode').value.trim();
    const errEl = byId('loginError');
    if (!name || !code) { showFeedback(errEl, '请填写庄园姓名与 2 分钟临时密码', 'error'); return; }
    showFeedback(errEl, '');
    byId('loginSubmitBtn').disabled = true;
    try {
      const res = await fetch('/api/estate/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, code })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw Error(data.error || '登录失败');
      setStoredToken(data.token);
      byId('loginCode').value = '';
      if (!byId('personalCricketPanel').hidden) void refreshPersonalCricket();
      await refreshWebSession();
    } catch (err) {
      showFeedback(errEl, err.message, 'error');
    } finally {
      byId('loginSubmitBtn').disabled = false;
    }
  };

  for (const btn of document.querySelectorAll('#stakePresets .chip-btn')) {
    btn.onclick = () => {
      document.querySelectorAll('#stakePresets .chip-btn').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
      byId('stakeInput').value = btn.dataset.amount;
      updatePayoutHint();
    };
  }
  byId('stakeInput').oninput = updatePayoutHint;
  byId('joinBtn').onclick = () => submitWebAction('join');
  for (const [button,side] of [['betRedBtn','red'],['betBlueBtn','blue']]) {
    byId(button).onclick = () => {
      if (state?.mode === 'tournament') return submitWebAction('support', { side });
      const amount = Number(byId('stakeInput').value);
      if (!Number.isSafeInteger(amount) || amount<=0) {
        showFeedback(byId('actionFeedback'), '押注金额必须是正整数', 'error');
        return;
      }
      return submitWebAction('support', { side, amount });
    };
  }
  byId('withdrawBtn').onclick = () => submitWebAction('support', { side: 'withdraw' });
  byId('claimBtn').onclick = () => submitWebAction('claim');

  for (const tabBtn of document.querySelectorAll('.mobile-tab-btn')) {
    tabBtn.onclick = () => {
      const tab = tabBtn.dataset.tab;
      byId('sidebar').dataset.mobileTab = tab;
      document.querySelectorAll('.mobile-tab-btn').forEach(b => b.classList.toggle('active', b === tabBtn));
    };
  }

  byId('verifySeedBtn').onclick = async () => {
    const round = state?.round;
    const out = byId('verifyResult');
    if (!round?.seed || !round?.commit) return;
    if (!window.crypto?.subtle) {
      showFeedback(out, '当前环境不支持 WebCrypto SHA-256 校验（请使用 HTTPS 或 localhost）', 'error');
      return;
    }
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(round.seed));
    const hex = Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
    if (hex === round.commit) {
      showFeedback(out, '校验通过：SHA-256(Seed) 与开赛 Commit 完全一致', 'ok');
    } else {
      showFeedback(out, '校验异常：计算哈希 ' + hex + ' 与 Commit 不符', 'error');
    }
  };

  if (/^[a-f0-9]{24}$/.test(id || '')) {
    if (/^[a-f0-9]{24}$/.test(requestedRound || '')) switchRound(requestedRound);
    else refresh();
    refreshWebSession();
    connectStream();

    healthTimer = setInterval(() => {
      updateClock();
      if (isEnded() || viewedRoundId) return;
      if (!source) return;
      const now = Date.now();
      const silentBattle = state?.phase === 'battle' && now - (lastStreamMessage || streamOpenedAt) > 3200;
      const connectionTimedOut = source.readyState === 0 && now - streamOpenedAt > 5000;
      const deadlinePassed = state?.closesAt && now > state.closesAt + 1200;
      if (silentBattle || connectionTimedOut || deadlinePassed || source.readyState === 2) {
        fallback();
      }
    }, 1000);

    const wakeSync = () => {
      if (document.hidden) return;
      if (state) ensureDrawLoop();
      if (isEnded() || viewedRoundId) return;
      if (state) refresh();
      if (!pollTimer && !source) connectStream();
    };
    document.addEventListener('visibilitychange', wakeSync);
    window.addEventListener('pageshow', wakeSync);
    window.addEventListener('online', wakeSync);
  } else {
    setText(byId('status'), '请从 QQ 群打开赛事观战链接');
    updateConnection('未指定赛事', false);
  }
})();
