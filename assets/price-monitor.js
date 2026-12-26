// Storefront readings are isolated from the financial dashboard and seller prices.
(function(root){
  'use strict';
  const shopId='853b81a0-e0e2-4195-bc80-1cdc362af946';
  const labels={wb:'Wildberries',ozon:'Ozon',market:'Яндекс Маркет',goldapple:'Золотое Яблоко',letu:'ЛЭТУАЛЬ'};
  const terms={wb:'WB Кошелёк',ozon:'Ozon Банк',market:'Яндекс Пэй',goldapple:'При авторизации',letu:'Без скидки новичка'};
  const sources=Object.keys(labels);
  // A new storefront must not create missing products on earlier dates.
  const marketsFor=(data,day)=>sources.filter(m=>data.offers.some(o=>o.market===m&&(!o.trackedFrom||o.trackedFrom<=day)));
  const missing={unavailable:'Нет в продаже',region:'Другой регион',unverified:'Цена не подтверждена',error:'Нет данных',pending:'Нет проверки'};
  const amount=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
  const percent=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:1});
  const money=n=>n==null?'—':amount.format(n)+' ₽';
  const date=d=>new Date(d+'T00:00:00Z').toLocaleDateString('ru-RU',{day:'numeric',month:'long',timeZone:'UTC'});
  const allowed=(shop,uid)=>!!uid && shop?.id===shopId && !shop.stock_only && root.WBAccess?.allowed(uid,'overview')===true;
  const key=o=>o.market+'/'+o.listing;
  function compare(data,day) {
    const markets=marketsFor(data,day);
    const prices=new Map((data.quotes||[]).filter(q=>q.day===day).map(q=>[key(q),q]));
    const items=new Map();
    for(const o of data.offers){
      if(!markets.includes(o.market)||o.trackedFrom>day)continue;
      const item=items.get(o.item)||{id:o.item,title:o.title,cards:[],article:o.article};
      const q=prices.get(key(o));
      const valid=q?.status==='ok' && Number.isFinite(q.rub) && q.rub>0;
      if(o.market==='wb'&&o.listing===o.item)item.article=o.article;
      item.cards.push({...o,price:valid?q.rub:null,status:q?.status||'pending',checked:q?.checked});
      items.set(o.item,item);
    }
    return [...items.values()].map(item=>{
      const byMarket=Object.fromEntries(markets.map(m=>[m,item.cards.filter(c=>c.market===m)
        .sort((a,b)=>(a.price??Infinity)-(b.price??Infinity))]));
      const valid=markets.map(m=>byMarket[m][0]).filter(c=>c?.price!=null).sort((a,b)=>a.price-b.price);
      const comparable=valid.length>=2;
      const min=valid[0]?.price,max=valid.at(-1)?.price;
      const gap=comparable?Math.round((max-min)*100)/100:null;
      const pct=comparable?100*gap/min:null;
      return {...item,byMarket,valid,min,max,gap,pct,comparable,complete:valid.length===markets.length};
    });
  }
  function link(c) {
    if(!/^\d{5,15}$/.test(c.listing))return '';
    if(c.market==='wb')return 'https://www.wildberries.ru/catalog/'+c.listing+'/detail.aspx';
    if(c.market==='ozon')return 'https://www.ozon.ru/product/'+c.listing+'/';
    if(!/^[a-z0-9-]{1,250}$/.test(c.slug||''))return '';
    if(c.market==='goldapple')return 'https://goldapple.ru/'+c.listing+'-'+c.slug;
    if(c.market==='letu')return 'https://www.letu.ru/product/'+c.slug+'/'+c.listing;
    if(c.market==='market')return 'https://market.yandex.ru/card/'+c.slug+'/'+c.listing;
    return '';
  }
  // One vote per product and marketplace. Equal prices count for each tied marketplace.
  function matchesPrice(item,market,mode){
    return item.comparable && item.byMarket[market][0]?.price===item[mode];
  }
  function ranks(items,mode,markets=Object.keys(items[0]?.byMarket||{})){
    const compared=items.filter(x=>x.comparable);
    return markets.map(m=>{
      const count=compared.filter(x=>matchesPrice(x,m,mode)).length;
      return {market:m,count,share:compared.length?100*count/compared.length:0};
    });
  }
  function historyFor(data,x,day){
    const markets=Object.keys(x.byMarket);
    const keys=new Set(x.cards.map(key));
    const quotes=(data.quotes||[]).filter(q=>q.day<=day&&keys.has(key(q)));
    const days=[...new Set(quotes.map(q=>q.day))].sort().reverse();
    return days.map(d=>{
      const [row]=compare({offers:x.cards,quotes},d);
      return {day:d,prices:markets.map(m=>row?.byMarket[m]?.[0]?.price??null)};
    });
  }
  if(typeof module==='object'&&module.exports)module.exports={allowed,compare,link,ranks,historyFor};
  if(!root.document)return;
  const el=id=>document.getElementById(id);
  const panel=el('secPrices'), search=el('pmSearch'), sort=el('pmOrder'), dates=el('pmDate');
  const plot=el('pmPlot'),tip=el('pmTip'),legend=el('pmLegend'),chartNav=el('pmChartNav');
  const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const icon=id=>`<svg class="icon" aria-hidden="true"><use href="#icon-${id}"/></svg>`;
  const dot=m=>`<i class="pm-dot" data-market="${m}"></i>`;
  const motion=()=>root.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth';
  let revision=0,active=false,data=null,items=[],selected=null,filter='all',loadedAt=0,refreshTimer;
  let markets=[];
  let mode='min',venue=null;
  const hiddenSeries=new Set();
  const filters={
    all:['Все',()=>true],
    compared:['Сравнили',x=>x.comparable],
    diff:['Есть разница',x=>x.gap>0],
    high:['От 10%',x=>x.pct>=10],
    full:['Все площадки',x=>x.complete],
    missing:['Без сравнения',x=>!x.comparable]
  };
  function shortArticle(x){
    if(x.id==='quartz-roller')return 'QR';
    if(x.id==='booster-15ml')return 'XS';
    if(x.id==='ebony-7ml')return '7 мл';
    if(x.id==='ebony-unknown')return 'EB';
    if(x.id==='stamp-35ml')return '3,5';
    const [base,variant='']=x.article.replace(/^top-/i,'').split('/');
    if(base.length>4)return base.slice(0,3).toUpperCase();
    if(!variant||!items.some(v=>v!==x&&v.article.replace(/^top-/i,'').split('/')[0]===base))return base;
    if(/^\d{1,2}$/.test(variant))return base+'/'+variant;
    return base+(variant.match(/-\d{1,2}$/)?.[0]||'');
  }
  function renderStats(){
    const compared=items.filter(filters.compared[1]);
    const largest=compared.slice().sort((a,b)=>b.gap-a.gap)[0];
    const stats=[
      ['compared','Сравнили товаров',compared.length,'Есть хотя бы две цены','tag'],
      ['high','Разница от 10%',items.filter(filters.high[1]).length,'От минимальной цены','trend-up'],
      ['full','На всех площадках',items.filter(filters.full[1]).length,'Есть все '+markets.length+(markets.length<5?' цены':' цен'),'store'],
      ['largest','Макс. разница',money(largest?.gap),largest?.title||'Нет сравнения','external']
    ];
    el('pmStats').innerHTML=stats.map(([id,label,value,note,glyph])=>{
      const max=id==='largest';
      const action=max?(largest?`data-open="${esc(largest.id)}"`:'disabled'):`data-scope="${id}"`;
      const progress=max?'':`<svg class="pm-ring" viewBox="0 0 42 42" aria-hidden="true"><circle cx="21" cy="21" r="18"/><circle cx="21" cy="21" r="18" pathLength="100" stroke-dasharray="${value/items.length*100} 100"/></svg>`;
      return `<button type="button" class="pm-stat" ${action} aria-controls="pmRows">
        <span>${label}</span><strong>${value}${id==='compared'?`<small> из ${items.length}</small>`:''}</strong>
        <span class="pm-stat-note">${esc(note)}</span><span class="pm-stat-glyph">${progress}${icon(glyph)}</span></button>`;
    }).join('');
    el('pmFilters').innerHTML=Object.entries(filters)
      .filter(([id])=>id!=='compared'||compared.length!==items.length)
      .map(([id,[label,test]])=>`<button type="button" data-filter="${id}">${label} <span>${items.filter(test).length}</span></button>`).join('');
    const cards=items.flatMap(x=>x.cards),times=cards.map(c=>c.checked).filter(Boolean).sort();
    const checked=cards.filter(c=>c.price!=null||c.status==='unavailable').length;
    el('pmCoverage').textContent='Проверено карточек '+checked+' из '+cards.length;
    const warnings=markets.map(m=>{
      const list=cards.filter(c=>c.market===m);
      const pending=list.filter(c=>c.price==null&&c.status!=='unavailable');
      if(!list.length||(!pending.length&&list.some(c=>c.price!=null)))return '';
      if(list.some(c=>c.status==='region'))return labels[m]+' — другой регион. Эти цены исключены из сравнения.';
      if(list.every(c=>c.status==='unavailable'))return labels[m]+' — товары закончились.';
      return labels[m]+' — ожидают проверки '+pending.length+' из '+list.length+'.';
    }).filter(Boolean);
    el('pmStatus').textContent=times.length?warnings.join(' '):'За этот день проверки пока нет. Предыдущие цены доступны в выборе даты.';
    el('pmTime').textContent=times.length?(times[0]===times.at(-1)?times[0]:times[0]+'–'+times.at(-1))+' МСК':'';
    el('pmInsights').hidden=!compared.length;
    if(compared.length){renderRanks();renderPlot(compared);}
    else venue=null;
  }

  function renderRanks(){
    const list=ranks(items,mode,markets),count=items.filter(filters.compared[1]).length;
    const ties=list.reduce((sum,r)=>sum+r.count,0)>count;
    for(const b of el('pmMode').children)b.setAttribute('aria-pressed',String(mode===b.dataset.mode));
    el('pmRanks').innerHTML=list.map(({market:m,count:n,share})=>`
      <button type="button" data-market="${m}" aria-controls="pmRows" aria-pressed="${m===venue}" ${n?'':'disabled'}>
        <span>${dot(m)}${labels[m]}</span><span class="pm-track"><i style="width:${share}%"></i></span>
        <b>${n}</b><small>${percent.format(share)}%</small>
      </button>`).join('');
    el('pmRankNote').textContent='Доля товаров с '+(mode==='min'?'самой низкой':'самой высокой')+' ценой на площадке.'+
      (ties?' При совпадении цен товар учтён у каждой площадки.':'');
  }
  function renderPlot(compared){
    const ranked=compared.slice().sort((a,b)=>b.max-a.max);
    const step=Math.ceil(ranked[0].max/3/100)*100||1;
    const cap=step*3;
    legend.innerHTML=markets.map(m=>`<button type="button" data-market="${m}" aria-pressed="${!hiddenSeries.has(m)}">${dot(m)}${labels[m]}</button>`).join('');
    plot.innerHTML=`<div class="pm-scale" aria-hidden="true">${[3,2,1,0].map(n=>`<span>${amount.format(n*step)}</span>`).join('')}</div>
      <div class="pm-groups" role="group" aria-label="Цены по артикулам. Стрелки переключают товар, Enter открывает его в таблице.">${ranked.map((x,i)=>{
        const bars=markets.map(m=>{
          const price=x.byMarket[m][0]?.price;
          return price==null?'':`<i data-market="${m}" style="height:${price/cap*100}%"></i>`;
        }).join('');
        const prices=x.valid.map(c=>labels[c.market]+' '+money(c.price)).join(', ');
        return `<button type="button" data-open="${esc(x.id)}" tabindex="${i?-1:0}" aria-label="${esc(x.title+', '+x.article+', '+prices)}" style="--delay:${Math.min(i*24,300)}ms">
          ${bars}<small>${esc(shortArticle(x))}</small></button>`;
      }).join('')}</div>`;
    plot.lastElementChild.addEventListener('scroll',syncChartNav,{passive:true});
    fitChart();
    syncSeries();
  }
  function fitChart(){
    const group=plot.lastElementChild;
    if(!group||!group.clientWidth)return;
    // Fit a whole number of tap targets and let the price axis stay fixed.
    const size=panel.clientWidth<=560?48:42;
    group.style.setProperty('--columns',Math.max(1,Math.floor(group.clientWidth/size)));
    syncChartNav();
  }
  function syncChartNav(){
    const group=plot.lastElementChild;
    if(!group)return;
    const end=group.scrollWidth-group.clientWidth;
    chartNav.hidden=end<=1;
    chartNav.firstElementChild.disabled=group.scrollLeft<1;
    chartNav.lastElementChild.disabled=group.scrollLeft>=end-1;
  }
  chartNav.addEventListener('click',e=>{
    const button=e.target.closest('button');
    if(!button)return;
    const group=plot.lastElementChild;
    const step=group.firstElementChild.getBoundingClientRect().width;
    const direction=button===chartNav.firstElementChild?-1:1;
    group.scrollBy({left:direction*step*Math.max(1,Math.round(group.clientWidth/step)),behavior:motion()});
  });
  new ResizeObserver(fitChart).observe(plot);
  function syncSeries(){
    for(const button of legend.children){
      const m=button.dataset.market;
      button.setAttribute('aria-pressed',String(!hiddenSeries.has(m)));
      button.setAttribute('aria-disabled',String(!hiddenSeries.has(m)&&hiddenSeries.size===markets.length-1));
      for(const bar of plot.querySelectorAll('i[data-market="'+m+'"]'))bar.classList.toggle('pm-muted',hiddenSeries.has(m));
    }
  }
  function hideTip(){
    tip.hidden=true;
    plot.querySelector('.pm-point')?.classList.remove('pm-point');
  }
  function showTip(button){
    if(!button||button.classList.contains('pm-point'))return;
    const x=items.find(v=>v.id===button.dataset.open);
    if(!x)return;
    hideTip();
    button.classList.add('pm-point');
    tip.innerHTML=`<b>${esc(x.title)}</b><small>${esc(x.article)}</small>${markets.map(m=>`<div>${dot(m)}${labels[m]}<strong>${money(x.byMarket[m][0]?.price)}</strong></div>`).join('')}
      <div>Разница<strong>${money(x.gap)} · ${percent.format(x.pct)}%</strong></div>`;
    tip.hidden=false;
    const rect=button.getBoundingClientRect(),box=tip.offsetParent.getBoundingClientRect();
    const center=rect.left+rect.width/2-box.left;
    tip.style.left=Math.max(8,Math.min(box.width-tip.offsetWidth-8,center-tip.offsetWidth/2))+'px';
    const top=rect.top-box.top-tip.offsetHeight+12;
    tip.style.top=(rect.top<tip.offsetHeight?rect.bottom-box.top+8:top)+'px';
  }
  function cell(x,m){
    const cards=x.byMarket[m],best=cards[0];
    let value='<span class="pm-missing">Нет карточки</span>';
    if(best){
      const tone=x.gap>0&&best.price!=null?(best.price===x.min?'pm-low':best.price===x.max?'pm-high':''):'';
      value=best.price==null?`<span class="pm-missing">${missing[best.status]||'Нет цены'}</span>`:
        `<span class="pm-amount ${tone}">${tone?`<span class="sr-only">${tone==='pm-low'?'Минимум':'Максимум'}</span>`:''}${money(best.price)}</span>`;
      if(cards.length>1)value+='<small>'+cards.length+' карточки</small>';
    }
    return `<td data-label="${labels[m]}" data-market="${m}">${value}</td>`;
  }
  function details(x){
    const history=historyFor(data,x,dates.value);
    const ceiling=Math.max(...x.cards.map(c=>c.price||0));
    const listings=markets.flatMap(m=>x.byMarket[m]).map(c=>{
      const url=link(c);
      const tag=`${esc(c.listing)}${icon('external')}`;
      const diff=c.price==null?null:Math.round((c.price-x.min)*100)/100;
      return `<div data-market="${c.market}">
        <div class="pm-source">${dot(c.market)}${labels[c.market]}${url?`<a href="${url}" target="_blank" rel="noopener noreferrer" aria-label="Открыть товар ${esc(c.listing)} на ${labels[c.market]}">${tag}</a>`:esc(c.listing)}</div>
        <small>${terms[c.market]} · ${esc(c.article)}</small>
        <div class="pm-quote"><b>${c.price!=null?money(c.price):missing[c.status]||'Нет цены'}</b>
          ${diff==null||!x.comparable?'':diff?`<span>+${money(diff)}</span>`:'<span class="pm-min">Минимум</span>'}</div>
        <span class="pm-track">${c.price==null?'':`<i style="width:${c.price/ceiling*100}%"></i>`}</span>
        <small>${c.checked?date(dates.value)+' · '+esc(c.checked)+' МСК':'Нет проверки за этот день'}</small>
      </div>`;
    }).join('');
    const rows=history.map(({day,prices})=>`<div><span>${date(day)}</span>${prices.map(p=>`<span>${money(p)}</span>`).join('')}</div>`).join('');
    return `<tr class="pm-detail" id="pmDetail"><td colspan="${markets.length+2}"><div class="pm-inside">
      <div class="pm-listings">${listings}</div>
      ${history.length>1?`<div class="pm-history" style="--markets:${markets.length}" tabindex="0" role="region" aria-label="История цен"><div><b>Дата</b>${markets.map(m=>`<b>${labels[m]}</b>`).join('')}</div>${rows}</div>`:''}
      <div class="pm-detail-foot">${history.length>1?'':'<small>История цен появится после второй ежедневной проверки.</small>'}
        ${x.comparable?'<button type="button" class="pm-back">К графику ↑</button>':''}
      </div>
    </div></td></tr>`;
  }
  function rows(){
    const query=search.value.trim().toLowerCase();
    const visible=items.filter(x=>filters[filter][1](x)&&(!venue||matchesPrice(x,venue,mode))&&
      [x.title,...x.cards.flatMap(c=>[c.listing,c.article])].some(v=>v.toLowerCase().includes(query)));
    visible.sort((a,b)=>(sort.value==='title'?0:(b[sort.value]??-1)-(a[sort.value]??-1))||a.title.localeCompare(b.title,'ru'));
    el('pmCount').textContent=String(visible.length);
    el('pmEmpty').hidden=visible.length!==0;
    for(const b of el('pmFilters').children)b.setAttribute('aria-pressed',String(filter===b.dataset.filter));
    for(const b of el('pmStats').querySelectorAll('[data-scope]'))b.setAttribute('aria-pressed',String(filter===b.dataset.scope));
    for(const b of el('pmRanks').children)b.setAttribute('aria-pressed',String(b.dataset.market===venue));
    el('pmSelection').hidden=!venue;
    el('pmSelection').innerHTML=venue?`<button type="button" aria-label="Снять фильтр по площадке">${dot(venue)}${mode==='min'?'Дешевле':'Дороже'} на ${labels[venue]} <span>×</span></button>`:'';
    el('pmRows').innerHTML=visible.map(x=>{
      const open=selected===x.id;
      const diff=x.comparable?`<b>${money(x.gap)}</b><span class="pm-pct${x.pct>=10?' pm-alert':''}">${percent.format(x.pct)}%</span>`:'<span class="pm-missing">—</span>';
      const initial=shortArticle(x);
      return `<tr data-item="${esc(x.id)}" class="pm-product"><th scope="row"><button type="button" aria-expanded="${open}" ${open?'aria-controls="pmDetail"':''}>
        <span aria-hidden="true" class="pm-avatar" data-market="${x.gap>0?x.valid[0].market:''}">${esc(initial)}</span><span>${esc(x.title)}<small>${esc(x.article)}</small></span>
        <svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg></button></th>
        ${markets.map(m=>cell(x,m)).join('')}<td data-label="Разница">${diff}</td></tr>${open?details(x):''}`;
    }).join('');
  }
  function draw(){
    if(!data)return;
    selected=null;
    const next=marketsFor(data,dates.value);
    if(markets.join()!==next.join())hiddenSeries.clear();
    markets=next;
    el('pmHeadings').innerHTML='<th scope="col">Товар</th>'+markets.map(m=>`<th scope="col">${dot(m)}${labels[m]}</th>`).join('')+'<th scope="col">Разница</th>';
    items=compare(data,dates.value);
    if(filter==='compared'&&items.every(filters.compared[1]))filter='all';
    if(venue&&!items.some(x=>matchesPrice(x,venue,mode)))venue=null;
    hideTip();
    renderStats();rows();
  }
  function clear(){
    data=null;items=[];selected=null;loadedAt=0;
    hideTip();
    el('pmContent').hidden=true;
    el('pmCoverage').textContent='Ежедневная проверка';
    el('pmHeadings').replaceChildren();
    for(const id of ['pmStats','pmRows','pmFilters','pmTime','pmStatus','pmCount','pmRanks','pmRankNote','pmTip','pmPlot','pmLegend','pmSelection'])el(id).replaceChildren();
    dates.disabled=true;
    dates.replaceChildren(new Option('Сегодня',''));
    clearTimeout(refreshTimer);
  }
  async function load(){
    if(!active)return;
    const token=++revision;
    const day=dates.value===data?.today?null:dates.value;
    clear();
    panel.setAttribute('aria-busy','true');
    el('pmRefresh').disabled=true;
    el('pmStatus').textContent='Загружаем цены…';
    try{
      const answer=await root.supabaseClient.rpc('toplash_price_monitor',{p_shop:shopId});
      if(!active||token!==revision)return;
      if(answer.error||!answer.data?.offers?.length)throw Error('Missing price list');
      data=answer.data;
      const days=[...new Set([data.today,...(data.quotes||[]).map(q=>q.day)])].sort().reverse();
      dates.replaceChildren(...days.map(d=>new Option((d===data.today?'Сегодня, ':'')+date(d),d)));
      dates.value=days.includes(day)?day:data.today;
      dates.disabled=days.length===1;
      loadedAt=Date.now();
      el('pmContent').hidden=false;
      draw();
      // Refresh only the data stored in the platform, never hit a marketplace on navigation.
      const ms=Date.parse(data.today+'T00:00:00+03:00')+86401000-Date.now();
      if(ms>0)refreshTimer=setTimeout(()=>{loadedAt=0;if(!document.hidden)load();},ms);
    }catch{
      if(token!==revision)return;
      clear();
      el('pmStatus').textContent='Не удалось загрузить цены. Обновите данные кнопкой рядом с датой.';
    }finally{
      if(token===revision){panel.setAttribute('aria-busy','false');el('pmRefresh').disabled=false;}
    }
  }
  function setContext(id){
    if((id===shopId)===active)return;
    ++revision;active=id===shopId;
    panel.hidden=!active;clear();search.value='';filter='all';venue=null;mode='min';hiddenSeries.clear();
    sort.value='gap';sort.dispatchEvent(new Event('change'));
    if(active)load();
  }
  function productRow(id){
    return Array.from(el('pmRows').rows).find(r=>r.dataset.item===id);
  }
  function reset(){
    venue=null;filter='all';search.value='';selected=null;
  }
  function openProduct(id){
    hideTip();
    reset();
    selected=id;
    rows();
    const row=productRow(id);
    row?.querySelector('button').focus({preventScroll:true});
    row?.scrollIntoView({block:'start',behavior:motion()});
  }
  function revealTable(){
    const table=panel.querySelector('.pm-panel');
    if(table.getBoundingClientRect().top+215>root.innerHeight)table.scrollIntoView({block:'start',behavior:motion()});
  }
  el('pmRefresh').addEventListener('click',load);
  dates.addEventListener('change',()=>{filter='all';venue=null;draw();});
  search.addEventListener('input',()=>{selected=null;rows();});
  sort.addEventListener('change',()=>{if(data)rows();});
  el('pmReset').addEventListener('click',()=>{reset();rows();search.focus();});
  el('pmFilters').addEventListener('click',e=>{
    const button=e.target.closest('button[data-filter]');if(!button)return;
    filter=button.dataset.filter;selected=null;rows();
  });
  el('pmStats').addEventListener('click',e=>{
    const button=e.target.closest('button');if(!button)return;
    if(button.dataset.open)return openProduct(button.dataset.open);
    const scope=button.dataset.scope,wasActive=filter===scope;
    reset();
    if(!wasActive&&!(scope==='compared'&&items.every(filters.compared[1])))filter=scope;
    rows();revealTable();
  });
  el('pmMode').addEventListener('click',e=>{
    const button=e.target.closest('button');if(!button||button.dataset.mode===mode)return;
    mode=button.dataset.mode;venue=null;selected=null;
    renderRanks();rows();
  });
  el('pmRanks').addEventListener('click',e=>{
    const button=e.target.closest('button');if(!button)return;
    const prev=venue;
    reset();
    if(prev!==button.dataset.market)venue=button.dataset.market;
    rows();revealTable();
  });
  el('pmSelection').addEventListener('click',e=>{
    if(!e.target.closest('button'))return;
    venue=null;selected=null;rows();
    el('pmFilters').querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
  });
  legend.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    const m=b.dataset.market;
    if(hiddenSeries.has(m))hiddenSeries.delete(m);
    else if(hiddenSeries.size===markets.length-1)return;
    else hiddenSeries.add(m);
    syncSeries();hideTip();
  });
  plot.addEventListener('pointerover',e=>{
    if(e.pointerType==='touch')return;
    const b=e.target.closest('button');
    if(b)showTip(b);else hideTip();
  });
  plot.addEventListener('pointerleave',hideTip);
  plot.addEventListener('focusin',e=>{if(e.target.matches(':focus-visible'))showTip(e.target);});
  plot.addEventListener('focusout',hideTip);
  plot.addEventListener('keydown',e=>{
    const b=e.target.closest('button');if(!b)return;
    const next={ArrowLeft:b.previousElementSibling,ArrowRight:b.nextElementSibling,
      Home:b.parentElement.firstElementChild,End:b.parentElement.lastElementChild}[e.key];
    if(!next)return;
    e.preventDefault();b.tabIndex=-1;next.tabIndex=0;next.focus();
  });
  plot.addEventListener('click',e=>{
    const b=e.target.closest('button');if(b)openProduct(b.dataset.open);
  });
  el('pmRows').addEventListener('click',e=>{
    if(e.target.closest('.pm-back')){
      const target=Array.from(plot.querySelectorAll('button')).find(b=>b.dataset.open===selected);
      if(!target)return;
      plot.querySelector('[tabindex="0"]').tabIndex=-1;
      target.tabIndex=0;
      target.focus({preventScroll:true});
      target.scrollIntoView({block:'center',inline:'center',behavior:motion()});
      return;
    }
    const tr=e.target.closest('tr[data-item]');if(!tr)return;
    const focus=tr.contains(document.activeElement);
    const id=tr.dataset.item,top=tr.getBoundingClientRect().top;
    selected=selected===id?null:id;
    rows();
    const row=productRow(id);
    if(focus)row.querySelector('button').focus({preventScroll:true});
    // Keep the new row under the pointer when closing a disclosure above it.
    if(row.getBoundingClientRect().top<top-1)root.scrollBy({top:row.getBoundingClientRect().top-top,behavior:'instant'});
  });
  panel.addEventListener('keydown',e=>{
    if(e.key!=='Escape')return;
    if(!tip.hidden){hideTip();return;}
    if(selected&&el('pmRows').contains(e.target)){
      const id=selected;selected=null;rows();productRow(id)?.querySelector('button').focus({preventScroll:true});
    }
  });
  document.addEventListener('visibilitychange',()=>{
    if(active&&!document.hidden&&data&&Date.now()-loadedAt>300000)load();
  });
  root.ToplashPrices={allowed,setContext};
})(typeof window==='undefined'?globalThis:window);
