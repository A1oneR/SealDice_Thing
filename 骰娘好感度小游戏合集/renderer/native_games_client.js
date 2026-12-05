'use strict';
(() => {
  const host=document.querySelector('#view-lobby .lobby-content-area');if(!host)return;
  const style=document.createElement('style');style.textContent=`
    .native-qq-panel{padding:12px;margin-bottom:12px;border:1px solid #ab814a;border-radius:10px;background:linear-gradient(145deg,#171324,#111a22);color:#ecdcbf;min-width:0}
    .native-qq-panel h3{margin:0 0 8px;font-size:16px}.native-qq-rooms,.native-qq-buttons,.native-qq-order{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0}
    .native-qq-panel button,.native-qq-panel select,.native-qq-panel input{background:#211e2b;color:#f3dfb3;border:1px solid #795f3b;border-radius:6px;padding:7px 10px;min-width:0;font-size:13px}
    .native-qq-panel button[aria-pressed=true]{border-color:#ffe2a0;background:#433425}.native-qq-panel button:disabled{opacity:.5}
    .native-qq-order input{flex:1;min-width:100px}.native-qq-order select{max-width:100%}
    .native-qq-stage{display:flex;justify-content:center;background:#090c10;border-radius:8px;overflow:hidden}
    .native-qq-stage canvas{display:block;max-width:100%;width:auto;height:auto;max-height:max(230px,calc(100dvh - 290px));object-fit:contain}
    .native-qq-panel details{font-size:13px;line-height:1.6}.native-qq-log{white-space:pre-wrap;overflow-wrap:anywhere;max-height:180px;overflow:auto}
    .native-qq-notice{font-size:13px;white-space:pre-wrap;overflow-wrap:anywhere;margin:6px 0;color:#c8bba3}
    .native-qq-detail{box-sizing:border-box;width:min(820px,calc(100vw - 24px));max-height:85dvh;padding:16px;background:#171324;color:#ecdcbf;border:1px solid #ab814a;border-radius:10px;overflow:auto}
    .native-qq-detail::backdrop{background:#0009}.native-qq-detail p{line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere}.native-qq-detail article{padding:10px;margin:8px 0;border:1px solid #795f3b;border-radius:6px;background:#211e2b}
    .native-qq-detail h4{margin:0;color:#f3dfb3}.native-qq-detail-scroll{overflow:auto}.native-qq-detail table{border-collapse:collapse;font-size:14px}.native-qq-detail th,.native-qq-detail td{border:1px solid #795f3b;padding:8px;text-align:left;min-width:45px}.native-qq-detail-actions{display:flex;gap:8px;flex-wrap:wrap}
    @media(max-width:600px){.native-qq-panel{padding:8px}.native-qq-stage canvas{max-height:55dvh}.native-qq-order button{flex:1}.native-qq-panel button{padding:8px}}
    .native-qq-stage:fullscreen{display:flex;align-items:center}.native-qq-stage:fullscreen canvas{max-height:100dvh;max-width:100vw}
  `;document.head.append(style);
  const panel=document.createElement('section');panel.className='native-qq-panel';panel.hidden=true;
  panel.innerHTML='<h3>🎲 我的 QQ 牌局</h3><div class="native-qq-notice">接续群里已有的牌局，牌面与原插件一致。</div><div class="native-qq-rooms"></div><div class="native-qq-stage"><canvas aria-label="QQ牌局私有牌面"></canvas></div><div class="native-qq-buttons"></div><div class="native-qq-order"><select aria-label="原牌局操作"></select><input aria-label="操作参数" placeholder="参数，如牌号、金额或目标"><button type="button">执行操作</button><button type="button">放大牌面</button></div><div class="native-qq-notice" role="status"></div><details><summary>牌局记录与操作说明</summary><div class="native-qq-log"></div></details>';
  host.prepend(panel);
  const dialog=document.createElement('dialog');dialog.className='native-qq-detail';dialog.setAttribute('aria-label','原牌局详细说明');panel.append(dialog);
  const list=panel.querySelector('.native-qq-rooms'),stage=panel.querySelector('.native-qq-stage'),canvas=stage.firstElementChild,buttons=panel.querySelector('.native-qq-buttons'),select=panel.querySelector('select'),input=panel.querySelector('input'),send=panel.querySelector('.native-qq-order button'),notice=panel.querySelector('[role=status]'),logs=panel.querySelector('.native-qq-log');
  let tables=[],owner=null,selected=null,busy=false,pending=null,generation=0,lastView='',queued=null,revision=-1;
  const replays=[];
  const current=()=>tables.find(row=>row.id===selected);
  function showDetail(view,operation){
    const text=(tag,value)=>{const node=document.createElement(tag);node.textContent=value||'';return node;};
    dialog.replaceChildren(text('h3',view.title),text('p',view.subtitle));
    const tutorial=view.tutorial;
    if(tutorial?.rows){const scroll=document.createElement('div');scroll.className='native-qq-detail-scroll';const table=document.createElement('table'),head=document.createElement('tr');for(const column of tutorial.columns||[])head.append(text('th',Array.isArray(column)?column[0]:column));table.append(head);for(const cells of tutorial.rows){const row=document.createElement('tr');for(const cell of cells)row.append(text('td',String(cell)));table.append(row);}scroll.append(table);dialog.append(scroll);}
    else if(tutorial?.entries){for(const entry of tutorial.entries){const card=document.createElement('article');card.append(text('h4',entry.title),text('p',entry.description||entry.detail),text('small',entry.tag));dialog.append(card);}}
    else for(const line of view.lines||[])dialog.append(text('p',line));
    dialog.append(text('p',view.quote));const actions=document.createElement('div');actions.className='native-qq-detail-actions';
    if(tutorial?.total>1)for(const [label,offset] of [['上一页',-1],['下一页',1]]){const button=text('button',label);button.type='button';button.dataset.detailPage='true';button.onclick=()=>{select.value=operation;input.value=String((tutorial.page-1+offset+tutorial.total)%tutorial.total+1);dialog.close();submit();};actions.append(button);}
    const close=text('button','关闭说明');close.type='button';close.onclick=()=>dialog.close();actions.append(close);dialog.append(actions);if(!dialog.open)dialog.showModal();
  }
  function fit(){
    if(panel.hidden)return;
    const reserved=buttons.getBoundingClientRect().height+panel.querySelector('.native-qq-order').getBoundingClientRect().height+notice.getBoundingClientRect().height+48;
    const available=innerHeight-stage.getBoundingClientRect().top-reserved;
    canvas.style.maxHeight=Math.max(innerWidth>600?160:180,Math.min(available,innerWidth>600?innerHeight:innerHeight*.55))+'px';
  }
  function lock(){for(const button of panel.querySelectorAll('button'))button.disabled=busy||!!pending&&button!==send||!!button.dataset.detailPage&&!!current()?.closed;select.disabled=busy||!!pending||!!current()?.closed;input.disabled=busy||!!pending||!!current()?.closed;send.disabled=busy||!!current()?.closed&&!pending;}
  function render(){
    panel.hidden=!tables.length;if(panel.hidden){window.estateCanvas?.clear(canvas);lastView='';return;}
    if(!current())selected=tables[0].id;
    const row=current();list.replaceChildren();
    for(const table of tables){const button=document.createElement('button');button.textContent=table.view.title+' · '+(table.closed?'终局记录':table.status);button.setAttribute('aria-pressed',String(table.id===selected));button.onclick=()=>{dialog.close();selected=table.id;lastView='';render();};list.append(button);}
    const value=JSON.stringify(row.view);if(value!==lastView){lastView=value;window.estateCanvas?.mount(canvas,row.view,{animate:false}).then(fit).catch(error=>{if(current()?.id===row.id)notice.textContent='牌面绘制失败：'+error.message;});}
    const old=select.value;select.replaceChildren(...row.operations.map(op=>new Option(op,op)));if(row.operations.includes(old))select.value=old;
    buttons.replaceChildren();for(const item of row.buttons){const button=document.createElement('button');button.textContent=item.label;button.onclick=()=>{const [op,...args]=item.command.split(/\s+/);select.value=op;input.value=args.join(' ');if(!item.draft&&args.length)submit();else if(!item.draft&&!['出牌','使用','选牌','选择','吃牌','弃牌','公开','下注','行动'].includes(op))submit();else input.focus({preventScroll:true});};buttons.append(button);}
    logs.textContent=[row.view.subtitle,...(row.view.lines||[]),row.view.quote].filter(Boolean).join('\n');
    send.textContent=pending?'重试同一操作':'执行操作';lock();fit();
  }
  function update(state,id){
    if(owner!==id){dialog.close();dialog.replaceChildren();generation++;owner=id;selected=null;pending=null;busy=false;queued=null;replays.length=0;revision=-1;lastView='';notice.textContent='';}
    const incoming=state?.nativeGamesRevision??-1;if(incoming<revision)return;revision=incoming;
    if(busy){queued={state,id};return;}
    tables=[...(state?.nativeGames||[]),...(state?.nativeGameResults||[])];render();
  }
  async function play(frames,valid,epoch){
    const chosen=selected||frames[0]?.id,steps=frames.filter(frame=>frame.id===chosen);
    for(const [index,frame] of steps.entries()){
      if(epoch!==generation||!valid())return;
      tables=tables.filter(row=>row.id!==chosen).concat(frame);selected=chosen;
      notice.textContent=`🤖 Bot 操作 ${index+1}/${steps.length}`;render();
      await new Promise(resolve=>setTimeout(resolve,1500));
    }
  }
  async function replayRealtime(state,id,frames,valid){
    const incoming=state?.nativeGamesRevision??-1;
    if(!valid()||owner===id&&incoming<revision)return;
    if(owner!==id)update(state,id);
    if(busy){replays.push({state,id,frames,valid,epoch:generation});return;}
    revision=Math.max(revision,incoming);
    const epoch=generation;busy=true;lock();
    try{await play(frames,()=>valid()&&incoming>=revision,epoch);}
    finally{if(epoch===generation){busy=false;notice.textContent='';const latest=queued||(valid()?{state,id}:null);queued=null;if(latest)update(latest.state,latest.id);else render();await drain();}}
  }
  async function drain(){while(!busy&&replays.length){const next=replays.shift();if(next.epoch===generation&&next.valid()&&(next.state?.nativeGamesRevision??-1)>=revision)await replayRealtime(next.state,next.id,next.frames,next.valid);}}
  async function submit(){
    const row=current(),token=currentSession?.token;if(busy||!row||!token||row.closed&&!pending)return;
    // A lost response keeps its original ID and arguments. Retrying must not
    // charge a bet twice or apply the operation to a newly selected table.
    pending=pending||{domain:'nativeGame',args:[row.game,row.id,select.value,...input.value.trim().split(/\s+/).filter(Boolean)],requestId:window.newEstateRequestId()};
    const request=pending,epoch=generation;busy=true;lock();notice.textContent='操作处理中…';
    try{
      const response=await fetch('/api/estate/command',{method:'POST',headers:{'Content-Type':'application/json','x-session-token':token},body:JSON.stringify(request)}),data=await response.json();
      if(epoch!==generation||token!==currentSession?.token)return;
      if(!response.ok||!data.ok){pending=null;throw Error(data.error||'操作失败');}
      pending=null;window.estateConsole.accept(data);
      if(data.nativeReplay?.length)await play(data.nativeReplay,()=>token===currentSession?.token&&(data.state?.nativeGamesRevision??-1)>=revision,epoch);
      if(data.detail)showDetail(data.detail,request.args[2]);
      notice.textContent=data.message||'牌局已更新';
    }catch(error){if(epoch===generation&&token===currentSession?.token)notice.textContent=error.message+(pending?'；可重试同一操作确认结果。':'');}
    finally{if(epoch===generation){busy=false;if(queued){const next=queued;queued=null;update(next.state,next.id);}else render();await drain();}}
  }
  send.onclick=submit;panel.querySelector('.native-qq-order button:last-child').onclick=()=>stage.requestFullscreen?.();
  input.addEventListener('keydown',event=>{if(event.key==='Enter')submit();});
  window.addEventListener('resize',fit);
  new ResizeObserver(fit).observe(panel);
  window.nativeGamesConsole={update,submit,replayRealtime,getSelected:current};
  update(window.estateConsole?.getState(),currentSession?.playerId||null);
})();
