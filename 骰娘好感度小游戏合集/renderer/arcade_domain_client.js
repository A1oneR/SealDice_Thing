'use strict';
(() => {
  const $=id=>document.getElementById(id),labels={slot:'拉莱耶之轮',videoPoker:'视频扑克',lottery:'双色球',deathDice:'生死骰',loan:'九出十三归'};
  let tab='scratch',state=null,owner=null,busy=false,view=null,renderSequence=0,imageKey='',selected=new Set();
  const imageCache=new Map();let imageRequest=null,imageBytes=0;
  const panel=$('estate-scratch-panel');
  const original=document.createElement('div');original.id='arcade-instant';
  for(const id of ['estate-scratch-ticket','estate-scratch-receipt'])original.append($(id));
  original.prepend(panel.querySelector('.estate-scratch-controls'));
  panel.append(original);
  panel.querySelector('h3,h2')?.replaceChildren(document.createTextNode('骰娘游艺厅 · 刮刮乐合集'));
  const nav=document.createElement('nav');nav.className='arcade-tabs';nav.setAttribute('aria-label','刮刮乐子玩法');
  for(const [key,label] of Object.entries({scratch:'即开票',...labels})){const b=document.createElement('button');b.type='button';b.dataset.arcadeTab=key;b.textContent=label;b.onclick=()=>{tab=key;view=null;selected.clear();imageKey='';render();};nav.append(b);}original.before(nav);
  const host=document.createElement('div');host.id='arcade-play';host.hidden=true;host.innerHTML=`
    <div class="arcade-heading"><div><h3 id="arcade-title"></h3><p id="arcade-subtitle"></p></div><button id="arcade-refresh">刷新档案</button></div>
    <div id="arcade-order" class="arcade-controls"></div>
    <div id="arcade-choices" class="arcade-controls"></div>
    <div id="arcade-hand" class="arcade-hand"></div>
    <div class="arcade-picture"><canvas id="arcade-image" aria-label="原 JS 插件的游艺票面" hidden></canvas><span id="arcade-image-status" role="status"></span></div>
    <button id="arcade-zoom" type="button">放大票面</button><p id="arcade-receipt" aria-live="polite"></p><details><summary>票面文字与规则</summary><div id="arcade-text"></div></details>`;panel.append(host);
  const zoom=document.createElement('dialog');zoom.id='arcade-zoom-dialog';zoom.innerHTML='<form method="dialog"><button>关闭放大</button></form><div class="arcade-zoom-scroll"><canvas aria-label="原插件完整票面，可横向滚动查看细节"></canvas></div>';document.body.append(zoom);
  $('arcade-zoom').onclick=()=>{const img=$('arcade-image');if(img.hidden)return;window.estateCanvas.copy(img,zoom.querySelector('canvas'));zoom.showModal();};
  $('arcade-refresh').onclick=()=>window.estateConsole.refresh(true);
  function button(label,args){const b=document.createElement('button');b.type='button';b.textContent=label;b.disabled=busy||!state;b.onclick=()=>send(args);return b;}
  function amount(id,label,value,min=1,step=1){const l=document.createElement('label');l.textContent=label+' ';const i=document.createElement('input');i.id=id;i.type='number';i.min=String(min);i.step=String(step);i.value=String(value);i.inputMode='numeric';l.append(i);return l;}
  function wager(id){const n=Number($(id).value);if(!Number.isSafeInteger(n)||n<1)throw Error('请输入正整数投注额');return String(n);}
  async function send(args){if(busy)return;if(!currentSession?.token){showLoginModal();return;}busy=true;renderControls();const token=currentSession.token,requestId=window.newEstateRequestId();
    try{const response=await fetch('/api/estate/command',{method:'POST',headers:{'Content-Type':'application/json','x-session-token':token},body:JSON.stringify({domain:tab,args,requestId})});const data=await response.json();if(currentSession?.token!==token)return;if(!response.ok||!data.ok)throw Error(data.error||'操作未完成');
      window.estateConsole.accept(data,{skipArcade:true});state=data.state;view=data.view;selected.clear();render(true);
      $('arcade-receipt').textContent=[data.view?.quote,data.view?.lotteryScene?.status,data.message].filter(Boolean).join('\n');
    }catch(e){$('arcade-receipt').textContent=e.message;toast(e.message,'error');}finally{busy=false;renderControls();}}
  function clickBet(button,args){button.onclick=()=>{try{send(args());}catch(e){toast(e.message,'error');}};}
  function renderControls(){
    if(tab==='scratch')return;const order=$('arcade-order'),choices=$('arcade-choices'),hand=$('arcade-hand');
    const oldValues=Object.fromEntries([...order.querySelectorAll('input,select,textarea')].map(e=>[e.id,e.value]));order.replaceChildren();choices.replaceChildren();hand.replaceChildren();
    if(tab==='slot'){
      order.append(amount('arcade-slot-bet','总投注（20线，20的倍数）',20,20,20));const b=button(state?.arcade?.freeSpins?'继续免费旋转':'旋转',[]);clickBet(b,()=>[wager('arcade-slot-bet')]);order.append(b);
      if(state?.arcade?.freeSpins){$('arcade-slot-bet').disabled=true;choices.append(document.createTextNode(`免费旋转剩余 ${state.arcade.freeSpins.remaining} 次 · 锁定投注 ${state.arcade.freeSpins.lockedBet} 币`));}
      for(let page=1;page<=2;page++)choices.append(button('规则 '+page,['规则',String(page)]));
    }else if(tab==='videoPoker'){
      const scene=view?.videoPokerScene,current=state?.arcade?.videoPoker?.videoPokerScene,active=current&&!['menu','stats','complete'].includes(current.phase);
      const l=document.createElement('label');l.textContent='机型 ';const variant=document.createElement('select');variant.id='arcade-poker-variant';for(const v of ['J或更好','狂野的2','五手扑克'])variant.add(new Option(v,v));l.append(variant);order.append(l,amount('arcade-poker-bet','总投注',10));
      const b=button('发牌',[]);b.disabled=busy||!state||active;clickBet(b,()=>[wager('arcade-poker-bet'),variant.value]);order.append(b,button('统计',['统计']));
      if(scene?.mode==='stats'&&active)choices.append(button('返回当前牌局',['帮助']));
      if(scene?.phase==='deal'){
        for(const [i,c] of scene.hand.entries()){const l=document.createElement('label');l.className='arcade-card';const img=document.createElement('canvas');img.setAttribute('aria-label',c.suit+' '+c.rank);window.estateCanvas.paintCard(img,'fourKnife',c);const box=document.createElement('input');box.type='checkbox';box.checked=selected.has(i+1);box.disabled=busy;box.onchange=()=>{box.checked?selected.add(i+1):selected.delete(i+1);l.dataset.held=String(box.checked);};l.dataset.held=String(box.checked);l.append(img,box,document.createTextNode('保留 '+(i+1)));hand.append(l);}
        const keep=button('保留所选并换牌',[]);keep.onclick=()=>send(['保留',selected.size?[...selected].sort().join(','):'不留']);choices.append(keep,button('全部换牌',['换','全部']),button('全部保留',['保留','全部']));
      }
      if(scene?.phase==='offer')choices.append(button('收下奖金',['收下']),button('翻牌比大小',['翻牌']));
      if(scene?.phase==='gamble'){choices.append(button('比大',['比大']),button('比小',['比小']));if(!scene.cashoutLocked)choices.append(button('收下奖金',['收下']));choices.append(button('放弃奖金',['放弃']));}
      if(scene?.phase==='revive')choices.append(button('支付 '+scene.reviveCost+' 币复活',['复活']),button('放弃奖金',['放弃']));
    }else if(tab==='lottery'){
      const label=document.createElement('label');label.className='arcade-lottery-numbers';label.textContent='5个红球（1–15）＋1个蓝球（1–4）';const input=document.createElement('textarea');input.id='arcade-lottery-numbers';input.rows=2;input.placeholder='1 2 3 4 5 1；多组用 / 分隔';input.value='1 2 3 4 5 1';label.append(input);order.append(label,amount('arcade-lottery-count','每组倍投注数',1));
      const buy=button('购买选号',[]);clickBet(buy,()=>['网页批量',input.value.trim().replace(/[；;|]/g,' / ').replace(/\//g,' / ')+' x'+wager('arcade-lottery-count')]);const random=button('机选一组并倍投',[]);clickBet(random,()=>['机选倍投',wager('arcade-lottery-count')]);order.append(buy,random);
      for(const [label,op] of [['待开奖','状态'],['兑奖','兑奖'],['兑奖结果','兑奖结果'],['历史','历史']])choices.append(button(label,[op]));
      const sc=view?.lotteryScene;if(sc?.totalPages>1)for(const [label,p] of [['上一页',sc.page-1],['下一页',sc.page+1]]){const op=sc.mode==='history'?'历史':sc.mode==='result'?'兑奖结果':'状态',b=button(label,[op,String(p)]);b.disabled=busy||p<1||p>sc.totalPages;choices.append(b);}
      choices.append(document.createTextNode('每日18:00开奖，下一次18:00前兑奖；机选一组的全部倍投共用号码。'));
    }else if(tab==='deathDice'){
      choices.append(document.createTextNode('本玩法按原规则押上当前全部余额。简单生还返还1.2倍，困难返还3倍。'));
      for(const v of ['简单','困难']){const b=button(v+' · 全额投掷',[v]);b.onclick=()=>{if(window.confirm(`确认以全部 ${state.coins.toLocaleString()} 币投注${v}生死骰？`))send([v]);};order.append(b);}
    }else if(tab==='loan'){const sc=view?.loanScene;const borrow=button('申请借款',['申请']),repay=button('主动还款',['还款']);borrow.disabled=busy||!state||!sc?.eligible;repay.disabled=busy||!state||!sc?.canRepay;order.append(borrow,repay,button('查看账页',['状态']));}
    for(const [id,value] of Object.entries(oldValues))if($(id))$(id).value=value;
    for(const e of order.querySelectorAll('input,select,textarea'))if(busy)e.disabled=true;
  }
  const playedAnimations=new Set();
  function clearImages(){++renderSequence;imageKey='';playedAnimations.clear();window.estateCanvas.clear($('arcade-image'));}
  async function image(view,replay=false){const canvas=$('arcade-image'),status=$('arcade-image-status');if(!view){++renderSequence;imageKey='';window.estateCanvas.clear(canvas);status.textContent='登录后显示原插件票面';return;}
    const key=JSON.stringify(view);if(key===imageKey&&!replay)return;const seq=++renderSequence;imageKey=key;status.textContent='正在本地绘制…';
    try{const animate=!playedAnimations.has(key);playedAnimations.add(key);while(playedAnimations.size>64)playedAnimations.delete(playedAnimations.values().next().value);await window.estateCanvas.mount(canvas,view,{animate});if(seq===renderSequence)status.textContent='';}
    catch(e){if(seq===renderSequence){status.textContent='票面绘制失败，可展开下方文字查看；'+e.message;imageKey='';}}
  }
  function render(replay=false){for(const b of nav.querySelectorAll('button'))b.setAttribute('aria-selected',String(b.dataset.arcadeTab===tab));original.hidden=tab!=='scratch';host.hidden=tab==='scratch';if(tab==='scratch'){++renderSequence;window.estateCanvas.stop($('arcade-image'));imageKey='';return;}
    view=view||state?.arcade?.[tab]||null;$('arcade-title').textContent=labels[tab];$('arcade-subtitle').textContent=state?`可用余额 ${state.coins.toLocaleString()} 币 · 共享大奖储备 ${state.arcade.jackpot.toLocaleString()} 币 · 投注无固定最大额`:'请先登录庄园';
    $('arcade-text').textContent=[view?.title,view?.subtitle,...(view?.lines||[]),view?.quote].filter(Boolean).join('\n');renderControls();image(view,replay);}
  window.arcadeConsole={version:'20261013-fx-intent-heart',update(next,id){if(owner!==id){owner=id;view=null;selected.clear();clearImages();zoom.close();window.estateCanvas.clear(zoom.querySelector('canvas'));$('arcade-receipt').textContent='';}state=next;if(!view?.lotteryScene||!['history','result'].includes(view.lotteryScene.mode))view=null;render();},getTab:()=>tab};
  window.arcadeConsole.update(window.estateConsole.getState(),currentSession?.playerId||null);
})();
