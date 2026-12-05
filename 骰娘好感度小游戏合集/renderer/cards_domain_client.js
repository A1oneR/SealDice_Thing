'use strict';
(() => {
 const $=id=>document.getElementById(id),labels={poker:'德州扑克淘汰赛',landlord:'斗地主 · 经典牌桌'};
 let state=null,owner=null,game='poker',view=null,busy=false,epoch=0,fingerprint='',selection=new Set();
 const main=document.createElement('div');main.id='view-cards';main.className='view-content full-scroll-pane';main.style.display='none';
 main.innerHTML=`<div class="pane-header"><div class="pane-title">德州与斗地主</div><small id="cards-account"></small></div>
 <nav id="cards-tabs" class="arcade-tabs" aria-label="扑克玩法"></nav>
 <section class="leisure-console cards-console"><header class="cards-header"><h2 id="cards-title"></h2><span id="cards-subtitle"></span></header>
 <details id="cards-setup" open><summary>入场、联机与规则</summary><div id="cards-controls" class="arcade-controls"></div><div id="cards-rooms" class="arcade-controls"></div></details>
 <div class="cards-workspace"><div id="cards-overview" class="cards-overview" aria-label="响应式牌桌"></div><aside id="cards-actions" class="arcade-controls" aria-label="本回合操作"></aside>
 <section class="cards-hand-wrap"><h3 id="cards-hand-title">我的手牌</h3><div id="cards-hand" class="cards-hand"></div></section></div>
 <p id="cards-receipt" aria-live="polite"></p><div class="cards-more"><button id="cards-zoom">查看完整原票面</button><span id="cards-paint-status" role="status"></span></div>
 <details class="cards-native-art"><summary>展开原插件票面</summary><div class="cards-picture"><canvas id="cards-table" hidden aria-label="原JS插件牌桌"></canvas></div></details>
 <details><summary>规则、排名与操作记录</summary><pre id="cards-text"></pre></details></section>`;
 $('view-profile').parentElement.append(main);
 const nav=document.createElement('button');nav.className='nav-tab-btn';nav.dataset.view=main.id;nav.textContent='♠ 德州与斗地主';nav.onclick=()=>open(game);$('console-main-nav').append(nav);
 const zoom=document.createElement('dialog');zoom.id='cards-zoom-dialog';zoom.innerHTML='<form method="dialog"><button>关闭放大</button></form><div class="arcade-zoom-scroll"><canvas aria-label="完整原插件牌桌"></canvas></div>';document.body.append(zoom);
 $('cards-zoom').onclick=()=>{if(!$('cards-table').hidden){window.estateCanvas.copy($('cards-table'),zoom.querySelector('canvas'));zoom.showModal();}};
 function open(next){++epoch;game=next;view=null;selection.clear();fingerprint='';switchConsoleTab(main.id);render();}
 for(const [key,label] of Object.entries(labels)){const b=document.createElement('button');b.textContent=label;b.dataset.cardsGame=key;b.onclick=()=>open(key);$('cards-tabs').append(b);}
 function button(label,args,disabled=false){const b=document.createElement('button');b.type='button';b.textContent=label;b.disabled=busy||!state||disabled;b.onclick=()=>{const a=typeof args==='function'?args():args;if(a)send(a);};return b;}
 function field(id,label,value,type='text'){const l=document.createElement('label');l.textContent=label+' ';const i=document.createElement('input');i.id=id;i.type=type;i.value=value;if(type==='number'){i.min='1';i.step='1';i.inputMode='numeric';}l.append(i);return l;}
 function picker(id,options){const s=document.createElement('select');s.id=id;for(const [label,value] of options)s.add(new Option(label,value));return s;}
 function chosen(){return view||state?.leisure?.[game];}
 function table(v){return v?.pokerTable||v?.landlordTable;}
 async function paint(v){if(!v){window.estateCanvas.clear($('cards-table'));return;}const turn=epoch;$('cards-paint-status').textContent='正在本地绘制牌桌…';try{await window.estateCanvas.mount($('cards-table'),v);if(turn===epoch){$('cards-paint-status').textContent='';if(zoom.open)window.estateCanvas.copy($('cards-table'),zoom.querySelector('canvas'));}}catch(e){if(turn===epoch)$('cards-paint-status').textContent=e.message;}}
 let setupKey='';
 function text(tag,value,className=''){const e=document.createElement(tag);e.textContent=value;e.className=className;return e;}
 function cardStrip(cards,className){const strip=document.createElement('div');strip.className=className;for(const raw of cards){const c=document.createElement('canvas');c.setAttribute('aria-label',raw?.hidden?'暗牌':raw?(raw.rank==='T'?'10':raw.rank)+' '+(raw.suit||''):'等待发牌');window.estateCanvas.card(c,raw||{hidden:true});if(!raw)c.classList.add('cards-empty');strip.append(c);}return strip;}
 function compact(v,s){const host=$('cards-overview');host.replaceChildren();
  const live=s&&!['waiting','finished','menu'].includes(s.status),key=game+':'+(live?'live':'lobby');if(key!==setupKey){setupKey=key;$('cards-setup').open=!live;}
  main.dataset.game=game;main.dataset.phase=s?.status||'menu';
  if(!state)return;
  if(!s||s.status==='menu'){host.append(text('h3',game==='poker'?'德州扑克 · 淘汰赛':'斗地主 · 经典牌桌'),text('p',v?.tutorial?'规则已展开，可在下方查看全文。':'从上方选择人机或创建联机牌桌。'));return;}
  const players=s.seats||s.players,turn=players.find(x=>x.isTurn),stats=document.createElement('div');stats.className='cards-table-status';
  stats.append(text('strong',game==='poker'?s.stage:`第 ${s.round}/${s.maxRounds} 局 · ${s.doubleDeck?'四人双副':'三人单副'}`),text('span',game==='poker'?`底池 ${s.pot} · 当前注 ${s.currentBet}`:`倍率 ×${s.multiplier} · ${({waiting:'等待入座',bidding:'叫地主',landlordReveal:'明牌选择',reportChoice:'报到选择',reportPlayChoice:'报到选择',playing:'出牌中',finished:'比赛结算'})[s.status]||s.status}`));host.append(stats);
  const seats=document.createElement('div');seats.className='cards-seats';
  for(const [i,p] of players.entries()){const seat=document.createElement('article');seat.className='cards-seat';seat.dataset.turn=String(!!p.isTurn);seat.dataset.self=String(i===s.viewerIndex);seat.append(text('strong',p.name+(i===s.viewerIndex?' · 我':'')),text('span',game==='poker'?`${p.stack} 筹码 · 已注 ${p.roundBet}`:`${({landlord:'地主',farmer:'农民',unknown:'未定身份'})[p.role]||p.role} · 剩余 ${p.handCount} 张`));seat.append(text('small',game==='poker'?[p.isDealer?'庄家':'',p.status].filter(Boolean).join(' · '):p.lastAction||'等待操作'));
   if(game==='poker'&&i!==s.viewerIndex)seat.append(cardStrip(p.cards||[],'cards-seat-cards'));seats.append(seat);
  }host.append(seats);
  const board=document.createElement('div');board.className='cards-public-board';
  if(game==='poker'){board.append(text('span','公共牌'),cardStrip(s.board||[],'cards-community'));}
  else{const header=document.createElement('div');header.className='cards-public-label';header.append(text('span',s.currentPlay?.length?(s.displayPlayerName||'上家')+' 出牌':s.displayPassed?'上家不出':'本轮尚未出牌'));if(s.bottom?.length)header.append(cardStrip(s.bottom,'cards-bottom'));board.append(header,cardStrip(s.currentPlay||[],'cards-current-play'));
   for(const [i,p] of players.entries())if(i!==s.viewerIndex&&p.hand?.length){const open=document.createElement('div');open.className='cards-open-hand';open.append(text('span',p.name+' · 明牌'),cardStrip(p.hand,'cards-current-play'));board.append(open);}
  }host.append(board);host.append(text('p',turn?'▶ '+(turn.name===players[s.viewerIndex]?.name?'轮到你操作':turn.name+' 正在操作'):s.status==='waiting'?'添加玩家或机器人后开局':'本轮已结束，可查看记录与排名','cards-turn-note'));
 }
 async function send(args){if(busy)return;if(!currentSession?.token){showLoginModal();return;}const token=currentSession.token,turn=epoch,initial=game;busy=true;render(true);
  try{const r=await fetch('/api/estate/command',{method:'POST',headers:{'Content-Type':'application/json','x-session-token':token},body:JSON.stringify({domain:initial,args,requestId:window.newEstateRequestId()})}),data=await r.json();if(currentSession?.token!==token)return;if(!r.ok||!data.ok)throw Error(data.error||'操作失败');state=data.state;window.estateConsole.accept(data);selection.clear();
   if(turn!==epoch)return;
   for(const frame of data.replay||[]){if(turn!==epoch||currentSession?.token!==token)break;view=frame;render(true);await new Promise(resolve=>setTimeout(resolve,1500));}
   if(turn!==epoch)return;view=data.view||state.leisure[initial];$('cards-receipt').textContent=data.view?.quote||table(data.view)?.lastAction||table(data.view)?.logs?.at(-1)||data.message||'';
  }catch(e){if(turn===epoch){$('cards-receipt').textContent=e.message;toast(e.message,'error');}}
  finally{busy=false;render(true);}
 }
 function render(force=false){if(!main.classList.contains('active')&&!force)return;const v=chosen(),s=table(v),key=JSON.stringify([game,v,busy]);if(!force&&key===fingerprint)return;fingerprint=key;
  for(const b of $('cards-tabs').children){b.disabled=busy;b.setAttribute('aria-selected',String(b.dataset.cardsGame===game));}
  $('cards-account').textContent=state?`${playerProfile.name} · ${state.coins.toLocaleString()} 币`:'登录后与 QQ 档案共用余额';$('cards-title').textContent=v?.title||labels[game];$('cards-subtitle').textContent=v?.subtitle||'';$('cards-text').textContent=[...(v?.lines||[]),v?.quote].filter(Boolean).join('\n');compact(v,s);
  const controls=$('cards-controls'),rooms=$('cards-rooms'),actions=$('cards-actions'),hand=$('cards-hand'),old=Object.fromEntries([...main.querySelectorAll('input,select')].map(x=>[x.id,x.value]));controls.replaceChildren();rooms.replaceChildren();actions.replaceChildren();hand.replaceChildren();
  if(!state){window.estateCanvas.clear($('cards-table'));return;}
  const active=!!s?.seated&&!['menu','finished'].includes(s.phase||s.status),waiting=s?.status==='waiting';
  let modeArgs=()=>[];
  if(game==='landlord'){const seats=picker('cards-seats',[['三人单副牌','三人'],['四人双副牌','四人']]),duration=picker('cards-duration',[['单局 · 50币','单局'],['短时3局 · 100币','短时'],['中时6局 · 100币','中时'],['长时12局 · 100币','长时']]);controls.append(seats,duration);modeArgs=()=>[seats.value,duration.value];controls.append(button('12副牌锦标赛 · 500币',()=>['锦标赛',seats.value],active));}
  controls.append(button('开始人机对局',()=>['人机',...modeArgs()],active),button('创建联机牌桌',()=>['联机开房',...modeArgs()],active),button('规则教程',['教程']));
  if(game==='poker')for(const page of [2,3])controls.append(button('教程第'+page+'页',['教程',String(page)]));
  const back=button('返回当前牌局',[]);back.onclick=()=>{view=null;selection.clear();render(true);};controls.append(back);
  const bound=state.leisure.activeRooms?.[game];if(bound){const label=document.createElement('strong');label.textContent='当前房间：'+(bound.startsWith('web-room-')?bound.slice(9):'QQ联动房间');rooms.append(label,button('返回个人牌桌',['返回单人'],active));}
  rooms.append(field('cards-room-code','六位房间码',''),button('加入联机牌桌',()=>['联机加入',$('cards-room-code').value.trim()],active));
  for(const room of state.leisure.rooms.filter(x=>x.game===game&&x.status==='waiting'))rooms.append(button(`${room.code} · ${room.owner} · ${room.players}人`,['联机加入',room.code],active));
  if(waiting){if(s.owner)actions.append(field('cards-bot-count','机器人数量','1','number'),button('添加机器人',()=>['机器人',$('cards-bot-count').value]),button('开始牌局',['开始']),button('清理牌桌并退款',['清理']));if(s.seated)actions.append(button('退出等待房间并退款',['退出']));}
  if(game==='poker'&&s){const me=s.seats?.[s.viewerIndex],playing=s.status==='playing'&&s.viewerTurn,toCall=Math.max(0,s.currentBet-(me?.roundBet||0));
   for(const [label,op] of [['过牌','过牌'],['跟注 '+toCall,'跟注'],['全押','全押'],['弃牌','弃牌']])actions.append(button(label,[op],!playing||op==='过牌'&&toCall>0));
   actions.append(field('cards-raise','加注增量',String(s.minRaise||50),'number'),button('加注',()=>['加注',$('cards-raise').value],!playing));
   if(s.status==='between_hands')actions.append(button('下一手 · 沿用筹码',['下一手'],!s.seated));if(s.status==='finished')actions.append(button('下一局 · 重新入场',['下一局'],!s.seated));
   showHand(me?.cards||[],false);
  }else if(game==='landlord'&&s){const own=s.viewerIndex===s.landlordIndex;
   if(s.status==='bidding')for(const [label,args] of [['不叫',['不叫']],['叫1倍',['叫','1']],['叫2倍',['叫','2']],['叫3倍',['叫','3']]])actions.append(button(label,args,!s.viewerTurn));
   if(s.status==='landlordReveal')actions.append(button(s.doubleDeck?'摊打明牌':'明牌',['明牌'],!own),button('保持暗牌',['不明牌'],!own));
   if(['reportChoice','reportPlayChoice'].includes(s.status))for(const [label,op] of [['报到打','报到打'],['报到不打','报到不打'],['不报到','不报到']])actions.append(button(label,[op],!own));
   showHand(s.players?.[s.viewerIndex]?.hand||[],true);
   if(s.status==='playing'){const playing=s.viewerTurn;actions.append(button('打出所选牌',()=>{const cards=s.players[s.viewerIndex].hand,chosen=[...selection].sort((a,b)=>a-b).map(i=>cards[i].rank);return chosen.length?['出牌',...chosen]:null;},!playing||!selection.size),button('不出',['不出'],!playing||!s.canPass));
    const clear=button('清空选牌',[]);clear.onclick=()=>{selection.clear();render(true);};actions.append(clear,field('cards-play-text','也可输入牌型，如333或10JQKA',''),button('按文本出牌',()=>{const text=$('cards-play-text').value.trim();return text?['出牌',text]:null;},!playing));}
   if(s.status==='finished')actions.append(button('回到大厅',['下一局'],!s.seated));if(s.seated&&!s.viewerTurn&&['playing','bidding'].includes(s.status))actions.append(button('推进机器人回合',['推进']));
  }
  for(const [id,value] of Object.entries(old))if(id&&$(id))$(id).value=value;main.querySelectorAll('input,select').forEach(x=>x.disabled=busy);$('cards-zoom').disabled=busy;paint(v);
 }
 function showHand(cards,selectable){document.getElementById('cards-hand').dataset.dense=String(cards.length>20);$('cards-hand-title').textContent=cards.length?'我的手牌'+(selectable?' · 点击选牌，再确认出牌':' · 仅本人可见'):'入座后显示自己的手牌';for(const [i,c] of cards.entries()){const b=document.createElement('button');b.type='button';b.dataset.cardIndex=i;b.dataset.selected=String(selection.has(i));b.setAttribute('aria-label',(i+1)+'. '+(c.hidden?'暗牌':c.rank+' '+(c.suit||'')));const canvas=document.createElement('canvas'),label=document.createElement('span');label.textContent=c.hidden?'暗牌':c.rank;window.estateCanvas.card(canvas,c);b.append(canvas,label);b.disabled=busy||!selectable||table(chosen())?.status!=='playing'||!table(chosen())?.viewerTurn;b.onclick=()=>{selection.has(i)?selection.delete(i):selection.add(i);render(true);};$('cards-hand').append(b);}}
 window.cardsConsole={async replayRealtime(next,id,domain,frames,valid){if(domain!==game||busy||owner!==id){this.update(next,id);return;}const turn=epoch;busy=true;try{for(const frame of frames){if(!valid()||turn!==epoch||currentSession?.playerId!==id)break;view=frame;render(true);await new Promise(resolve=>setTimeout(resolve,1500));}}finally{busy=false;if(valid()&&turn===epoch){view=null;state=next;render(true);}}},version:'20261013-fx-intent-heart',open,update(next,id){if(id!==owner){++epoch;owner=id;view=null;selection.clear();zoom.close();window.estateCanvas.clear($('cards-table'));window.estateCanvas.clear(zoom.querySelector('canvas'));$('cards-overview').replaceChildren();$('cards-hand').replaceChildren();$('cards-hand-title').textContent='入座后显示自己的手牌';$('cards-text').textContent='';$('cards-paint-status').textContent='';$('cards-receipt').textContent='';fingerprint='';}const prior=table(chosen()),incoming=table(next?.leisure?.[game]);state=next;if(!busy){if(JSON.stringify(prior)!==JSON.stringify(incoming))selection.clear();if(!view?.tutorial)view=null;render();}}};
 window.cardsConsole.update(window.estateConsole.getState(),currentSession?.playerId||null);
})();
