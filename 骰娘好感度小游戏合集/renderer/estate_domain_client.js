'use strict';
(() => {
  let state=null, owner=null, pending=null, busy=false, lastRead=0;
  const selections=new Map();
  const openTools=new Set();
  const equipment={tab:'shop',page:1,report:null,receipt:'',confirm:null,scroll:{shop:0,inventory:0}};
  const security={targets:null,countdown:'',receipt:''};
  const finance={tab:'stocks',page:1,receipt:'',guide:1};
  const personal={page:1,game:null};
  const equipmentColors={保鲜:'#83dffa',交易:'#edc37b',安防:'#f39581',农牧:'#9ae5b1',博弈:'#c9a2f5',潜行:'#9daff5',情报:'#7ce3d8',楼市:'#edc37b'};
  const trade={tab:'market',stockPage:1,scroll:{market:0,stock:0},categories:new Set(['农产','畜牧','工业']),selected:null};
  const $=id=>document.getElementById(id);
  let requestSequence=0;
  function newRequestId(){const bytes=new Uint8Array(12);if(window.crypto?.getRandomValues)window.crypto.getRandomValues(bytes);return 'web-'+Date.now().toString(36)+'-'+(++requestSequence).toString(36)+'-'+Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');}
  window.newEstateRequestId=newRequestId;
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const coins=value=>Number(value||0).toLocaleString()+' 币';
  const art=key=>`<span class="estate-art" data-icon="${esc(key)}" aria-hidden="true"></span>`;
  const holdingControls=[];
  for(const view of ['view-farm','view-realestate','view-warehouse','view-equipment','view-security','view-industry']){
    const pane=$(view),host=view==='view-industry'?pane.querySelector('.left-panel'):pane;
    const bar=document.createElement('div');bar.className='estate-holding-switch';bar.hidden=true;
    const label=document.createElement('label');label.textContent='经营庄园 ';
    const select=document.createElement('select');select.setAttribute('aria-label','经营庄园');label.append(select);
    const summary=document.createElement('span');summary.className='estate-holding-summary';bar.append(label,summary);
    if(view==='view-industry')host.prepend(bar);else pane.querySelector('.pane-header').after(bar);
    select.onchange=()=>command('holdings',['切换',select.value]);holdingControls.push({bar,select,summary});
  }
  function renderHoldings(){
    const entries=state?.holdings||[],active=entries.find(row=>row.active);
    for(const {bar,select,summary} of holdingControls){
      bar.hidden=entries.length<2;select.disabled=busy||!currentSession?.token;
      select.replaceChildren(...entries.map(row=>new Option(row.name,row.id)));select.value=active?.id||'';
      summary.textContent=active?`${active.farm} 农田 · ${active.ranch} 兽栏 · ${active.land} 地皮 · 库存 ${active.stock}份`:'';
    }
  }
  for(const [view,title,caption] of [
    ['view-farm','阳光农牧庄园','照料每一块土地，收获属于你的丰盛。'],
    ['view-realestate','商业地产沙盘','从第一块地皮开始，经营你的城市。'],
    ['view-warehouse','庄园仓库与市场','收成入库，随行情安排你的每一笔交易。']]) {
    $(view).querySelector('.pane-title').innerHTML=`<div>${title}<span class="estate-scene-caption">${caption}</span></div>`;
    $(view).querySelector('.pane-header').insertAdjacentHTML('afterend',`<div id="${view}-dashboard" class="estate-dashboard"></div>`);
  }
  for(const table of [$('warehouse-table')]) {
    const scroll=document.createElement('div');scroll.className='estate-table-scroll';scroll.tabIndex=0;
    scroll.setAttribute('role','region');scroll.setAttribute('aria-label','仓库库存，横向滚动查看操作');
    table.before(scroll);scroll.appendChild(table);
  }
  $('estate-tab-market').onclick=()=>showTradeTab('market');
  $('estate-tab-stock').onclick=()=>showTradeTab('stock');
  $('estate-market-category').addEventListener('change',()=>{
    trade.categories=new Set([...$('estate-market-category').querySelectorAll('input:checked')].map(input=>input.value));
    renderWarehouse();
  });
  for(const [id,page,event] of [['estate-market-search',null,'input'],['estate-stock-source','stockPage','change'],['estate-stock-search','stockPage','input']]) {
    $(id).addEventListener(event,()=>{if(page)trade[page]=1;renderWarehouse();});
  }
  for(const [id,other,tab] of [['estate-tab-market','estate-tab-stock','stock'],['estate-tab-stock','estate-tab-market','market']]) {
    $(id).addEventListener('keydown',e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();showTradeTab(tab);$(other).focus({preventScroll:true});}});
  }
  $('estate-building-catalogue').replaceChildren();
  $('btn-cultivate-farm').onclick=()=>command('farm',['开垦']);
  $('btn-build-ranch').onclick=()=>command('ranch',['扩建']);
  $('btn-harvest-all-farm').onclick=()=>command('farm',['收获']);
  $('btn-collect-rent').onclick=()=>command('housing',['收租']);
  for(const tab of ['shop','inventory'])$('estate-equipment-'+tab).onclick=()=>showEquipmentTab(tab);
  for(const [id,event] of [['estate-equipment-category','change'],['estate-equipment-search','input']])$(id).addEventListener(event,()=>{equipment.page=1;renderEquipment();});
  for(const category of Object.keys(equipmentColors))$('estate-equipment-category').add(new Option(category,category));
  $('estate-equipment-guide').onclick=()=>command('equipment',['教程']);
  $('estate-equipment-refresh').onclick=()=>refresh(true);
  $('estate-personal-refresh').onclick=()=>refresh(true);
  $('estate-personal-detail-close').onclick=()=>{personal.game=null;renderPersonal();};
  $('estate-scratch-buy').onclick=()=>command('scratch',['买',$('estate-scratch-denom').value,$('estate-scratch-type').value]);
  $('estate-scratch-reveal').onclick=()=>command('scratch',['刮开']);
  $('estate-scratch-close').onclick=()=>filterLobbyCategory('all');
  function showScratch(show=true){
    const panel=$('estate-scratch-panel'),host=panel.closest('.lobby-content-area');
    panel.hidden=!show;host.dataset.scratchOpen=String(show);
    const button=document.querySelector('[data-lobby-scratch]');
    if(show){document.querySelectorAll('.lobby-sidebar .cat-btn').forEach(b=>b.classList.remove('active'));button.classList.add('active');renderScratch();host.scrollTop=0;$('view-lobby').scrollTop=0;}
    else if(button.classList.contains('active')){button.classList.remove('active');document.querySelector('.lobby-sidebar .cat-btn').classList.add('active');}
  }
  $('estate-security-radar').onclick=()=>command('steal',['crop']);
  $('estate-security-save').onclick=()=>command('security',['自定义',$('estate-security-field').value,$('estate-security-text').value]);
  $('estate-security-default').onclick=()=>command('security',['自定义','默认']);
  $('estate-security-apply').onclick=()=>command('security',['自定义','应用']);
  const industryRange=()=>[$('industry-range-start').value.trim(),$('industry-range-end').value.trim()];
  const blueprintName=()=>$('industry-blueprint-name').value.trim()||$('industry-blueprint-list').value;
  $('industry-lay-line').onclick=()=>command('industry',['铺设',...industryRange()]);
  $('industry-demolish-area').onclick=()=>command('industry',['框选拆除',...industryRange()]);
  $('industry-upgrade-all').onclick=()=>command('industry',['升级','全部']);
  $('industry-relocate-vein').onclick=()=>command('industry',['搬迁矿脉',...industryRange()]);
  $('industry-blueprint-save').onclick=()=>command('industry',['蓝图','保存',blueprintName(),...industryRange()]);
  $('industry-blueprint-deploy').onclick=()=>command('industry',['蓝图','部署',blueprintName(),industryRange()[0]]);
  $('industry-blueprint-export').onclick=()=>command('industry',['蓝图','导出',blueprintName()]);
  $('industry-blueprint-import').onclick=()=>command('industry',['蓝图','导入',$('industry-blueprint-code').value.trim()]);
  $('industry-blueprint-copy').onclick=async()=>{try{await navigator.clipboard.writeText($('industry-blueprint-code').value);toast('蓝图代码已复制','success');}catch(e){toast('请在代码框中选中并复制','info');}};
  $('industry-blueprint-list').onchange=()=>{$('industry-blueprint-name').value=$('industry-blueprint-list').value;renderIndustryTools();};
  $('industry-diagnostic-target').onchange=()=>refresh(true);
  $('estate-finance-refresh').onclick=()=>activateFinance();
  for(const b of document.querySelectorAll('[data-finance-tab]'))b.onclick=()=>{finance.tab=b.dataset.financeTab;finance.page=1;renderFinance();};
  $('estate-finance-search').oninput=()=>{finance.page=1;renderFinance();};
  $('estate-finance-guide').onclick=()=>{command('finance',['教程',String(finance.guide)]);finance.guide=finance.guide%4+1;};
  $('estate-finance-buy').onclick=()=>submitFinance(false);
  $('estate-finance-sell').onclick=()=>submitFinance(true);
  $('estate-finance-ipo').onclick=()=>submitFinance(false);
  $('estate-finance-repay').onclick=()=>{
    const amount=Number($('estate-finance-repay-amount').value);if(!Number.isSafeInteger(amount)||amount<1){toast('请输入有效的还款金额','error');return;}command('finance',['还款',String(amount)]);
  };
  async function activateFinance(){if(!state?.finance)return command('finance',[]);return refresh(true);}
  function submitFinance(sell){
    const symbol=$('estate-finance-symbol').value;
    if(!symbol){toast('请先选择交易标的','info');return;}
    const shares=Number($('estate-finance-shares').value),margin=Number($('estate-finance-margin').value),leverage=Number($('estate-finance-leverage').value);
    if(finance.tab==='fx'){
      if(!Number.isSafeInteger(margin)||margin<100||margin>100000000||!Number.isSafeInteger(leverage)||leverage<1||leverage>10000){toast('保证金至少100币，杠杆范围1至10000倍','error');return;}
      return command('finance',['开仓',symbol,sell?'做空':'做多',String(leverage),String(margin)]);
    }
    if(finance.tab==='ipo'){
      if(!Number.isSafeInteger(margin)||margin<500){toast('新股申购至少500币','error');return;}
      return command('finance',['打新',symbol,String(margin)]);
    }
    if(!Number.isSafeInteger(shares)||shares<1||shares>10000000){toast('股数必须为1至10000000的整数','error');return;}
    return command('finance',['股票',sell?'卖出':'买入',symbol,String(shares)]);
  }
  function spark(values){
    const list=(values||[]).filter(Number.isFinite);if(!list.length)return '';
    const min=Math.min(...list),max=Math.max(...list),span=max-min||1,points=list.map((v,i)=>`${i*280/Math.max(1,list.length-1)},${54-(v-min)*44/span}`).join(' '),up=list.at(-1)>=list[0];
    return `<svg viewBox="0 0 280 60" role="img" aria-label="近期行情走势"><path d="M0 55 H280" stroke="#3b5268"/><polyline points="${points}" fill="none" stroke="${up?'#f87171':'#4ade80'}" stroke-width="2.5"/></svg>`;
  }
  function renderFinance(){
    renderLiquidations();
    const host=$('estate-finance-cards');if(!state?.finance){host.textContent=currentSession?.token?'进入交易所后读取行情。':'登录后读取证券账户';for(const id of ['estate-finance-dashboard','estate-finance-pager','estate-finance-news','estate-finance-sanity','estate-finance-receipt'])$(id).replaceChildren();$('estate-finance-order').hidden=true;$('estate-finance-debt').hidden=true;return;}
    const f=state.finance,a=f.account,fx=finance.tab==='fx',ipo=finance.tab==='ipo',holdings=finance.tab==='holdings',selected=$('estate-finance-symbol').value;
    const stockValue=Object.entries(a.stocks||{}).reduce((sum,[code,h])=>sum+(f.stocks.find(s=>s.code===code)?.price||0)*h.shares,0);
    stats('estate-finance-dashboard',[['可用现金',coins(state.coins)],['股票市值',coins(Math.floor(stockValue))],['保证金',coins((a.positions||[]).reduce((sum,p)=>sum+p.margin,0))],['穿仓负债',coins(a.debt)],['已实现盈亏',coins(a.totalRealizedPnL)],['行情轮次','#'+f.lastTick]]);
    $('estate-finance-sanity').textContent=`实时心率 · 久留美 ${f.sanity.status} · ${f.sanity.bpm} bpm · ${a.positions.length} 笔外汇仓位 · 行情 #${f.lastTick} · 更新 ${new Date(f.lastTickTime).toLocaleTimeString()}`;
    $('estate-finance-news').textContent=(f.news||[]).slice(0,3).map(n=>n.text).join('\n');
    $('estate-finance-receipt').textContent=finance.receipt?'操作回执（操作时状态，实时心率见上方）\n'+finance.receipt:'';
    for(const b of document.querySelectorAll('[data-finance-tab]'))b.setAttribute('aria-selected',String(b.dataset.financeTab===finance.tab));
    const symbols=fx?f.pairs:f.stocks.filter(s=>ipo?s.sector==='IPO':s.sector!=='IPO');
    const select=$('estate-finance-symbol');select.replaceChildren(new Option('选择标的',''));for(const s of symbols)select.add(new Option(`${s.code} · ${s.name}`,s.code));if(symbols.some(s=>s.code===selected))select.value=selected;
    $('estate-finance-order').hidden=holdings;
    $('estate-finance-shares-label').hidden=fx||ipo;$('estate-finance-margin-label').hidden=!(fx||ipo);$('estate-finance-leverage-label').hidden=!fx;
    $('estate-finance-buy').hidden=ipo;$('estate-finance-sell').hidden=ipo;$('estate-finance-ipo').hidden=!ipo;
    $('estate-finance-buy').textContent=fx?'做多开仓':'买入股票';$('estate-finance-sell').textContent=fx?'做空开仓':'卖出股票';$('estate-finance-debt').hidden=!(a.debt>0);
    const search=$('estate-finance-search').value.trim().toLowerCase();let items=holdings?[...(a.positions||[]).map(p=>({kind:'position',...p})),...Object.entries(a.stocks||{}).map(([code,h])=>({kind:'holding',...(f.stocks.find(s=>s.code===code)||{code,name:code,price:0}),...h}))]:symbols;
    items=items.filter(i=>`${i.code||i.pair} ${i.name||i.pairName} ${i.sector||''}`.toLowerCase().includes(search));
    const pages=Math.max(1,Math.ceil(items.length/6));finance.page=Math.min(pages,Math.max(1,finance.page));const pager=$('estate-finance-pager');pager.replaceChildren();
    for(const [text,step] of [['上一页',-1],['下一页',1]]){const b=document.createElement('button');b.textContent=text;b.disabled=busy||(step<0?finance.page===1:finance.page===pages);b.onclick=()=>{finance.page+=step;renderFinance();};pager.append(b);if(step<0){const span=document.createElement('span');span.textContent=`第 ${finance.page}/${pages} 页 · ${items.length} ${holdings?'笔持仓':'个标的'}`;pager.append(span);}}
    host.replaceChildren();if(!items.length)host.textContent=holdings?'尚无股票或外汇持仓。':ipo?'暂无开放申购的新股。':'没有匹配的标的。';
    for(const item of items.slice((finance.page-1)*6,finance.page*6)){
      const card=document.createElement('article');card.className='estate-finance-card';card.dataset.symbol=item.code||item.pair;
      const isPosition=item.kind==='position',price=item.currentPrice??item.price??0,change=item.changePercent||0;
      card.innerHTML=`<header><strong>${esc(isPosition?'#'+item.id+' · '+item.pair:item.code)}</strong><span>${esc(item.sector||item.direction&&`${item.direction==='long'?'做多':'做空'} · ${item.leverage}倍`||'双向外汇')}</span></header><h3>${esc(item.name||item.pairName||item.pair)}</h3>`;
      if(isPosition){card.insertAdjacentHTML('beforeend',`<div class="finance-price">${coins(item.equity)}</div><p>保证金 ${coins(item.margin)} · 浮动盈亏 ${coins(item.pnl)}<br>开仓 ${item.openPrice} · 维持保证金率 ${item.marginLevel}%</p>`);card.append(button('平仓结算','finance',['平仓',String(item.id)]));}
      else{
        const description=item.kind==='holding'?`${item.shares}股 · 平均成本 ${item.avgCost}币`:fx?`点差 ${item.spread} · 波动率 ${item.vol}`:item.desc||'虚拟股票';
        card.insertAdjacentHTML('beforeend',`<div class="finance-price">${price} 币</div><div class="${change>=0?'finance-up':'finance-down'}">${change>=0?'+':''}${change}%</div>${spark(item.sparkline)}<p>${esc(description)}</p>`);
        if(item.kind==='holding'){card.append(button('全部卖出','finance',['股票','卖出',item.code,'全部']));}
        else {const b=document.createElement('button');b.textContent=ipo?'选择申购':fx?'选择外汇':'选择交易';b.disabled=busy;b.onclick=()=>{select.value=item.code;$('estate-finance-order').scrollIntoView({block:'nearest',behavior:'smooth'});};card.append(b);}
      }
      if(ipo){card.insertAdjacentHTML('beforeend',`<p>发行价 ${item.issuePrice}币 · 剩余 ${item.roundLeft} 轮<br>目标募资 ${coins(item.targetFund)} · 已申购 ${coins(item.totalSubs)}</p>`);}
      host.append(card);
    }
    if(holdings&&Object.keys(a.ipoSubs||{}).length){const note=document.createElement('p');note.textContent='冻结中的IPO申购：'+Object.entries(a.ipoSubs).map(([code,value])=>`${code} ${typeof value==='number'?value:JSON.stringify(value)} 币`).join('、');host.append(note);}
    for(const el of document.querySelectorAll('#view-exchange button,#view-exchange input,#view-exchange select'))el.disabled=busy||!currentSession?.token;
    for(const b of pager.querySelectorAll('button'))b.disabled=busy||(b.textContent==='上一页'?finance.page===1:finance.page===pages);
  }
  function renderIndustryTools(){
    const list=$('industry-blueprint-list'),previous=list.value,blueprints=playerProfile?.estate?.industry?.blueprints||{};
    list.replaceChildren(new Option('选择已保存蓝图',''));
    for(const [name,bp] of Object.entries(blueprints))list.add(new Option(`${name} · ${bp.w}×${bp.h}`,name));
    if(blueprints[previous])list.value=previous;
    const bp=blueprints[list.value];$('industry-blueprint-summary').textContent=bp?`${bp.machines.filter(m=>!m.isPart).length}台设备 · ${bp.veins?.length||0}处矿脉 · 作者 ${bp.authorName} · 已使用 ${bp.usedCount||0}次`:'';
    const select=$('industry-diagnostic-target'),target=select.value;select.replaceChildren(new Option('全厂诊断',''));
    for(const item of state?.catalogue?.industryItems||[])select.add(new Option(item.name,item.id));select.value=target;
    const analysis=state?.industryAnalysis;if(!analysis)return;
    $('diag-list').innerHTML=`<div class="diag-item" style="color:${esc(analysis.gradeColor)}">${analysis.score}分 · ${esc(analysis.gradeLabel)}</div>`
      +(analysis.targetDiagnosis?`<div class="diag-item">🎯 ${esc(analysis.targetName)}：${esc(analysis.targetDiagnosis.status)}<br>${esc(analysis.targetDiagnosis.advice)}</div>`:'')
      +analysis.issues.map(i=>`<div class="diag-item" style="color:${i.level==='error'?'#fc8181':'#f6ad55'}">${esc(i.text)}</div>`).join('')
      +analysis.advice.map(t=>`<div class="diag-item">${esc(t)}</div>`).join('');
    for(const el of document.querySelectorAll('.industry-source-tools button,.industry-source-tools input,.industry-source-tools select,.industry-source-tools textarea'))el.disabled=busy||!currentSession?.token;
  }
  function button(text,domain,args,disabled=false) {
    const b=document.createElement('button');b.textContent=text;b.disabled=busy||disabled;
    b.addEventListener('click',()=>command(domain,typeof args==='function'?args():args));return b;
  }
  function selector(key,catalogue) {
    const select=document.createElement('select');select.setAttribute('aria-label',key);select.dataset.estateSelection=key;
    for(const d of catalogue){const o=document.createElement('option');o.value=d.id;o.textContent=`${d.name} · ${coins(d.price)} · ${d.growMinutes||0} 分钟`;select.appendChild(o);}
    if(selections.has(key))select.value=selections.get(key);
    select.addEventListener('change',()=>selections.set(key,select.value));return select;
  }
  function panel(container,heading,status,visual={}) {
    const card=document.createElement('div');card.className='estate-card';card.dataset.status=status||'';
    if(visual.icon) {
      if(status)card.insertAdjacentHTML('beforeend',`<div class="estate-tile-top"><b>${visual.id?'#'+esc(visual.id):''}</b><span class="estate-badge">${esc(({empty:'待经营',locked:'未解锁',growing:'成长中',mature:'可收获',built:'经营中'})[status]||status)}</span></div><div class="estate-art-stage">${art(visual.icon)}</div>`);
      else card.insertAdjacentHTML('beforeend',art(visual.icon));
    }
    const title=document.createElement('div');title.className='estate-card-title';title.textContent=heading;card.appendChild(title);container.appendChild(card);return card;
  }
  function tileIcon(plot,domain,catalogue) {
    if(plot.status==='locked')return 'locked';
    if(plot.status==='empty')return ({farm:'empty',ranch:'pen',housing:'land'})[domain];
    const def=catalogue.find(d=>d.name===(plot.cropName||plot.animalName||plot.buildingName));
    return def?({farm:'crop-',ranch:'animal-',housing:'building-'})[domain]+def.id:'warehouse';
  }
  function renderLiquidations(){
    const host=$('estate-finance-liquidations'),account=state?.finance?.account;
    const history=(account?.recentTrades||[]).filter(r=>r?.type==='FX_LIQUIDATION');
    // Older versions stored notices without a durable trade receipt. Show
    // their known amounts without inventing historical debt/affection values.
    const legacy=(account?.pendingLiquidationNotices||[]).filter(r=>r&&Number.isFinite(r.equity)&&!history.some(h=>h.time===r.time&&h.pair===r.pair&&h.margin===r.margin&&h.direction===r.direction&&h.leverage===r.leverage)).map(r=>({...r,realized:r.equity-r.margin,returned:Math.max(0,r.equity),due:null,affectionDelta:null}));
    const records=[...history,...legacy].sort((a,b)=>b.time-a.time).slice(0,5);
    host.hidden=!records.length;
    const key=JSON.stringify(records);if(host.dataset.receipts===key)return;host.dataset.receipts=key;host.replaceChildren();
    for(const [index,r] of records.entries()){
      const card=document.createElement(index?'details':'article');card.dataset.deficit=String(r.deficit>0);
      const heading=document.createElement(index?'summary':'h3');heading.textContent=`${r.deficit>0?'穿仓结算完成':'强制平仓结算完成'} · ${r.pair} ${r.direction==='long'?'做多':'做空'} ${r.leverage}倍`;card.append(heading);
      const time=document.createElement('small');time.textContent=new Date(r.time).toLocaleString();card.append(time);
      const values=document.createElement('div');values.className='finance-settlement-values';
      for(const [label,value] of [['保证金',coins(r.margin)],['已实现盈亏',coins(r.realized)],['返还余额',coins(r.returned)],['穿仓赤字',coins(r.deficit)],['新增应还负债',r.due==null?'见账户负债':coins(r.due)],['好感变化',r.affectionDelta==null?'已按原规则结算':String(r.affectionDelta)]]){const item=document.createElement('span');item.textContent=label+'：'+value;values.append(item);}card.append(values);
      if(r.deficit>0){const notice=document.createElement('p');notice.textContent='赤字已按原规则计入借款负债并扣减好感；可在下方偿还负债。';card.append(notice);}host.append(card);
    }
  }
  function stats(id,rows) {
    $(id).innerHTML=rows.map(([label,value])=>`<div class="estate-stat"><small>${esc(label)}</small><strong>${esc(value)}</strong></div>`).join('');
  }
  function renderSecurity(){
    const host=$('estate-security-tiers');host.replaceChildren();
    if(!state){host.textContent='登录后读取安保合同';return;}
    const scene=state.security;if(!scene)return;
    stats('estate-security-dashboard',[['当前防线',scene.currentName],['剩余防护',scene.charges+' / 10 次'],['庄园主人',scene.name],['可用资金',coins(scene.coins)]]);
    const colors=['#8bafba','#8bbba1','#77b7d9','#a594dd','#ddb778','#6cd8d2','#99a7ff','#f1a4d5'];
    for(const tier of scene.tiers){const card=document.createElement('article');card.className='estate-security-card';card.dataset.tier=tier.level;card.dataset.active=String(scene.level===tier.level);card.style.setProperty('--guard-color',colors[tier.level-1]);
      card.innerHTML=`<header><strong>Lv.${tier.level}</strong><span>${scene.level===tier.level?'已部署':'10次合同'}</span></header><h3>${esc(tier.name)}</h3><strong class="estate-security-price">${coins(tier.hireCost)}</strong><p>${esc(tier.desc)}</p><div>抓捕率 ${Math.round(tier.catchRate*100)}%</div><progress value="${tier.catchRate}" max="1"></progress><div>罚金比例 ${Math.round(tier.fineMult*100)}%</div>`;
      card.appendChild(button(scene.level===tier.level?'重新签约 · 重置10次':'签约10次防护','security',['雇佣',String(tier.level)]));host.appendChild(card);
    }
    const targets=$('estate-security-targets');targets.replaceChildren();
    if(security.targets===null)targets.textContent='点击刷新查看活跃庄园。';
    else if(!security.targets.length)targets.textContent='暂无活跃庄园，晚点再来查看。';
    for(const target of security.targets||[]){const card=document.createElement('article');card.className='estate-security-target';card.dataset.owner=target.id;card.dataset.estate=target.estateId||'';card.innerHTML=`<h3>${esc(target.name)}</h3><p>${target.hasGuard?`🛡️ ${esc(target.securityName)} · ${target.securityCharges}次`:'🚨 暂无安保'}</p><p>🌾 农田 ${target.farmMature}/${target.farmTotal} 成熟 · 可偷 ${target.farmStealable}块</p><p>🐾 牧场 ${target.ranchMature}/${target.ranchTotal} 成熟 · 可偷 ${target.ranchStealable}栏</p><p>🏢 租金 ${coins(target.accruedRent)} · ${esc(target.rentCooldown?target.rentCooldownText:'可潜入')}</p>`;
      const controls=document.createElement('div');controls.className='estate-toolbar';card.appendChild(controls);
      const location=target.estateId?['庄园',target.estateId]:[];
      for(const [title,type,disabled] of [['偷菜','crop',!target.farmStealable],['偷牧场','animal',!target.ranchStealable],['偷租','rent',target.rentCooldown||!target.rentStealable]])controls.appendChild(button(title,'steal',[type,target.id,...location],disabled));
      controls.appendChild(button('锁定此庄园','steal',['crop','锁定',target.id,...location]));targets.appendChild(card);
    }
    $('estate-security-countdown').textContent=security.countdown?'本轮剩余 '+security.countdown:'';
    $('estate-security-receipt').textContent=security.receipt;
    for(const el of document.querySelectorAll('#estate-security-radar,.estate-security-custom button,.estate-security-custom textarea,.estate-security-custom select'))el.disabled=busy||!currentSession?.token;
  }
  function renderFarm() {
    const farm=$('farm-cards-container'),ranch=$('ranch-cards-container');farm.replaceChildren();ranch.replaceChildren();
    if(!state){farm.textContent='登录后读取农田档案';ranch.textContent='登录后读取兽栏档案';return;}
    $('btn-cultivate-farm').textContent=state.nextFarmCost===null?'农田已全部开垦':`开垦第 ${state.farm.unlockedPlots+1} 块农田 · ${coins(state.nextFarmCost)}`;
    $('btn-cultivate-farm').disabled=busy||state.nextFarmCost===null;
    $('btn-build-ranch').textContent=state.nextRanchCost===null?'兽栏已全部扩建':`扩建第 ${state.ranch.unlockedPens+1} 栏 · ${coins(state.nextRanchCost)}`;
    $('btn-build-ranch').disabled=busy||state.nextRanchCost===null;
    $('btn-harvest-all-farm').disabled=busy||!state.farm.matureCount;
    $('btn-harvest-all-farm').textContent=`收获成熟农田 (${state.farm.matureCount})`;
    for(const [domain,container,plots,catalogue,term] of [
      ['farm',farm,state.farm.plots,state.catalogue.crops,'农田'],['ranch',ranch,state.ranch.pens,state.catalogue.animals,'兽栏']]) {
      const toolbar=document.createElement('div');toolbar.className='estate-toolbar';container.appendChild(toolbar);
      const all=selector(domain+'-all',catalogue);toolbar.appendChild(all);
      toolbar.appendChild(button(domain==='farm'?'一键播种空地':'一键养殖空栏',domain,()=>[domain==='farm'?'播种':'养殖','一键',all.value]));
      if(domain==='ranch')toolbar.appendChild(button(`收取成熟兽栏 (${state.ranch.matureCount})`,domain,['收获'],!state.ranch.matureCount));
      for(const plot of plots) {
        const card=panel(container,plot.cropName||plot.animalName||plot.label.replace(/^🔒\s*/,''),plot.status,{id:plot.id,icon:tileIcon(plot,domain,catalogue)});
        const controls=document.createElement('div');controls.className='estate-controls';
        if(plot.status==='empty') {
          const select=selector(domain+'-'+plot.id,catalogue);card.appendChild(select);
          controls.appendChild(button(domain==='farm'?'播种':'养殖',domain,()=>[domain==='farm'?'播种':'养殖',String(plot.id),select.value]));
        }else if(plot.status==='locked')card.insertAdjacentHTML('beforeend',`<p class="estate-value">${coins(plot.cost)}</p><p class="estate-note">按顺序${domain==='farm'?'开垦':'扩建'}</p>`);
        else {
          card.insertAdjacentHTML('beforeend',plot.status==='mature'?`<p class="estate-value">可收 ${esc(plot.remaining)} 件 ${esc(plot.harvestTag||'')}</p><p class="estate-note">${plot.stolen?`被取走 ${esc(plot.stolen)} 件`:'物产完整 · 等待收获'}</p>`:`<p>剩余 ${esc(plot.countdown)}</p>`);
          if(plot.status==='growing')card.insertAdjacentHTML('beforeend',`<progress aria-label="${esc(term)} ${plot.id} 成长进度" max="100" value="${Math.min(100,Math.max(0,(Number(plot.progress)||0)*100))}"></progress>`);
          controls.appendChild(button('收获归仓',domain,['收获',String(plot.id)],plot.status!=='mature'));
          if(plot.status==='growing') {
            const key=domain+'-'+plot.id,tools=document.createElement('details');tools.className='estate-tools';tools.open=openTools.has(key);
            tools.innerHTML='<summary>照料与加速</summary>';const actions=document.createElement('div');actions.className='estate-controls';tools.appendChild(actions);
            tools.addEventListener('toggle',()=>tools.open?openTools.add(key):openTools.delete(key));
            for(const device of domain==='farm'?['fertilizer','nutrient']:['feed']) {
              const item=state.catalogue.equipment.find(d=>d.id===device);
              actions.appendChild(button(`使用${item.name} (${item.stock})`,'equipment',['使用',device,domain==='farm'?'农场':'牧场',String(plot.id)],!item.stock));
            }
            card.appendChild(controls);card.appendChild(tools);continue;
          }
        }
        card.appendChild(controls);
      }
    }
  }
  // Device artwork uses the same drawing code as the original JS image panel.
  function roundedRect(ctx,x,y,w,h,r){ctx.beginPath();ctx.roundRect(x,y,w,h,r);}
function drawRentalDevice(ctx, id, x, y, color) {
  ctx.save(); ctx.translate(x, y); ctx.lineWidth = 2.5; ctx.lineCap = 'round';
  const line = (points) => { ctx.beginPath(); points.forEach((p,i) => i ? ctx.lineTo(...p) : ctx.moveTo(...p)); ctx.stroke(); };
  const box = (x,y,w,h,r=5) => { roundedRect(ctx,x,y,w,h,r); ctx.fill(); ctx.stroke(); };
  const circle = (x,y,r) => { ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.stroke(); };
  ctx.strokeStyle = color; ctx.fillStyle = '#183c43';
  if (['cooler','fridge'].includes(id)) {
    box(-22,-34,44,65); line([[-22,-10],[22,-10]]); line([[13,1],[13,15]]);
    if(id==='cooler') { circle(-2,10,13); for(let i=0;i<4;i++){ctx.save();ctx.translate(-2,10);ctx.rotate(i*Math.PI/2);line([[0,0],[7,-5],[9,2]]);ctx.restore();} }
    else { for(let i=0;i<3;i++){ctx.save();ctx.translate(-3,9);ctx.rotate(i*Math.PI/3);line([[-10,0],[10,0]]);ctx.restore();} }
    line([[-15,32],[-15,36]]);line([[15,32],[15,36]]);
  } else if (['fertilizer','nutrient','feed','rebate'].includes(id)) {
    const bag = id==='fertilizer'||id==='feed';
    if(bag) {box(-24,-27,48,57,10);line([[-18,-21],[18,-21]]);}
    else { box(-9,-35,18,12,3);line([[-8,-23],[-8,-12],[-25,21],[-21,30],[21,30],[25,21],[8,-12],[8,-23]]);line([[-18,13],[18,13]]); }
    if(id==='rebate'){circle(0,10,10);line([[-3,4],[4,10],[-3,16]]);}
    else if(id==='feed'){line([[-12,7],[-6,-3],[9,0],[15,12],[2,19],[-12,7]]);}
    else {line([[0,22],[0,-1]]);line([[0,10],[-11,0],[-11,10],[0,15],[11,6],[11,-3],[0,6]]);}
  } else if (['permit','bulk'].includes(id)) {
    box(-24,-31,48,62,4); line([[-14,-19],[14,-19]]);line([[-14,-9],[7,-9]]);line([[-14,1],[14,1]]);
    circle(5,18,9);line([[1,18],[4,21],[10,14]]);
    if(id==='bulk')line([[-31,-22],[-31,36],[16,36]]);
  } else if (id==='chip') {
    box(-21,-21,42,42);box(-12,-12,24,24,2);
    for(let i=-15;i<=15;i+=10){line([[i,-29],[i,-21]]);line([[i,21],[i,29]]);line([[-29,i],[-21,i]]);line([[21,i],[29,i]]);}
  } else if(id==='robot') {
    box(-27,-18,54,40,9);line([[0,-18],[0,-29]]);circle(0,-33,3);
    circle(-12,-2,4);circle(12,-2,4);line([[-12,12],[12,12]]);
    circle(-17,29,7);circle(17,29,7);line([[-27,0],[-36,8],[-36,20]]);line([[27,0],[36,8],[36,20]]);
  } else if(['cloak','escape'].includes(id)) {
    line([[0,-34],[-16,-18],[-30,29],[0,19],[30,29],[16,-18],[0,-34]]);
    circle(0,-12,9);line([[-8,12],[0,4],[8,12]]);
    if(id==='escape'){circle(0,1,37);line([[27,-29],[36,-29],[36,-20]]);}
  } else if(['radar','oracle'].includes(id)) {
    circle(0,0,30);circle(0,0,18);circle(0,0,5);line([[0,0],[23,-21]]);
    line([[-35,0],[35,0]]);line([[0,-35],[0,35]]);
    ctx.fillStyle=color;ctx.beginPath();ctx.arc(-14,17,3,0,Math.PI*2);ctx.fill();
    if(id==='oracle'){line([[-23,36],[23,36]]);line([[0,30],[0,36]]);}
  } else if(id==='twins') {
    circle(-15,0,16);circle(15,0,16);line([[-15,-28],[-15,-18]]);line([[-25,-24],[-20,-19]]);
    line([[7,-14],[4,-29],[15,-20],[26,-29],[23,-14]]);line([[-9,24],[9,24],[3,30]]);
  } else if(id==='rent') {
    box(-26,-20,24,51,2);box(2,-33,24,64,2);
    for(let j=0;j<3;j++)for(let i=0;i<2;i++){line([[-20+i*10,-10+j*12],[-17+i*10,-10+j*12]]);line([[8+i*10,-22+j*12],[11+i*10,-22+j*12]]);}
  } else if(id==='climate') {
    ctx.beginPath();ctx.arc(0,12,31,Math.PI,Math.PI*2);ctx.stroke();line([[-31,12],[31,12]]);line([[-36,19],[36,19]]);
    circle(0,-32,7);line([[0,12],[0,-16]]);line([[-15,12],[-10,-10]]);line([[15,12],[10,-10]]);
  } else if(id==='gloves') {
    line([[-25,31],[-25,4],[-15,-11],[-15,-28],[-6,-28],[-6,-10],[-15,7],[-15,31]]);
    line([[25,31],[25,4],[15,-11],[15,-28],[6,-28],[6,-10],[15,7],[15,31]]);
    line([[-15,-28],[-24,-35],[-31,-28]]);line([[15,-28],[24,-35],[31,-28]]);
  }
  ctx.restore();
}

  function showEquipmentTab(tab) {
    if(tab===equipment.tab||busy)return;
    const pane=$('view-equipment');equipment.scroll[equipment.tab]=pane.scrollTop;equipment.tab=tab;equipment.page=1;
    renderEquipment();pane.scrollTo({top:equipment.scroll[tab],behavior:'instant'});
  }
  function equipmentTarget(d) {
    const choices=d.id==='twins'?state.market.products.filter(p=>p.held>0).map(p=>({value:p.name,label:`${p.name} · 全部 ${p.held} 件`})):
      (d.id==='feed'?state.ranch.pens:state.farm.plots).filter(p=>p.status==='growing').map(p=>({value:String(p.id),label:`${d.id==='feed'?'兽栏':'农田'} #${p.id} · ${p.cropName||p.animalName}`}));
    const select=document.createElement('select');select.setAttribute('aria-label',d.name+'使用目标');select.dataset.equipmentTarget=d.id;
    for(const c of choices)select.add(new Option(c.label,c.value));
    if(selections.has('equipment-target:'+d.id))select.value=selections.get('equipment-target:'+d.id);
    if(select.selectedIndex<0&&select.options.length)select.selectedIndex=0;
    select.disabled=busy||!choices.length;select.onchange=()=>selections.set('equipment-target:'+d.id,select.value);
    return select;
  }
  function renderEquipment() {
    const pane=$('view-equipment'),top=pane.scrollTop,container=$('estate-equipment-container');container.replaceChildren();
    if(!state){container.innerHTML='<div class="estate-equipment-empty">登录后查看专属设备租赁与库存。</div>';$('view-equipment-dashboard').replaceChildren();$('estate-equipment-pager').replaceChildren();$('estate-equipment-report').hidden=true;$('estate-equipment-receipt').textContent='';$('estate-equipment-notice').textContent='';return;}
    const inventory=equipment.tab==='inventory',meta=state.equipment||{},category=$('estate-equipment-category').value,query=$('estate-equipment-search').value.trim();
    pane.querySelector('.pane-title').innerHTML=`${inventory?'我的设备库':'庄园设备租赁'}<span class="estate-scene-caption">${inventory?'独立存储，随取随用。':'专业设备，为每一步经营加码。'}</span>`;
    stats('view-equipment-dashboard',[['可用游戏币',coins(playerProfile.coins)],['累计租用',coins(meta.spent)],['使用次数',`${meta.uses||0} 次`],['培养舱返还',coins(meta.rebates)]]);
    for(const tab of ['shop','inventory']){const b=$('estate-equipment-'+tab);b.setAttribute('aria-selected',String(tab===equipment.tab));b.disabled=busy;}
    $('estate-equipment-guide').disabled=busy;$('estate-equipment-refresh').disabled=busy;
    $('estate-equipment-category').disabled=busy;$('estate-equipment-search').disabled=busy;
    $('estate-equipment-notice').dataset.rain=String(!!meta.isRainDoubled);
    $('estate-equipment-notice').textContent=meta.notice||'01 租用设备 → 02 立即启用 / 进入专属库存 → 03 指定目标消耗 → 04 按条件触发';
    const items=state.catalogue.equipment.filter(d=>(!inventory||d.stock||d.active)&&(!category||d.category===category)&&(!query||d.name.includes(query)||String(d.number)===query));
    const pages=Math.max(1,Math.ceil(items.length/6));equipment.page=Math.max(1,Math.min(equipment.page,pages));
    for(const d of items.slice((equipment.page-1)*6,equipment.page*6)) {
      const card=document.createElement('article');card.className='estate-rental-card';card.dataset.device=d.id;card.dataset.active=String(!!d.active);card.style.setProperty('--device-color',equipmentColors[d.category]||'#91d9d3');
      card.innerHTML=`<header><span>${String(d.number).padStart(2,'0')} / ${esc(d.category)}</span><canvas width="192" height="192" aria-label="${esc(d.name)}设备图" role="img"></canvas><h3>${esc(d.name)}</h3></header><div class="estate-rental-price"><strong>${coins(d.cost)}</strong><span>${esc(d.duration)}</span>${meta.isRainDoubled?`<small>原价 ${coins(d.baseCost)} · 雨天 ×2</small>`:''}</div><p class="estate-rental-desc">${esc(d.desc)}</p><div class="estate-rental-status"><span>库存 ×${d.stock}</span><strong>${esc(d.status)}</strong></div>`;
      const canvas=card.querySelector('canvas'),ctx=canvas.getContext('2d');ctx.scale(2,2);drawRentalDevice(ctx,d.id,48,48,equipmentColors[d.category]||'#91d9d3');
      const controls=document.createElement('div');controls.className='estate-rental-controls';card.appendChild(controls);container.appendChild(card);
      if(d.webSupported===false) {
        const note=document.createElement('p');note.className='estate-note';note.textContent=`在 QQ 发送 .设备 租用 ${d.number}；查看目标用 .设备 雷达。`;controls.appendChild(note);continue;
      }
      const timed=['fridge','rent','climate','rebate','radar'].includes(d.id),trigger=['permit','chip','robot','cloak','gloves','escape','bulk'].includes(d.id),one=trigger||d.id==='oracle';
      const label=document.createElement('label');label.textContent='数量 ';const qty=quantity('rent:'+d.id,d.name+'租用数量',one?1:99,1);if(one)qty.value=1;qty.disabled=busy||one;label.appendChild(qty);
      const total=document.createElement('span');total.className='estate-rental-total';const cost=()=>total.textContent='合计 '+coins(d.cost*(Number(qty.value)||1));cost();qty.addEventListener('input',cost);
      controls.appendChild(label);controls.appendChild(total);
      const rent=button(d.active?(timed?'续租并追加时长':d.id==='oracle'?'复看本期情报':'已部署'):'租用并启用','equipment',()=>['租用',d.id,qty.value],trigger&&d.active);
      rent.dataset.equipmentRent=d.id;controls.appendChild(rent);
      if(d.id==='oracle')controls.appendChild(button('查看本期情报','equipment',['情报'],!d.active));
      if(d.id==='radar')controls.appendChild(button('全域财富雷达','equipment',['雷达','1'],!d.active));
      if(['fertilizer','nutrient','feed','twins'].includes(d.id)) {
        const target=equipmentTarget(d);controls.appendChild(target);
        const use=document.createElement('button');use.dataset.equipmentUse=d.id;use.textContent=d.id==='twins'?'选择商品并确认博弈':'使用一份库存';use.disabled=busy||!d.stock||!target.options.length;
        use.onclick=()=>{
          if(d.id!=='twins')return command('equipment',['使用',d.id,d.id==='feed'?'牧场':'农场',target.value]);
          equipment.confirm=target.value;renderEquipment();
        };
        controls.appendChild(use);
        if(d.id==='twins'&&equipment.confirm) {
          const name=equipment.confirm,item=state.market.products.find(p=>p.name===name);
          if(item?.held&&d.stock) {
            target.value=name;target.disabled=true;use.disabled=true;
            const confirm=document.createElement('div');confirm.className='estate-twins-confirm';confirm.setAttribute('role','group');
            const note=document.createElement('p');note.textContent=`押上 ${name} 的全部 ${item.held} 件库存，包含各来源批次。成功翻倍，失败全部消失，消耗一份杠杆。`;confirm.appendChild(note);
            const accept=button('确认押上全部库存','equipment',['使用','twins',name]);accept.dataset.equipmentConfirm='twins';confirm.appendChild(accept);
            const cancel=document.createElement('button');cancel.textContent='取消';cancel.disabled=busy;cancel.onclick=()=>{equipment.confirm=null;renderEquipment();};confirm.appendChild(cancel);controls.appendChild(confirm);
          }else equipment.confirm=null;
        }
        if(!target.options.length){const note=document.createElement('small');note.textContent=d.id==='twins'?'产品仓库暂无可押上的商品。':'当前没有成长中的可用目标。';controls.appendChild(note);}
      }else if(d.stock)controls.appendChild(button('使用历史库存','equipment',['使用',d.id]));
    }
    if(!items.length)container.innerHTML=`<div class="estate-equipment-empty"><strong>${inventory?'设备库暂无匹配设备':'没有匹配的设备'}</strong><p>${inventory?'租用的消耗品、已部署设备与有效租期会出现在这里。':'调整用途或搜索条件后再试。'}</p></div>`;
    const pager=$('estate-equipment-pager');pager.replaceChildren();
    for(const [text,step] of [['上一页',-1],['下一页',1]]){const b=document.createElement('button');b.textContent=text;b.disabled=busy||equipment.page+step<1||equipment.page+step>pages;b.onclick=()=>{equipment.page+=step;renderEquipment();};pager.appendChild(b);if(step===-1){const label=document.createElement('span');label.textContent=`第 ${equipment.page} / ${pages} 页 · ${items.length} 种设备`;pager.appendChild(label);}}
    $('estate-equipment-receipt').textContent=equipment.receipt;
    renderEquipmentReport();pane.scrollTo({top,behavior:'instant'});
  }
  function renderEquipmentReport() {
    const host=$('estate-equipment-report'),report=equipment.report;host.replaceChildren();host.hidden=!report;
    if(!report)return;
    const title=document.createElement('h3');title.textContent=report.mode==='forecast'?'下一期行情情报':report.mode==='help'?'设备使用指南':'设备结算报告';host.appendChild(title);
    if(report.notice){const notice=document.createElement('p');notice.textContent=report.notice;host.appendChild(notice);}
    const cards=document.createElement('div');cards.className='estate-report-grid';host.appendChild(cards);
    for(const text of report.reports||[]){const card=document.createElement('p');card.textContent=text;cards.appendChild(card);}
    if(report.mode==='radar'){for(const step of [-1,1])host.appendChild(button(step<0?'上一页雷达':'下一页雷达','equipment',['雷达',String(report.page+step)],report.page+step<1||report.page+step>report.pages));}
    if(report.mode==='forecast') {
      const valid=state.catalogue.equipment.find(d=>d.id==='oracle')?.active;
      if(!valid){const note=document.createElement('p');note.textContent='此情报租期已到期，请重新租用终端。';host.appendChild(note);}
      if(report.pages>1)for(const step of [-1,1])host.appendChild(button(step<0?'上一页情报':'下一页情报','equipment',['情报',String(report.page+step)],!valid||report.page+step<1||report.page+step>report.pages));
    }
    const close=document.createElement('button');close.textContent='收起报告';close.disabled=busy;close.onclick=()=>{equipment.report=null;renderEquipmentReport();};host.appendChild(close);
  }
  function renderHousing() {
    const container=$('houses-container');container.replaceChildren();if(!state){container.textContent='登录后读取商业地皮档案';return;}
    $('val-pending-rent').textContent=coins(state.housing.totalAccruedRent);
    $('estate-housing-index').textContent=`房价指数 ${state.housing.estateIndex}× · 总时租 ${coins(state.housing.totalHourlyRent)}`;
    $('btn-collect-rent').disabled=busy||!state.housing.totalAccruedRent;
    $('estate-buy-land').textContent=state.nextLandCost===null?'商业地皮已全部购置':`购置下一块地皮 · ${coins(state.nextLandCost)}`;
    $('estate-buy-land').disabled=busy||state.nextLandCost===null;
    for(const plot of state.housing.plots) {
      const card=panel(container,plot.buildingName||plot.label,plot.status,{id:plot.id,icon:tileIcon(plot,'housing',state.catalogue.buildings)});
      const controls=document.createElement('div');controls.className='estate-controls';
      if(plot.status==='empty') {
        const select=selector('building-'+plot.id,state.catalogue.buildings);card.appendChild(select);
        // Building catalogues show hourly rent instead of a growth time.
        [...select.options].forEach((o,i)=>o.textContent=`${state.catalogue.buildings[i].name} · ${coins(state.catalogue.buildings[i].price)} · +${state.catalogue.buildings[i].baseRentPerHour}/小时`);
        controls.appendChild(button('建造房产','housing',()=>['建造',String(plot.id),select.value]));
      }else if(plot.status==='built') {
        card.insertAdjacentHTML('beforeend',`<div class="estate-stars">${'★'.repeat(plot.stars)||'未升星'}</div><p>时租 ${coins(plot.hourlyRent)}</p><p class="estate-value">待收 ${coins(plot.accruedRent)}</p><p class="estate-note">拆迁估值 ${coins(plot.demoCompensation)}</p>`);
        controls.appendChild(button(plot.maxStars?'已满星':`升星 · ${coins(plot.upgradeCost)}`,'housing',['升级',String(plot.id)],plot.maxStars));
        // A second explicit click confirms the concrete compensation and loss of rent.
        const confirm=document.createElement('button');confirm.textContent='拆迁套现';confirm.disabled=busy;
        confirm.addEventListener('click',()=>{const note=document.createElement('p');note.textContent=`拆迁预计获得 ${coins(plot.demoCompensation)}，建筑将移除，未领取租金将清空。`;
          card.appendChild(note);controls.appendChild(button('确认拆迁','housing',['拆迁',String(plot.id)]));confirm.disabled=true;});controls.appendChild(confirm);
      }else card.insertAdjacentHTML('beforeend',`<p class="estate-value">${coins(plot.cost)}</p><p class="estate-note">按顺序购置</p>`);
      card.appendChild(controls);
    }
  }
  function renderWarehouse() {
    const pane=$('view-warehouse'),top=pane.scrollTop,lefts=[...pane.querySelectorAll('.estate-table-scroll')].map(e=>e.scrollLeft);
    const market=$('estate-market-boards'),warehouse=$('warehouse-tbody');market.replaceChildren();warehouse.replaceChildren();
    if(!state){market.textContent='登录后查看市场行情。';$('estate-market-desk').replaceChildren();warehouse.innerHTML='<tr><td colspan="8">登录后查看来源库存。</td></tr>';return;}
    const isStock=trade.tab==='stock';pane.dataset.tradeTab=trade.tab;
    $('estate-market-panel').hidden=isStock;$('estate-stock-panel').hidden=!isStock;
    $('estate-tab-market').setAttribute('aria-selected',String(!isStock));$('estate-tab-stock').setAttribute('aria-selected',String(isStock));
    $('estate-tab-market').disabled=busy;$('estate-tab-stock').disabled=busy;
    $('estate-tab-market').tabIndex=isStock?-1:0;$('estate-tab-stock').tabIndex=isStock?0:-1;
    pane.querySelector('.pane-title').innerHTML=`<div>${isStock?'庄园仓库 · 来源分账':'庄园动态商交所'}<span class="estate-scene-caption">${isStock?'逐批核算成本与折旧，安排每一份收成。':'农产、畜牧与工业现货，掌握本期行情。'}</span></div>`;
    $('estate-market-weather').textContent=`· ${state.market.weather?.name||''} · 下次行情 ${state.market.minutesLeft}:${String(state.market.secondsLeft).padStart(2,'0')} · 基础卖出费率 ${Math.round(state.market.baseFeeRate*100)}%`;
    $('estate-market-news').textContent=`本期快讯：${state.market.news?.length?state.market.news.join(' · '):'当前行情温和波动，未见重大调控或灾害。'}\n市场情绪：${state.market.sentiment||'平稳交易 · 等待消息'}`;
    if(state.market.isMist||state.market.isFog)$('estate-market-news').textContent+='\n'+(state.market.isMist?'迷雾遮蔽价格与涨跌看板，仍可凭经验进行交易。':'薄雾隐藏具体价格，仅显示涨跌方向。');
    const count=state.warehouse.reduce((n,d)=>n+Number(d.count),0),value=state.warehouse.reduce((n,d)=>n+Number(d.total),0),self=state.warehouse.filter(d=>d.source==='self').reduce((n,d)=>n+Number(d.total),0);
    stats('view-warehouse-dashboard',isStock?[['仓库总存量',`${count} 件`],['实时变现估值',coins(value)],['自产 / 外部估值',`${coins(self)} / ${coins(value-self)}`],['当前游戏币',coins(playerProfile.coins)]]:[['行情刷新倒计时',`${state.market.minutesLeft}:${String(state.market.secondsLeft).padStart(2,'0')}`],['楼市指数',state.market.estateIndex+'×'],['庄园天气',state.market.weather?.name||'—'],['当前游戏币',coins(playerProfile.coins)]]);
    renderMarketBoards(market);
    const source=$('estate-stock-source').value,stockQuery=$('estate-stock-search').value.trim();
    const stock=state.warehouse.filter(d=>(!source||d.source===source)&&(!stockQuery||d.name.includes(stockQuery)));
    for(const item of pageItems('stock',stock,18)) {
      const row=document.createElement('tr');row.dataset.itemKey=item.source+':'+item.name;
      row.innerHTML=`<td data-label="物产">${productLabel(item.name)}</td><td data-label="来源"><span class="estate-source-tag" data-source="${esc(item.source)}">${esc(item.sourceLabel)}</span></td><td data-label="数量">${item.count} 件</td><td data-label="成本 / 件">${coins(item.costPrice)}</td><td data-label="大盘 / 折后">${coins(item.price)}<small>折后 ${coins(item.salePrice)}</small></td><td data-label="存放 / 折旧">${esc(item.depText)}</td><td data-label="变现 / 盈亏"><span class="estate-price">${coins(item.total)}</span><small class="estate-profit ${item.totalProfit>=0?'gain':'loss'}">盈亏 ${item.totalProfit>=0?'+':''}${coins(item.totalProfit)}</small></td><td data-label="出售" class="estate-trade-actions"></td>`;
      const qty=quantity('stock:'+item.source+':'+item.name,item.name+' '+item.sourceLabel+'出售数量',item.count,1),tag=({self:'自产',market:'市场',other:'搜刮',legacy:'历史'})[item.source];
      const suspended=!!state.market.products.find(d=>d.name===item.name)?.suspended;
      row.lastChild.appendChild(qty);row.lastChild.appendChild(button('卖出','market',()=>['出售',tag,item.name,qty.value],suspended));
      row.lastChild.appendChild(button('出售此来源库存','market',['出售',tag,item.name,String(item.count)],suspended));warehouse.appendChild(row);
    }
    if(!stock.length)warehouse.innerHTML=`<tr><td colspan="8"><div class="estate-empty">${art('warehouse')}<strong>${state.warehouse.length?'没有匹配的来源库存':'当前庄园仓库空空如也'}</strong><p>成熟收获的物产会保留来源、实际成本和入库时间。</p></div></td></tr>`;
    // Removing a long tbody temporarily shrinks the pane and clamps scrollTop.
    // Restore synchronously before paint, including sideways desktop table scroll.
    pane.scrollTo({top,behavior:'instant'});[...pane.querySelectorAll('.estate-table-scroll')].forEach((e,i)=>e.scrollLeft=lefts[i]||0);
  }
  function marketDefinition(item) {
    return (item.category==='农产'?state.catalogue.crops:item.category==='畜牧'?state.catalogue.animals:[]).find(d=>d.id===item.id);
  }
  function marketKey(item) {return item.category+':'+item.id;}
  function renderMarketBoards(container) {
    const query=$('estate-market-search').value.trim(),visible=[];
    const titles={农产:'🌱 农场作物实时行情',畜牧:'🐣 畜牧产物实时行情',工业:'⚙️ 工业现货实时行情'};
    for(const category of ['农产','畜牧','工业']) {
      const all=state.market.products.filter(d=>d.category===category);
      $('estate-market-category').querySelector(`[data-category-count="${category}"]`).textContent=`(${all.length})`;
      if(!trade.categories.has(category))continue;
      const items=all.filter(d=>!query||d.name.includes(query)||marketDefinition(d)?.name.includes(query));
      if(!items.length)continue;
      visible.push(...items);
      const board=document.createElement('article');board.className='estate-market-board';board.dataset.category=category;
      board.innerHTML=`<header><h3>${titles[category]}</h3><span>${items.length} 种 · 现价 / 上期涨跌</span></header><table class="estate-board-table"><thead><tr><th>${category==='农产'?'作物':category==='畜牧'?'动物':'物产'}</th><th>${category==='农产'?'种子成本':category==='畜牧'?'幼崽成本':'参考成本'}</th><th>成长周期</th><th>产物现价</th><th>行情涨跌</th></tr></thead><tbody></tbody></table>`;
      const body=board.querySelector('tbody');
      for(const item of items) {
        const def=marketDefinition(item),hidden=state.market.isFog||state.market.isMist;
        const direction=item.changePct>0?'up':item.changePct<0?'down':'flat';
        const change=item.suspended?'🚫 停市':state.market.isMist?'迷雾遮蔽':item.changePct==null?'—':hidden?(direction==='up'?'↑ 上涨':direction==='down'?'↓ 下跌':'持平'):`${item.changePct>0?'+':''}${item.changePct}%`;
        const row=document.createElement('tr');row.dataset.itemKey=item.id;row.dataset.category=category;row.dataset.selected=String(marketKey(item)===trade.selected);
        row.innerHTML=`<td><button class="estate-board-pick" type="button" aria-pressed="${marketKey(item)===trade.selected}" title="查看 ${esc(item.name)} 交易">${productLabel(item.name).replace(`<span>${esc(item.name)}</span>`,`<span>${esc(def?.name||item.name)}</span>`)}</button></td><td>${item.entryCost==null?'—':hidden?'遮蔽':Number(item.entryCost).toLocaleString()}</td><td>${item.growMinutes?esc(item.growMinutes)+' 分':'—'}</td><td class="estate-price">${hidden?'???':Number(item.price).toLocaleString()}</td><td class="estate-trend ${direction}">${esc(change)}</td>`;
        row.querySelector('button').onclick=()=>{
          trade.selected=marketKey(item);
          container.querySelectorAll('tr[data-item-key]').forEach(r=>{const selected=r.dataset.category+':'+r.dataset.itemKey===trade.selected;r.dataset.selected=String(selected);r.querySelector('button')?.setAttribute('aria-pressed',String(selected));});
          renderMarketDesk(item);
        };
        body.appendChild(row);
      }
      container.appendChild(board);
    }
    if(!visible.length){container.innerHTML=`<div class="estate-board-empty">${trade.categories.size?'没有匹配的商品，请修改名称或分类。':'尚未勾选分类，请勾选农产、畜牧或工业。'}</div>`;trade.selected=null;$('estate-market-desk').replaceChildren();return;}
    const chosen=visible.find(d=>marketKey(d)===trade.selected)||visible[0];trade.selected=marketKey(chosen);
    const row=[...container.querySelectorAll('tr[data-item-key]')].find(r=>r.dataset.category+':'+r.dataset.itemKey===trade.selected);if(row){row.dataset.selected='true';row.querySelector('button').setAttribute('aria-pressed','true');}
    renderMarketDesk(chosen);
  }
  function renderMarketDesk(item) {
    const desk=$('estate-market-desk');desk.replaceChildren();desk.dataset.itemKey=marketKey(item);
    const product=document.createElement('div');product.className='estate-desk-product';product.innerHTML=`${productLabel(item.name)}<small>${esc(item.category)} · 本期可买 ${item.remaining} 件 · 仓库 ${item.held} 件</small>`;desk.appendChild(product);
    const price=document.createElement('div');price.className='estate-desk-price';price.innerHTML=`<small>当前市价</small><strong>${state.market.isFog||state.market.isMist?'??? 币':coins(item.price)}</strong>`;desk.appendChild(price);
    const label=document.createElement('label');label.textContent='数量 ';const qty=quantity('market:'+item.name,item.name+'数量',100,1);label.appendChild(qty);desk.appendChild(label);
    desk.appendChild(button('买入','market',()=>['买入',item.name,qty.value],!item.remaining||item.suspended));
    desk.appendChild(button('卖出','market',()=>['出售',item.name,qty.value],!item.held||item.suspended));
    const version=document.createElement('small');version.className='estate-ui-version';version.textContent='界面 2026.10.10';desk.appendChild(version);
  }
  function quantity(key,label,max,value) {
    const input=document.createElement('input');input.className='estate-quantity';input.type='number';input.min=1;input.max=max;
    input.value=selections.get(key)||value;input.setAttribute('aria-label',label);
    input.addEventListener('input',()=>selections.set(key,input.value));return input;
  }
  function pageItems(kind,items,size) {
    const pages=Math.max(1,Math.ceil(items.length/size)),key=kind+'Page';trade[key]=Math.min(pages,Math.max(1,trade[key]));
    const pager=$('estate-'+kind+'-pager');pager.replaceChildren();
    for(const [label,step] of [['上一页',-1],['下一页',1]]) {
      const b=document.createElement('button');b.textContent=label;b.disabled=busy||(step<0?trade[key]===1:trade[key]===pages);
      b.onclick=()=>{trade[key]+=step;renderWarehouse();};pager.appendChild(b);
      if(step<0){const note=document.createElement('span');note.textContent=`第 ${trade[key]} / ${pages} 页 · ${items.length} ${kind==='stock'?'批库存':'种商品'}`;pager.appendChild(note);}
    }
    return items.slice((trade[key]-1)*size,trade[key]*size);
  }
  function showTradeTab(tab) {
    if(!['market','stock'].includes(tab)||tab===trade.tab)return;
    const pane=$('view-warehouse');trade.scroll[trade.tab]=pane.scrollTop;trade.tab=tab;renderWarehouse();
    pane.scrollTo({top:trade.scroll[tab],behavior:'instant'});
  }
  function productLabel(name) {
    const item=state.market.products.find(d=>d.name===name);
    const key=item?({农产:'crop-',畜牧:'animal-'})[item.category]:'warehouse';
    return `<div class="estate-product">${art(key&&item?key+item.id:item?'industry':'warehouse')}<span>${esc(name)}</span></div>`;
  }
  function publish(data,{skipArcade=false,skipLeisure=false,skipCards=false,skipNative=false}={}) {
    if(!currentSession||data.profile.id!==currentSession.playerId)return;
    if(playerProfile?.id===data.profile.id&&(data.profile.syncVersion||0)<(playerProfile.syncVersion||0))return;
    if(owner!==data.profile.id){showScratch(false);finance.receipt='';equipment.report=null;equipment.receipt='';equipment.confirm=null;equipment.page=1;security.targets=null;security.receipt='';selections.clear();}
    if(state?.holdings?.find(row=>row.active)?.id!==data.state?.holdings?.find(row=>row.active)?.id){selections.clear();equipment.report=null;equipment.receipt='';equipment.confirm=null;security.targets=null;security.receipt='';trade.selected=null;trade.stockPage=1;}
    const focused=document.activeElement,focusPane=focused?.closest('.view-content');
    const focusKey=focused?.id?['id',focused.id]:focused?.getAttribute('aria-label')?['aria-label',focused.getAttribute('aria-label')]:focused?.hasAttribute('data-sudoku-index')?['data-sudoku-index',focused.dataset.sudokuIndex]:null;
    const focusStart=focused?.selectionStart,focusEnd=focused?.selectionEnd;
    state=data.state;owner=data.profile.id;playerProfile=data.profile;currentSession.playerName=data.profile.name;
    renderHoldings();
    window.renderProfileHub?.();
    window.applyIndustrySourceState?.(state);
    $('tel-coins').textContent=coins(playerProfile.coins);
    renderFarm();renderHousing();renderWarehouse();renderEquipment();renderSecurity();renderIndustryTools();renderFinance();renderScratch();renderPersonal();
    if(!skipArcade)window.arcadeConsole?.update(state,owner);
    if(!skipLeisure)window.leisureConsole?.update(state,owner);
    if(!skipCards)window.cardsConsole?.update(state,owner);
    if(!skipNative)window.nativeGamesConsole?.update(state,owner);
    stats('view-farm-dashboard',[['庄园主人',playerProfile.name],['已经营土地',`${state.farm.unlockedPlots} 农田 / ${state.ranch.unlockedPens} 兽栏`],['成熟待收',`${state.farm.matureCount+state.ranch.matureCount} 块`],['当前天气',state.market.weather?.name||'—']]);
    stats('view-realestate-dashboard',[['已购地皮',`${state.housing.unlockedPlots} / 20`],['每小时租金',coins(state.housing.totalHourlyRent)],['待收租金',coins(state.housing.totalAccruedRent)],['房价指数',state.housing.estateIndex+'×']]);
    $('hub-land-level').textContent=`${state.farm.unlockedPlots}/20 块农田 · ${state.ranch.unlockedPens}/20 个兽栏`;
    $('hub-crop-status').textContent=`${state.farm.matureCount} 块成熟可收`;
    $('hub-livestock').textContent=`${state.ranch.matureCount} 个兽栏成熟可收`;
    if(state.legacyNotice&&!$('estate-receipt').textContent)$('estate-receipt').textContent='旧网页示例农田和物业已保留备份；经营资产以原插件档案为准。';
    if(focusPane && focusKey && focused.matches('input,textarea,select')) {
      const next=focusKey[0]==='id'?$(focusKey[1]):focusPane.querySelector(`[${focusKey[0]}="${CSS.escape(focusKey[1])}"]`);
      if(next&&!next.disabled){next.focus({preventScroll:true});if(focusStart!=null&&focusEnd!=null){try{next.setSelectionRange(focusStart,focusEnd);}catch{}}}
    }
  }
  async function refresh(force=false) {
    if(!currentSession?.token)showScratch(false);
    if(!currentSession?.token){state=null;renderHoldings();window.nativeGamesConsole?.update(null,null);}
    if(currentSession?.token)window.estateRealtime?.subscribe('estate',onEstateRealtime);
    else window.estateRealtime?.unsubscribe('estate');
    await window.connectWebRealtime().catch(error=>console.warn('[Realtime connect]',error.message));
    if(!currentSession?.token){state=null;owner=null;window.arcadeConsole?.update(null,null);window.leisureConsole?.update(null,null);window.cardsConsole?.update(null,null);equipment.report=null;equipment.receipt='';equipment.confirm=null;security.targets=null;security.receipt='';finance.receipt='';finance.page=1;personal.page=1;personal.game=null;selections.clear();renderFarm();renderHousing();renderWarehouse();renderEquipment();renderSecurity();renderFinance();renderScratch();renderPersonal();for(const id of ['view-farm','view-realestate','view-warehouse'])$(id+'-dashboard').replaceChildren();$('estate-security-dashboard').replaceChildren();return;}
    if(owner!==currentSession.playerId){state=null;finance.receipt='';finance.page=1;personal.page=1;personal.game=null;equipment.report=null;equipment.receipt='';security.targets=null;security.receipt='';renderFinance();renderPersonal();}
    if(pending)return pending;
    if(!force&&Date.now()-lastRead<1000)return;
    const token=currentSession.token;lastRead=Date.now();
    pending=(async()=>{try{const response=await fetch('/api/estate/domain?diagnosticTarget='+encodeURIComponent($('industry-diagnostic-target').value),{headers:{'x-session-token':token}});const data=await response.json();if(currentSession?.token!==token)return;
      if(!response.ok||!data.ok)throw Error(data.error||'庄园读取失败');publish(data);
    }catch(e){console.warn('Estate state:',e.message);}finally{pending=null;}})();return pending;
  }
  async function command(domain,args) {
    if(busy)return false;if(!currentSession?.token){showLoginModal();return false;}
    busy=true;renderHoldings();const token=currentSession.token;
    // Keep the clicked row in place while the backend settles the transaction.
    document.querySelectorAll('#view-farm button,#view-realestate button,#view-warehouse button,#view-equipment button,#view-equipment input,#view-equipment select,#view-security button').forEach(b=>b.disabled=true);
    try{
      const response=await fetch('/api/estate/command',{method:'POST',headers:{'Content-Type':'application/json','x-session-token':token},body:JSON.stringify({domain,args,requestId:newRequestId(),diagnosticTarget:$('industry-diagnostic-target').value})});
      const data=await response.json();if(currentSession?.token!==token)return false;
      if(!response.ok||!data.ok)throw Error(data.error||'操作失败');publish(data);lastRead=Date.now();
      $('estate-receipt').textContent=data.message||'档案已更新';
      if(domain==='industry'){
        $('industry-source-receipt').textContent=data.message||'工厂档案已更新';
        const code=data.message?.match(/BP:[A-Za-z0-9+/=]+/);if(code)$('industry-blueprint-code').value=code[0];
      }
      if(domain==='finance')finance.receipt=[data.view?.title,data.view?.subtitle,data.message,data.view?.quote].filter(Boolean).join('\n');
      if(['market','warehouse'].includes(domain))$('estate-trade-receipt').textContent=data.message||'库存与余额已更新';
      if(domain==='equipment') {
        equipment.confirm=null;
        equipment.receipt=data.message||'设备档案已更新';const scenes=(data.views||[data.view]).map(v=>v?.rentalScene).filter(Boolean);
        const reports=scenes.filter(s=>['forecast','help','cooler','radar'].includes(s.mode));
        if(reports.length)equipment.report={...reports[0],reports:reports.flatMap(s=>s.reports||[])};
        else if(args[0]==='情报')equipment.report=null;
      }
      if(['security','steal'].includes(domain)){
        security.receipt=data.message||'档案已更新';
        if(data.view?.stealRadarScene){security.targets=data.view.stealRadarScene.targets;security.countdown=data.view.stealRadarScene.countdown;}
        // After a raid refresh the radar once; the original rules determine protection and cooldown.
        else if(domain==='steal')security.targets=null;
      }
      toast(data.message?.split('\n')[0]||'档案已更新',data.rejected?'error':data.changed?'success':'info');return !data.rejected;
    }catch(e){if(domain==='finance')finance.receipt=e.message;if(domain==='industry')$('industry-source-receipt').textContent=e.message;if(['market','warehouse'].includes(domain))$('estate-trade-receipt').textContent=e.message;if(domain==='equipment')equipment.receipt=e.message;if(['security','steal'].includes(domain))security.receipt=e.message;toast(e.message,'error');return false;}finally{busy=false;renderHoldings();renderFarm();renderHousing();renderWarehouse();renderEquipment();renderSecurity();renderIndustryTools();renderFinance();renderScratch();}
  }
  function renderPersonal(){
    const pages=state?.personal?.pages,host=$('estate-personal-modules'),pager=$('estate-personal-pager'),meters=$('estate-personal-meters');host.replaceChildren();pager.replaceChildren();meters.replaceChildren();$('estate-personal-details').hidden=true;
    if(!pages){$('estate-personal-subtitle').textContent='登录后查看与 .我的 同一份个人档案';$('estate-personal-summary').textContent='';$('estate-personal-quote').textContent='';for(const id of ['estate-personal-tiles','estate-personal-detail-lines','estate-personal-detail-title'])$(id).replaceChildren();return;}
    personal.page=Math.max(1,Math.min(personal.page,pages.length));const view=pages[personal.page-1];
    $('estate-personal-subtitle').textContent=view.subtitle.replace(/ · 发送.*$/,'');$('estate-personal-summary').textContent=view.lines.filter(l=>!l.includes('：')||l.startsWith('【LogAI')||l.startsWith('未还')||l.startsWith('LogAI')).slice(0,8).join('\n');$('estate-personal-quote').textContent=view.quote;
    for(const m of view.meters){const box=document.createElement('div');box.innerHTML=`<strong>${esc(m.label)}</strong><span>${esc(m.text)}</span><progress max="100" value="${Math.max(0,Math.min(100,(m.value-m.min)*100/(m.max-m.min||1)))}"></progress>`;meters.append(box);}
    for(const [label,step] of [['上一页',-1],['下一页',1]]){const b=document.createElement('button');b.textContent=label;b.disabled=personal.page+step<1||personal.page+step>pages.length;b.onclick=()=>{personal.page+=step;personal.game=null;renderPersonal();};pager.append(b);if(step<0){const s=document.createElement('span');s.textContent=`第 ${personal.page}/${pages.length} 页 · 每页${view.profilePageSize}项`;pager.append(s);}}
    for(const m of view.modules){
      const card=document.createElement('article');
      card.dataset.game=m.key;
      const cricket=m.key==='cricket';
      const summary=cricket
        ? `中奖率 ${esc(m.hitRate)} · 最高押注赔率 ${esc(m.maxOdds)}`
        : `胜率 ${m.plays?Math.round(m.wins*100/m.plays):0}% · 历史最高 ${m.best}<br>游戏币净收益 ${m.profit>=0?'+':''}${coins(m.profit)}<br>好感 +${m.affectionGained} / -${m.affectionLost} · 净 ${m.affection>=0?'+':''}${m.affection}`;
      card.innerHTML=`<header><strong>${esc(m.name)}</strong><span>${m.plays} ${cricket?'场':'局'}</span></header><div class="estate-personal-record"><span>${m.wins} 胜</span><span>${m.losses} 负</span>${cricket?'':`<span>${m.draws} 平</span>`}</div><p>${summary}</p>`;
      const b=document.createElement('button');
      b.textContent='详细档案';
      b.onclick=()=>{personal.game=m.key;renderPersonal();};
      card.append(b);
      host.append(card);
    }
    if(personal.game){const detail=state.personal.details[personal.game];$('estate-personal-details').hidden=false;$('estate-personal-details').dataset.game=personal.game;$('estate-personal-detail-title').textContent=detail.title;$('estate-personal-detail-lines').textContent=(detail.lines||[]).join('\n');$('estate-personal-tiles').replaceChildren();for(const tile of detail.tiles||[]){const e=document.createElement('div');e.dataset.tone=tile.tone;e.innerHTML=`<span>${esc(tile.label)}</span><strong>${esc(tile.value)}</strong>`;$('estate-personal-tiles').append(e);}host.hidden=true;pager.hidden=true;}else{host.hidden=false;pager.hidden=false;}
  }
  function renderScratch(){
    const host=$('estate-scratch-ticket'),view=state?.scratch?.view,ticket=view?.scratchTicket;
    $('estate-scratch-buy').disabled=busy||!!ticket&&!ticket.revealed;$('estate-scratch-reveal').disabled=busy||!ticket||ticket.revealed;
    host.replaceChildren();$('estate-scratch-receipt').textContent=view?.quote||'';
    if(!state){host.textContent='登录后购买刮刮乐，票面与游戏币在 QQ 和网页之间同步。';return;}
    if(!ticket){host.textContent='选择票面与面额，购买后点击刮开揭晓。';return;}
    const card=document.createElement('article');card.className='estate-scratch-card';card.dataset.revealed=String(ticket.revealed);
    card.innerHTML=`<header><strong>${esc(ticket.type)}</strong><span>No.${esc(ticket.serial)}</span></header><p>面额 ${coins(ticket.denom)} · 最高奖金 ${coins(ticket.maxPrize)}</p>`;
    if(ticket.lucky!=null)card.insertAdjacentHTML('beforeend',`<p>幸运数字：<strong>${ticket.lucky}</strong></p>`);
    const cells=document.createElement('div');cells.className='estate-scratch-cells';for(const cell of ticket.cells){const c=document.createElement('div');c.className='estate-scratch-cell';c.dataset.winning=String(cell.winning);c.innerHTML=ticket.revealed?`<strong>${esc(cell.symbol)}</strong><span>${cell.value?esc(cell.value)+' 币':''}</span>`:'<strong>?</strong><span>待刮开</span>';cells.append(c);}card.append(cells);
    const result=document.createElement('p');result.className='estate-scratch-result';result.textContent=ticket.revealed?`${ticket.prize?'中奖 '+coins(ticket.prize):'本票未中奖'} · ${ticket.multiplier}倍 · 好感 ${ticket.affectionDelta>=0?'+':''}${ticket.affectionDelta}`:'涂层完整 · 点击“刮开并结算”揭晓';card.append(result);host.append(card);
  }
  window.estateConsole={version:'20261013-fx-intent-heart',refresh,command,accept:publish,renderFarm,renderHousing,renderWarehouse,renderEquipment,renderIndustryTools,renderFinance,renderScratch,showScratch,activateFinance,showTradeTab,showEquipmentTab,getState:()=>state};
  async function sdkTransaction(args,requestId=newRequestId()){
    if(!currentSession?.token)return {ok:false,error:'请先登录'};
    const token=currentSession.token;
    try{
      const response=await fetch('/api/estate/command',{method:'POST',headers:{'Content-Type':'application/json','x-session-token':token},body:JSON.stringify({domain:'sdk',args,requestId})}),data=await response.json();
      if(!response.ok||!data.ok)return {ok:false,error:data.error||'交易未完成',requestId};
      if(currentSession?.token===token)publish(data);
      return {ok:!data.rejected,requestId,duplicate:data.duplicate,balance:data.profile.coins,message:data.message};
    }catch(e){return {ok:false,uncertain:true,error:'操作结果暂未确认，重试请使用同一requestId',requestId};}
  }
  const sdkOptions=options=>options||{};
  window.SealDiceSDK={version:'2.0.0',
    user:{getCurrentProfile:async()=>{await refresh(true);return currentSession?.token&&playerProfile?structuredClone(playerProfile):null;},refresh:()=>refresh(true)},
    economy:{getBalance:()=>currentSession?.token?Number(playerProfile?.coins||0):0,
      pay:({amount,reason='',requestId}={})=>sdkTransaction(['pay',String(amount),String(reason).slice(0,120)],requestId),
      refund:({paymentId,requestId}={})=>sdkTransaction(['refund',String(paymentId||'')],requestId),
      transfer:({recipientId,amount,reason='',requestId}={})=>sdkTransaction(['transfer',String(amount),String(recipientId||''),String(reason).slice(0,120)],requestId)},
    affection:{get:()=>currentSession?.token?Number(playerProfile?.affection||0):0},
    inventory:{consumeItem:(itemId,count,options)=>sdkTransaction(['consume',String(itemId),String(count)],sdkOptions(options).requestId)},
    estate:{command,refresh},ws:{subscribe:(topic,listener)=>window.estateRealtime.subscribe(topic,listener),send:(domain,args,requestId)=>window.estateRealtime.command(domain,args,requestId||newRequestId())},ui:{notify:(message,type)=>toast(message,type)}
  };
  const onEstateRealtime=async(data,control)=>{
    if(!currentSession?.token||data.profile?.id!==currentSession.playerId||!control.valid())return;
    const replay=data.event?.actorId!==currentSession.playerId?data.event?.replay||[]:[];
    const cardSteps=['poker','landlord'].includes(data.event?.domain)&&replay.length;
    const diceSteps=data.event?.domain==='farkle'&&replay.length;
    const nativeReplay=['qqGame','nativeGame'].includes(data.event?.domain)?data.event?.replay||[]:[];
    const nativeSteps=nativeReplay.length&&(data.event?.domain==='qqGame'||data.event?.actorId!==currentSession.playerId);
    publish(data,{skipCards:!!cardSteps,skipLeisure:!!diceSteps,skipNative:!!nativeSteps});
    if(nativeSteps)await window.nativeGamesConsole?.replayRealtime(data.state,currentSession.playerId,nativeReplay,control.valid);
    if(cardSteps)await window.cardsConsole?.replayRealtime(data.state,currentSession.playerId,data.event.domain,replay,control.valid);
    if(diceSteps)await window.leisureConsole?.replayRealtime(data.state,currentSession.playerId,data.event.domain,replay,control.valid);
  };
  window.estateRealtime?.subscribe('lobby',data=>{currentLobbyRooms=data.rooms||[];renderRoomCards();});
  refresh();setInterval(()=>{if(!window.estateRealtime?.connected('estate')&&!document.hidden&&currentSession?.token&&!busy&&!document.activeElement?.matches('select,input'))refresh();},5000);
})();
