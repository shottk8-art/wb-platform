(function(){
 'use strict';
 const el=id=>document.getElementById(id);if(!el('secStocks'))return;
 const safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const number=(v,d=0)=>v==null?'—':Number(v).toLocaleString('ru-RU',{maximumFractionDigits:d});
 const date=v=>v?new Date(v).toLocaleString('ru-RU',{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'}):'—';
 const estimated=p=>p.forecast_basis==='stock_change';
 const rate=p=>p.daily_rate??(estimated(p)?p.daily_depletion:p.daily_orders);
 const days=p=>p.days_left==null?'—':(estimated(p)?'≈ ':'')+(p.days_left===0?'0 дн.':p.days_left<1?'< 1 дня':number(p.days_left,1)+' дн.');
 const geography=window.WBStockGeography,{isGrouped,locationLabel}=geography;
 const statusNames={ok:'В наличии',low:'Пора пополнить',out:'Нет в наличии',unknown:'Нет данных'};
 const allowed=(user,shop)=>(window.WBAccess?window.WBAccess.allowed(user,'stocks'):user==='bbb002c4-cd7a-490d-b9c0-72aed5424261')&&typeof shop==='string'&&/^[0-9a-f-]{36}$/i.test(shop);
 const dashboard=window.WBStockDashboard?.create({onFilter:openList,onRetry:()=>load(),onHelp:()=>{const panel=el('stockCalculationHelp');panel.open=true;panel.querySelector('summary').focus();panel.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});}});
 let listFocusPending=false,productCatalogue=[],productFilter='all',productLimit=100,groupsExpanded=new Set();
 let context=null,active=false,epoch=0,data=null,busy=false,saving=false,selected=null,segment='attention',timer=null,subscribed=false,dirty=false,viewerLoaded=false,animation=null,draftRevision=null;
 const enabled=()=>allowed(context?.userId,context?.shopId);
 const canRead=()=>enabled()&&window.WBApi?.shopId===context.shopId&&window.WBApi.connected;
 const inv=()=>data?.inventory;
 const logistics=()=>inv()?.logistics;
 // Historical shipment-only placeholders are not current stock positions.
 const rows=()=>(logistics()?.locations||[]).filter(p=>!p.missing);
 const tracked=p=>p.tracked&&!p.excluded;
 const attention=p=>tracked(p)&&(p.status==='low'||p.status==='out');
 const selectedRow=()=>rows().find(p=>p.key===selected);
 const noRecentOrders=p=>!estimated(p)&&p.status==='unknown'&&p.quantity!=null&&p.daily_orders===0&&logistics()?.demand?.[p.kind==='seller'?'seller':'wb']===true;
 function forecastReason(p){
  if(p.status!=='unknown')return '';
  const feed=logistics()?.demand;
  if(p.forecast_reason)return p.forecast_reason;
  if(noRecentOrders(p))return `Нет неотменённых заказов за ${feed.days} полных дней на этом складе. Для расчёта срока запаса нужны заказы товара с этого склада.`;
  return p.quantity==null?'Не получен подтверждённый остаток товара на этом складе.':feed?.[(p.kind==='seller'?'seller':'wb')+'_error']||'История заказов этого склада ещё не получена.';
 }
 const priority=(a,b)=>(a.status==='out'?0:a.status==='low'?1:2)-(b.status==='out'?0:b.status==='low'?1:2)||(a.days_left??Infinity)-(b.days_left??Infinity)||a.name.localeCompare(b.name,'ru');
 function status(text,error=false){el('stockStatus').textContent=text;el('stockStatus').dataset.error=String(error);}
 function closeNotifications(focus=false){el('stockNotifications').hidden=true;el('stockBell').setAttribute('aria-expanded','false');if(focus)el('stockBell').focus();}
 function controls(){
  const disabled=busy||saving||!canRead();el('secStocks').setAttribute('aria-busy',String(busy||saving));
  el('stockRefresh').disabled=disabled;el('stockSaveSettings').disabled=disabled||!dirty||!inv();el('stockResetSettings').hidden=!dirty;el('stockResetSettings').disabled=disabled;
  el('stockSettingsForm').querySelectorAll('input').forEach(x=>x.disabled=saving||busy);
  el('stockConfigureProducts').disabled=!inv();el('stockProductOptions').querySelectorAll('input').forEach(x=>x.disabled=disabled);
  const p=selectedRow();
  el('stockTrackToggle').disabled=disabled||!p;
  el('stockAddViewer').disabled=disabled;el('stockViewerUsername').disabled=disabled;
 }
 function reset(){
  dashboard?.reset();listFocusPending=false;productCatalogue=[];productFilter='all';productLimit=100;groupsExpanded.clear();clearTimeout(timer);animation?.cancel();data=null;busy=false;saving=false;selected=null;dirty=false;draftRevision=null;viewerLoaded=false;segment='attention';
  for(const id of ['stockRows','stockLocations','stockWarehouseRules','stockNotificationList','stockViewers','stockProductOptions'])el(id).replaceChildren();
  for(const id of ['stockActionStatus','stockSettingsStatus','stockViewerStatus','stockDemandPeriod'])el(id).textContent='';
  for(const id of ['stockTotal','stockLow','stockOut','stockUnknown','stockWarehouses'])el(id).textContent='—';
  el('stockResults').hidden=true;el('stockDetail').hidden=true;el('stockWarning').hidden=true;el('stockBellCount').hidden=true;
  el('stockForecastReason').hidden=true;el('stockForecastReason').textContent='';
  el('stockSearch').value='';el('stockWarehouseSearch').value='';el('stockViewerUsername').value='';el('stockSort').value='priority';el('stockWarehouse').innerHTML='<option value="all">Отслеживаемые склады</option>';
  el('stockAlertDays').value='14';el('stockTargetDays').value='30';el('stockSettings').open=false;el('stockViewerSettings').open=false;closeNotifications();
  el('stockProductSearch').value='';el('stockProductSettings').open=false;drawProducts();
 }
 function readProducts(){
  const products=new Map();
  for(const p of [...(inv()?.products||[]),...rows()]){const id=String(p.nm_id);if(/^\d+$/.test(id)&&!products.has(id))products.set(id,{nm_id:id,name:p.name||`Артикул WB ${id}`,article:p.article||id,excluded:!!p.excluded});}
  productCatalogue=[...products.values()].sort((a,b)=>a.name.localeCompare(b.name,'ru')||a.nm_id.localeCompare(b.nm_id));
 }
 function drawProducts(){
  const total=productCatalogue.length,excluded=productCatalogue.filter(p=>p.excluded).length,query=el('stockProductSearch').value.trim().toLocaleLowerCase('ru-RU');
  const list=productCatalogue.filter(p=>(productFilter==='all'||(productFilter==='excluded')===p.excluded)&&(!query||`${p.name} ${p.article} ${p.nm_id}`.toLocaleLowerCase('ru-RU').includes(query)));
  el('stockProductSummary').textContent=inv()?`${number(total-excluded)} из ${number(total)}`:'';
  for(const [key,count] of Object.entries({All:total,Tracked:total-excluded,Excluded:excluded}))el('stockProductCount'+key).textContent=inv()?number(count):'—';
  for(const b of el('stockProductFilters').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.productFilter===productFilter));
  el('stockProductOptions').innerHTML=list.length?list.slice(0,productLimit).map(p=>`<label class="stock-product-option"><input type="checkbox" data-stock-tracking="${safe(p.nm_id)}" ${p.excluded?'':'checked'} ${busy||saving||!canRead()?'disabled':''}><span class="stock-product-option-copy"><strong>${safe(p.name)}</strong><small>${safe(p.article)} · ID WB ${safe(p.nm_id)}</small></span><span class="stock-product-option-state">${p.excluded?'Не отслеживаем':'Отслеживаем'}</span></label>`).join(''):`<p class="stock-product-empty">${!inv()?'Список появится после загрузки остатков.':!total?'В полученных данных пока нет товаров.':query?'Товары не найдены. Попробуйте другое название, артикул или ID WB.':productFilter==='excluded'?'Все товары отслеживаются.': 'Нет отслеживаемых товаров. Откройте «Все» и отметьте нужные.'}</p>`;
  el('stockProductShowing').textContent=inv()&&list.length?`Показано ${number(Math.min(productLimit,list.length))} из ${number(list.length)} товаров`:'';
  el('stockProductMore').hidden=list.length<=productLimit;
 }
 async function changeProduct(input){
  const p=productCatalogue.find(p=>p.nm_id===input.dataset.stockTracking),ticket=epoch,hadFocus=document.activeElement===input;
  if(!p||busy||saving||!canRead()){drawProducts();return;}
  const excluded=!input.checked;
  const ok=await mutate('stocks_tracking',{nm_id:p.nm_id,excluded},excluded?'Товар больше не отслеживается на всех складах магазина. Вернуть его можно в «Товары».':'Товар снова отслеживается на всех складах магазина.');
  if(ticket!==epoch)return;if(!ok)drawProducts();
  if(hadFocus&&el('stockProductSettings').open&&(document.activeElement===input||document.activeElement===document.body))(el('stockProductOptions').querySelector(`[data-stock-tracking="${p.nm_id}"]`)||el('stockProductSearch')).focus();
 }
 function drawNotifications(){
  const items=rows().filter(attention).sort(priority),total=items.length;
  el('stockBellCount').textContent=total>99?'99+':String(total);el('stockBellCount').hidden=!total;
  el('stockBell').setAttribute('aria-label',`Уведомления об остатках: ${total} позиций требуют пополнения`);
  el('stockNotificationInfo').textContent=inv()?`Отслеживаемые склады · ${date(data.fetched_at)}${data.stale?' · снимок устарел':''}`:el('stockStatus').textContent;
  el('stockNotificationList').innerHTML=items.length?items.slice(0,100).map(p=>`<button type="button" class="stock-notification-item" data-stock-notify="${safe(p.key)}"><svg class="icon" aria-hidden="true"><use href="#icon-store"/></svg><span><strong>${safe(p.name)}</strong><small>${safe(geography.optionLabel(p))} · ${safe(p.article)} · ${number(p.quantity)} шт. · ${p.status==='out'?'Нет в наличии':'запас на '+safe(days(p))}</small></span></button>`).join(''):`<p class="stock-notification-empty">${inv()?'По выбранным складам нет позиций с дефицитом.':safe(el('stockStatus').textContent)}</p>`;
 }
 function filtered(){
  const query=el('stockSearch').value.trim().toLocaleLowerCase('ru-RU'),warehouse=el('stockWarehouse').value;
  return rows().filter(p=>(segment==='excluded'?p.excluded:tracked(p)&&(segment==='all'||segment==='attention'&&attention(p)||segment===p.status))&&(warehouse==='all'||p.id===warehouse)&&(!query||`${p.name} ${p.article} ${p.nm_id} ${p.warehouse} ${geography.groupTitle(geography.groupKey(p))}`.toLocaleLowerCase('ru-RU').includes(query))).sort(el('stockSort').value==='name'?(a,b)=>a.name.localeCompare(b.name,'ru'):el('stockSort').value==='quantity'?(a,b)=>(a.quantity??Infinity)-(b.quantity??Infinity):priority);
 }
 function detail(){
  const p=selectedRow();el('stockDetail').hidden=!p;if(!p)return;
  el('stockDetailTitle').textContent=p.name;el('stockDetailArticle').textContent=`${p.article} · ${p.warehouse} · ${locationLabel(p)}`;
  el('stockDetailQuantity').textContent=number(p.quantity)+' шт.';
  el('stockDetailWb').textContent=p.kind==='wb'?number(p.quantity)+' шт.':'—';el('stockDetailSeller').textContent=p.kind==='seller'?number(p.quantity)+' шт.':'—';
  el('stockDetailToClient').textContent=number(p.to_client)+' шт.';el('stockDetailFromClient').textContent=number(p.from_client)+' шт.';
  const feed=logistics()?.demand,kind=p.kind==='seller'?'seller':'wb',reason=feed?.[kind+'_error'];
  el('stockRecommendation').textContent=p.excluded?'Товар исключён из отслеживания во всём магазине.':estimated(p)?(rate(p)>0?`По изменению остатков: ≈ ${number(rate(p),2)} шт./день. Запас ${days(p).replace(/\.$/,'')}. Предупреждение за ${p.alert_days} дн.${p.recommended>0?' До '+p.target_days+' дней запаса: поставить ≈ '+number(p.recommended)+' шт.':''} Наблюдения: ${date(p.forecast_from)} — ${date(p.forecast_to)}. ${p.forecast_reason}`:p.forecast_reason):p.forecast_reason?p.forecast_reason:p.daily_orders>0?`Средний спрос этого склада: ${number(p.daily_orders,2)} шт./день. Запас примерно на ${days(p).replace(/\.$/,'')}. Предупреждение за ${p.alert_days} дн.${p.recommended>0?' До '+p.target_days+' дней запаса: поставить ≈ '+number(p.recommended)+' шт.':''}`:reason?`Срок окончания запаса пока не рассчитан. ${reason}`:p.daily_orders===0&&feed?.[kind]===true?`За ${feed.days} полных дней по этому товару на этом складе не было неотменённых заказов. Остаток известен, но данных для расчёта срока окончания нет.`:'История заказов этого склада ещё не получена. Срок окончания и рекомендация появятся после её загрузки.';
  el('stockLocations').innerHTML=`<div class="stock-location"><div><span>${safe(p.warehouse)}</span><strong>${number(p.quantity)} шт.</strong></div><small>${safe(locationLabel(p))}${p.region?' · '+safe(p.region):''}</small>${p.sizes?.length>1?'<details><summary>Размеры: '+p.sizes.length+'</summary><dl>'+p.sizes.map(x=>'<div><dt>'+safe(x.label||('ID '+x.id))+'</dt><dd>'+number(x.quantity)+' шт.</dd></div>').join('')+'</dl></details>':''}</div>`;
  el('stockTrackToggle').textContent=p.excluded?'Вернуть в отслеживание':'Не отслеживать товар';el('stockTrackingNote').textContent='Исключение действует на всех складах магазина. Используйте для товаров, которые больше не продаёте.';
  controls();
 }
 function table(){
  if(!logistics())return;const list=filtered(),groups=list.filter(isGrouped),visible=list.filter(p=>!isGrouped(p)||groupsExpanded.has(geography.groupKey(p)));
  if(!visible.some(p=>p.key===selected))selected=visible[0]?.key||null;
  const row=p=>`<tr data-stock-row="${safe(p.key)}"><th scope="row"><button type="button" data-stock-product="${safe(p.key)}" aria-pressed="${p.key===selected}" aria-controls="stockDetail"><span class="stock-product-mark" aria-hidden="true">${safe(p.name.split(/\s+/).slice(0,2).map(s=>s[0]).join('').toUpperCase())}</span><span class="stock-product-copy"><strong>${safe(p.name)}</strong><span>${safe(p.article)}</span><span>${safe(geography.displayName(p))} · ${safe(locationLabel(p))}</span></span></button></th><td data-label="Доступно, шт."><strong>${number(p.quantity)}</strong></td><td data-label="Темп, шт./день">${number(rate(p),2)}${estimated(p)?'<small class="stock-rate-label">Расход остатка</small>':'<small class="stock-rate-label">Заказы</small>'}</td><td data-label="Запас, дней"${p.status==='unknown'?' title="'+safe(forecastReason(p))+'"':''}><span class="stock-forecast-value">${safe(days(p))}${estimated(p)?`<button type="button" class="stock-forecast-info" data-stock-product="${safe(p.key)}" aria-label="Как рассчитан оценочный прогноз" title="${safe(p.forecast_reason)}"><svg class="icon icon-sm" aria-hidden="true"><use href="#icon-help"/></svg></button>`:''}</span>${estimated(p)?'<small class="stock-rate-label">Оценка</small>':''}</td><td data-label="Состояние"><span class="stock-badge" data-stock-state="${p.excluded?'excluded':safe(p.status)}"${!p.excluded&&p.status==='unknown'?' title="'+safe(forecastReason(p))+'"':''}>${p.excluded?'Не отслеживается':estimated(p)&&p.status==='unknown'?(p.forecast_state==='no_change'?'Нет снижения':'Собираем историю'):noRecentOrders(p)?'Нет заказов':safe(statusNames[p.status])}</span></td></tr>`;
  el('stockRows').innerHTML=geography.group(list).map(g=>{
   const quantity=g.items.some(p=>p.quantity==null)?null:g.items.reduce((n,p)=>n+p.quantity,0),risk=g.items.filter(attention).length;
   const heading=`<tr class="stock-district-heading"><th colspan="5"><span><strong>${safe(g.title)}</strong><small>В выборке: ${number(quantity)} шт.${risk?' · пополнить: '+number(risk)+' поз.':''}</small></span></th></tr>`;
   const groupHeader=g.unallocated.length?`<tr class="stock-group-heading"><th colspan="5"><button type="button" data-stock-group-toggle="${safe(g.key)}" aria-expanded="${groupsExpanded.has(g.key)}" aria-controls="stockRows"><span><strong>Склад не уточнён</strong><small>Позиций: ${number(g.unallocated.length)} · учтены в сумме ${safe(g.title)}.</small></span><svg class="icon icon-sm" aria-hidden="true"><use href="#icon-chevron"/></svg></button></th></tr>`:'';
   return heading+g.concrete.map(row).join('')+groupHeader+(groupsExpanded.has(g.key)?g.unallocated.map(row).join(''):'');
  }).join('')||'<tr><td colspan="5" class="stock-empty">'+(segment==='attention'?'Сейчас нет дефицита по выбранным складам. Проверьте «Все» и «Нет прогноза».':'Нет позиций по этому фильтру. Измените поиск или выбор склада.')+'</td></tr>';
  const unknown=list.filter(p=>!p.excluded&&p.status==='unknown'),zero=unknown.filter(noRecentOrders).length,collecting=unknown.filter(estimated).length,unavailable=unknown.length-zero-collecting,feed=logistics().demand;
  const period=feed?.from&&feed?.to?` Период: ${feed.from.split('-').reverse().join('.')} — ${feed.to.split('-').reverse().join('.')}.`:'';
  el('stockForecastReason').hidden=!unknown.length;el('stockForecastReason').textContent=[collecting?`Наблюдаем изменения остатков: ${number(collecting)}. Для оценки нужны минимум 3 суточных интервала без пополнений; при отсутствии снижения срок остаётся неизвестным.`:'',zero?`Нет неотменённых заказов за ${feed.days} полных дней: ${number(zero)}.`:'',unavailable?`Недостаточно данных: ${number(unavailable)}.`:'',zero?'Для расчёта срока запаса нужны заказы товара именно с его склада.':''].filter(Boolean).join(' ')+(unknown.length?period:'');
  el('stockShowing').textContent=number(list.length);el('stockCount').textContent=`${number(list.length)} позиций «товар + склад»${groups.length?' · без точного склада: '+number(groups.length):''}`;
  const counts={All:rows().filter(tracked).length,Attention:rows().filter(attention).length,Out:rows().filter(p=>tracked(p)&&p.status==='out').length,Unknown:rows().filter(p=>tracked(p)&&p.status==='unknown').length,Excluded:rows().filter(p=>p.excluded).length};
  for(const [k,v] of Object.entries(counts))el('stockCount'+k).textContent=number(v);
  for(const b of el('stockSegments').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.stockSegment===segment));detail();dashboard?.setSelection({segment,warehouse:el('stockWarehouse').value});controls();
 }
 function drawRules(){
  const open=new Set([...el('stockWarehouseRules').querySelectorAll('[data-stock-rule-groups][open]')].map(x=>x.dataset.stockRuleGroups));
  const rule=w=>`<div class="stock-warehouse-rule" data-stock-warehouse="${safe(w.id)}"><label class="stock-rule-check"><input type="checkbox" data-rule="tracked" ${w.tracked?'checked':''}><span><strong>${safe(geography.displayName(w))}</strong><small>${safe(locationLabel(w))}${isGrouped(w)?' · '+safe(w.name):''}</small></span></label><label>Предупредить за, дн.<input data-rule="alert_days" type="number" min="1" max="180" required value="${w.alert_days}"></label><label>Запас до, дн.<input data-rule="target_days" type="number" min="1" max="365" required value="${w.target_days}"></label></div>`;
  el('stockWarehouseRules').innerHTML=geography.group((logistics()?.warehouses||[]).filter(w=>!w.missing)).map(g=>`<section class="stock-rule-district" data-stock-rule-district><h3>${safe(g.title)}</h3>${g.concrete.map(rule).join('')}${g.unallocated.length?`<details class="stock-unallocated" data-stock-rule-groups="${safe(g.key)}" ${open.has(g.key)?'open':''}><summary><span><strong>Склад не уточнён</strong><small>Групп WB: ${number(g.unallocated.length)} · отслеживаем: ${number(g.unallocated.filter(w=>w.tracked).length)}</small></span><svg class="icon icon-sm" aria-hidden="true"><use href="#icon-chevron"/></svg></summary><p>WB не раскрыл конкретный склад внутри этой группы. Она отслеживается отдельно от складов с известным названием.</p>${g.unallocated.map(rule).join('')}</details>`:''}</section>`).join('');filterWarehouseRules();
 }
 function render(result){
  data=result;readProducts();drawProducts();const l=logistics();el('stockResults').hidden=!l;
  if(!dirty){draftRevision=result.settings.revision;el('stockAlertDays').value=String(result.settings.alert_days);el('stockTargetDays').value=String(result.settings.target_days);drawRules();}
  if(l){
   const monitored=rows().filter(tracked),totals={quantity:monitored.some(p=>p.quantity==null)?null:monitored.reduce((sum,p)=>sum+p.quantity,0),attention:monitored.filter(attention).length,out:monitored.filter(p=>p.status==='out').length,unknown:monitored.filter(p=>p.status==='unknown').length,warehouses:l.warehouses.filter(w=>w.tracked&&!w.missing&&!isGrouped(w)).length};
   for(const [id,key] of [['stockTotal','quantity'],['stockLow','attention'],['stockOut','out'],['stockUnknown','unknown'],['stockWarehouses','warehouses']])el(id).textContent=number(totals[key]);
   const old=el('stockWarehouse').value,warehouses=l.warehouses.filter(w=>w.tracked&&!w.missing);el('stockWarehouse').innerHTML='<option value="all">Отслеживаемые склады</option>'+geography.group(warehouses).map(g=>`<optgroup label="${safe(g.title)}">${[...g.concrete,...g.unallocated].map(w=>`<option value="${safe(w.id)}">${safe(geography.optionLabel(w))}</option>`).join('')}</optgroup>`).join('');el('stockWarehouse').value=warehouses.some(w=>w.id===old)?old:'all';
   status(`Получено ${date(result.fetched_at)} · ${result.status==='loading'?'обновляем на сервере':'автообновление раз в сутки'}`);
   el('stockDemandPeriod').textContent=(rows().some(estimated)?`Оценка WB: по ежедневному изменению остатков, до 28 дней наблюдений.${l.depletion?.from?' История с '+date(l.depletion.from)+'.':''} `:'')+(l.demand?`Спрос: ${l.demand.from} — ${l.demand.to}. ${[l.demand.wb_error?'Склады WB: '+l.demand.wb_error:'',l.demand.seller_error?'FBS: '+l.demand.seller_error:''].filter(Boolean).join(' ')||(!l.demand.wb||!l.demand.seller?'По части складов прогноз недоступен — проверьте права ключа «Статистика» и «Маркетплейс».':'')}`:'Спрос по отдельным складам ещё не собран. Он появится после обновления, если ключ позволяет читать заказы.');
   table();
  }else status(result.status==='not_connected'?'Для остатков нужно подключение API WB. Обратитесь к владельцу магазина.':'Собираем остатки и спрос по складам. Можно закрыть страницу — загрузка продолжится на сервере.');
  const warnings=[result.error||result.stale&&l&&'Снимок остатков устарел. До завершения обновления показаны ранее полученные данные.'];
  if(inv()?.wb_report&&result.settings?.warehouse_rules&&Object.keys(result.settings.warehouse_rules).length&&l?.warehouses.some(w=>w.kind==='wb'&&!Object.hasOwn(result.settings.warehouse_rules,w.id)))warnings.push('В отчёте появились новые склады или группы FBW. Отметьте нужные в «Склады и сроки».');
  for(const kind of ['seller','wb'])if(rows().some(p=>p.kind===kind&&tracked(p))&&l?.demand?.[kind+'_error'])warnings.push(l.demand[kind+'_error']);
  el('stockWarning').hidden=!warnings.some(Boolean);el('stockWarning').textContent=warnings.filter(Boolean).join(' ');
  drawNotifications();dashboard?.render(result);controls();
 }
 function schedule(){clearTimeout(timer);if(canRead()&&!document.hidden)timer=setTimeout(()=>load(),data?.status==='loading'?30000:300000);}
 async function load(refresh=false,resetRules=false){
  if(!canRead()||busy||saving)return;const ticket=epoch;busy=true;controls();if(!inv()){status('Загружаем остатки…');dashboard?.loading();}
  try{const result=await window.WBApi.cabinet(refresh?'stocks_refresh':'stocks');if(ticket!==epoch)return;if(resetRules)dirty=false;render(result);}
  catch(e){if(ticket===epoch){status(e.message||'Не удалось загрузить остатки. Попробуйте ещё раз.',true);if(inv()){el('stockWarning').hidden=false;el('stockWarning').textContent='Показан последний полученный снимок: '+date(data.fetched_at);dashboard?.render({...data,readFailed:true});}else dashboard?.render({status:'error'});drawNotifications();}}
  finally{if(ticket===epoch){busy=false;controls();schedule();}}
 }
 async function mutate(action,payload,message){
  if(!canRead()||busy||saving)return false;const ticket=epoch;saving=true;controls();el('stockActionStatus').textContent='Сохраняем…';
  try{const result=await window.WBApi.cabinet(action,undefined,false,payload);if(ticket!==epoch)return false;if(action==='stocks_settings')dirty=false;render(result);el('stockActionStatus').textContent=message;return true;}
  catch(e){if(ticket===epoch)el('stockActionStatus').textContent=e.message||'Не удалось сохранить. Повторите попытку.';return false;}
  finally{if(ticket===epoch){saving=false;controls();schedule();}}
 }
 function focusList(){if(active&&listFocusPending){listFocusPending=false;el('stockListHeading').focus({preventScroll:true});el('stockListHeading').scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});}}
 function openList(next){if(!enabled()||!logistics())return;segment=next.segment||'all';el('stockSearch').value='';el('stockWarehouse').value=next.warehouse||'all';groupsExpanded.clear();const warehouse=logistics().warehouses.find(w=>w.id===next.warehouse);if(isGrouped(warehouse))groupsExpanded.add(geography.groupKey(warehouse));listFocusPending=true;closeNotifications();document.dispatchEvent(new CustomEvent('wb-open-stocks'));table();requestAnimationFrame(focusList);}
 function focusDetail(){if(active&&selected&&el('secStocks').getBoundingClientRect().width<1080){el('stockDetail').focus({preventScroll:true});el('stockDetail').scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});}}
 function sourceChanged(){if(!enabled())return;epoch++;reset();if(canRead())load();else{status('Подключение WB недоступно. Обратитесь к владельцу магазина.');controls();}}
 function setContext(next){
  if(!subscribed){window.WBApi?.subscribe(sourceChanged);subscribed=true;}
  const permissionAllowed=allowed(next.userId,next.shopId),changed=context?.shopId!==next.shopId||context?.userId!==next.userId||context?.permissionAllowed!==permissionAllowed;
  context={...next,permissionAllowed};active=next.active===true&&enabled();if(changed){epoch++;reset();}
  el('stocksLink').hidden=el('stockBell').hidden=el('secStocks').hidden=!enabled();el('stockViewerSettings').hidden=!enabled()||next.owner!==true;dashboard?.setContext({enabled:enabled(),active,overview:next.overview===true});if(active&&listFocusPending)requestAnimationFrame(focusList);
  if(!enabled()){clearTimeout(timer);return;}if(changed){if(canRead())load();else status('Проверяем подключение WB…');}controls();
 }
 el('stockConfigure').addEventListener('click',()=>{el('stockSettings').open=true;el('stockSettings').querySelector('summary').focus();el('stockSettings').scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});});
 el('stockConfigureProducts').addEventListener('click',()=>{el('stockProductSettings').open=true;el('stockProductSearch').focus({preventScroll:true});el('stockProductSettings').scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});});
 el('stockProductSearch').addEventListener('input',()=>{productLimit=100;drawProducts();});
 el('stockProductFilters').addEventListener('click',e=>{const b=e.target.closest('[data-product-filter]');if(b){productFilter=b.dataset.productFilter;productLimit=100;drawProducts();}});
 el('stockProductMore').addEventListener('click',()=>{productLimit+=100;drawProducts();});
 el('stockProductOptions').addEventListener('change',e=>{if(e.target.matches('[data-stock-tracking]'))changeProduct(e.target);});
 function filterWarehouseRules(){
  const q=el('stockWarehouseSearch').value.trim().toLocaleLowerCase('ru-RU');
  for(const row of el('stockWarehouseRules').querySelectorAll('[data-stock-warehouse]'))row.hidden=!row.textContent.toLocaleLowerCase('ru-RU').includes(q);
  for(const group of el('stockWarehouseRules').querySelectorAll('[data-stock-rule-groups]')){group.hidden=!!q&&![...group.querySelectorAll('[data-stock-warehouse]')].some(row=>!row.hidden);if(q&&!group.hidden)group.open=true;}
  for(const district of el('stockWarehouseRules').querySelectorAll('[data-stock-rule-district]'))district.hidden=!!q&&![...district.querySelectorAll('[data-stock-warehouse]')].some(row=>!row.hidden);
 }
 el('stockWarehouseSearch').addEventListener('input',filterWarehouseRules);
 for(const [id,on] of [['stockSelectAll',true],['stockSelectNone',false]])el(id).addEventListener('click',()=>{if(busy||saving)return;for(const row of el('stockWarehouseRules').querySelectorAll('[data-stock-warehouse]'))if(!row.hidden&&!row.closest('[data-stock-rule-groups]:not([open])'))row.querySelector('[data-rule=tracked]').checked=on;settingsEdited();el('stockSettingsStatus').textContent='Есть несохранённые изменения';controls();});
 el('stockRefresh').addEventListener('click',()=>load(true));
 el('stockSearch').addEventListener('input',()=>{if(el('stockSearch').value.trim())for(const p of filtered().filter(isGrouped))groupsExpanded.add(geography.groupKey(p));table();});el('stockSort').addEventListener('change',table);el('stockWarehouse').addEventListener('change',()=>{groupsExpanded.clear();const w=logistics()?.warehouses.find(w=>w.id===el('stockWarehouse').value);if(isGrouped(w))groupsExpanded.add(geography.groupKey(w));table();});
 el('stockSegments').addEventListener('click',e=>{const b=e.target.closest('[data-stock-segment]');if(b){segment=b.dataset.stockSegment;table();}});
 el('stockRows').addEventListener('click',e=>{const toggle=e.target.closest('[data-stock-group-toggle]');if(toggle){const key=toggle.dataset.stockGroupToggle;if(groupsExpanded.has(key))groupsExpanded.delete(key);else groupsExpanded.add(key);table();[...el('stockRows').querySelectorAll('[data-stock-group-toggle]')].find(x=>x.dataset.stockGroupToggle===key)?.focus({preventScroll:true});return;}if(window.getSelection?.().toString())return;const b=e.target.closest('[data-stock-product]')||e.target.closest('[data-stock-row]')?.querySelector('[data-stock-product]');if(!b)return;selected=b.dataset.stockProduct;table();animation?.cancel();if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches)animation=el('stockDetail').animate?.([{opacity:.7,transform:'translateY(6px)'},{opacity:1,transform:'translateY(0)'}],{duration:220,easing:'cubic-bezier(.16,1,.3,1)'});focusDetail();});
 el('stockBack').addEventListener('click',()=>{[...el('stockRows').querySelectorAll('[data-stock-product]')].find(b=>b.dataset.stockProduct===selected)?.focus();});
 el('stockTrackToggle').addEventListener('click',()=>{const p=selectedRow();if(p)mutate('stocks_tracking',{nm_id:p.nm_id,excluded:!p.excluded},p.excluded?'Товар снова отслеживается.':'Товар исключён на всех складах. Вернуть можно через «Товары».');});
 function settingsEdited(){if(!dirty)draftRevision=data?.settings.revision??0;dirty=true;}
 el('stockResetSettings').addEventListener('click',()=>load(false,true));
 el('stockSettingsForm').addEventListener('input',()=>{settingsEdited();el('stockSettingsStatus').textContent='Есть несохранённые изменения';controls();});
 el('stockSettingsForm').addEventListener('submit',async e=>{
  e.preventDefault();const warehouse_rules={};for(const row of el('stockWarehouseRules').querySelectorAll('[data-stock-warehouse]')){const get=k=>row.querySelector('[data-rule="'+k+'"]');warehouse_rules[row.dataset.stockWarehouse]={tracked:get('tracked').checked,alert_days:Number(get('alert_days').value),target_days:Number(get('target_days').value)};}
  const alert_days=Number(el('stockAlertDays').value),target_days=Number(el('stockTargetDays').value),valid=r=>Number.isInteger(r.alert_days)&&r.alert_days>=1&&r.alert_days<=180&&Number.isInteger(r.target_days)&&r.target_days>=r.alert_days&&r.target_days<=365;
  if(!valid({alert_days,target_days})||!Object.values(warehouse_rules).every(valid)){el('stockSettingsStatus').textContent='Срок: 1–180 дней. Целевой запас — от срока до 365 дней.';return;}
  const ticket=epoch;if(await mutate('stocks_settings',{alert_days,target_days,warehouse_rules,revision:draftRevision},'Настройки складов сохранены для сотрудников магазина.')&&ticket===epoch)el('stockSettingsStatus').textContent='Сохранено';
 });
 async function viewers(payload={}){
  if(!context?.owner||!canRead()||saving||busy)return;const ticket=epoch;saving=true;controls();
  try{const result=await window.WBApi.cabinet('stocks_viewers',undefined,false,payload);if(ticket!==epoch)return;viewerLoaded=true;el('stockViewers').innerHTML=result.viewers.length?result.viewers.map(v=>`<li><span>@${safe(v.telegram_username)}<small>${v.user_id?'Доступ активирован':'Активируется после входа через Telegram'}</small></span><button class="stock-text-action" type="button" data-remove-viewer="${safe(v.telegram_username)}">Закрыть доступ</button></li>`).join(''):'<li class="stock-caption">Логисты ещё не добавлены.</li>';el('stockViewerStatus').textContent=payload.username?'Сохранено. Для активации нового доступа сотруднику нужно выйти и снова войти через Telegram.':'';if(payload.username)el('stockViewerUsername').value='';}
  catch(e){if(ticket===epoch)el('stockViewerStatus').textContent=e.message||'Не удалось изменить доступ';}finally{if(ticket===epoch){saving=false;controls();schedule();}}
 }
 el('stockViewerSettings').addEventListener('toggle',()=>{if(el('stockViewerSettings').open&&!viewerLoaded)viewers();});
 el('stockViewerForm').addEventListener('submit',e=>{e.preventDefault();viewers({username:el('stockViewerUsername').value});});
 el('stockViewers').addEventListener('click',e=>{const b=e.target.closest('[data-remove-viewer]');if(b)viewers({username:b.dataset.removeViewer,remove:true});});
 el('stockBell').addEventListener('click',()=>{if(!enabled())return;if(!el('stockNotifications').hidden)return closeNotifications(true);drawNotifications();const r=el('stockBell').getBoundingClientRect(),p=el('stockNotifications'),width=Math.min(380,window.innerWidth-24);p.style.top=Math.min(r.bottom+10,Math.max(12,window.innerHeight-300))+'px';p.style.right=Math.min(Math.max(12,window.innerWidth-r.right),window.innerWidth-width-12)+'px';p.style.maxHeight=`${Math.max(120,window.innerHeight-parseFloat(p.style.top)-16)}px`;p.hidden=false;el('stockBell').setAttribute('aria-expanded','true');el('stockNotificationsClose').focus();});
 el('stockNotificationsClose').addEventListener('click',()=>closeNotifications(true));
 el('stockNotificationList').addEventListener('click',e=>{const b=e.target.closest('[data-stock-notify]');if(!b)return;segment='all';el('stockSearch').value='';el('stockWarehouse').value='all';selected=b.dataset.stockNotify;if(isGrouped(selectedRow()))groupsExpanded.add(geography.groupKey(selectedRow()));closeNotifications();document.dispatchEvent(new CustomEvent('wb-open-stocks'));table();focusDetail();});
 el('stockOpenAttention').addEventListener('click',()=>{segment='attention';el('stockSearch').value='';el('stockWarehouse').value='all';closeNotifications();document.dispatchEvent(new CustomEvent('wb-open-stocks'));table();});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!el('stockNotifications').hidden){e.preventDefault();closeNotifications(true);}});
 document.addEventListener('pointerdown',e=>{if(!el('stockNotifications').hidden&&!el('stockNotifications').contains(e.target)&&!el('stockBell').contains(e.target))closeNotifications();});
 document.addEventListener('visibilitychange',()=>{clearTimeout(timer);animation?.cancel();if(!document.hidden&&canRead())load();else closeNotifications();});
 window.addEventListener('resize',()=>closeNotifications());window.WBStock={allowed,setContext,setOverview:on=>{if(context){context.overview=on===true;dashboard?.setContext({enabled:enabled(),active,overview:context.overview});}}};
})();
