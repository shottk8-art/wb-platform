// Presentation only: every visual is derived from the current stock snapshot.
(function(root){
 'use strict';
 const STATES=['out','low','ok','unknown'];
 const LABELS={out:'Нет в наличии',low:'Нужно пополнить',ok:'Запаса хватает',unknown:'Нет прогноза'};
 const geography=typeof module==='object'&&module.exports?require('./stock-geography.js'):root.WBStockGeography;
 const {isGrouped}=geography;
 function state(p){return p.quantity==null?'unknown':p.quantity===0?'out':STATES.includes(p.status)?p.status:'unknown';}
 function summarize(logistics){
  if(!logistics||!Array.isArray(logistics.locations))return null;
  const all=logistics.locations,tracked=all.filter(p=>p.tracked&&!p.excluded&&!p.missing),counts={out:0,low:0,ok:0,unknown:0},groups=new Map();
  for(const w of logistics.warehouses||[])if(w.tracked&&!w.missing)groups.set(w.id,{id:w.id,name:w.name,kind:w.kind,scope:w.scope||'warehouse',counts:{out:0,low:0,ok:0,unknown:0},total:0,quantity:0,days:null});
  for(const p of tracked){const s=state(p);counts[s]++;
   if(!groups.has(p.id))groups.set(p.id,{id:p.id,name:p.warehouse||p.id,kind:p.kind,scope:p.scope||'warehouse',counts:{out:0,low:0,ok:0,unknown:0},total:0,quantity:0,days:null});
   const w=groups.get(p.id);w.counts[s]++;w.total++;w.quantity=w.quantity==null||p.quantity==null?null:w.quantity+p.quantity;
   if(Number.isFinite(p.days_left)&&p.days_left>=0&&(w.days==null||p.days_left<w.days)){w.days=p.days_left;w.daysEstimated=p.forecast_basis==='stock_change';}
  }
  const warehouses=[...groups.values()].map(w=>({...w,attention:w.counts.out+w.counts.low})).sort((a,b)=>b.counts.out-a.counts.out||b.counts.low-a.counts.low||(a.days??Infinity)-(b.days??Infinity)||a.name.localeCompare(b.name,'ru'));
  const noOrders=tracked.filter(p=>p.forecast_basis!=='stock_change'&&state(p)==='unknown'&&p.quantity!=null&&p.daily_orders===0&&logistics.demand?.[p.kind==='seller'?'seller':'wb']===true).length;
  const estimated=tracked.filter(p=>p.forecast_basis==='stock_change').length,collecting=tracked.filter(p=>p.forecast_basis==='stock_change'&&state(p)==='unknown').length;
  return {counts,noOrders,estimated,collecting,unavailable:counts.unknown-noOrders-collecting,demandDays:logistics.demand?.days||28,total:tracked.length,products:new Set(tracked.map(p=>p.nm_id)).size,attention:counts.out+counts.low,
   riskWarehouses:warehouses.filter(w=>w.attention).length,zeroWarehouses:warehouses.filter(w=>w.counts.out).length,
   quantity:tracked.some(p=>p.quantity==null)?null:tracked.reduce((n,p)=>n+p.quantity,0),warehouses,
   tone:counts.out?'out':counts.low?'low':counts.unknown?'unknown':tracked.length?'ok':'empty'};
 }
 if(typeof module==='object'&&module.exports)module.exports={summarize,state,STATES,isGrouped};
 if(!root.document)return;
 const safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const num=v=>v==null?'—':Number(v).toLocaleString('ru-RU');
 const stamp=v=>v?new Date(v).toLocaleString('ru-RU',{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'}):'—';
 const icon='<svg class="icon icon-sm" aria-hidden="true"><use href="#icon-chevron"/></svg>';
 function create({onFilter,onHelp,onRetry}){
  const doc=root.document,el=id=>doc.getElementById(id),reduced=root.matchMedia('(prefers-reduced-motion: reduce)');
  if(!el('stockVisuals'))return {render(){},reset(){},setContext(){},setSelection(){},loading(){}};
  let context={enabled:false,active:false,overview:false},result=null,model=null,expanded=false,districtStates=new Map(),fingerprint='',animated='',selection={segment:'attention',warehouse:'all'},motions=[];
  const tooltip=doc.createElement('div');tooltip.className='stock-chart-tooltip';tooltip.id='stockChartTooltip';tooltip.setAttribute('role','tooltip');tooltip.hidden=true;doc.body.appendChild(tooltip);
  function stop(){for(const a of motions)a.cancel();motions=[];}
  function hideTip(){tooltip.hidden=true;tooltip.replaceChildren();for(const row of el('stockWarehouseChart').querySelectorAll('[aria-describedby]'))row.removeAttribute('aria-describedby');}
  function resetRing(){for(const arc of el('stockRingSegments').children)arc.classList.remove('is-emphasized','is-muted');el('stockRingValue').textContent=num(model?.total);el('stockRingLabel').textContent='позиций';for(const b of el('stockHealthLegend').children)b.classList.remove('is-highlighted');}
  function ringFocus(key){if(!model)return;for(const arc of el('stockRingSegments').children){arc.classList.toggle('is-emphasized',arc.dataset.stockState===key);arc.classList.toggle('is-muted',arc.dataset.stockState!==key);}for(const b of el('stockHealthLegend').children)b.classList.toggle('is-highlighted',b.dataset.stockState===key);el('stockRingValue').textContent=num(model.counts[key]);el('stockRingLabel').textContent=LABELS[key];}
  function showTip(row){
   if(!model||!context.enabled)return;const w=model.warehouses.find(w=>w.id===row.dataset.stockWarehouseChart);if(!w)return;
   tooltip.innerHTML=`<strong>${safe(w.name)}</strong><dl><div><dt>Доступно, шт.</dt><dd>${num(w.quantity)}</dd></div>${STATES.map(key=>`<div><dt><i data-stock-color="${key}"></i>${LABELS[key]}</dt><dd>${num(w.counts[key])}</dd></div>`).join('')}${w.days!=null?`<div><dt>Ближайшее окончание${w.daysEstimated?' · оценка':''}</dt><dd>${w.daysEstimated?'≈ ':''}${w.days<1?'< 1 дня':w.days.toLocaleString('ru-RU',{maximumFractionDigits:1})+' дн.'}</dd></div>`:''}</dl>`;
   tooltip.hidden=false;row.setAttribute('aria-describedby',tooltip.id);
   const r=row.getBoundingClientRect(),t=tooltip.getBoundingClientRect();tooltip.style.left=Math.max(12,Math.min(root.innerWidth-t.width-12,r.left+r.width/2-t.width/2))+'px';tooltip.style.top=Math.max(12,Math.min(root.innerHeight-t.height-12,r.top>=t.height+20?r.top-t.height-8:r.bottom+8))+'px';
  }
  function animate(){
   if(!context.active||!model||!model.total||reduced.matches||doc.hidden||animated===fingerprint)return;
   stop();animated=fingerprint;
   // One bounded reveal, on data change only. Final geometry is visible without animation.
   for(const bar of el('stockWarehouseChart').querySelectorAll('.stock-warehouse-stack')){const a=bar.animate?.([{transform:'scaleX(.05)',opacity:.6},{transform:'scaleX(1)',opacity:1}],{duration:650,easing:'cubic-bezier(.16,1,.3,1)'});if(a)motions.push(a);}
  }
  function drawWarehouses(){
   const groups=geography.group(model.warehouses),concrete=model.warehouses.filter(w=>!isGrouped(w));
   const bars=list=>list.map(w=>`<button type="button" class="stock-warehouse-bar" data-stock-warehouse-chart="${safe(w.id)}" aria-pressed="${selection.warehouse===w.id}" aria-label="${safe(w.name)}. ${w.attention} из ${w.total} позиций требуют пополнения. Показать товары"><span class="stock-warehouse-name"><strong>${safe(geography.displayName(w))}</strong><small>${safe(geography.locationLabel(w))}</small></span><span class="stock-warehouse-stack" aria-hidden="true">${STATES.filter(key=>w.counts[key]>0).map(key=>`<i data-stock-color="${key}" style="width:${100*w.counts[key]/w.total}%"></i>`).join('')}</span><span class="stock-warehouse-risk" data-stock-color="${w.counts.out?'out':w.counts.low?'low':'unknown'}"><strong>${w.attention}</strong><small>из ${w.total}</small></span></button>`).join('');
   el('stockWarehouseChart').innerHTML=groups.map((g,i)=>{
    const quantity=g.items.some(w=>w.quantity==null)?null:g.items.reduce((n,w)=>n+w.quantity,0),attention=g.items.reduce((n,w)=>n+w.attention,0),out=g.items.some(w=>w.counts.out);
    const open=districtStates.has(g.key)?districtStates.get(g.key):expanded||i===0||g.items.some(w=>w.id===selection.warehouse);
    return `<details class="stock-district" data-stock-district-chart="${safe(g.key)}" ${open?'open':''}><summary><span><strong>${safe(g.title)}</strong><small>${num(quantity)} шт.</small></span><span class="stock-district-signal" data-stock-color="${out?'out':attention?'low':'ok'}">${attention?'Пополнить: '+num(attention):''}</span>${icon}</summary><div>${bars(g.concrete)}${g.unallocated.length?`<div class="stock-district-unallocated"><p>WB указал только группу складов. Остаток учтён один раз, без распределения по конкретным складам.</p>${bars(g.unallocated)}</div>`:''}</div></details>`;
   }).join('')||'<p class="stock-graph-empty">Выберите склады в «Склады и сроки», чтобы видеть их состояние.</p>';
   el('stockWarehouseChartCaption').textContent=groups.length?`Групп: ${num(groups.length)} · конкретных складов: ${num(concrete.length)}`:'';
   el('stockChartExpand').hidden=groups.length<=1;el('stockChartExpand').textContent=expanded?'Свернуть группы':'Развернуть все';el('stockChartExpand').setAttribute('aria-expanded',String(expanded));
  }
  function drawRing(){
   const circumference=2*Math.PI*70;let offset=0;
   el('stockRingSegments').innerHTML=STATES.filter(key=>model.counts[key]>0).map(key=>{const length=circumference*model.counts[key]/model.total,gap=Math.min(3,length*.16),html=`<circle cx="90" cy="90" r="70" data-stock-state="${key}" data-stock-color="${key}" stroke-dasharray="${length-gap} ${circumference-length+gap}" stroke-dashoffset="${-offset-gap/2}"/>`;offset+=length;return html;}).join('');
   el('stockHealthLegend').innerHTML=STATES.map(key=>`<button type="button" data-stock-state="${key}" aria-controls="stockRows" aria-pressed="false"><i data-stock-color="${key}"></i><span>${LABELS[key]}</span><strong>${num(model.counts[key])}</strong></button>`).join('');resetRing();
   el('stockHealthCaption').textContent=`Товаров: ${num(model.products)} · позиций на складах: ${num(model.total)}${model.estimated?' · оценка по изменению остатков':''}`;
   el('stockForecastNotice').textContent=model.counts.unknown?[model.collecting?`Наблюдаем изменения остатков: ${num(model.collecting)}`:'',model.noOrders?`Без заказов за ${model.demandDays} дней: ${num(model.noOrders)}.`:'',model.unavailable?`Недостаточно данных: ${num(model.unavailable)}.`:'','Нажмите «Нет прогноза», чтобы увидеть причины.'].filter(Boolean).join(' '):model.total?'Одна позиция — один товар на одном складе. Нажмите на состояние, чтобы открыть список.':'Данные появятся после выбора складов и загрузки остатков.';
  }
  function overview(){
   const visible=context.enabled&&context.overview&&(!!model||['loading','error'].includes(result?.status));el('secStockOverview').hidden=!visible;
   if(!visible)return;
   const failed=!model&&result?.status==='error',button=el('stockOverviewNotice');button.disabled=!model&&!failed;button.dataset.stockTone=model?.tone||(failed?'unknown':'loading');el('stockOverviewActionLabel').textContent=failed?'Повторить':'Остатки';
   el('stockOverviewTitle').textContent=!model?(failed?'Не удалось проверить остатки WB':'Проверяем остатки WB'):model.attention?`Нужно пополнить: ${num(model.attention)} позиций на ${num(model.riskWarehouses)} ${model.warehouses.some(w=>isGrouped(w)&&w.attention)?'складах и группах':'складах'}`:model.counts.unknown?`Нет прогноза: ${num(model.counts.unknown)} позиций`:model.total?'По отслеживаемым складам дефицита нет':'Выберите склады для контроля запасов';
   el('stockOverviewText').textContent=!model?(failed?'Данные не получены. Нажмите, чтобы повторить загрузку.':'Сигнал о дефиците появится после загрузки.'):`Остатки WB на ${stamp(result.fetched_at)}${result.stale?' · снимок устарел':result.readFailed?' · обновление не удалось':''} · независимо от выбранного месяца${model.estimated?' · оценка по изменению остатков':''}`;
  }
  function render(next){
   result=next;model=summarize(next?.inventory?.logistics);
   if(!context.enabled){overview();return;}
   if(model){
    const signature=JSON.stringify([model,result.fetched_at,result.stale,result.readFailed]);
    if(signature!==fingerprint){stop();fingerprint=signature;hideTip();
     el('stockRiskCard').dataset.stockTone=model.tone;
     el('stockRiskState').textContent=model.tone==='out'?'Есть обнуления':model.tone==='low'?'Пора пополнить':model.tone==='unknown'?'Нужна проверка':model.tone==='ok'?'Без дефицита':'Нет данных';
     el('stockRiskCaption').textContent=model.attention?`${num(model.counts.out)} закончились · ${num(model.counts.low)} заканчиваются`:(model.counts.unknown?'Есть позиции без прогноза':'На отслеживаемых складах');
     el('stockZeroCaption').textContent=`На ${num(model.zeroWarehouses)} ${model.warehouses.some(w=>isGrouped(w)&&w.counts.out)?'складах и группах':'складах'} · позиции с нулевым остатком`;
     el('stockUnknownCaption').textContent=model.counts.unknown?[model.collecting?`Наблюдаем изменения остатков: ${num(model.collecting)}`:'',model.noOrders?`Без заказов: ${num(model.noOrders)}`:'',model.unavailable?`Нет данных: ${num(model.unavailable)}`:''].filter(Boolean).join(' · '):'Позиции без расчёта срока';
     for(const [id,value] of [['stockLow',model.attention],['stockTotal',model.quantity],['stockOut',model.counts.out],['stockUnknown',model.counts.unknown],['stockWarehouses',model.warehouses.filter(w=>!isGrouped(w)).length]])el(id).textContent=num(value);
     drawRing();drawWarehouses();
    }
    setSelection(selection);animate();
   }
   overview();
  }
  function setSelection(next){selection=next;for(const button of doc.querySelectorAll('[data-stock-kpi]'))button.setAttribute('aria-pressed',String(button.dataset.stockKpi===next.segment&&next.warehouse==='all'));for(const b of el('stockHealthLegend').children)b.setAttribute('aria-pressed',String(b.dataset.stockState===next.segment));for(const b of el('stockWarehouseChart').querySelectorAll('[data-stock-warehouse-chart]')){const selected=b.dataset.stockWarehouseChart===next.warehouse;b.setAttribute('aria-pressed',String(selected));if(selected){const group=b.closest('[data-stock-district-chart]');if(group){group.open=true;districtStates.set(group.dataset.stockDistrictChart,true);}}}}
  function reset(){stop();hideTip();result=null;model=null;expanded=false;districtStates.clear();fingerprint='';animated='';el('secStockOverview').hidden=true;el('stockRingSegments').replaceChildren();el('stockHealthLegend').replaceChildren();el('stockWarehouseChart').replaceChildren();for(const id of ['stockUnknown','stockRingValue'])el(id).textContent='—';el('stockRiskCard').dataset.stockTone='loading';el('stockRiskState').textContent='Проверяем';}
  function setContext(next){context=next;if(!next.enabled){reset();return;}overview();if(next.active)root.requestAnimationFrame(()=>animate());else{stop();hideTip();}}
  function loading(){if(!model){result={status:'loading'};overview();}}
  for(const b of doc.querySelectorAll('[data-stock-kpi]'))b.addEventListener('click',()=>{if(model&&context.enabled)onFilter({segment:b.dataset.stockKpi,warehouse:'all'});});
  el('stockOverviewNotice').addEventListener('click',()=>{if(!context.enabled)return;if(model)onFilter({segment:model.attention?'attention':model.counts.unknown?'unknown':'all',warehouse:'all'});else if(result?.status==='error')onRetry?.();});
  el('stockChartHelp').addEventListener('click',onHelp);
  el('stockHealthLegend').addEventListener('click',e=>{const b=e.target.closest('[data-stock-state]');if(b&&model)onFilter({segment:b.dataset.stockState,warehouse:'all'});});
  el('stockHealthLegend').addEventListener('pointerover',e=>{const b=e.target.closest('[data-stock-state]');if(b)ringFocus(b.dataset.stockState);});el('stockHealthLegend').addEventListener('focusin',e=>{const b=e.target.closest('[data-stock-state]');if(b)ringFocus(b.dataset.stockState);});
  el('stockHealthLegend').addEventListener('pointerleave',resetRing);el('stockHealthLegend').addEventListener('focusout',e=>{if(!el('stockHealthLegend').contains(e.relatedTarget))resetRing();});
  el('stockHealthRing').addEventListener('pointerover',e=>{const arc=e.target.closest('[data-stock-state]');if(arc)ringFocus(arc.dataset.stockState);});el('stockHealthRing').addEventListener('pointerleave',resetRing);el('stockHealthRing').addEventListener('click',e=>{const arc=e.target.closest('[data-stock-state]');if(arc&&model)onFilter({segment:arc.dataset.stockState,warehouse:'all'});});
  el('stockWarehouseChart').addEventListener('pointerover',e=>{const row=e.target.closest('[data-stock-warehouse-chart]');if(row&&!row.contains(e.relatedTarget))showTip(row);});el('stockWarehouseChart').addEventListener('focusin',e=>{const row=e.target.closest('[data-stock-warehouse-chart]');if(row)showTip(row);});
  el('stockWarehouseChart').addEventListener('pointerleave',hideTip);el('stockWarehouseChart').addEventListener('focusout',e=>{if(!el('stockWarehouseChart').contains(e.relatedTarget))hideTip();});
  el('stockWarehouseChart').addEventListener('click',e=>{const row=e.target.closest('[data-stock-warehouse-chart]');const w=model?.warehouses.find(w=>w.id===row?.dataset.stockWarehouseChart);if(w)onFilter({warehouse:w.id,segment:w.attention?'attention':'all'});});
  el('stockChartExpand').addEventListener('click',()=>{expanded=!expanded;districtStates.clear();hideTip();drawWarehouses();});
  el('stockWarehouseChart').addEventListener('toggle',e=>{if(e.target.matches('[data-stock-district-chart]')){districtStates.set(e.target.dataset.stockDistrictChart,e.target.open);hideTip();}},true);
  doc.addEventListener('keydown',e=>{if(e.key==='Escape'){hideTip();resetRing();}});doc.addEventListener('visibilitychange',()=>{if(doc.hidden){stop();hideTip();resetRing();}});root.addEventListener('resize',hideTip);root.addEventListener('scroll',hideTip,{passive:true});reduced.addEventListener?.('change',()=>{stop();hideTip();});
  return {render,reset,setContext,setSelection,loading};
 }
 root.WBStockDashboard={create,summarize,isGrouped};
})(typeof window==='undefined'?globalThis:window);
