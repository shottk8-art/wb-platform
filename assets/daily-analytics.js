(function () {
  const OWNER='bbb002c4-cd7a-490d-b9c0-72aed5424261';
  const el=id=>document.getElementById(id);
  if(!el('secDailyAnalytics'))return;
  const allowed=(userId,shopId)=>(window.WBAccess?window.WBAccess.allowed(userId,'daily'):userId===OWNER) && typeof shopId==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(shopId);
  const money=value=>value==null?'—':Number(value).toLocaleString('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2})+' ₽';
  const dateLabel=date=>date==='unallocated'?'Без даты операции':new Date(date+'T12:00:00Z').toLocaleDateString('ru-RU',{day:'numeric',month:'long',timeZone:'UTC'});
  const safe=text=>String(text??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const currentMonth=()=>new Date(Date.now()+3*3600000).toISOString().slice(0,7);
  let viewActive=false,subview='daily',marketplace='wildberries',availableMonths=null,availablePeriods=null,monthRequest=0;
  let rangePicker=null,defaultRange=true;
  let context=null,active=false,epoch=0,ticket=0,timer=null,busy=false,data=null,chart=null,selected=null,mode='daily',style='bar';
  const tone=value=>value==null?'':Number(value)<0?'loss':'gain';
  const signedPercent=percent=>{
    const n=Number(percent),absolute=Math.abs(n);
    if(absolute>0&&absolute<.05)return n<0?'снижение < 0,1%':'рост < 0,1%';
    return (n>0?'+':'')+n.toLocaleString('ru-RU',{maximumFractionDigits:1})+'%';
  };
  const changeMarkup=change=>{
    if(!change)return '<span class="daily-change">—</span>';
    const value=Number(change.amount),direction=value>0?'up':value<0?'down':'flat';
    const percent=change.percent==null?'':' · '+signedPercent(change.percent);
    return `<span class="daily-change" data-direction="${direction}"><span>${value>0?'+':''}${safe(money(change.amount))}</span>${percent?`<span>${safe(percent)}</span>`:''}</span>`;
  };
  function reset() {
    clearTimeout(timer);data=null;selected=null;chart?.destroy();chart=null;
    el('dailyProfit').textContent=el('dailyAverage').textContent=el('dailyPositive').textContent='—';
    el('dailyProfit').removeAttribute('data-tone');
    el('dailyRows').replaceChildren();el('dailyDetails').replaceChildren();el('dailyChartValues').textContent='';
    el('dailyDetailProfit').textContent='—';el('dailyDetailTitle').textContent='Расходы за день';
    for(const id of ['dailyProfitChange','dailyAverageChange','dailyPositiveChange','dailyComparisonInfo','dailyDetailChange'])el(id).textContent='';
    el('dailyPrepareComparison').hidden=true;
    el('dailyPreviousLegend').hidden=true;
    status('');
    el('dailyResults').hidden=true;el('dailyUnallocated').hidden=true;el('dailyUnallocated').textContent='';
  }
  function fillMonths() {
    const now=new Date(Date.now()+3*3600000).toISOString().slice(0,10),month=marketplace==='ozon'&&availableMonths?availableMonths[0]||'':now.slice(0,7);
    el('dailyMonth').value=month;defaultRange=true;
    const bounds=window.WBDayRange?.bounds(marketplace==='ozon'?availableMonths:null,now)||{min:now.slice(0,4)+'-01-01',max:now};
    const coverage=marketplace==='ozon'?availablePeriods?.find(p=>p.month===month):null;
    el('dailyFrom').value=coverage?.dateFrom||(month?month+'-01':'');
    el('dailyTo').value=coverage?.dateTo||(month?[new Date(Date.UTC(+month.slice(0,4),+month.slice(5,7),0)).toISOString().slice(0,10),now].sort()[0]:'');
    el('dailyFrom').min=bounds.min;el('dailyTo').max=bounds.max;
    rangePicker?.close(false);rangePicker?.sync();
    el('dailyRangeToggle').disabled=marketplace==='ozon'&&Array.isArray(availableMonths)&&!availableMonths.length;
  }
  function status(text,error=false) {
    el('dailyStatus').textContent=text;el('dailyStatus').dataset.error=String(error);
  }
  function selectDay(date,focusChart=false) {
    const row=date==='unallocated'?data?.unallocated:data?.days?.find(d=>d.date===date);
    if(!row)return;
    selected=date;
    el('dailyDetailTitle').textContent='Расходы · '+dateLabel(date);
    const expenses=(row.expenses||[]).filter(e=>e.amount==null || Number(e.amount)!==0);
    el('dailyDetails').innerHTML=expenses.length?expenses.map(e=>`<div><dt>${safe(e.label)}${e.allocated?'<span class="daily-allocation-label">распределено</span>':''}</dt><dd>${safe(money(e.amount))}</dd></div>`).join(''):'<p class="hint">В полученных данных нет расходов за этот день.</p>';
    el('dailyDetailProfit').textContent=money(row.net_profit);el('dailyDetailProfit').dataset.tone=tone(row.net_profit);
    el('dailyDetailChange').innerHTML=row.previous_day?changeMarkup(row.previous_day.change)+' <span class="daily-note">к предыдущему дню</span>':'';
    el('dailyMissing').hidden=!row.missing?.length;
    el('dailyMissing').textContent=(row.missing||[]).join('. ')+(row.missing_costs?.length?' · '+row.missing_costs.join(', '):'');
    el('dailyNoOperations').hidden=!!row.rows;
    for(const button of el('dailyRows').querySelectorAll('button'))button.setAttribute('aria-pressed',String(button.dataset.dailyDate===date));
    if(focusChart && chart && date!=='unallocated')window.WBTrend?.inspect(chart,data.days.findIndex(d=>d.date===date));
  }
  function drawChart() {
    if(!data?.days?.length || !window.Chart)return;
    chart?.destroy();
    const css=getComputedStyle(document.body),color=name=>css.getPropertyValue(name).trim();
    const cumulative=mode==='cumulative',bar=style==='bar',rows=data.days;
    const values=rows.map(d=>d[cumulative?'cumulative_profit':'net_profit']==null?null:Number(d[cumulative?'cumulative_profit':'net_profit']));
    let previousSum=0,previousKnown=true;
    const previousValues=rows.map(d=>{
      const value=d.previous_period?.profit;
      if(value==null){if(cumulative&&d.previous_period?.calendar_gap)return previousKnown?previousSum:null;previousKnown=false;return null;}
      if(!cumulative)return Number(value);
      previousSum+=Number(value);return previousKnown?previousSum:null;
    });
    const metric={label:cumulative?'Накопленная прибыль':'Чистая прибыль',unit:'₽',color:color('--accent')};
    const known=values.filter(v=>v!=null);
    const interaction={rows,values,initial:Math.max(0,rows.findIndex(d=>d.date===selected)),selected,metric,
      axisLabel:'Дни графика: используйте стрелки',shortLabels:rows.map(d=>data.range?d.date.slice(8)+'.'+d.date.slice(5,7):String(Number(d.date.slice(-2)))),
      labels:rows.map((d,i)=>i===0 || (i+1)%Math.max(5,Math.ceil(rows.length/10))===0 || i===rows.length-1?(data.range?d.date.slice(8)+'.'+d.date.slice(5,7):String(Number(d.date.slice(-2)))):''),
      average:known.length?known.reduce((a,b)=>a+b,0)/known.length:null,
      summaryText:rows.length+' дн.',summaryTitle:dateLabel(rows[0].date)+' — '+dateLabel(rows.at(-1).date),
      detail(index){const row=rows[index];if(!row)return null;const now=values[index],before=previousValues[index];
        const delta=now==null || before==null || before===0?null:(now-before)/Math.abs(before)*100;
        return {month:dateLabel(row.date),value:now,secondary:before,secondaryLabel:'Предыдущий период',secondaryUnit:'₽',
          comparisonLabel:row.previous_period?.date?'К '+dateLabel(row.previous_period.date):'К предыдущему периоду',delta,
          sentiment:delta==null || delta===0?'neutral':delta>0?'up':'down',deltaText:delta==null?'—':signedPercent(delta)};},
      onChoose:index=>selectDay(rows[index].date),
    };
    const datasets=[{label:metric.label,data:values,sellerInteraction:interaction,
      borderColor:metric.color,backgroundColor:bar?window.WBDashboard?.trendBarColors(el('dailyChart'),rows,metric.color)||color('--accent-soft'):color('--accent-soft'),
      borderWidth:bar?0:2.5,tension:.38,fill:!bar,spanGaps:false,pointRadius:values.map((v,i)=>v!=null && values[i-1]==null && values[i+1]==null?4:0),pointHoverRadius:5,
      borderRadius:99,borderSkipped:false,maxBarThickness:30,barPercentage:.66,categoryPercentage:1}];
    if(previousValues.some(v=>v!=null))datasets.push({type:'line',label:'Предыдущий период',data:previousValues,borderColor:color('--violet'),backgroundColor:'transparent',borderWidth:2,borderDash:[5,5],tension:.38,fill:false,spanGaps:false,pointRadius:0});
    const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
    chart=new window.Chart(el('dailyChart'),{
      type:style,plugins:window.WBTrend?[window.WBTrend.plugin]:[],data:{labels:rows.map(d=>Number(d.date.slice(-2))),datasets},
      options:{responsive:true,maintainAspectRatio:false,events:[],animation:reduced?false:{duration:1200,easing:'easeOutCubic',delay:ctx=>ctx.type==='data' && ctx.mode==='default'?Math.min(ctx.dataIndex*20,300):0},
        plugins:{legend:{display:false},tooltip:{enabled:false}},
        scales:{x:{offset:bar,grid:{display:false},border:{display:false},ticks:{color:'transparent',maxRotation:0}},
          y:{beginAtZero:bar,border:{display:false,dash:[3,3]},grid:{color:color('--line'),tickLength:0},ticks:{color:color('--ink-mute'),maxTicksLimit:6,callback:v=>Number(v).toLocaleString('ru-RU',{notation:'compact',maximumFractionDigits:1})+' ₽'}}}},
    });
    el('dailyChart').setAttribute('aria-label',cumulative?'Накопленная чистая прибыль по дням':'Ежедневная чистая прибыль');
    el('dailyChartValues').textContent=rows.map((d,i)=>`${dateLabel(d.date)}: ${money(values[i])}; предыдущий период: ${money(previousValues[i])}`).join('; ');
  }

  function render(result) {
    data=result;
    el('dailyPreviousLegend').hidden=!(result.days||[]).some(day=>day.previous_period?.profit!=null);
    const ready=result.status==='ready';
    el('dailyResults').hidden=!ready;
    el('dailyRefresh').textContent=marketplace==='ozon'?(ready?'Обновить расчёт':'Загрузить отчёт'):ready?'Обновить данные':result.status==='loading'?'Данные загружаются':'Подготовить по дням';
    el('dailyRefresh').disabled=busy || result.refreshing || result.status==='loading';
    if(!ready && marketplace==='ozon'){status(result.message||'Загрузите отчёт по начислениям Ozon за выбранный период.');return;}
    if(!ready){const missing=(result.pending||[]).map(p=>p.month).join(', ');status(result.status==='loading'?'Собираем ежедневные данные на сервере. Можно закрыть страницу.':result.refresh_error || (result.message||'За часть периода сохранены только месячные итоги. Нажмите «Подготовить по дням» — загрузка продолжится в фоне.')+(missing?' Периоды: '+missing+'.':''),!!result.refresh_error);return;}
    const known=result.days.every(d=>d.net_profit!=null),sum=result.days.reduce((n,d)=>n+Number(d.net_profit||0),0);
    el('dailyProfit').textContent=money(result.monthly_profit);el('dailyProfit').dataset.tone=tone(result.monthly_profit);
    el('dailyAverage').textContent=money(known?sum/result.days.length:null);
    el('dailyPositive').textContent=known?`${result.days.filter(d=>Number(d.net_profit)>0).length} из ${result.days.length}`:'—';
    const comparison=result.comparison;
    const comparable=comparison?.status==='ready';
    el('dailyAverageChange').textContent='';el('dailyPositiveChange').textContent='';
    el('dailyProfitChange').innerHTML=comparable?changeMarkup(comparison.change):'';
    if(comparable && known && comparison.average!=null) {
      const average=sum/result.days.length,prior=Number(comparison.average);
      el('dailyAverageChange').innerHTML=changeMarkup({amount:average-prior,percent:prior===0?null:(average-prior)/Math.abs(prior)*100});
    }
    if(comparable && known && comparison.positive_days!=null) {
      const diff=result.days.filter(d=>Number(d.net_profit)>0).length-comparison.positive_days;
      el('dailyPositiveChange').innerHTML=`<span class="daily-change" data-direction="${diff>0?'up':diff<0?'down':'flat'}">${diff>0?'+':''}${diff} дн.</span>`;
    }
    const preparing=comparison?.status==='loading' || comparison?.refreshing;
    el('dailyPrepareComparison').hidden=!['needs_preparation','loading'].includes(comparison?.status) && !preparing;
    el('dailyPrepareComparison').disabled=busy || preparing;
    el('dailyPrepareComparison').textContent=preparing?'Сравнение загружается':'Подготовить сравнение';
    el('dailyComparisonInfo').textContent=comparable && comparison.period
      ? comparison.change ? `Сравнение с ${dateLabel(comparison.period.dateFrom)} — ${dateLabel(comparison.period.dateTo)}. Изменение в таблице — к предыдущему дню.`
        : 'Недостаточно данных для сравнения итогов предыдущего периода. Доступные дни показаны на графике.'
      : preparing?'Предыдущий период загружается на сервере. Текущие данные доступны.'
        : comparison?.status==='needs_preparation'?'Для сравнения нужно подготовить ежедневные данные предыдущего периода.'
          : comparison?.error?'Сравнение недоступно: '+comparison.error:'';
    if(marketplace==='ozon')el('dailyPrepareComparison').hidden=true;
    if(marketplace==='ozon' && comparison?.status!=='ready')el('dailyComparisonInfo').textContent=comparison?.error||`Для сравнения загрузите отчёт Ozon за ${comparison?.month||'предыдущий месяц'}.`;
    const updated=result.updated_at?new Date(result.updated_at).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Moscow'}):'';
    status(result.refresh_error?'Не удалось обновить данные: '+result.refresh_error+'. Показана предыдущая готовая выгрузка.':result.refreshing?'Обновление идёт в фоне. Пока показана предыдущая готовая выгрузка.':`По данным ${marketplace==='ozon'?'отчёта Ozon':'WB'}${updated?' от '+updated+' (МСК)':''}. ${result.period.dateFrom.slice(0,7)===currentMonth()?'Текущий месяц предварительный.':''}`,!!result.refresh_error);
    if(result.media_estimated || result.comparison?.media_estimated)el('dailyStatus').textContent+=' Расчёт или сравнение предварительные: расходы WB Media временно приняты за 0 ₽.';
    el('dailyRows').innerHTML=result.days.map(row=>`<tr><th scope="row"><button type="button" data-daily-date="${row.date}" aria-pressed="false">${safe(dateLabel(row.date))}</button></th><td data-label="Продажи">${safe(money(row.sales))}</td><td data-label="Учтённые расходы">${safe(money(row.net_profit==null||row.sales==null?null:Number(row.sales)-Number(row.net_profit)))}</td><td data-label="Чистая прибыль" data-tone="${tone(row.net_profit)}">${safe(money(row.net_profit))}<small class="daily-row-change">${changeMarkup(row.previous_day?.change)}</small></td></tr>`).join('');
    if(result.unallocated) {
      el('dailyUnallocated').hidden=false;
      el('dailyUnallocated').innerHTML=`<p>${safe(result.unallocated_notice||'В итоге есть операции без даты внутри периода: '+money(result.unallocated.net_profit)+' чистой прибыли. Они не нанесены на график.')}</p><button type="button" class="ghost small" data-unallocated>Посмотреть расходы</button>`;
    }
    selected=result.days.some(d=>d.date===selected)?selected:[...result.days].reverse().find(d=>d.rows)?.date || result.days[result.days.length-1].date;
    drawChart();selectDay(selected);
  }
  function schedule() {
    clearTimeout(timer);
    if(active && !document.hidden && (data?.refreshing || data?.status==='loading' || data?.comparison?.refreshing || data?.comparison?.status==='loading'))timer=setTimeout(()=>load(false,true),30000);
  }
  async function load(refresh=false,background=false,comparisonMonth=null) {
    if(!active || !context?.allowed || busy)return;
    if(marketplace==='ozon' && !availableMonths?.length){el('dailyRefresh').textContent=availableMonths?'Загрузить отчёт':'Обновить расчёт';status(availableMonths?'Загрузите отчёт по начислениям Ozon в разделе «Отчёты».':'Читаем периоды Ozon…');return;}
    const ownEpoch=epoch,ownTicket=++ticket,month=el('dailyMonth').value;
    busy=true;el('dailyRangeToggle').disabled=true;el('secDailyAnalytics').setAttribute('aria-busy','true');el('dailyRefresh').disabled=true;
    if(!background){reset();status(refresh||comparisonMonth?'Ставим обновление в очередь сервера…':'Загружаем ежедневную аналитику…');}
    try {
      if(marketplace!=='ozon' && (refresh || comparisonMonth)){
        const requested=comparisonMonth?(Array.isArray(comparisonMonth)?comparisonMonth:[comparisonMonth]):rangePicker?window.WBDayRange.months(el('dailyFrom').value,el('dailyTo').value):[month];
        for(const item of requested){if(ownEpoch!==epoch||ownTicket!==ticket)return;await window.WBApi.cabinet('daily_start',item);}
      }
      if(ownEpoch!==epoch || ownTicket!==ticket)return;
      const ownMarket=marketplace;
      const result=rangePicker?await window.WBDayRange.load({from:el('dailyFrom').value,to:el('dailyTo').value,min:el('dailyFrom').min,marketplace:ownMarket,defaultCoverage:defaultRange,isCurrent:()=>ownEpoch===epoch&&ownTicket===ticket,read:m=>window.WBApi.cabinet('daily',m,false,ownMarket==='ozon'?{marketplace:'ozon'}:{})}):await window.WBApi.cabinet('daily',month,false,marketplace==='ozon'?{marketplace:'ozon'}:{});
      if(ownEpoch!==epoch || ownTicket!==ticket)return;
      if(!result)return;
      if(rangePicker&&defaultRange&&result.status==='ready'){el('dailyFrom').value=result.period.dateFrom;el('dailyTo').value=result.period.dateTo;rangePicker.sync();}
      busy=false;render(result);
    } catch(error) {
      if(ownEpoch!==epoch || ownTicket!==ticket)return;
      reset();status(error.message || 'Не удалось загрузить аналитику. Повторите попытку.',true);
      el('dailyRefresh').textContent='Повторить загрузку';
    } finally {
      if(ownEpoch===epoch && ownTicket===ticket){busy=false;el('dailyRangeToggle').disabled=false;el('secDailyAnalytics').setAttribute('aria-busy','false');el('dailyRefresh').disabled=!!(data?.refreshing || data?.status==='loading');schedule();}
    }
  }
  function setContext(next) {
    const enabled=!next.stockOnly && allowed(next.userId,next.shopId);
    const onlyCharts=!enabled && !next.stockOnly && !!next.userId && next.chartsAllowed===true &&
      window.WBCharts?.allowed(next.shopId,'wildberries')===true;
    const scope=onlyCharts?'wildberries':next.marketplace||marketplace;
    const changed=context?.shopId!==next.shopId || context?.userId!==next.userId || context?.allowed!==enabled || scope!==marketplace;
    marketplace=scope;
    if(marketplace==='ozon')el('dailyRefresh').textContent='Обновить расчёт';
    context={...next,allowed:enabled,onlyCharts,marketplace};
    const link=el('dailyAnalyticsLink'),label=link.querySelector?.('span');
    link.hidden=!enabled&&!onlyCharts;
    if(label)label.textContent=onlyCharts?'Конструктор графиков':'Углублённая аналитика';
    el('secDailyAnalytics').setAttribute('data-charts-only',String(onlyCharts));
    if(changed){monthRequest++;availableMonths=null;availablePeriods=null;epoch++;ticket++;busy=false;reset();fillMonths();}
    if(el('advancedScope'))for(const b of el('advancedScope').querySelectorAll('button')){const on=b.dataset.advancedScope===marketplace;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));}
    if(el('advancedOzonHelp'))el('advancedOzonHelp').hidden=marketplace!=='ozon';
    if(el('advancedWbMethod'))el('advancedWbMethod').hidden=onlyCharts||marketplace==='ozon';
    const canChart=onlyCharts||(enabled&&next.chartsAllowed!==false&&!!window.WBCharts?.allowed(next.shopId,marketplace));
    if(onlyCharts)showPane('charts');
    if(el('chartsTab'))el('chartsTab').hidden=!canChart;
    if(!canChart&&subview==='charts')showPane('daily');
    window.WBCharts?.setContext({...next,marketplace,active:canChart&&next.active===true&&subview==='charts'});
    const wasActive=active;
    viewActive=next.active===true;
    window.WBUnit?.setContext({...next,marketplace,months:availableMonths,monthPeriods:availablePeriods,active:enabled && viewActive && subview==='unit'});
    active=enabled && viewActive && subview==='daily';
    if(enabled && marketplace==='ozon' && changed){
      const own=monthRequest;
      window.WBApi.cabinet('ozon_months',null,false,{marketplace:'ozon'}).then(result=>{
        if(own!==monthRequest || !context?.allowed)return;
        availableMonths=result.months;availablePeriods=result.periods||null;fillMonths();
        window.WBUnit?.setContext({...context,marketplace,months:availableMonths,monthPeriods:availablePeriods,active:viewActive&&subview==='unit'});
        if(active)load();
      }).catch(error=>{if(own===monthRequest){status(error.message,true);if(subview==='unit')el('unitStatus').textContent=error.message+' Нажмите «Показать», чтобы повторить.';}});
    }

    if(!active){rangePicker?.close(false);clearTimeout(timer);if(wasActive){epoch++;busy=false;reset();}return;}
    if(changed || !wasActive)load();
  }
  if(window.WBDateRange&&window.WBDayRange)rangePicker=window.WBDateRange.create({prefix:'dailyRange',from:el('dailyFrom'),to:el('dailyTo'),trigger:el('dailyRangeToggle'),onApply:()=>{defaultRange=false;epoch++;busy=false;reset();load();}});
  el('dailyMonth').addEventListener('change',()=>{defaultRange=true;epoch++;busy=false;reset();load();});
  el('dailyRefresh').addEventListener('click',()=>{if(marketplace==='ozon' && availableMonths===null){window.WBDaily.reload();return;}if(marketplace==='ozon' && data?.status!=='ready'){document.dispatchEvent(new CustomEvent('open-ozon-report'));return;}load(marketplace!=='ozon' && ['needs_preparation','ready'].includes(data?.status));});
  el('dailyPrepareComparison').addEventListener('click',()=>{if(data?.comparison?.pending?.length)load(false,false,data.comparison.pending.filter(p=>p.status!=='loading').map(p=>p.month));else if(data?.comparison?.month)load(false,false,data.comparison.month);});
  el('dailyMode').addEventListener('click',event=>{
    const button=event.target.closest('[data-daily-mode]');if(!button)return;
    mode=button.dataset.dailyMode;
    for(const node of el('dailyMode').querySelectorAll('button')){const on=node===button;node.classList.toggle('active',on);node.setAttribute('aria-pressed',String(on));}
    drawChart();
  });
  el('dailyRows').addEventListener('click',event=>{const button=event.target.closest('[data-daily-date]');if(button)selectDay(button.dataset.dailyDate,true);});
  el('dailyUnallocated').addEventListener('click',event=>{if(event.target.closest('[data-unallocated]'))selectDay('unallocated');});
  el('dailyChartStyle').addEventListener('click',event=>{const button=event.target.closest('[data-daily-style]');if(!button)return;style=button.dataset.dailyStyle;for(const node of el('dailyChartStyle').querySelectorAll('button')){const on=node===button;node.classList.toggle('active',on);node.setAttribute('aria-pressed',String(on));}drawChart();});
  window.addEventListener('seller:themechange',drawChart);
  document.addEventListener('visibilitychange',()=>{clearTimeout(timer);if(!document.hidden && active && (data?.refreshing || data?.status==='loading' || data?.comparison?.refreshing || data?.comparison?.status==='loading'))load(false,true);});
  function showPane(value){
    subview=value;
    for(const button of el('advancedTabs').querySelectorAll('[role=tab]')){const on=button.dataset.advancedTab===value;button.setAttribute('aria-selected',String(on));button.tabIndex=on?0:-1;}
    el('dailyPane').hidden=value!=='daily';el('unitPane').hidden=value!=='unit';
    if(el('chartsPane'))el('chartsPane').hidden=value!=='charts';
  }
  function selectSection(value){
    if(!context?.allowed)return;
    if(value==='charts'&&el('chartsTab')?.hidden)return;
    showPane(value);
    if(context)setContext({...context,active:viewActive});
  }
  el('advancedTabs').addEventListener('click',event=>{const button=event.target.closest('[data-advanced-tab]');if(button)selectSection(button.dataset.advancedTab);});
  el('advancedTabs').addEventListener('keydown',event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();const tabs=[...el('advancedTabs').querySelectorAll('[role=tab]')].filter(tab=>!tab.hidden);
    const pos=tabs.findIndex(tab=>tab.dataset.advancedTab===subview);
    const tab=event.key==='Home'?tabs[0]:event.key==='End'?tabs.at(-1):tabs[(pos+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length];
    selectSection(tab.dataset.advancedTab);tab.focus();});
  el('advancedScope')?.addEventListener('click',event=>{const b=event.target.closest('[data-advanced-scope]');if(b && b.dataset.advancedScope!==marketplace && context)setContext({...context,marketplace:b.dataset.advancedScope});});
  document.addEventListener('ozon-analytics-changed',event=>{if(context?.shopId===event.detail?.shopId && marketplace==='ozon'){availableMonths=null;context={...context,allowed:false};setContext({...context,allowed:true});}});
  el('advancedOzonHelp')?.querySelector?.('a')?.addEventListener('click',event=>{event.preventDefault();document.dispatchEvent(new CustomEvent('open-ozon-report'));});
  window.WBDaily={allowed,setContext,reload:()=>{if(marketplace==='ozon'&&availableMonths===null&&context){context={...context,allowed:false};setContext({...context,active:viewActive});return;}if(active){epoch++;busy=false;reset();load();}},get active(){return active;}};
})();
