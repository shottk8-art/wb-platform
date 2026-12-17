// Storefront readings are isolated from the financial dashboard and seller prices.
(function(root){
  'use strict';
  const shopId='853b81a0-e0e2-4195-bc80-1cdc362af946';
  const labels={wb:'Wildberries',ozon:'Ozon',market:'Яндекс Маркет'};
  const markets=Object.keys(labels);
  const missing={unavailable:'Нет в продаже',region:'Другой регион',unverified:'Нет цены с картой',error:'Нет данных',pending:'Нет проверки'};
  const amount=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
  const percent=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:1});
  const money=n=>n==null?'—':amount.format(n)+' ₽';
  const date=d=>new Date(d+'T00:00:00Z').toLocaleDateString('ru-RU',{day:'numeric',month:'long',timeZone:'UTC'});
  const allowed=(shop,uid)=>!!uid && shop?.id===shopId && !shop.stock_only && root.WBAccess?.allowed(uid,'overview')===true;
  const key=o=>o.market+'/'+o.listing;
  function compare(data,day) {
    const prices=new Map((data.quotes||[]).filter(q=>q.day===day).map(q=>[key(q),q]));
    const items=new Map();
    for(const o of data.offers){
      if(!markets.includes(o.market))continue;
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
      return {...item,byMarket,valid,min,max,gap,pct,comparable,complete:valid.length===3};
    });
  }
  function link(c) {
    if(!/^\d+$/.test(c.listing))return '';
    if(c.market==='wb')return 'https://www.wildberries.ru/catalog/'+c.listing+'/detail.aspx';
    if(c.market==='ozon')return 'https://www.ozon.ru/product/'+c.listing+'/';
    if(c.market==='market'&&/^[a-z0-9-]+$/.test(c.slug||''))return 'https://market.yandex.ru/card/'+c.slug+'/'+c.listing;
    return '';
  }
  if(typeof module==='object'&&module.exports)module.exports={allowed,compare,link};
  if(!root.document)return;
  const el=id=>document.getElementById(id);
  const panel=el('secPrices'), search=el('pmSearch'), sort=el('pmOrder'), dates=el('pmDate');
  const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let revision=0,active=false,data=null,items=[],selected=null,filter='all',loadedAt=0,refreshTimer;
  const filters={
    all:['Все',()=>true],
    diff:['Есть разница',x=>x.gap>0],
    high:['От 10%',x=>x.pct>=10],
    full:['Все площадки',x=>x.complete],
    missing:['Без сравнения',x=>!x.comparable]
  };
  function renderStats(){
    const compared=items.filter(x=>x.comparable);
    const largest=compared.slice().sort((a,b)=>b.gap-a.gap)[0];
    const stats=[
      ['Сравнили',compared.length+' из '+items.length,'Хотя бы две площадки'],
      ['Разница от 10%',items.filter(filters.high[1]).length,'От минимальной цены'],
      ['Макс. разница',money(largest?.gap),largest?.title||'Нет сравнения'],
      ['На трёх площадках',items.filter(filters.full[1]).length,'Есть все три цены']
    ];
    el('pmStats').innerHTML=stats.map(([label,value,note])=>`<div><span>${label}</span><strong>${value}</strong><small>${esc(note)}</small></div>`).join('');
    el('pmFilters').innerHTML=Object.entries(filters).map(([id,[label,test]])=>`<button type="button" data-filter="${id}" aria-pressed="${filter===id}">${label} <span>${items.filter(test).length}</span></button>`).join('');
    const cards=items.flatMap(x=>x.cards),times=cards.map(c=>c.checked).filter(Boolean).sort();
    const warnings=markets.map(m=>{
      const list=cards.filter(c=>c.market===m);
      if(!list.length||list.some(c=>c.price!=null))return '';
      if(list.some(c=>c.status==='region'))return labels[m]+' показал другой регион. Эти цены исключены из сравнения.';
      if(list.every(c=>c.status==='unavailable'))return labels[m]+' — товары закончились.';
      return labels[m]+' — цены за этот день пока недоступны.';
    }).filter(Boolean);
    el('pmStatus').textContent=times.length?warnings.join(' '):'За этот день проверки пока нет. Предыдущие цены доступны в выборе даты.';
    el('pmTime').textContent=times.length?'Записано '+date(dates.value)+' в '+times.at(-1)+' МСК':'';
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
    return `<td data-label="${labels[m]}">${value}</td>`;
  }
  function details(x){
    const history=(data.quotes||[]).filter(q=>q.day<=dates.value && x.cards.some(c=>key(c)===key(q)));
    const days=[...new Set(history.map(q=>q.day))].sort().reverse();
    const listings=markets.flatMap(m=>x.byMarket[m]).map(c=>{
      const url=link(c);
      const tag=`${labels[c.market]} · ${esc(c.listing)}`;
      return `<div>${url?`<a href="${url}" target="_blank" rel="noopener noreferrer">${tag} ↗</a>`:tag}<small>${esc(c.article)}</small>
        <b>${c.price!=null?money(c.price):missing[c.status]||'Нет цены'}</b><small>${c.checked?'Записано в '+esc(c.checked)+' МСК':''}</small></div>`;
    }).join('');
    const rows=days.map(d=>{
      const prices=markets.map(m=>history.filter(q=>q.day===d&&q.market===m&&q.status==='ok'&&q.rub>0).map(q=>q.rub));
      return '<div><span>'+date(d)+'</span>'+prices.map(p=>'<span>'+money(p.length?Math.min(...p):null)+'</span>').join('')+'</div>';
    }).join('');
    return `<tr class="pm-detail" id="pmDetail"><td colspan="5"><div class="pm-inside">
      <div class="pm-listings">${listings}</div>
      ${days.length>1?`<div class="pm-history"><div><b>Дата</b><b>WB</b><b>Ozon</b><b>Маркет</b></div>${rows}</div>`:'<small>История появится, когда будут цены за два дня.</small>'}
    </div></td></tr>`;
  }
  function rows(){
    const query=search.value.trim().toLowerCase();
    const visible=items.filter(x=>filters[filter][1](x)&&[x.title,...x.cards.flatMap(c=>[c.listing,c.article])].some(v=>v.toLowerCase().includes(query)));
    visible.sort((a,b)=>(sort.value==='title'?0:(b[sort.value]??-1)-(a[sort.value]??-1))||a.title.localeCompare(b.title,'ru'));
    el('pmCount').textContent=String(visible.length);
    el('pmEmpty').hidden=visible.length!==0;
    el('pmRows').innerHTML=visible.map(x=>{
      const open=selected===x.id;
      const diff=x.comparable?`<b>${money(x.gap)}</b><span class="pm-pct${x.pct>=10?' pm-alert':''}">${percent.format(x.pct)}%</span>`:'<span class="pm-missing">—</span>';
      const initial=x.article.replace(/^top-/i,'').split('/')[0].toUpperCase().slice(0,3);
      return `<tr data-item="${esc(x.id)}" class="pm-product"><th scope="row"><button type="button" aria-expanded="${open}">
        <span aria-hidden="true" class="pm-avatar">${esc(initial)}</span><span>${esc(x.title)}<small>${esc(x.article)}</small></span>
        <svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg></button></th>
        ${markets.map(m=>cell(x,m)).join('')}<td data-label="Разница">${diff}</td></tr>${open?details(x):''}`;
    }).join('');
  }
  function draw(){
    if(!data)return;
    selected=null;
    items=compare(data,dates.value);
    renderStats();rows();
  }
  function clear(){
    data=null;items=[];selected=null;loadedAt=0;
    el('pmContent').hidden=true;
    for(const id of ['pmStats','pmRows','pmFilters','pmTime','pmStatus','pmCount'])el(id).replaceChildren();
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
      draw();el('pmContent').hidden=false;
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
    panel.hidden=!active;clear();search.value='';filter='all';
    sort.value='gap';sort.dispatchEvent(new Event('change'));
    if(active)load();
  }
  el('pmRefresh').addEventListener('click',load);
  dates.addEventListener('change',()=>{filter='all';draw();});
  search.addEventListener('input',()=>{selected=null;rows();});
  sort.addEventListener('change',()=>{if(data)rows();});
  el('pmFilters').addEventListener('click',e=>{
    const button=e.target.closest('button[data-filter]');if(!button)return;
    filter=button.dataset.filter;selected=null;
    for(const b of el('pmFilters').children)b.setAttribute('aria-pressed',String(b===button));
    rows();
  });
  el('pmRows').addEventListener('click',e=>{
    const tr=e.target.closest('tr[data-item]');if(!tr)return;
    const focus=tr.contains(document.activeElement);
    selected=selected===tr.dataset.item?null:tr.dataset.item;
    const id=tr.dataset.item;rows();
    if(focus)Array.from(el('pmRows').rows).find(r=>r.dataset.item===id)?.querySelector('button').focus({preventScroll:true});
  });
  document.addEventListener('visibilitychange',()=>{
    if(active&&!document.hidden&&data&&Date.now()-loadedAt>300000)load();
  });
  root.ToplashPrices={allowed,setContext};
})(typeof window==='undefined'?globalThis:window);
