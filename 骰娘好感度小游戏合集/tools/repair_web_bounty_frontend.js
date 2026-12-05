'use strict';
const fs=require('fs'),path=require('path');const file=path.join(__dirname,'../renderer/estate_console.html');let s=fs.readFileSync(file,'utf8');
const start=s.indexOf('    function renderBountyStage('),end=s.indexOf('    function renderStageView(',start);if(start<0||end<0)throw new Error('Missing bounded render block');
const render=String.raw`    function renderBountyStage(state, isSingle = false) {
      const surface=setupStageCommon(isSingle?'🗺️ 赏金对决 · 单排练习':'🗺️ 赏金对决 · '+state.mapName,
        '第 '+state.round+'/'+state.maxRounds+' 回合 · '+(state.modeKey==='solo'?'单排5Bot':state.modeKey==='duo'?'双人PvE':'多人猎场'),isSingle?'单机练习':'#'+state.id,state.logs);
      const me=(state.players||[]).find(p=>p.id===state.ownId),finished=state.status==='finished';
      const terrain={P:'#263c31',F:'#25452e',H:'#595246',W:'#263e53',G:'#493b50'};
      surface.innerHTML='<div style="width:100%;min-width:0;display:grid;gap:12px">'+
        (me?'<div>坐标 <b>'+escapeHtml(me.pos)+'</b> · HP '+me.hp+'/'+me.maxHp+' · 耐力 '+me.stamina+'/3 · Lv'+me.level+' · 线索 '+me.clues+'<br>'+escapeHtml((me.weapons||[]).join(' / '))+' · 弹仓 '+me.ammo+' / 备弹 '+me.reserve+'<br>道具：'+escapeHtml((me.items||[]).join('、'))+'<br>特质：'+escapeHtml([...(me.traits||[]),...(me.fieldTraits||[])].join('、')||'无')+'</div>':'<div>观战：只显示公共地图和结算</div>')+
        '<div>🚪 撤离点 '+escapeHtml((state.exits||[]).join('、'))+'（第3回合开放） · 🔍 线索 '+escapeHtml((state.clues||[]).join('、'))+'<br>Boss范围 '+escapeHtml((state.bossArea||[]).join('、')||'尚未定位')+'</div>'+
        '<div id="bounty-grid" style="display:grid;grid-template-columns:repeat(13,minmax(0,1fr));gap:2px;width:100%">'+(state.cells||[]).map(c=>{
          const pos=String.fromCharCode(65+c.x)+(c.y+1),mark=c.marker==='self'?'🧍':c.marker==='ally'?'🤝':c.enemyCount?'👤':c.monster?'🐺':c.eventMarker||c.clue&&'🔍'||c.exit&&'🚪'||c.bossArea&&'👹'||'';
          return '<button data-bounty-cell="'+pos+'" title="'+escapeHtml(pos+' '+(c.landmark||'')+(c.event?' '+c.event:''))+'" style="min-width:0;padding:4px 0;min-height:36px;font-size:10px;border:1px solid '+(c.marker==='self'?'#ecc94b':c.known?'#9ae6b4':'#4a5568')+';background:'+terrain[c.terrain]+';color:white;overflow:hidden">'+pos+'<br>'+mark+'</button>';
        }).join('')+'</div>'+
        '<div style="font-size:12px">绿色边框为近期侦查范围；敌人标记为上次目击位置。点击格子填入行动坐标。所有真人锁定后同时结算两次行动。</div>'+
        '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:6px">'+(state.players||[]).map(p=>'<div style="padding:6px;border:1px solid #4a5568">'+escapeHtml(p.name)+' · 队'+p.teamId+' · '+escapeHtml(p.status)+(p.pos?' · '+escapeHtml(p.pos):'')+'</div>').join('')+'</div>'+
        (finished?'<div><b>猎场结束</b><br>'+(state.ranking||[]).map(p=>p.rank+'. '+escapeHtml(p.name)+' · '+escapeHtml(p.status)+' · 赏金'+(p.bounty?'带出':'未带出')+' · '+p.reward+'币').join('<br>')+'</div>':'<div>等待提交：'+escapeHtml((state.waitingFor||[]).join('、')||'正在结算')+'</div>')+
        '<details><summary>行动语法与规则</summary><div style="line-height:1.8;font-size:13px">普通移动一格；冲刺两格消耗1耐力。单独提交两格移动或三至四格冲刺会自动拆为两动。<br>示例：移动C4；侦查 / 瞄准；开火D5 / 切换2；换弹 / 使用 急救包；等待。<br>其他行动：搜索、线索、止血、迅捷换弹、扫射D5 3、爆头D5、轻击D5、重击D5、换装 D5 1 2、拉人、放逐、拾取赏金、劫掠、透视D5、撤离。<br>放逐要求已击杀Boss且同格；两回合后拾取赏金；持赏金撤离才有金币奖励。实际操作由源码检查弹药、道具、耐力与目标。<br>联机使用QQ端当前猎人及配装；仓库、购买与技能配置继续使用QQ指令。单人练习不结算真实档案。</div></details></div>';
      const btns=document.getElementById('stage-action-btns');
      if(finished){btns.innerHTML='<button class="btn-active" onclick="execWebGameAction(\'bounty\',\'restart\')">重新开局</button>';return;}
      if(!state.canAct){btns.innerHTML='<span>'+(state.ownLocked?'两次行动已锁定，等待其他真人':'当前猎人已退出行动，等待本局结束')+'</span>';return;}
      const actions=['等待','移动','冲刺','侦查','搜索','瞄准','开火','换弹','切换2','治疗','线索','止血','拉人','放逐','拾取赏金','撤离'];
      btns.innerHTML='<div style="display:flex;flex-wrap:wrap;gap:6px;width:100%">'+[1,2].map(i=>'<label style="flex:1;min-width:130px">行动'+i+' <select id="bounty-action-'+i+'" style="max-width:100%">'+actions.map(a=>'<option>'+a+'</option>').join('')+'</select><input id="bounty-command-'+i+'" placeholder="等待（可填写完整行动）" style="box-sizing:border-box;width:100%;min-width:0"></label>').join('')+'</div><button class="btn-green" id="bounty-submit">锁定两次行动</button>';
      let activeSlot=1;
      for(const i of [1,2]){document.getElementById('bounty-command-'+i).onfocus=()=>activeSlot=i;document.getElementById('bounty-action-'+i).onchange=e=>{activeSlot=i;document.getElementById('bounty-command-'+i).value=e.target.value;};}
      surface.querySelectorAll('[data-bounty-cell]').forEach(b=>b.onclick=()=>{const type=document.getElementById('bounty-action-'+activeSlot).value;document.getElementById('bounty-command-'+activeSlot).value=(['等待','侦查','搜索'].includes(type)?'移动':type)+' '+b.dataset.bountyCell;});
      document.getElementById('bounty-submit').onclick=()=>execWebGameAction('bounty','submit',{commands:[1,2].map(i=>document.getElementById('bounty-command-'+i).value.trim()||'等待').join('；')});
    }

`;
s=s.slice(0,start)+render+s.slice(end);
s=s.replace("else if (g === 'bounty') { modeInput.innerHTML = '<option value=\"战棋双人排\" selected>战棋双人排 (13x13网格)</option>'; maxInput.value = '2'; }","else if (g === 'bounty') { modeInput.innerHTML = '<option value=\"pvpve\">多人猎场（六席）</option><option value=\"duo\">双人PvE（两真人四Bot）</option><option value=\"solo\">单排（五Bot）</option>'; maxInput.value = '6'; }");
s=s.replace("maxInput.disabled = ['fishingCard','love','alchemy','tomb'].includes(g)","maxInput.disabled = ['fishingCard','love','alchemy','tomb','bounty'].includes(g)");
s=s.replace("feeInput.readOnly = ['demon','fishingCard','auction','dmd','love','alchemy','tomb'].includes(g)","feeInput.readOnly = ['demon','fishingCard','auction','dmd','love','alchemy','tomb','bounty'].includes(g)");
s=s.replace("else if (g === 'auction') feeInput.value = 0","else if (['auction','bounty'].includes(g)) feeInput.value = 0");fs.writeFileSync(file,s);console.log('Native bounty UI installed');
