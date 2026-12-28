(function(){
  'use strict';
  const $=id=>document.getElementById('charts'+id);
  if(!$('Pane')||!window.WBChartMetrics||!window.WBDateRange)return;
  const M=window.WBChartMetrics,D=window.WBDayRange,metrics=M.all;
  const allowed=(shop,market)=>shop==='02969ba6-12e3-42df-b126-68ae9ebb00e1'&&market==='wildberries';
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const presets={
    'Прибыль':['sales','profit','margin'],
    'Заказы':['orders','buyoutCount','cancelCount'],
    'Воронка':['openCount','cartCount','orders','buyoutCount'],
    'Расходы':['commissionShare','logisticsShare','drr','costRate'],
    'Реклама':['ads','drr','cpc'],
    'На единицу':['avg','cogsUnit','profitUnit'],
    'Остатки':['fbw','fbs','cover']
  };
  const colors=['var(--accent)','var(--good)','var(--violet)','var(--warm)'];
  const num=(v,digits=2)=>v.toLocaleString('ru-RU',{maximumFractionDigits:digits});
  const fmt=(v,u)=>Number.isFinite(v)?num(v)+' '+u:'—';
  const date=v=>v.slice(8)+'.'+v.slice(5,7);
  const stamp=v=>date(v)+(v.slice(0,4)!==to.value.slice(0,4)?'.'+v.slice(0,4):'');
  const title=r=>!r?.from?'—':r.from===r.to?stamp(r.from):stamp(r.from)+' – '+stamp(r.to);
  // Match the server's articleKey. Search may fold ё, identity must not.
  const keyOf=s=>s.toLowerCase().trim();
  const norm=s=>keyOf(s).replace(/ё/g,'е');
  const validMetric=m=>m&&!m.internal&&(!m.only||m.only===(article?'sku':'store'))&&(hasStocks||m.group!=='Запасы');
  const box=$('Plot'),dialog=$('Dialog'),search=$('Search'),from=$('From'),to=$('To');
  const cache=new Map(),pending=new Map();
  let active=false,identity='',generation=0,article='',articles=[],reports=[],hasStocks=false;
  let requested=presets['Прибыль'].slice(),ids=[],step='day',mode='',selected=-1,series=null,focusIndex=-1,geom=null;
  let manualDates=false;
  const picker=window.WBDateRange.create({prefix:'chartsRange',from,to,trigger:$('RangeToggle'),onApply:()=>{manualDates=true;load();}});
  const refreshDates=()=>{
    const bounds=D.bounds();from.min=bounds.min;to.max=bounds.max;
    to.value=D.add(bounds.max,-1);from.value=D.add(to.value,-13);picker.sync();
  };
  function reset(keepSelection=false){
    // Drop reports and pending requests even for a short visit to a sibling tab.
    generation++;cache.clear();pending.clear();articles=[];active=false;hasStocks=false;reports=[];
    dialog.close();picker.close(false);clear();$('ArticleName').textContent='Весь магазин';
    $('ArticleName').removeAttribute('title');
    $('Status').textContent='';$('Choices').replaceChildren();search.value='';
    $('Pane').setAttribute('aria-busy','false');
    $('Whole').hidden=$('Limit').hidden=true;
    if(!keepSelection){
      article='';requested=presets['Прибыль'].slice();ids=[];step='day';selected=-1;
      manualDates=false;$('Compare').checked=true;$('Table').open=false;refreshDates();
    }
  }
  function setContext(c){
    const eligible=allowed(c.shopId,c.marketplace)&&c.userId&&!c.stockOnly&&c.chartsAllowed!==false;
    const who=eligible?[c.shopId,c.userId,c.marketplace,c.stocksAllowed].join('|'):'';
    if(who!==identity){reset();identity=who;}
    if(!eligible||!c.active){if(active)reset(true);return;}
    if(!active){
      active=true;
      const bounds=D.bounds();from.min=bounds.min;to.max=bounds.max;
      if(!manualDates||from.value<from.min||to.value>to.max){manualDates=false;refreshDates();}
      load();
    }
  }
  function clear(){
    $('Selected').replaceChildren();$('Count').textContent='';
    $('Choose').disabled=$('Article').disabled=true;
    series=null;clearGraph();$('Cards').replaceChildren();$('Compared').textContent='';
    $('Presets').replaceChildren();$('Coverage').hidden=true;$('Coverage').textContent='';
    $('Freshness').hidden=true;$('Freshness').replaceChildren();
  }
  function clearGraph(){
    $('Pane').querySelector('.cb-panel').hidden=true;hideTip();geom=null;
    box.replaceChildren();$('Note').replaceChildren();$('Legend').replaceChildren();
    $('Table').hidden=true;$('Table').querySelector('div').replaceChildren();$('Tip').replaceChildren();
  }
  // Toggling comparison and changing dates may need the same report. Share
  // only that request. A context reset detaches every pending promise.
  function readMonth(month,scope){
    if(!allowed(window.WBApi.shopId,'wildberries'))throw Error('Магазин сменился');
    const key=JSON.stringify([month,keyOf(scope)]),saved=cache.get(key);
    if(saved&&Date.now()-saved.time<=180000)return saved.result;
    if(pending.has(key))return pending.get(key);
    const request=window.WBApi.cabinet('charts',month,false,{marketplace:'wildberries',article:scope})
      .then(result=>{
        if(!Array.isArray(result?.days))throw Error('Нет данных за месяц');
        if(pending.get(key)===request){
          cache.set(key,{time:Date.now(),result});
          if(cache.size>36)cache.delete(cache.keys().next().value);
        }
        return result;
      }).finally(()=>{if(pending.get(key)===request)pending.delete(key);});
    pending.set(key,request);
    return request;
  }
  function showFailure(message){
    const retry=document.createElement('button');
    retry.type='button';retry.textContent='Повторить загрузку';
    retry.onclick=()=>{$('Reload').focus({preventScroll:true});load();};
    $('Status').replaceChildren(message+' ',retry);
  }
  async function load(){
    if(!active)return;
    dialog.close();
    const token=++generation,scope=article;
    clear();reports=[];
    $('Status').textContent='Загружаем данные…';$('Pane').setAttribute('aria-busy','true');
    $('ArticleName').textContent=article||'Весь магазин';$('ArticleName').title=article||'Весь магазин';
    const failed=[],received=[];
    try{
      const prev=D.previous(from.value,to.value);
      const start=$('Compare').checked&&prev.dateFrom>=from.min?prev.dateFrom:from.value;
      const months=D.months(start,to.value).reverse();
      const worker=async()=>{
        while(token===generation&&months.length){
          const month=months.shift();
          try{received.push({month,result:await readMonth(month,scope)});}
          catch(e){failed.push({month,error:e.message});}
        }
      };
      await Promise.all([worker(),worker()]);
      if(token!==generation)return;
      reports=received.sort((a,b)=>a.month.localeCompare(b.month)).map(p=>p.result);
      if(!reports.length)throw Error(failed[0]?.error||'Не удалось загрузить данные');
      const latest=reports.map(r=>r.through).filter(Boolean).sort().at(-1);
      if(!manualDates&&!failed.length&&latest&&latest<to.value&&latest>=from.value){
        to.value=latest;from.value=D.add(latest,-13);picker.sync();
        return load();
      }
      hasStocks=reports.every(r=>r.stocks);
      const names=new Map();
      for(const r of reports)for(const a of r.articles||[])names.set(keyOf(a),a);
      articles=[...names.values()].sort((a,b)=>a.localeCompare(b,'ru',{numeric:true}));
      if(failed.length){
        const months=failed.map(f=>f.month).sort().map(m=>m.split('-').reverse().join('.'));
        showFailure('Не удалось загрузить данные за '+months.join(', ')+'.');
      }else $('Status').textContent='';
      render();
    }catch(error){
      if(token===generation){
        showFailure(error.message||'Не удалось загрузить данные.');
        // Keep the way back to the whole shop if a single SKU request fails.
        $('Article').disabled=!article;
      }
    }finally{if(token===generation)$('Pane').setAttribute('aria-busy','false');}
  }
  function choose(kind){
    if(!active||(!series&&kind!=='sku'))return;
    mode=kind;search.value='';
    const sku=mode==='sku';
    $('Title').textContent=sku?'Выберите товар':'Выберите до 4 показателей';
    search.placeholder=sku?'Найти артикул':'Название или формула';
    search.setAttribute('aria-label',sku?'Поиск по артикулу':'Поиск показателей');
    $('Footer').hidden=$('Selected').hidden=sku;
    $('Whole').hidden=!sku;
    $('Whole').setAttribute('aria-pressed',String(!article));
    $('Limit').hidden=true;
    choices();dialog.showModal();
    // Keep the list visible on touch devices until the user actually wants to type.
    if(!matchMedia('(pointer: coarse)').matches)search.focus();
  }
  const synonyms={
    sales:'выручка',margin:'маржа',roi:'roi',cogs:'себез',cogsUnit:'себез на штуку',
    orders:'заказы количество заказов',orderPrice:'цена заказанной единицы',
    buyoutCount:'выкупы из заказов',cancelCount:'отмены из заказов',pendingOrders:'незавершенные заказы',
    drr:'доля рекламных расходов по выкупам продажам',orderDrr:'доля рекламных расходов по заказам',
    cpc:'cpc стоимость клика',cpm:'cpm стоимость тысячи показов',cpo:'cpo стоимость рекламного заказа',
    openCart:'конверсия в корзину',cartOrder:'конверсия из корзины в заказ',openOrder:'конверсия в заказ',
    adCR:'конверсия кликов в заказы',media:'вб медиа медийная реклама',cover:'запас в днях',
    fbs:'остатки фбс',fbw:'остатки фбв фбо fbo',stock:'остатки'
  };
  const words=s=>norm(s).split(/[^а-яa-z0-9%₽★]+/).filter(Boolean);
  const searchIndex=new Map(Object.values(metrics).map(m=>[m.id,words([m.label,m.hint,m.group,m.unit,synonyms[m.id]].join(' '))]));
  function matches(id,terms){
    return terms.every(t=>searchIndex.get(id).some(w=>w.startsWith(t)));
  }
  function choices(){
    const q=norm(search.value),list=$('Choices');
    if(mode==='sku'){
      list.innerHTML=articles.map((a,i)=>{
        return norm(a).includes(q)?'<button type="button" data-article="'+(i+1)+'" aria-pressed="'+(keyOf(a)===keyOf(article))+'">'+esc(a)+'</button>':'';
      }).join('');
    }else{
      const terms=words(q);
      let current='',html='';
      for(const m of Object.values(metrics)){
        if(!validMetric(m)||!matches(m.id,terms))continue;
        if(current!==m.group){current=m.group;html+='<h4>'+current+'</h4>';}
        const checked=ids.includes(m.id);
        html+='<label><input type="checkbox" value="'+m.id+'" '+(checked?'checked':'')+'><span>'+esc(m.label)+
          (m.hint?'<small>'+esc(m.hint)+'</small>':'')+'</span><b>'+m.unit+'</b></label>';
      }
      list.innerHTML=html;syncChoices();
    }
    if(!list.children.length){
      const message=document.createElement('p');
      message.setAttribute('role','status');
      message.textContent=mode==='sku'?(q?'Артикул не найден.':'Нет товаров за выбранный период.'):'Показатели не найдены.';
      list.append(message);
      if(q){
        const clear=document.createElement('button');
        clear.type='button';clear.textContent='Очистить поиск';
        clear.onclick=()=>{search.value='';choices();search.focus();};
        list.append(clear);
      }
    }
    list.scrollTop=0;
  }
  function syncChoices(){
    $('Selected').innerHTML=ids.map((id,i)=>'<button type="button" data-drop="'+id+'" style="--series:'+colors[i]+'" aria-label="Убрать '+esc(metrics[id].label)+'"><i></i>'+esc(metrics[id].label)+cross+'</button>').join('');
    $('Counter').textContent='Выбрано '+ids.length+' из 4';
    $('Limit').hidden=ids.length<4;
    $('Limit').textContent=ids.length===4?'Для замены уберите один показатель.':'';
    for(const input of $('Choices').querySelectorAll('input')){
      input.checked=ids.includes(input.value);
      input.disabled=ids.length>=4&&!input.checked;
    }
  }
  // The dialog, cards and plotted series share one live selection, even during search.
  function setMetric(id,enabled){
    const highlighted=ids[selected];
    if(!enabled)ids=ids.filter(key=>key!==id);
    else if(ids.length<4&&!ids.includes(id)&&validMetric(metrics[id]))ids.push(id);
    requested=ids.slice();
    selected=ids.indexOf(highlighted);
    render();
    if(dialog.open)syncChoices();
  }
  $('Selected').onclick=e=>{
    const item=e.target.closest('[data-drop]');if(!item)return;
    const index=ids.indexOf(item.dataset.drop);
    setMetric(item.dataset.drop,false);
    if(e.detail===0)($('Selected').children[index]||$('Selected').lastElementChild||search).focus({preventScroll:true});
  };
  $('Choices').onchange=e=>{
    if(e.target.type==='checkbox')setMetric(e.target.value,e.target.checked);
  };
  $('Whole').onclick=$('Choices').onclick=e=>{
    const item=e.target.closest('[data-article]');if(!item)return;
    const next=['',...articles][Number(item.dataset.article)];
    dialog.close();
    if(next===article&&series)return;
    article=next;load();
  };
  $('Apply').onclick=$('Close').onclick=()=>dialog.close();
  search.oninput=choices;
  $('Article').onclick=()=>choose('sku');
  $('Choose').onclick=()=>choose('metrics');
  $('Compare').onchange=load;
  $('Reload').onclick=()=>{
    cache.clear();
    picker.close(false);
    if(!manualDates)refreshDates();
    else {const bounds=D.bounds();from.min=bounds.min;to.max=bounds.max;}
    load();
  };
  $('Step').onclick=e=>{
    if(e.target.dataset.step){step=e.target.dataset.step;if(series)render();}
  };
  $('Presets').onclick=e=>{
    const pick=presets[e.target.dataset.preset];
    if(pick){
      const name=e.target.dataset.preset;
      requested=pick.slice();selected=-1;render();
      if(e.detail===0)$('Presets').querySelector('[data-preset="'+name+'"]').focus({preventScroll:true});
    }
  };
  $('Cards').onclick=e=>{
    const btn=e.target.closest('[data-id]');if(!btn)return;
    const i=Number(btn.dataset.id);
    if(e.target.closest('[data-remove]')){
      setMetric(ids[i],false);
      if(e.detail===0)($('Cards').querySelectorAll('[data-remove]')[Math.min(i,ids.length-1)]||$('Choose')).focus({preventScroll:true});
    }
    else selectLine(i);
  };
  $('Legend').onclick=e=>{
    const button=e.target.closest('button[data-line]');
    if(button)selectLine(Number(button.dataset.line));
  };
  function selectLine(i){
    if(!series||i!==-1&&!ids[i])return;
    hideTip();
    selected=i===selected?-1:i;
    for(const card of $('Cards').querySelectorAll('[data-id]')){
      card.firstElementChild.setAttribute('aria-pressed',String(Number(card.dataset.id)===selected));
    }
    for(const item of $('Legend').querySelectorAll('[data-line]')){
      item.setAttribute('aria-pressed',String(Number(item.dataset.line)===selected));
    }
    highlightTable();
    highlightLines();
  }
  // Move the active pair above crossings without rebuilding the SVG or restarting the chart animation.
  function highlightLines(){
    const svg=box.firstElementChild;
    if(!svg)return;
    const focused=selected>=0;
    const cursor=svg.querySelector('.cb-cursor');
    svg.classList.toggle('cb-focused',focused);
    for(const group of svg.querySelectorAll('g[data-line]')){
      const active=Number(group.dataset.line)===selected;
      group.classList.toggle('cb-active',active);
      if(active)svg.insertBefore(group,cursor);
    }
    svg.setAttribute('aria-label',(focused?'Выделено «'+metrics[ids[selected]].label+'». ':'График. ')+'Стрелками выберите дату. Escape скрывает подсказку.');
  }
  function delta(a,b,u){
    if(a==null||b==null)return 'Нет сравнения';
    const change=u==='%'?a-b:b===0?null:(a-b)/Math.abs(b)*100;
    if(change==null)return 'Было '+fmt(b,u);
    const suffix=u==='%'?' п.п.':'%';
    if(change!==0&&Math.abs(change)<.05)return (change>0?'Рост':'Снижение')+' &lt; 0,1'+suffix;
    return (change>0?'+':'')+num(change,1)+suffix;
  }
  // A bounded cubic between adjacent observations. Missing days always split the path.
  function curves(pts,base){
    let line='',area='';
    for(let start=0;start<pts.length;start++){
      if(!pts[start])continue;
      let end=start;
      while(pts[end+1])end++;
      let path='M'+pts[start].join(',');
      const slope=i=>{
        if(i===start||i===end)return 0;
        const a=pts[i][1]-pts[i-1][1],b=pts[i+1][1]-pts[i][1];
        return a*b>0?2*a*b/(a+b):0;
      };
      for(let j=start+1;j<=end;j++){
        const [x,y]=pts[j-1],[u,v]=pts[j],h=(u-x)/3;
        path+='C'+(x+h)+','+(y+slope(j-1)/3)+' '+(u-h)+','+(v-slope(j)/3)+' '+u+','+v;
      }
      line+=path;
      if(end>start)area+=path+'V'+base+'H'+pts[start][0]+'Z';
      start=end;
    }
    return {line,area};
  }
  const growth=new Set('sales realized qty gross grossSales profit grossProfit margin profitability roi profitUnit orders orderSum buyoutCount buyoutSum payout payoutRate forPay openCount cartCount addToWishlist openCart cartOrder openOrder buyoutRate adOrders adRevenue ctr adCR roas rating'.split(' '));
  const reduction=new Set('returns returnRate cancelCount cancelRate penalty drr orderDrr cpc cpo costRate slow'.split(' '));
  function badge(id,a,b){
    const label=delta(a,b,metrics[id].unit);
    if(a==null||b==null||b===0&&metrics[id].unit!=='%'||a===b)return '<span>'+label+'</span>';
    const diff=Math.sign(a-b),sense=growth.has(id)?1:reduction.has(id)||id.endsWith('Share')?-1:0;
    const type=!sense?'':sense===diff?'good':'bad';
    return '<span class="cb-badge '+type+'"><svg aria-hidden="true" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path transform="rotate('+(diff>0?0:180)+' 8 8)" d="M2 12 7 7 10 10 14 4M9 4h5v5"/></svg>'+label+'</span>';
  }
  const cross='<svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" stroke="currentColor" stroke-linecap="round" stroke-width="1.6"><path d="M4 4l8 8m-8 0 8-8"/></svg>';
  function spark(xs,i){
    const valid=xs.filter(Number.isFinite);
    if(!valid.length)return '';
    const min=Math.min(...valid),max=Math.max(...valid);
    const pts=xs.map((v,j)=>v==null?null:[xs.length===1?80:j*156/(xs.length-1)+2,max===min?15:26-22*(v-min)/(max-min)]);
    const {line,area}=curves(pts,32);
    const dots=pts.map((p,j)=>p&&!pts[j-1]&&!pts[j+1]?'<circle cx="'+p[0]+'" cy="'+p[1]+'" r="2" fill="currentColor"/>':'').join('');
    return '<svg class="cb-spark" aria-hidden="true" viewBox="0 0 160 32" preserveAspectRatio="none">'+
      '<defs><linearGradient id="cbFill'+i+'" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".21"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>'+
      '<path d="'+area+'" fill="url(#cbFill'+i+')"/><path d="'+line+'" stroke="currentColor" stroke-width="1.7" vector-effect="non-scaling-stroke" fill="none"/>'+dots+'</svg>';
  }
  function comparisonDates(){
    const prev=series.before;
    if(!prev)return '';
    const year=series.total.to.slice(0,4);
    const showYear=[prev.from,prev.to,series.total.from].some(day=>day.slice(0,4)!==year);
    const stamp=day=>date(day)+(showYear?'.'+day.slice(0,4):'');
    return prev.from===prev.to?stamp(prev.from):stamp(prev.from)+'–'+stamp(prev.to);
  }
  function cards(data){
    const comparison=comparisonDates();
    const read=M.evaluate(data,from.value,to.value);
    let dailyPoints=step==='day'?series.current:null;
    $('Cards').innerHTML=ids.map((id,i)=>{
      const m=metrics[id],v=series.total.values[i],before=series.before?.values[i];
      const hint=m.hint||m.label;
      const color=colors[i],xs=series.current.map(p=>p.values[i]);
      if(v==null&&!dailyPoints)dailyPoints=M.series(data,from.value,to.value,'day',ids,false).current;
      const partial=v==null&&dailyPoints.some(p=>Number.isFinite(p.values[i]));
      const base=m.denominator?read(m.denominator):null;
      const reason=base!=null&&base<=0?metrics[m.denominator].label+(base<0?' < 0':' = 0'):
        id==='buyoutRate'&&read('buyoutCount')===0&&read('cancelCount')===0?'Нет выкупов и отмен':
        partial?'Часть периода':'Нет данных';
      const text=v==null?'<span>'+esc(reason)+'</span>':
        series.before?badge(id,v,before):'<span>За период</span>';
      const period=v!=null&&before!=null?'<span class="cb-period">'+(series.before.from===series.before.to?'к ':'к периоду ')+'<span>'+comparison+'</span></span>':'';
      const value=v==null?'—':num(v,m.unit==='₽'&&Math.abs(v)>=10000?0:2)+'<small> '+m.unit+'</small>';
      return '<div class="cb-card" data-id="'+i+'" style="--series:'+color+'">'+
        '<button type="button" aria-pressed="'+(i===selected)+'" title="'+esc(hint)+'">'+
        '<span class="cb-key"><i></i>'+m.label+'</span><strong title="'+fmt(v,m.unit)+'">'+value+'</strong><span class="cb-detail">'+text+period+
        '</span>'+spark(xs,i)+'</button>'+
        '<button type="button" data-remove aria-label="Убрать '+esc(m.label)+'">'+cross+'</button></div>';
    }).join('');
    $('Legend').innerHTML=ids.map((id,i)=>'<button type="button" data-line="'+i+'" aria-pressed="'+(i===selected)+'" style="--series:'+colors[i]+'"><i></i>'+esc(metrics[id].label)+', '+metrics[id].unit+'</button>').join('')+
      (ids.length>1?'<button type="button" data-line="-1" aria-pressed="'+(selected<0)+'" style="--series:var(--ink-mute)">Все линии</button>':'')+
      (series.before?'<span class="cb-prior">Предыдущий период <span>'+comparison+'</span></span>':'');
  }
  function render(){
    hideTip();
    const highlighted=ids[selected];
    // Store-only metrics return when leaving the SKU unless the seller edits the set.
    ids=requested.filter(id=>validMetric(metrics[id]));
    selected=ids.indexOf(highlighted);
    const prev=D.previous(from.value,to.value),compare=$('Compare').checked&&prev.dateFrom>=from.min;
    const data=M.prepare(reports);
    series=M.series(data,from.value,to.value,step,ids,compare);
    coverage(data);
    $('Compared').textContent=compare?comparisonDates():$('Compare').checked?'Прошлый период вне доступной истории':'';
    for(const btn of $('Step').children)btn.setAttribute('aria-pressed',String(btn.dataset.step===step));
    $('Presets').innerHTML=Object.entries(presets).filter(([,keys])=>keys.every(k=>validMetric(metrics[k])))
      .map(([name,keys])=>'<button type="button" data-preset="'+name+'" aria-pressed="'+(keys.join()===ids.join())+'">'+name+'</button>').join('');
    $('Choose').disabled=$('Article').disabled=false;
    $('Count').textContent=ids.length+' / 4';
    if(!ids.length){
      clearGraph();
      $('Cards').innerHTML='<div class="cb-empty">Выберите готовую подборку или <button type="button">добавьте показатели</button>.</div>';
      $('Cards').querySelector('button').onclick=()=>choose('metrics');
      return;
    }
    $('Pane').querySelector('.cb-panel').hidden=false;
    cards(data);table();plot();notes(data);
  }
  function coverage(data){
    const status=$('Coverage'),parts=[];
    const excluded=requested.filter(id=>!ids.includes(id));
    for(const [scope,label] of [['store','Только для всего магазина'],['sku','Только для отдельного товара']]){
      const names=excluded.filter(id=>metrics[id].only===scope).map(id=>'«'+metrics[id].label+'»');
      if(names.length)parts.push(label+' '+(names.length===1?'доступен показатель ':'доступны показатели ')+names.join(', ')+'.');
    }
    if(article&&ids.some(id=>!['Воронка заказов','Запасы','Продажи'].includes(metrics[id].group)))
      parts.push('По товару учитываем только прямые расходы. Общие расходы магазина не распределяем.');
    const freshness=$('Freshness');
    freshness.replaceChildren();
    const complete=reports.map(r=>r.through).filter(Boolean).sort().at(-1);
    const latest=field=>[...data.days.values()].filter(p=>Number.isFinite(p[field])).map(p=>p.date).sort().at(-1);
    const dates=[['Финансы',complete],['Заказы',latest('orders')],['Остатки',hasStocks&&latest('fbw')]];
    if(to.value.slice(0,7)===to.max.slice(0,7)){
      for(const [name,day] of dates)if(day){
        const label=document.createElement('span');
        label.textContent=name+' по '+stamp(day);
        freshness.append(label);
      }
    }
    freshness.hidden=!freshness.childElementCount;
    const needsFinance=id=>metrics[id].inputs?metrics[id].inputs.some(needsFinance):
      !['Воронка заказов','Запасы'].includes(metrics[id].group)&&
      !['internal','bonus','adStats','views','clicks','adRevenue','adOrders'].includes(id);
    const delayed=ids.some(needsFinance)&&reports.some(r=>r.requestedTo?.slice(0,7)===to.value.slice(0,7)&&
      (r.through?r.through<to.value:r.days.some(p=>p.financePending)));
    let cutoff=delayed?complete:null;
    if(delayed)parts.push('Финансовый отчёт WB пока неполный. Итоги, для которых не хватает данных, скрыты.');
    const needsOrders=ids.some(id=>metrics[id].group==='Воронка заказов'||id==='orderDrr');
    if(needsOrders){
      for(const range of [series.total,series.before]){
        if(!range)continue;
        let days=0,known=0,through=null;
        const missing=[];
        for(let dt=range.from;dt<=range.to;dt=D.add(dt,1)){
          days++;
          if(Number.isFinite(data.days.get(dt)?.orders)){
            known++;
            if(days===known)through=dt;
          }else{
            const last=missing.at(-1);
            if(last&&D.add(last.to,1)===dt)last.to=dt;
            else missing.push({from:dt,to:dt});
          }
        }
        if(missing.length){
          const label=range===series.total?'Заказы':'Заказы за прошлый период';
          const report=M.evaluate(data,range.from,range.to)('orders');
          parts.push(label+' · данные за '+known+' из '+days+' дн. '+
            (known&&missing.length<=3?'Нет данных за '+missing.map(title).join(', ')+'. ':'')+
            (report==null?'Итог по заказам скрыт.':'В итоге по заказам использован месячный отчёт WB.'));
        }
        if(range===series.total&&through&&known<days&&through===D.add(range.from,known-1)&&
          M.evaluate(data,range.from,range.to)('orders')==null&&(!cutoff||through<cutoff))cutoff=through;
      }
      if(ids.some(id=>['buyoutCount','cancelCount','buyoutSum','cancelSum','buyoutRate','cancelRate','pendingOrders'].includes(id))){
        const read=M.evaluate(data,from.value,to.value),unresolved=read('pendingOrders');
        const prior=series.before&&M.evaluate(data,series.before.from,series.before.to);
        const earlier=prior&&prior('pendingOrders');
        if(unresolved>0||unresolved===0&&earlier>0){
          const before=earlier!=null?', за прошлый период — '+num(earlier)+' из '+num(prior('orders'))+' шт.':'';
          parts.push('Без выкупа и отмены — '+num(unresolved)+' из '+num(read('orders'))+' шт.'+before+' Выкупы и отмены ещё могут измениться.');
        }
      }
    }
    status.textContent=parts.join(' ');status.hidden=!parts.length;
    if(cutoff&&cutoff>=from.value&&cutoff<to.value){
      const btn=document.createElement('button');
      const length=Math.round((Date.parse(to.value)-Date.parse(from.value))/86400000)+1;
      const start=D.add(cutoff,1-length);
      const rolling=to.value===to.max&&(length===7||length===30)&&start>=from.min&&
        (!needsOrders||M.evaluate(data,start,cutoff)('orders')!=null);
      btn.type='button';btn.textContent=(rolling?'Показать '+length+' дней по ':'Показать по ')+stamp(cutoff);
      btn.onclick=()=>{
        manualDates=true;
        if(rolling)from.value=start;
        to.value=cutoff;picker.sync();$('RangeToggle').focus({preventScroll:true});load();
      };
      status.append(' ',btn);
    }
  }
  function notes(data){
    const note=new Set(reports.flatMap(r=>r.notes||[]));
    const points=[...series.current,...series.prior];
    if(series.current.length===1&&from.value!==to.value)
      note.add('Весь период попал в одну точку. Выберите «Дни», чтобы увидеть динамику.');
    const gap=ids.filter((id,i)=>points.some(row=>row.from&&row.values[i]==null));
    if(gap.length)note.add('Линия прерывается там, где нет данных или нельзя рассчитать показатель.');
    if(series.before&&[...series.current,...series.prior].some(r=>!r.from))
      note.add('В месяцах разное число дней. Даты без пары показаны без сравнения.');
    if(ids.some(id=>metrics[id].group==='Воронка заказов'||id==='orderDrr')){
      for(const month of data.months.values()){
        if(![series.total,series.before].some(r=>r&&month.from>=r.from&&month.to<=r.to))continue;
        const byDay=M.evaluate({days:data.days,months:new Map()},month.from,month.to);
        const diff=[];
        for(const [id,unit] of [['orders','шт.'],['orderSum','₽']]){
          const daily=byDay(id);
          if(daily==null||month[id]==null||daily===month[id])continue;
          if(id==='orderSum'&&!ids.some(k=>['orderSum','orderPrice','orderDrr'].includes(k)))continue;
          diff.push(fmt(Math.abs(daily-month[id]),unit));
        }
        if(diff.length)note.add('За '+title(month)+' сумма по дням отличается от отчёта WB на '+diff.join(' и ')+'. В графике и итоге использованы данные по дням.');
      }
    }
    if(gap.some(id=>['returns','returnSales','gross','grossSales','acquiring','fee','services','servicesShare','acquiringShare','feeShare','subscription','returnRate'].includes(id)))
      note.add('Для возвратов и эквайринга требуется новая детализация финансового отчёта.');
    if(gap.includes('sizes'))note.add(metrics.sizes.hint);
    const start=series.before?.from||from.value;
    if(ids.some(id=>['cover','orders28'].includes(id))){
      const observed=points.filter(p=>p.to).map(p=>data.days.get(p.to));
      if(observed.some(p=>p?.restoredDemand))
        note.add('Для товаров без строки остатка спрос в архивном снимке оценён по заказам за предыдущие 28 дней.');
      if(observed.some(p=>p?.demandIncomplete))
        note.add('За часть дат нет полной истории заказов за 28 дней. Спрос и срок запаса для них скрыты.');
    }
    if(gap.some(id=>metrics[id].group==='Запасы')){
      const snapshots=[...data.days.values()].filter(p=>p.date>=start&&p.date<=to.value&&Number.isFinite(p.fbw)&&Number.isFinite(p.fbs));
      if(gap.includes('potential')&&snapshots.some(p=>p.potential==null))
        note.add('Для части остатков нет средней цены заказа за 28 дней. Потенциальная выручка за эти даты скрыта.');
      if(gap.some(id=>['stockCost','slow'].includes(id))&&snapshots.some(p=>p.stockCost==null))
        note.add('Для части товаров в наличии не указана себестоимость.');
      if(gap.some(id=>!['sizes','rating','orders28','fbwKnown'].includes(id))&&snapshots.length<Math.round((Date.parse(to.value)-Date.parse(start))/86400000)+1)
        note.add('За часть дат нет полного снимка остатков. Данные FBS за дни до начала сбора не восстанавливаются.');
    }
    const missingAds=id=>metrics[id].inputs?metrics[id].inputs.some(missingAds):
      ['adStats','views','clicks','adRevenue','adOrders'].includes(id)&&
      points.some(row=>row.from&&M.evaluate(data,row.from,row.to)(id)==null);
    if(gap.some(missingAds))
      note.add('Для части дат нет полной статистики кампаний. Денежные списания считаются отдельно.');
    if(ids.some(id=>metrics[id].group==='Запасы')&&reports.some(r=>r.days.some(p=>p.partialStock&&p.date>=from.value&&p.date<=to.value)))
      note.add('Часть снимков FBW неполная. Для них доступен показатель «FBW по имеющимся данным».');
    const opened=$('Note').querySelector('details')?.open;
    $('Note').innerHTML='<div>'+[...note].map(esc).join(' ')+'</div><details'+(opened?' open':'')+'><summary>Как считаются показатели</summary>'+
      ids.map(id=>'<p><b>'+esc(metrics[id].label)+'</b> · '+esc(metrics[id].hint||'Сумма за выбранный период по данным WB.')+'</p>').join('')+'</details>';
  }
  function table(){
    $('Table').hidden=false;
    const pair=(v,old)=>v+(series.before?'<small>'+old+'</small>':'');
    const line=(r,prev,total=false)=>'<tr><th scope="row">'+pair(total?'Итого за период':title(r),total?'Для сравнения':title(prev))+'</th>'+r.values.map((v,i)=>{
      const {unit,label}=metrics[ids[i]];
      return '<td data-metric="'+i+'"><span class="cb-table-label" aria-hidden="true">'+esc(label)+'</span><span>'+pair(fmt(v,unit),fmt(prev?.values[i],unit))+'</span></td>';
    }).join('')+'</tr>';
    $('Table').querySelector('div').innerHTML='<table><thead><tr><th>'+pair('Период','Ранее')+'</th>'+ids.map((k,i)=>'<th data-metric="'+i+'">'+esc(metrics[k].label)+'</th>').join('')+
      '</tr></thead><tbody>'+series.current.map((r,j)=>line(r,series.prior[j])).join('')+'</tbody>'+
      (series.current.length>1?'<tfoot>'+line(series.total,series.before,true)+'</tfoot>':'')+'</table>';
    highlightTable();
  }
  function highlightTable(){
    $('Table').dataset.focus=selected>=0?String(selected):'';
  }
  // One scale per measurement unit. Vertical cursor and tooltip are shared.
  const compact=v=>Math.abs(v)>=1e6?num(v/1e6,2)+' млн':Math.abs(v)>=1e3?num(v/1e3,1)+' тыс.':num(v);

  function plot(){
    if(!series||!active||!ids.length)return;
    hideTip();
    const w=box.clientWidth;if(!w)return;
    const groups=[...new Set(ids.map(k=>metrics[k].unit))],lines=series.current,prior=series.prior;
    const n=Math.max(lines.length,prior.length),left=w<430?70:84,right=w-(step==='month'?28:20),width=right-left;
    const X=i=>left+width*(n===1?.5:i/(n-1));
    const h=groups.length===1?260:groups.length===2?160:123;
    const H=groups.length*(h+42)+24;
    let svg='',markers=[];
    groups.forEach((unit,g)=>{
      const top=g*(h+42)+23,index=ids.map((k,i)=>metrics[k].unit===unit?i:-1).filter(i=>i>=0);
      const values=[...lines,...prior].flatMap(p=>index.map(i=>p.values[i])).filter(Number.isFinite);
      let lo=Math.min(...values,0),hi=Math.max(...values,0);
      if(hi===lo)hi=1;
      const tick=(hi-lo)/(h<180?4:5),pow=10**Math.floor(Math.log10(tick));
      const scale=[1,2,2.5,5,10].find(v=>v*pow>=tick)*pow;
      lo=Math.floor(lo/scale)*scale;hi=Math.ceil(hi/scale)*scale;
      const Y=v=>top+h-(v-lo)*h/(hi-lo);
      svg+='<text x="'+(left-10)+'" y="'+(top-12)+'" text-anchor="end" class="cb-axis">'+unit+'</text>';
      for(let j=0;j<=Math.round((hi-lo)/scale);j++){
        const raw=lo+j*scale,val=Math.abs(raw)<scale*1e-8?0:raw,y=Y(val);
        const label=scale<.01?num(val,Math.min(10,2-Math.floor(Math.log10(scale)))):compact(val);
        svg+='<path d="M'+left+' '+y+'H'+right+'" stroke="'+(val===0?'var(--line-strong)':'var(--line)')+'" stroke-dasharray="3 3"/>'+
          '<text x="'+(left-10)+'" text-anchor="end" y="'+(y+4)+'">'+label+'</text>';
      }
      if(!values.length)svg+='<text text-anchor="middle" x="'+(left+width/2)+'" y="'+(top+h/2-9)+'">Нет данных за период</text>';
      else if(!lines.some(p=>index.some(i=>Number.isFinite(p.values[i]))))
        svg+='<text text-anchor="middle" x="'+(left+width/2)+'" y="'+(top-12)+'">Только прошлый период</text>';
      for(const i of index){
        for(const [prev,list] of [[true,prior],[false,lines]]){
          if(!list.length)continue;
          const pts=list.map((p,j)=>p.values[i]==null?null:[X(j),Y(p.values[i])]);
          const {line:path,area}=curves(pts,Y(0));
          const tone=colors[i],fill='cbChartFill'+i,line='cbChartLine'+i;
          svg+='<g data-line="'+i+'" class="'+(prev?'cb-previous':'cb-current')+'" stroke="'+tone+'" fill="none" stroke-linecap="round" stroke-linejoin="round">';
          if(!prev&&area)svg+='<defs><linearGradient id="'+fill+'" x2="0" y2="1">'+
            '<stop stop-color="'+tone+'" stop-opacity=".22"/><stop offset="1" stop-color="'+tone+'" stop-opacity=".015"/></linearGradient></defs>'+
            '<path class="cb-area" stroke="none" fill="url(#'+fill+')" d="'+area+'"/>'+
            '<use class="cb-halo" href="#'+line+'" stroke="var(--surface)" stroke-width="7"/>';
          svg+='<path d="'+path+'" '+(prev?'stroke-dasharray="5 5"':'id="'+line+'"')+'/>';
          pts.forEach((p,j)=>{
            if(!p)return;
            const isolated=!pts[j-1]&&!pts[j+1];
            const detail=!isolated&&n>5;
            if(!isolated&&(prev||detail&&width/(n-1)<28))return;
            svg+='<circle '+(detail?'class="cb-detail-point" ':'')+'cx="'+p[0]+'" cy="'+p[1]+'" r="3" stroke-width="2" fill="var(--surface)"/>';
          });
          svg+='</g>';
          markers.push({pts,tone,prev,line:i});
        }
      }
    });
    const labelCount=Math.max(2,Math.floor(width/(step==='week'?110:62)));
    for(let i=0;i<lines.length;i++){
      if(i!==lines.length-1&&(i%Math.ceil(lines.length/labelCount)||lines.length-1-i<Math.ceil((lines.length-1)/labelCount)))continue;
      const label=!lines[i].from?'—':step==='month'?lines[i].from.slice(5,7)+'.'+lines[i].from.slice(0,4):date(lines[i].from);
      svg+='<text x="'+X(i)+'" y="'+(H-9)+'" text-anchor="middle">'+label+'</text>';
    }
    geom={n,w,H,left,width,X,markers,days:M.prepare(reports).days};
    box.innerHTML='<svg tabindex="0" role="group" aria-label="График. Стрелками выберите дату." viewBox="0 0 '+w+' '+H+'">'+svg+'<g class="cb-cursor"></g></svg>';
    highlightLines();
  }
  function hideTip(){
    focusIndex=-1;
    const tip=$('Tip');
    if(!tip.hidden&&tip.hidePopover)tip.hidePopover();
    tip.hidden=true;box.querySelector('.cb-cursor')?.replaceChildren();
    box.firstElementChild?.removeAttribute('aria-describedby');
  }
  function showTip(i,mouseY){
    if(!geom||!series||!box.firstChild)return;
    const focused=selected>=0;
    const {X,markers,H,n}=geom;
    i=Math.max(0,Math.min(n-1,i));
    if(i===focusIndex)return;
    focusIndex=i;
    const row=series.current[i],prev=series.prior[i]?.from?series.prior[i]:null,tip=$('Tip');
    box.querySelector('.cb-cursor').innerHTML='<path d="M'+X(i)+' 12V'+(H-28)+'" stroke="var(--ink-mute)" stroke-dasharray="3 4"/>'+
      markers.slice().sort((a,b)=>(a.line===selected)-(b.line===selected)).map(({pts,tone,prev,line})=>{
        if(!pts[i])return '';
        const strong=focused&&line===selected;
        const radius=strong?(prev?4:6):(prev?3:4),opacity=focused&&!strong ? 0.44 : 1;
        return '<circle cx="'+pts[i][0]+'" cy="'+pts[i][1]+'" r="'+radius+'" fill="var(--surface)" stroke="'+tone+'" stroke-width="'+(strong?3:prev?1.5:2)+'" opacity="'+opacity+'"/>';
      }).join('');
    tip.innerHTML='<b>'+(row?.from?title(row)+(prev?' · ранее '+title(prev):''):'Только прошлый период · '+title(prev))+'</b>'+ids.map((id,j)=>{
      const m=metrics[id],cur=row?.values[j],last=prev?.values[j];
      const content='<div><span style="--series:'+colors[j]+'"><i></i>'+esc(m.label)+'</span><strong>'+fmt(cur,m.unit)+'</strong></div>'+
        (prev?'<small>Ранее '+fmt(last,m.unit)+(row?.from&&cur!=null&&last!=null&&(last!==0||m.unit==='%')?' · '+badge(id,cur,last):'')+'</small>':'');
      return focused&&j===selected?'<section class="cb-tip-active">'+content+'</section>':content;
    }).join('');
    if(ids.some(id=>['cover','orders28'].includes(id))){
      for(const p of [row,prev]){
        const extra=p?.to&&geom.days.get(p.to)?.restoredDemand;
        if(extra){
          const detail=document.createElement('small');
          detail.textContent=stamp(p.to)+' · в спрос включено по воронке '+num(extra)+' шт.';
          tip.append(detail);
        }
      }
    }
    if(tip.hidden){tip.hidden=false;tip.showPopover?.();}
    box.firstElementChild.setAttribute('aria-describedby',tip.id);
    const rect=box.getBoundingClientRect(),x=rect.left+X(i);
    const w=tip.offsetWidth,h=tip.offsetHeight,y=mouseY??rect.top+90;
    const right=x+14,left=x-14-w,limit=innerHeight-h-8;
    const beside=right+w<=innerWidth-8||left>=8;
    const pos=beside?(right+w<=innerWidth-8?right:left):(innerWidth-w)/2;
    // Narrow screen: prefer clear space outside the entire graph, then the side opposite the finger.
    let top=y-h-12;
    if(!beside){
      if(rect.top>=h+16)top=rect.top-h-8;
      else if(rect.bottom+8<=limit)top=rect.bottom+8;
      else if(top<8&&y<innerHeight/2)top=y+12;
    }
    tip.style.left=pos+'px';
    tip.style.top=Math.max(8,Math.min(top,limit))+'px';
  }
  box.onpointermove=box.onpointerdown=e=>{
    if(!geom||!series)return;
    const x=e.clientX-box.getBoundingClientRect().left;
    if(x<geom.left-12||x>geom.left+geom.width+12)return hideTip();
    showTip(Math.round((x-geom.left)/geom.width*(geom.n-1)),e.clientY);
  };
  box.onpointerleave=e=>{if(e.pointerType!=='touch')hideTip();};
  box.onpointercancel=box.onfocusout=hideTip;
  document.addEventListener('pointerdown',e=>{if(focusIndex>=0&&!box.contains(e.target))hideTip();},true);
  box.onkeydown=e=>{
    if(e.key==='Escape'){hideTip();return;}
    if(!geom)return;
    if(['ArrowRight','ArrowLeft','Home','End'].includes(e.key)){
      e.preventDefault();
      const last=geom.n-1;
      showTip(e.key==='Home'?0:e.key==='End'?last:e.key==='ArrowRight'?focusIndex+1:focusIndex<0?last:focusIndex-1);
    }
  };
  window.addEventListener('scroll',hideTip,{passive:true,capture:true});
  if(window.ResizeObserver){
    // Defer SVG replacement until after the observer's layout pass (WebKit rotation).
    let frame=0;
    new ResizeObserver(()=>{
      if(frame||!box.clientWidth||geom?.w===box.clientWidth)return;
      frame=requestAnimationFrame(()=>{
        frame=0;
        if(box.clientWidth&&geom?.w!==box.clientWidth)plot();
      });
    }).observe(box);
  }else window.addEventListener('resize',plot);
  window.WBCharts={allowed,setContext};
})();
