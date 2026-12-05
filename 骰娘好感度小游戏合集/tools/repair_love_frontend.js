'use strict';
const fs=require('node:fs'),path=require('node:path');const file=path.join(__dirname,'../renderer/estate_console.html');let source=fs.readFileSync(file,'utf8');
const start=source.indexOf('    function renderLoveStage('),end=source.indexOf('    function renderAlchemyStage(',start);if(start<0||end<0)throw new Error('爱赢一切页面边界缺失');
const ui=String.raw`    function renderLoveStage(state,isSingle=false) {
      const esc=escapeHtml, over=state.status==='finished', waiting=!state.phase;
      const surface=setupStageCommon('💌 爱赢一切 · 1v1',state.phaseLabel||'等待开局',isSingle?'单人练习，不结算资产':'#'+state.id,state.logs||[]);
      const buttons=document.getElementById('stage-action-btns'),user=getEffectiveUser(),owner=isSingle||activeStageRoom?.hostId===user.id;
      if(waiting){surface.textContent='49张牌、每人20筹码、两段下注、私密宣告与同步公开。入场100，唯一冠军200。';buttons.innerHTML=owner?'<button onclick="execWebGameAction(\'love\', \'start\')">开始牌局（空席补Bot）</button>':'等待房主开始';return;}
      const me=state.players.find(p=>p.isSelf),opponent=state.players.find(p=>!p.isSelf);
      document.getElementById('stage-player-name').textContent=me?.name||'观战';document.getElementById('stage-player-hp').textContent=(me?.chips||0)+'筹码';
      document.getElementById('stage-opp-name').textContent=opponent?.name||'对手';document.getElementById('stage-opp-hp').textContent=(opponent?.chips||0)+'筹码';
      const card=c=>c?.hidden?'🂠 暗牌':c?esc((c.emoji||'')+c.name):'未发';
      let content='<div style="display:flex;flex-direction:column;gap:12px;width:100%"><p>总第'+state.round+'轮 · 本副牌'+state.cycleRound+'/7轮 · 洗牌'+state.shuffleCount+'次 · 牌库'+state.deckCount+'张</p>'
        +'<p>公共牌：'+card(state.common)+' · 底池'+state.pot+' · 平局结转'+state.carryPot+'</p>'
        +state.players.map(p=>'<div style="border:1px solid #4a5568;padding:10px"><strong>'+esc(p.name)+(p.isBot?' 🤖':'')+(p.isSelf?'（你）':'')+' · '+p.chips+'筹码 · 本阶段已投'+p.streetBet+'</strong><p>'+p.cards.map((c,i)=>(i+1)+'. '+card(c)+(i===p.revealedIndex?'（公开）':'')).join(' · ')+'</p><p>宣告：'+esc(p.declaration||'尚未公开')+' · '+(p.revealLocked?'已锁定':'未锁定')+'</p></div>').join('');
      if(state.phase==='reveal'&&me){
        if(state.ownLocked)content+='<p>你的选择已锁定：第'+state.ownLockedSelection.cardNumber+'张 · '+esc(state.ownLockedSelection.declaration)+'。等待对方锁定，内容同时公开。</p>';
        else content+='<label>合法公开牌与宣告 <select id="love-reveal-option" style="max-width:100%">'+state.revealOptions.map((o,i)=>'<option value="'+i+'">第'+o.cardNumber+'张 · 宣告'+esc(o.declaration)+(o.publicAs?' · 公共骗子牌转为'+esc(o.publicAs):'')+'</option>').join('')+'</select></label><p>可宣告与两张公开牌相容的牌型。普通手牌按真实牌型结算；私有老千按合法宣告结算。</p>';
      }
      if(['bet1','bet2'].includes(state.phase))content+='<p>轮到 '+esc(state.currentName)+' · 本阶段总下注'+state.currentBet+'</p><label>加注到本阶段总额 <input id="love-raise" type="number" min="1" step="1" value="'+(state.currentBet+1)+'"></label>';
      if(state.phase==='round_result'||over)content+='<p>本轮：'+(state.result?.tie?'平局，底池结转':esc(state.result?.winnerName||''))+' · '+esc(state.result?.reason||'')+(state.result?.penalty?' · 老千额外支付'+state.result.penalty+'筹码':'')+'</p>';
      if(over)content+='<strong>🏁 整场：'+esc(state.winner)+'</strong>'+state.ranking.map(r=>'<p>'+esc(r.name)+' · '+r.chips+'筹码 · 奖励'+r.coinReward+'游戏币 · 好感'+r.affectionDelta+'</p>').join('');
      surface.innerHTML=content+'</div>';
      const disable=state.isMyTurn?'':'disabled';
      if(over)buttons.innerHTML=owner?'<button onclick="execWebGameAction(\'love\', \'restart\')">重新开始</button>':'';
      else if(state.phase==='round_result')buttons.innerHTML='<button '+disable+' onclick="execWebGameAction(\'love\', \'next_round\')">确认结果，开始下一轮</button>';
      else if(state.phase==='reveal_confirm')buttons.innerHTML='<button '+disable+' onclick="execWebGameAction(\'love\', \'confirm_reveal\')">确认双方同步公开</button>';
      else if(state.phase==='reveal')buttons.innerHTML='<button '+(!me||state.ownLocked?'disabled':'')+' onclick="execWebGameAction(\'love\', \'reveal\', {optionIndex:Number(document.getElementById(\'love-reveal-option\').value)})">锁定我的公开牌与宣告</button>';
      else buttons.innerHTML=['check','call','allin','fold'].map((a,i)=>'<button '+disable+' onclick="execWebGameAction(\'love\', \''+a+'\')">'+['过牌','跟注','全押','弃牌'][i]+'</button>').join('')+'<button '+disable+' onclick="execWebGameAction(\'love\', \'raise\', {amount:Number(document.getElementById(\'love-raise\').value)})">加注到指定总额</button>';
      if(isSingle&&!over)buttons.innerHTML+='<button onclick="execWebGameAction(\'love\', \'restart\')">重开练习</button>';
    }

`;
source=source.slice(0,start)+ui+source.slice(end);
source=source.replace("['demon','fishingCard','auction','dmd'].includes(g)","['demon','fishingCard','auction','dmd','love'].includes(g)");
source=source.replace("g === 'fishingCard' || g === 'dmd'","['fishingCard','dmd','love'].includes(g)");
source=source.replace("maxInput.disabled = g === 'fishingCard';","maxInput.disabled = g === 'fishingCard' || g === 'love';");
fs.writeFileSync(file,source);
