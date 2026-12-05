'use strict';
const fs=require('node:fs'),path=require('node:path');const file=path.join(__dirname,'../renderer/estate_console.html');let source=fs.readFileSync(file,'utf8');
const start=source.indexOf('    function renderAlchemyStage('),end=source.indexOf('    function renderTombStage(',start);if(start<0||end<0)throw new Error('炼金页面边界缺失');
const ui=String.raw`    function alchemyPlaySelection() {
      const indexes=[...document.querySelectorAll('#alchemy-hand input:checked')].map(el=>Number(el.value));
      return execWebGameAction('alchemy','collect',{indexes});
    }
    function renderAlchemyStage(state,isSingle=false) {
      const esc=escapeHtml, over=state.status==='finished', waiting=!state.labels;
      const surface=setupStageCommon('🧪 魔幻牌炼金术师',waiting?'等待四席开局':'第'+state.round+'/'+state.maxRounds+'轮 · '+state.current,isSingle?'单人练习，不结算资产':'#'+state.id,state.logs||[]);
      const buttons=document.getElementById('stage-action-btns'),user=getEffectiveUser(),owner=isSingle||activeStageRoom?.hostId===user.id;
      if(waiting){surface.textContent='80张牌、四人、每回合两次机会，每次可出同一种元素的任意多张牌。入场100，唯一冠军200。';buttons.innerHTML=owner?'<button onclick="execWebGameAction(\'alchemy\', \'start\')">开始炼金并补齐四席</button>':'等待房主开始';return;}
      const me=state.players.find(p=>p.isSelf),disable=state.isMyTurn?'':'disabled';
      document.getElementById('stage-player-name').textContent=me?.name||'观战';document.getElementById('stage-player-hp').textContent=(me?.score||0)+'分 · 余'+(me?.actionsLeft||0)+'次机会';
      document.getElementById('stage-opp-name').textContent=state.current;document.getElementById('stage-opp-hp').textContent='牌库'+state.deckCount+' · 弃牌'+state.discardCount;
      surface.innerHTML='<div style="display:flex;flex-direction:column;gap:12px;width:100%"><p>同元素任意多张，守恒随元素转化。得分=本次数量×（本次数量+全场池中同类数量）。自己的池到下次自身回合才清空。</p>'
        +'<div id="alchemy-hand" style="display:flex;flex-wrap:wrap;gap:8px">'+(me?.hand||[]).map((c,i)=>c.type==='MAGIC'?'<button '+disable+' style="color:'+state.colors[c.attr]+'" data-magic-index="'+(i+1)+'" onclick="execWebGameAction(\'alchemy\', \'use_magic\', {cardIndex:Number(this.dataset.magicIndex)})">'+(i+1)+'. '+esc(state.labels[c.attr])+'</button>':'<label style="border:1px solid '+state.colors[c.attr]+';padding:8px"><input '+disable+' type="checkbox" value="'+(i+1)+'">'+(i+1)+'. '+esc(state.labels[c.attr])+'</label>').join('')+'</div>'
        +'<p>'+esc(state.lastAction||'')+'</p>'+(state.poolClearNotice?'<p>'+esc(state.poolClearNotice)+'</p>':'')
        +state.players.map(p=>'<div style="border-top:1px solid #4a5568;padding-top:8px"><strong>'+esc(p.name)+(p.isBot?' 🤖':'')+(p.isGuest?'（游客）':'')+' · '+p.score+'分 · 手牌'+p.handCount+'张 · 池'+p.poolCount+'张</strong><p>池中元素：'+Object.entries(p.collected).map(([key,value])=>esc(state.labels[key])+' '+value).join(' · ')+'</p><p>本回合已出：'+p.playedGroups.map(group=>group.map(c=>esc(state.labels[c.attr])).join('、')).join(' / ')+'</p></div>').join('')
        +(over?'<strong>🏁 最高分：'+esc(state.winner)+'</strong>'+state.ranking.map(r=>'<p>#'+r.rank+' '+esc(r.name)+' · '+r.score+'分 · 奖励'+r.coinReward+'游戏币 · 好感'+r.affectionDelta+'</p>').join(''):'')+'</div>';
      buttons.innerHTML=over?(owner?'<button onclick="execWebGameAction(\'alchemy\', \'restart\')">再来一场</button>':''):'<button '+disable+' onclick="alchemyPlaySelection()">收集所选元素</button><button '+disable+' onclick="execWebGameAction(\'alchemy\', \'end_turn\')">结束回合并补牌</button>';
      if(!over&&!state.isMyTurn)buttons.innerHTML+='<button onclick="execWebGameAction(\'alchemy\', \'step_bots\')">推进Bot</button>';
      if(isSingle&&!over)buttons.innerHTML+='<button onclick="execWebGameAction(\'alchemy\', \'restart\')">重开练习</button>';
    }

`;
source=source.slice(0,start)+ui+source.slice(end);
source=source.replace("['demon','fishingCard','auction','dmd','love'].includes(g)","['demon','fishingCard','auction','dmd','love','alchemy'].includes(g)");
source=source.replace("['fishingCard','dmd','love'].includes(g)","['fishingCard','dmd','love','alchemy'].includes(g)");
source=source.replace("maxInput.disabled = g === 'fishingCard' || g === 'love';","maxInput.disabled = ['fishingCard','love','alchemy'].includes(g);");
fs.writeFileSync(file,source);
