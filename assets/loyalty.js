// TOPLASH-only Overview breakdown. Uses saved aggregates, never WB keys.
(function(root){
  'use strict';
  const shop='853b81a0-e0e2-4195-bc80-1cdc362af946',el=id=>document.getElementById(id);
  const num=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}),compact=new Intl.NumberFormat('ru-RU',{notation:'compact',maximumFractionDigits:1});
  const date=s=>new Date(s+'T00:00:00Z').toLocaleDateString('ru-RU',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
  let serial=0,context=null,result=null,chart=null,timer=0,key='net_qty',cache=new Map(),paused=false;
  function stop(){clearTimeout(timer);timer=0;chart?.destroy();chart=null;}
  function reset(){++serial;stop();context=null;result=null;el('secLoyalty').hidden=true;el('loyaltyState').textContent='';for(const id of ['loyaltyQty','loyaltyCost'])el(id).textContent='—';}
  function range(){
    if(root.WBOverviewDates?.active)return {from:el('overviewFrom').value,to:el('overviewTo').value};
    const selection=root.WBRange?.active?root.WBRange.selection():{start:el('periodSelect').value,end:el('periodSelect').value};
    const normalize=s=>{const [y,m]=s.split('-').map(Number);return `${y}-${String(m).padStart(2,'0')}`;};
    if(!selection.start||!selection.end)return null;
    const from=normalize(selection.start)+'-01',[year,month]=selection.end.split('-').map(Number);
    const to=new Date(Date.UTC(year,month,0)).toISOString().slice(0,10),today=new Date(Date.now()+10800000).toISOString().slice(0,10);
    return {from,to:[to,today].sort()[0]};
  }
  function draw(){
    chart?.destroy();chart=null;if(result?.status!=='ready'||!root.Chart)return;
    const days=result.days,money=key==='net_discount',unit=money?'₽':'шт.',label=money?'Сумма скидок':'Выкупили со скидкой';
    const style=getComputedStyle(document.body),muted=style.getPropertyValue('--ink-mute').trim(),color=style.getPropertyValue('--accent').trim()||'#2a45cc';
    const values=days.map(d=>Number(d[key])),labels=days.map(d=>d.day.slice(8)+'.'+d.day.slice(5,7));
    const slots=Math.max(2,Math.floor(el('loyaltyChartWrap').clientWidth/65)),stride=Math.max(1,Math.ceil((days.length-1)/(slots-1)));
    const axisLabels=labels.map((label,i)=>i%stride===0||i===days.length-1?label:'');
    const interaction={rows:days,values,metric:{label,unit,color},metricKey:key,initial:days.length-1,selected:context.to,
      labels:axisLabels,shortLabels:axisLabels,axisLabel:'Дни скидки лояльности: используйте стрелки',unavailable:[],summary:Number(result.totals[key]),summaryText:'По дням · '+unit,
      average:values.reduce((a,b)=>a+b,0)/values.length,summaryTitle:label+' за выбранный период',detail(i){const d=days[i];return {month:date(d.day),value:values[i],secondary:Number(d[money?'net_qty':'net_discount']),secondaryLabel:money?'Выкупили со скидкой':'Сумма скидок',secondaryUnit:money?'шт.':'₽',comparisonLabel:'',delta:null,deltaText:'',sentiment:'neutral',note:`Выкупы: ${num.format(d.sold_qty)} шт. Возвраты: ${num.format(d.returned_qty)} шт. Скидки по выкупам: ${num.format(Number(d.sold_discount))} ₽; по возвратам: ${num.format(Number(d.returned_discount))} ₽.`};}};
    el('loyaltyChart').setAttribute('aria-label',`${label}: ${num.format(Number(result.totals[key]))} ${unit}. ${date(context.from)} — ${date(context.to)}`);
    chart=new root.Chart(el('loyaltyChart'),{type:'line',plugins:root.WBTrend?[root.WBTrend.plugin]:[],data:{labels,datasets:[{label,data:values,sellerRows:days,sellerInteraction:interaction,borderColor:color,backgroundColor:color+'12',borderWidth:2.5,fill:true,tension:.35,pointRadius:values.length===1?4:0,pointHoverRadius:4,pointHitRadius:12}]},
      options:{responsive:true,maintainAspectRatio:false,events:root.WBTrend?[]:undefined,animation:matchMedia('(prefers-reduced-motion: reduce)').matches?false:{duration:650,easing:'easeOutQuart'},plugins:{legend:{display:false},tooltip:{enabled:!root.WBTrend}},scales:{x:{grid:{display:false},border:{display:false},ticks:{color:root.WBTrend?'transparent':muted,maxTicksLimit:8}},y:{beginAtZero:true,border:{display:false},grid:{color:style.getPropertyValue('--line').trim()||'#e8e9f0'},ticks:{color:muted,precision:money?undefined:0,callback:v=>compact.format(v)+(money?' ₽':'')}}}}});
    el('loyaltyValues').textContent=days.map(d=>`${date(d.day)}: ${d.net_qty} шт., скидки ${d.net_discount} ₽`).join('; ');
  }
  function state(message,busy){el('secLoyalty').setAttribute('aria-busy',String(busy));el('loyaltyState').textContent=message;el('loyaltyChartWrap').hidden=true;el('loyaltyDetails').textContent='';el('loyaltyRetry').hidden=busy;for(const id of ['loyaltyQty','loyaltyCost'])el(id).textContent='—';}
  function paint(){
    if(result.status!=='ready'){
      const months=result.missing_months.join(', '),busy=result.status==='loading';
      state(busy?`Загружаем историю скидки за ${months}. Загрузка продолжится в фоне.`:result.status==='error'?`Не удалось загрузить историю за ${months}. Повторите загрузку.`:`История за ${months} ещё не подготовлена. Повторите загрузку позже.`,busy);
      return;
    }
    el('secLoyalty').setAttribute('aria-busy','false');el('loyaltyState').textContent=result.totals.sold_qty||result.totals.returned_qty?'':'За выбранный период в отчётах нет выкупов и возвратов со скидкой ID 4414.';
    el('loyaltyRetry').hidden=true;el('loyaltyChartWrap').hidden=false;
    el('loyaltyQty').textContent=num.format(result.totals.net_qty)+' шт.';el('loyaltyCost').textContent=num.format(Number(result.totals.net_discount))+' ₽';
    el('loyaltyDetails').textContent=`Выкупы: ${num.format(result.totals.sold_qty)} шт. · Возвраты: ${num.format(result.totals.returned_qty)} шт. · Скидки до возвратов: ${num.format(Number(result.totals.sold_discount))} ₽`;
    draw();
  }
  function schedule(){clearTimeout(timer);if(result?.status==='loading'&&!paused&&!document.hidden)timer=setTimeout(()=>load({...context,refresh:true,prepare:false}),15000);}
  async function load(input){
    const period=input.from?{from:input.from,to:input.to}:range();
    if(!input.enabled||input.shopId!==shop||!input.userId||!period){reset();return;}
    const identity=[input.userId,input.shopId,period.from,period.to].join(':'),request=++serial;
    stop();context={...input,...period};el('secLoyalty').hidden=false;result=null;el('loyaltyValues').textContent='';state('Загружаем статистику скидки…',true);
    el('loyaltyPeriod').textContent=date(period.from)+' — '+date(period.to);
    const current=()=>serial===request&&context?.shopId===input.shopId&&context?.userId===input.userId;
    try{
      const saved=cache.get(identity);let data;
      if(!input.refresh&&saved&&Date.now()-saved.at<60000)data=saved.data;
      else{
        data=await root.WBApi.cabinet('loyalty_read',period.from.slice(0,7),false,period);if(!current())return;
        if((data.status==='needs_preparation'||input.retry)&&input.prepare!==false)data=await root.WBApi.cabinet('loyalty_prepare',period.from.slice(0,7),false,{...period,retry:!!input.retry});
      }
      if(!current())return;result=data;
      if(result.status==='ready'){if(cache.size>=8)cache.delete(cache.keys().next().value);cache.set(identity,{at:Date.now(),data});}
      paint();schedule();
    }catch(e){if(current())state(e.message||'Не удалось загрузить скидку лояльности. Повторите загрузку.',false);}
  }
  function wire(){
    for(const button of document.querySelectorAll('[data-loyalty-metric]'))button.addEventListener('click',()=>{key=button.dataset.loyaltyMetric;for(const b of document.querySelectorAll('[data-loyalty-metric]')){b.classList.toggle('active',b===button);b.setAttribute('aria-pressed',String(b===button));}draw();});
    el('loyaltyRetry').addEventListener('click',()=>load({...context,refresh:true,retry:true,prepare:true}));
    let resizeTimer;root.addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(draw,200);});
    root.addEventListener('seller:themechange',draw);document.addEventListener('visibilitychange',schedule);
  }
  root.WBLoyalty={load,reset,wire,invalidate(){cache.clear();},pause(value){paused=value;if(paused)clearTimeout(timer);else schedule();}};
})(typeof window==='undefined'?globalThis:window);
