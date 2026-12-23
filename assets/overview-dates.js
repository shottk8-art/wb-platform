(function(root){
  'use strict';
  const el=id=>document.getElementById(id),n=v=>v==null?null:Number(v);
  let active=false,picker=null,reload=()=>{},changed=()=>{},cache=new Map();
  const label=period=>[period.dateFrom,period.dateTo].map(d=>d.split('-').reverse().join('.')).join(' — ');
  function derived(month){
    const t=month.total,fee=key=>n(t.expenses.find(e=>e.key===key)?.amount??0);
    const skuRows=(month.products||[]).map(p=>({article:p.article,name:p.name||p.article,bought_qty:p.quantity,revenue:n(p.sales),cost_price:n(p.cost_price),total_cost:n(p.cogs),profit:p.sales==null||p.cogs==null?null:Math.round((n(p.sales)-n(p.cogs))*100)/100,abc:'C'}));
    const rep={sales_amount:n(t.sales),bought_qty:t.quantity,transfer_total:n(t.payout),orders_amount:n(t.orders_amount),ads_spend:n(t.internal_ads),ads_promo_spend:n(t.promo),wb_media_spend:n(t.media_ads),operational_expenses:n(t.operating),external_promotion_expenses:n(t.external)};
    const ads=[rep.ads_spend,rep.wb_media_spend,rep.external_promotion_expenses].some(v=>v==null)?null:rep.ads_spend+rep.wb_media_spend+rep.external_promotion_expenses;
    return {rep,skuRows,commission:fee('commission'),cogs:n(t.cogs),tax:n(t.tax),netProfit:n(t.net_profit),payout:n(t.payout),ads:rep.ads_spend==null||rep.wb_media_spend==null?null:rep.ads_spend+rep.wb_media_spend,
      manualExpenses:rep.operational_expenses==null||rep.external_promotion_expenses==null?null:rep.operational_expenses+rep.external_promotion_expenses,
      expenses:t.expenses.map(e=>[e.label,n(e.amount)]),isApi:true,mediaEstimated:month.media_estimated,
      missing:month.notes||[],missingCosts:[...new Set((month.days||[]).flatMap(d=>d.missing_costs||[]))],
      rates:{drrOrders:ads!=null&&rep.orders_amount>0?ads/rep.orders_amount*100:null,drrSales:ads!=null&&rep.sales_amount>0?ads/rep.sales_amount*100:null}};
  }
  function aggregate(months){return root.WBRange.aggregate(months.map(m=>({marketplace:m.marketplace,derived:derived(m)})));}
  function trend(months){
    const byDate=new Map();
    for(const month of months)for(const day of month.days){if(!byDate.has(day.date))byDate.set(day.date,[]);byDate.get(day.date).push({...month,total:day,days:[day],products:[]});}
    return [...byDate].sort(([a],[b])=>a.localeCompare(b)).map(([date,entries])=>{
      const day=aggregate(entries),ads=[day.rep.ads_spend,day.rep.wb_media_spend,day.rep.external_promotion_expenses];
      return {...root.WBRange.trendPoint({date,year:+date.slice(0,4),month:+date.slice(5,7)},day),
        adTotal:ads.every(Number.isFinite)?ads.reduce((a,b)=>a+b,0):null,
        note:[...new Set(entries.map(e=>e.total.note).filter(Boolean))].join(' ')};
    });
  }
  function normalize(result){
    if(result.current.status!=='ready')return {ready:false,pending:result.current.pending,period:result.period};
    const months=result.current.months,before=result.previous.status==='ready'?result.previous.months:null,points=trend(months),previousPoints=before?trend(before):[];
    const previousByDate=new Map(previousPoints.map(p=>[p.date,p])),from=result.period.dateFrom,to=result.period.dateTo,calendar=from.slice(0,7)===to.slice(0,7)||from.endsWith('-01')&&to===root.WBDayRange.last(root.WBDayRange.serial(to)),shift=root.WBDayRange.serial(to)-root.WBDayRange.serial(from)+1;
    points.forEach((p,i)=>{let key=root.WBDayRange.add(result.previous.period.dateFrom,i);if(calendar){const m=root.WBDayRange.serial(p.date)-shift;key=root.WBDayRange.first(m).slice(0,8)+p.date.slice(-2);if(!root.WBDayRange.valid(key))key='';}p.previous=previousByDate.get(key)||null;});
    const currentDerived=aggregate(months),priorDerived=before?aggregate(before):null,productsReady=months.every(m=>Array.isArray(m.products));
    if(!productsReady)currentDerived.skuRows=[];
    if(priorDerived&&before.some(m=>!Array.isArray(m.products)))priorDerived.skuRows=[];
    return {ready:true,derived:currentDerived,previous:priorDerived,trend:points,period:result.period,comparison:result.previous.period,productsReady,
      notes:[...new Set(months.flatMap(m=>m.notes||[]))]};
  }
  function sync(periods){
    if(!picker)return;const values=periods.map(p=>`${p.year}-${String(p.month).padStart(2,'0')}`).sort();
    const bounds=root.WBDayRange.bounds(values),from=el('overviewFrom'),to=el('overviewTo');
    from.min=to.min=bounds.min;from.max=to.max=bounds.max;
    if(!root.WBDayRange.valid(from.value)||from.value<from.min||to.value>to.max){const current=el('periodSelect').value.split('-').map(Number);const month=current[0]?`${current[0]}-${String(current[1]).padStart(2,'0')}`:bounds.max.slice(0,7);from.value=month+'-01';to.value=[root.WBDayRange.last(root.WBDayRange.serial(month)),bounds.max].sort()[0];}
    picker.sync();el('overviewRangeToggle').disabled=!values.length;
  }
  function reset(){active=false;picker?.close(false);el('overviewDateSelection').hidden=true;document.querySelector('.period-selection').hidden=false;el('periodModeDates').classList.remove('active');el('periodModeDates').setAttribute('aria-pressed','false');}
  function wire(onReload,onChanged){
    reload=onReload;changed=onChanged;
    picker=root.WBDateRange.create({prefix:'overviewRange',from:el('overviewFrom'),to:el('overviewTo'),trigger:el('overviewRangeToggle'),validate:(a,b)=>Date.parse(b)-Date.parse(a)>365*86400000?'Выберите диапазон до одного года':'',onApply:()=>reload()});
    el('periodModeDates').addEventListener('click',()=>{
      if(active)return;root.WBRange.reset();active=true;
      document.querySelector('.period-selection').hidden=true;el('overviewDateSelection').hidden=false;
      el('periodModeMonth').classList.remove('active');el('periodModeMonth').setAttribute('aria-pressed','false');
      el('periodModeDates').classList.add('active');el('periodModeDates').setAttribute('aria-pressed','true');changed();reload();
    });
  }
  async function load({shop,scope,api,userId,isCurrent}){
    const from=el('overviewFrom').value,to=el('overviewTo').value;
    const key=[userId,shop.id,scope,api,from,to].join(':'),now=Date.now();
    if(!cache.has(key)||now-cache.get(key).time>60000){if(cache.size>=8)cache.delete(cache.keys().next().value);cache.set(key,{time:now,promise:root.WBApi.cabinet('overview_dates',from.slice(0,7),false,{from,to,marketplace:scope,source:api?'api':'files'})});}
    let result;try{result=await cache.get(key).promise;}catch(e){cache.delete(key);throw e;}
    if(result.current.status!=='ready')cache.delete(key);
    return isCurrent()?normalize(result):null;
  }
  function interaction(rows,key,metric){
    const value=r=>root.WBDashboard.trendMetricValue(r,key),values=rows.map(value),known=values.filter(v=>v!=null),money=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:1});
    const formatDate=d=>new Date(d+'T00:00:00Z').toLocaleDateString('ru-RU',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
    let summary=values.every(v=>v!=null)?values.reduce((a,b)=>a+b,0):null;
    if(metric.unit==='%'){const numerator=key==='profitability'?'profit':null,base=key==='drrOrders'?'orders':'sales',bases=rows.map(r=>r[base]);summary=bases.every(b=>b!=null)&&bases.reduce((a,b)=>a+b,0)>0&&(numerator?rows.every(r=>r.profit!=null):values.every(v=>v!=null))?(numerator?rows.reduce((a,r)=>a+r.profit,0)*100:rows.reduce((a,r,i)=>a+values[i]*r[base],0))/bases.reduce((a,b)=>a+b,0):null;}
    if(key==='drrOrders'&&rows.every(r=>Number.isFinite(r.orders)&&Number.isFinite(r.adTotal))){
      const orders=rows.reduce((s,r)=>s+r.orders,0);
      summary=orders>0?rows.reduce((s,r)=>s+r.adTotal,0)*100/orders:null;
    }
    return {rows,values,metric,metricKey:key,initial:Math.max(0,values.findLastIndex(v=>v!=null)),selected:rows.at(-1)?.date,axisLabel:'Дни графика: используйте стрелки',
      labels:rows.map((r,i)=>i===0||i===rows.length-1||i%Math.max(3,Math.ceil(rows.length/8))===0?r.date.slice(8)+'.'+r.date.slice(5,7):''),shortLabels:rows.map(r=>r.date.slice(8)+'.'+r.date.slice(5,7)),
      summary,summaryText:rows.length+' дн.',summaryTitle:rows.length?formatDate(rows[0].date)+' — '+formatDate(rows.at(-1).date):'',average:metric.unit==='%'?summary:known.length?known.reduce((a,b)=>a+b,0)/known.length:null,
      detail(i){const row=rows[i],now=values[i],previous=row.previous?value(row.previous):null,delta=now==null||previous==null||metric.unit!=='%'&&previous===0?null:metric.unit==='%'?now-previous:(now-previous)/Math.abs(previous)*100;
        const inverse=['internalAds','mediaAds','drrOrders','drrSales'].includes(key);
        return {month:formatDate(row.date),value:now,secondary:previous,secondaryLabel:'Предыдущий период',secondaryUnit:metric.unit,comparisonLabel:row.previous?'К '+formatDate(row.previous.date):'К предыдущему периоду',delta,deltaText:delta==null?'—':(delta>0?'+':'')+money.format(delta)+(metric.unit==='%'?' п.п.':'%'),sentiment:delta==null||delta===0||key==='promo'?'neutral':(delta>0)!==inverse?'up':'down',note:row.note|| (now==null&&key==='drrOrders'?'Для расчёта нужны расходы на рекламу и ненулевая сумма заказов за день.':null)};}}
  }
  root.WBOverviewDates={wire,sync,reset,load,label,normalize,derived,interaction,invalidate:()=>{cache=new Map();},get active(){return active;}};
})(typeof window==='undefined'?globalThis:window);
