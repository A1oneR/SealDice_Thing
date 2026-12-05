'use strict';
const fs=require('node:fs'),path=require('node:path');const file=path.join(__dirname,'../renderer/estate_console.html');let source=fs.readFileSync(file,'utf8');
const start=source.indexOf('    function renderTombStage('),end=source.indexOf('    function renderBountyStage(',start);if(start<0||end<0)throw new Error('古墓页面边界缺失');
const ui=String.raw`    function renderTombStage(state,isSingle=false) {
      const esc=escapeHtml,over=state.status==='finished',waiting=!state.treasures;
      const surface=setupStageCommon('🏺 古墓夺宝 · '+(state.formatName||'四席轮转摸金'),waiting?'等待开局':'第'+state.gameNo+'/'+state.maxGames+'墓 · 第'+state.round+'/8轮',isSingle?'单人练习，不结算资产':'#'+state.id,state.logs||[]);
      const buttons=document.getElementById('stage-action-btns'),user=getEffectiveUser(),owner=isSingle||activeStageRoom?.hostId===user.id;
      if(waiting){surface.textContent='四人轮抽宝物，最高重量先塌方、余众最高法力再反噬、法力不足压虫者遭虫灾。常规1墓，耐久4墓。';buttons.innerHTML=owner?'<button onclick="execWebGameAction(\'tomb\', \'start\')">开启古墓并补齐四席</button>':'等待房主开始';return;}
      const me=state.players.find(p=>p.isSelf),disable=state.isMyTurn?'':'disabled';
      document.getElementById('stage-player-name').textContent=me?.name||'观战';document.getElementById('stage-player-hp').textContent='带出'+(me?.extractedValue||0)+'价值';
      document.getElementById('stage-opp-name').textContent=state.currentName||'审判完成';document.getElementById('stage-opp-hp').textContent='顺位 '+state.order.join(' → ');
      let content='<div style="display:flex;flex-direction:column;gap:12px;width:100%"><p>'+esc(state.lastAction||'')+'</p>'
        +'<div style="display:flex;flex-wrap:wrap;gap:8px">'+state.treasures.map(t=>'<div style="border:1px solid #b7791f;border-radius:8px;padding:8px;min-width:120px"><strong>'+t.slot+'. '+esc(t.name)+'</strong><p>重量'+t.weight+' · 法力'+t.magic+' · 虫'+t.scarabs+' · 值'+t.value+'</p><p>'+esc(t.effectText||'')+'</p>'+(t.claimedById?'<p>'+esc(t.claimedByName)+'已取</p>':'<button '+disable+' data-tomb-slot="'+t.slot+'" onclick="execWebGameAction(\'tomb\', \'pick\', {slot:Number(this.dataset.tombSlot)})">取走这件宝物</button>')+'</div>').join('')+'</div>'
        +state.players.map(p=>'<div style="border-top:1px solid #4a5568;padding-top:8px"><strong>'+esc(p.name)+(p.isBot?' 🤖':'')+' · '+esc(p.status)+'</strong><p>重'+p.weight+' · 法'+p.magic+' · 虫'+p.scarabs+' · 值'+p.value+(p.setBonus?'（含日月套装+'+p.setBonus+'）':'')+' · 累计带出'+p.extractedValue+'</p><p>'+p.bag.map(t=>esc(t.name)).join('、')+'</p></div>').join('');
      if(state.settlement)content+='<div>'+state.settlement.stages.map(s=>'<p><strong>'+esc(s.name)+'</strong>：'+esc(s.detail)+'</p>').join('')+'</div>';
      if(over)content+='<strong>🏁 最终排名</strong>'+state.ranking.map(r=>'<p>#'+r.rank+' '+esc(r.name)+' · 累计价值'+r.value+' · 生还'+r.survivals+'墓 · 奖励'+r.reward+'游戏币 · 好感'+r.affectionDelta+'</p>').join('');
      if(isSingle)content+='<label>练习模式 <select id="tomb-mode" onchange="execWebGameAction(\'tomb\', \'restart\', {mode:this.value})"><option value="normal" '+(state.format==='normal'?'selected':'')+'>常规一墓</option><option value="durable" '+(state.format==='durable'?'selected':'')+'>耐久四墓</option></select></label>';
      surface.innerHTML=content+'</div>';
      if(over)buttons.innerHTML=owner?'<button onclick="execWebGameAction(\'tomb\', \'restart\')">重新入墓</button>':'';
      else if(state.status==='between_games')buttons.innerHTML=me?'<button onclick="execWebGameAction(\'tomb\', \'next_expedition\')">开启下一墓</button>':'等待摸金者开启下一墓';
      else buttons.innerHTML=state.isMyTurn?'<span>请在宝物卡上选择。</span>':'<span>等待'+esc(state.currentName)+' · '+state.secondsRemaining+'秒</span><button onclick="execWebGameAction(\'tomb\', \'skip\')">替超时玩家随机取宝</button><button onclick="execWebGameAction(\'tomb\', \'step_bots\')">推进Bot</button>';
      if(isSingle&&!over)buttons.innerHTML+='<button onclick="execWebGameAction(\'tomb\', \'restart\')">重开练习</button>';
    }

`;
source=source.slice(0,start)+ui+source.slice(end);
source=source.replace("['demon','fishingCard','auction','dmd','love','alchemy'].includes(g)","['demon','fishingCard','auction','dmd','love','alchemy','tomb'].includes(g)");
source=source.replace("['fishingCard','dmd','love','alchemy'].includes(g)","['fishingCard','dmd','love','alchemy','tomb'].includes(g)");
source=source.replace("['fishingCard','love','alchemy'].includes(g)","['fishingCard','love','alchemy','tomb'].includes(g)");
source=source.replace("else if (g === 'tomb') { modeInput.innerHTML = '<option value=\"常规局\" selected>常规局 (三灾轮抽)</option>'; maxInput.value = '4'; }","else if (g === 'tomb') { modeInput.innerHTML = '<option value=\"normal\">常规1墓8轮</option><option value=\"durable\">耐久4墓</option>'; maxInput.value = '4'; }");
fs.writeFileSync(file,source);
