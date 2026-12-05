'use strict';
const fs=require('node:fs'),path=require('node:path');
const file=path.join(__dirname,'../renderer/estate_console.html');let source=fs.readFileSync(file,'utf8');
const start=source.indexOf('    function renderDmdStage('),end=source.indexOf('    function renderLoveStage(',start);if(start<0||end<0)throw new Error('神抽页面边界缺失');
const ui=String.raw`    function renderDmdStage(state, isSingle = false) {
      const esc=escapeHtml, over=state.status==='finished', waiting=!state.board;
      const surface=setupStageCommon('💀 亡命神抽 · 十花色寻宝', waiting ? '等待开局' : '轮到 '+state.turnPlayer+' · 牌库 '+state.deckCount+'张', isSingle ? '单人练习，不结算资产' : '#'+state.id, state.logs||[]);
      const buttons=document.getElementById('stage-action-btns'), user=getEffectiveUser(), owner=isSingle||activeStageRoom?.hostId===user.id;
      if(waiting){surface.textContent='2至6人；入场100游戏币，唯一冠军返还200，大满贯额外好感按插件配置。';buttons.innerHTML=owner?'<button onclick="execWebGameAction(\'dmd\', \'start\')">开始寻宝（空席补一位Bot）</button><button onclick="execWebGameAction(\'dmd\', \'add_bot\')">补齐Bot并开始</button>':'等待房主开始';return;}
      const me=state.players.find(p=>p.isSelf);
      document.getElementById('stage-player-name').textContent=me?.name || '观战';
      document.getElementById('stage-player-hp').textContent=(me?.score||0)+'分 · 大满贯 '+(me?.grandSlams||0);
      document.getElementById('stage-opp-name').textContent=state.turnPlayer || '等待';
      document.getElementById('stage-opp-hp').textContent='弃牌 '+state.discardCount+'张';
      const disable=state.isMyTurn?'':'disabled';
      surface.innerHTML='<div style="display:flex;flex-direction:column;gap:12px;width:100%">'
        +'<p>重复花色立即爆炸；船锚只保护它之前的牌。'+(state.forcedDraws?'海怪要求继续抽 '+state.forcedDraws+'张。':'可继续冒险或收手。')+'</p>'
        +'<div style="display:flex;flex-wrap:wrap;gap:8px">'+(state.board.length?state.board.map(c=>'<span style="border:1px solid #ecc94b;border-radius:6px;padding:8px">'+esc(c.name)+' '+c.value+'</span>').join(''):'甲板为空，请先抽一张')+'</div>'
        +(state.pending?'<div><strong>必须处理：'+esc(state.pending.name)+'</strong><p>请选择合法目标，不能跳过、抽牌或收手。</p>'
          +state.pending.options.map((o,i)=>'<button '+disable+' onclick="execWebGameAction(\'dmd\', \'use_effect\', {optionIndex: '+i+'})">'+(i+1)+'. '+esc((o.playerName?o.playerName+'：':'')+o.name)+' '+o.value+'</button>').join('')+'</div>':'')
        +'<p>'+esc(state.lastAction)+'</p>'
        +state.players.map(p=>'<div style="border-top:1px solid #4a5568;padding-top:8px"><strong>'+esc(p.name)+(p.isBot?' 🤖':'')+(p.isGuest?'（游客）':'')+' · '+p.score+'分 · '+p.collectedTypes+'/10花色 · 大满贯 '+p.grandSlams+'</strong><p>'+esc(p.status)+'</p><div style="display:flex;flex-wrap:wrap;gap:6px">'+p.collection.map(c=>'<span>'+esc(c.name)+' '+c.value+'（'+c.count+'张）</span>').join('')+'</div>'+(over?'<p>奖励 '+p.coinReward+'游戏币 · 好感 '+p.affectionDelta+'</p>':'')+'</div>').join('')
        +(over?'<strong>🏁 本场领先：'+esc(state.winner)+'</strong>':'')+'</div>';
      buttons.innerHTML=over?(owner?'<button onclick="execWebGameAction(\'dmd\', \'restart\')">重新出海</button>':'')
        :'<button '+(!state.isMyTurn||state.pending?'disabled':'')+' onclick="execWebGameAction(\'dmd\', \'draw\')">继续抽牌</button>'
          +'<button '+(!state.isMyTurn||state.pending||state.forcedDraws||!state.board.length?'disabled':'')+' onclick="execWebGameAction(\'dmd\', \'bank\')">收手保存战利品</button>';
      if(!over&&!state.isMyTurn)buttons.innerHTML+='<button onclick="execWebGameAction(\'dmd\', \'step_bots\')">推进Bot</button>';
      if(isSingle&&!over)buttons.innerHTML+='<button onclick="execWebGameAction(\'dmd\', \'restart\')">重开练习</button>';
    }

`;
source=source.slice(0,start)+ui+source.slice(end);
source=source.replace("['demon','fishingCard','auction'].includes(g)","['demon','fishingCard','auction','dmd'].includes(g)");
source=source.replace("} else if (g === 'fishingCard') feeInput.value = 100;","} else if (g === 'fishingCard' || g === 'dmd') feeInput.value = 100;");
source=source.replace("maxInput.max = g === 'demon' || g === 'fishingCard' ? 4 : 8;","maxInput.max = g === 'dmd' ? 6 : g === 'demon' || g === 'fishingCard' ? 4 : 8;");
fs.writeFileSync(file,source);
