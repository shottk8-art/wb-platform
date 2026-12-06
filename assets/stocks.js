(function(){
 'use strict';
 const el=id=>document.getElementById(id);if(!el('secStocks'))return;
 const safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const number=(v,d=0)=>v==null?'—':Number(v).toLocaleString('ru-RU',{maximumFractionDigits:d});
 const date=v=>v?new Date(v).toLocaleString('ru-RU',{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'}):'—';
 const days=p=>p.days_left==null?'—':p.days_left===0?'0 дн.':p.days_left<1?'< 1 дня':number(p.days_left,1)+' дн.';
 const statusNames={ok:'В наличии',low:'Пора пополнить',out:'Нет в наличии',unknown:'Нет прогноза'};
 const allowed=(user,shop)=>(window.WBAccess?window.WBAccess.allowed(user,'stocks'):user==='bbb002c4-cd7a-490d-b9c0-72aed5424261')&&typeof shop==='string'&&/^[0-9a-f-]{36}$/i.test(shop);
 const dashboard=window.WBStockDashboard?.create({onFilter:openList,onRetry:()=>load(),onHelp:()=>{const panel=el('stockCalculationHelp');panel.open=true;panel.querySelector('summary').focus();panel.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});}});
 let listFocusPending=false;
 let context=null,active=false,epoch=0,data=null,busy=false,saving=false,selected=null,segment='attention',timer=null,subscribed=false,dirty=false,viewerLoaded=false,animation=null,draftRevision=null;
 const enabled=()=>allowed(context?.userId,context?.shopId);
 const canRead=()=>enabled()&&window.WBApi?.shopId===context.shopId&&window.WBApi.connected;
 const inv=()=>data?.inventory;
 const logistics=()=>inv()?.logistics;
 const rows=()=>logistics()?.locations||[];
 const tracked=p=>p.tracked&&!p.excluded;
 const attention=p=>tracked(p)&&(p.status==='low'||p.status==='out');
 const selectedRow=()=>rows().find(p=>p.key===selected);
 const priority=(a,b)=>(a.status==='out'?0:a.status==='low'?1:2)-(b.status==='out'?0:b.status==='low'?1:2)||(a.days_left??Infinity)-(b.days_left??Infinity)||a.name.localeCompare(b.name,'ru');
 function status(text,error=false){el('stockStatus').textContent=text;el('stockStatus').dataset.error=String(error);}
 function closeNotifications(focus=false){el('stockNotifications').hidden=true;el('stockBell').setAttribute('aria-expanded','false');if(focus)el('stockBell').focus();}
 function controls(){
  const disabled=busy||saving||!canRead();el('secStocks').setAttribute('aria-busy',String(busy||saving));
  el('stockRefresh').disabled=disabled;el('stockSaveSettings').disabled=disabled||!dirty||!inv();el('stockResetSettings').hidden=!dirty;el('stockResetSettings').disabled=disabled;
  el('stockSettingsForm').querySelectorAll('input').forEach(x=>x.disabled=saving||busy);
  const p=selectedRow(),mine=p?.work?.user_id===context?.userId;
  el('stockTrackToggle').disabled=disabled||!p;el('stockWorkQuantity').disabled=disabled||!p||!p.work&&(p.excluded||!p.tracked||p.missing)||!!p.work&&!mine;
  el('stockTakeWork').disabled=disabled||!p||!p.work&&(p.excluded||!p.tracked||p.missing)||!!p.work&&!mine;
  el('stockReleaseWork').disabled=disabled;el('stockExport').disabled=disabled||!rows().some(p=>p.work);
  el('stockAddViewer').disabled=disabled;el('stockViewerUsername').disabled=disabled;
 }
 function reset(){
  dashboard?.reset();listFocusPending=false;clearTimeout(timer);animation?.cancel();data=null;busy=false;saving=false;selected=null;dirty=false;draftRevision=null;viewerLoaded=false;segment='attention';
  for(const id of ['stockRows','stockLocations','stockWarehouseRules','stockNotificationList','stockViewers'])el(id).replaceChildren();
  for(const id of ['stockActionStatus','stockSettingsStatus','stockViewerStatus','stockDemandPeriod','stockWorkStatus'])el(id).textContent='';
  for(const id of ['stockTotal','stockLow','stockOut','stockWarehouses'])el(id).textContent='—';
  el('stockResults').hidden=true;el('stockDetail').hidden=true;el('stockWarning').hidden=true;el('stockBellCount').hidden=true;
  el('stockSearch').value='';el('stockWarehouseSearch').value='';el('stockViewerUsername').value='';el('stockSort').value='priority';el('stockWarehouse').innerHTML='<option value="all">Отслеживаемые склады</option>';
  el('stockAlertDays').value='14';el('stockTargetDays').value='30';el('stockSettings').open=false;el('stockViewerSettings').open=false;closeNotifications();
 }
 function drawNotifications(){
  const items=rows().filter(attention).sort(priority),total=items.length;
  el('stockBellCount').textContent=total>99?'99+':String(total);el('stockBellCount').hidden=!total;
  el('stockBell').setAttribute('aria-label',`Уведомления об остатках: ${total} позиций требуют пополнения`);
  el('stockNotificationInfo').textContent=inv()?`Отслеживаемые склады · ${date(data.fetched_at)}${data.stale?' · снимок устарел':''}`:el('stockStatus').textContent;
  el('stockNotificationList').innerHTML=items.length?items.slice(0,100).map(p=>`<button type="button" class="stock-notification-item" data-stock-notify="${safe(p.key)}"><svg class="icon" aria-hidden="true"><use href="#icon-store"/></svg><span><strong>${safe(p.name)}</strong><small>${safe(p.warehouse)} · ${safe(p.article)} · ${number(p.quantity)} шт. · ${p.status==='out'?'Нет в наличии':'запас на '+safe(days(p))}${p.work?' · в работе':''}</small></span></button>`).join(''):`<p class="stock-notification-empty">${inv()?'По выбранным складам нет позиций с дефицитом.':safe(el('stockStatus').textContent)}</p>`;
 }
 function filtered(){
  const query=el('stockSearch').value.trim().toLocaleLowerCase('ru-RU'),warehouse=el('stockWarehouse').value;
  return rows().filter(p=>(segment==='work'?!!p.work:segment==='excluded'?p.excluded:tracked(p)&&(segment==='all'||segment==='attention'&&attention(p)||segment===p.status))&&(warehouse==='all'||p.id===warehouse)&&(!query||`${p.name} ${p.article} ${p.nm_id} ${p.warehouse}`.toLocaleLowerCase('ru-RU').includes(query))).sort(el('stockSort').value==='name'?(a,b)=>a.name.localeCompare(b.name,'ru'):el('stockSort').value==='quantity'?(a,b)=>(a.quantity??Infinity)-(b.quantity??Infinity):priority);
 }
 function detail(){
  const p=selectedRow();el('stockDetail').hidden=!p;if(!p)return;
  el('stockDetailTitle').textContent=p.name;el('stockDetailArticle').textContent=`${p.article} · ${p.warehouse} · ${p.kind==='seller'?'FBS':'WB'}`;
  el('stockDetailQuantity').textContent=number(p.quantity)+' шт.';
  el('stockDetailWb').textContent=p.kind==='wb'?number(p.quantity)+' шт.':'—';el('stockDetailSeller').textContent=p.kind==='seller'?number(p.quantity)+' шт.':'—';
  el('stockDetailToClient').textContent=number(p.to_client)+' шт.';el('stockDetailFromClient').textContent=number(p.from_client)+' шт.';
  el('stockRecommendation').textContent=p.missing?'Остатка нет в последнем снимке WB. Задание на поставку сохранено; проверьте фактическое наличие.':p.excluded?'Товар исключён из отслеживания во всём магазине.':p.daily_orders>0?`Средний спрос этого склада: ${number(p.daily_orders,2)} шт./день. Запас примерно на ${days(p)}. Предупреждение за ${p.alert_days} дн.${p.recommended>0?' До '+p.target_days+' дней запаса: поставить ≈ '+number(p.recommended)+' шт.':''}`:'Нет подтверждённого спроса этого склада для прогноза. Количество к поставке можно указать самостоятельно.';
  el('stockLocations').innerHTML=`<div class="stock-location"><div><span>${safe(p.warehouse)}</span><strong>${number(p.quantity)} шт.</strong></div><small>${p.kind==='seller'?'Склад продавца · FBS':'Склад WB · FBO'}${p.region?' · '+safe(p.region):''}</small>${p.sizes?.length>1?'<details><summary>Размеры: '+p.sizes.length+'</summary><dl>'+p.sizes.map(x=>'<div><dt>ID '+safe(x.id)+'</dt><dd>'+number(x.quantity)+' шт.</dd></div>').join('')+'</dl></details>':''}</div>`;
  const mine=p.work?.user_id===context.userId;
  el('stockTakeWork').textContent=p.work?(mine?'Сохранить количество':'У другого сотрудника'):'Взять в работу';el('stockReleaseWork').hidden=!mine;
  if(document.activeElement!==el('stockWorkQuantity'))el('stockWorkQuantity').value=p.work?String(p.work.quantity):p.recommended==null?'':String(p.recommended);
  el('stockWorkStatus').textContent=p.work?(mine?'Вы готовите эту поставку':'Поставку готовит другой сотрудник')+' · '+date(p.work.updated_at):'Укажите количество — оно попадёт в список поставки.';
  el('stockTrackToggle').textContent=p.excluded?'Вернуть в отслеживание':'Не отслеживать товар';el('stockTrackingNote').textContent='Исключение действует на всех складах магазина. Используйте для товаров, которые больше не продаёте.';
  controls();
 }
 function table(){
  if(!logistics())return;const list=filtered();if(!list.some(p=>p.key===selected))selected=list[0]?.key||null;
  el('stockRows').innerHTML=list.length?list.map(p=>`<tr data-stock-row="${safe(p.key)}"><th scope="row"><button type="button" data-stock-product="${safe(p.key)}" aria-pressed="${p.key===selected}" aria-controls="stockDetail"><span class="stock-product-mark" aria-hidden="true">${safe(p.name.split(/\s+/).slice(0,2).map(s=>s[0]).join('').toUpperCase())}</span><span class="stock-product-copy"><strong>${safe(p.name)}</strong><span>${safe(p.article)}</span><span>${safe(p.warehouse)} · ${p.kind==='seller'?'FBS':'WB'}</span></span></button></th><td data-label="Доступно, шт."><strong>${number(p.quantity)}</strong></td><td data-label="Заказов в день">${number(p.daily_orders,2)}</td><td data-label="Запас, дней">${safe(days(p))}</td><td data-label="Состояние"><span class="stock-badge" data-stock-state="${p.excluded?'excluded':safe(p.status)}">${p.excluded?'Не отслеживается':safe(statusNames[p.status])}</span>${p.work?'<small class="stock-work-badge">В работе · '+number(p.work.quantity)+' шт.'+(p.missing?' · нет в снимке':!p.tracked?' · склад не отслеживается':p.excluded?' · товар исключён':'')+'</small>':''}</td></tr>`).join(''):'<tr><td colspan="5" class="stock-empty">'+(segment==='attention'?'Сейчас нет дефицита по выбранным складам. Проверьте «Все» и «Нет прогноза».':'Нет позиций по этому фильтру. Измените поиск или выбор склада.')+'</td></tr>';
  el('stockShowing').textContent=number(list.length);el('stockCount').textContent=`${number(list.length)} позиций «товар + склад»`;
  const counts={All:rows().filter(tracked).length,Attention:rows().filter(attention).length,Out:rows().filter(p=>tracked(p)&&p.status==='out').length,Unknown:rows().filter(p=>tracked(p)&&p.status==='unknown').length,Excluded:rows().filter(p=>p.excluded).length,Work:rows().filter(p=>p.work).length};
  for(const [k,v] of Object.entries(counts))el('stockCount'+k).textContent=number(v);
  for(const b of el('stockSegments').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.stockSegment===segment));detail();dashboard?.setSelection({segment,warehouse:el('stockWarehouse').value});controls();
 }
 function drawRules(){
  el('stockWarehouseRules').innerHTML=(logistics()?.warehouses||[]).map(w=>`<div class="stock-warehouse-rule" data-stock-warehouse="${safe(w.id)}"><label class="stock-rule-check"><input type="checkbox" data-rule="tracked" ${w.tracked?'checked':''}><span><strong>${safe(w.name)}</strong><small>${w.kind==='seller'?'FBS · склад продавца':'FBO · склад WB'}</small></span></label><label>Предупредить за, дн.<input data-rule="alert_days" type="number" min="1" max="180" required value="${w.alert_days}"></label><label>Запас до, дн.<input data-rule="target_days" type="number" min="1" max="365" required value="${w.target_days}"></label></div>`).join('');
 }
 function render(result){
  data=result;const l=logistics();el('stockResults').hidden=!l;
  if(!dirty){draftRevision=result.settings.revision;el('stockAlertDays').value=String(result.settings.alert_days);el('stockTargetDays').value=String(result.settings.target_days);drawRules();}
  if(l){
   for(const [id,key] of [['stockTotal','quantity'],['stockLow','attention'],['stockOut','out'],['stockWarehouses','warehouses']])el(id).textContent=number(l.totals[key]);
   const old=el('stockWarehouse').value;el('stockWarehouse').innerHTML='<option value="all">Отслеживаемые склады</option>'+l.warehouses.filter(w=>w.tracked||rows().some(p=>p.id===w.id&&p.work)).map(w=>`<option value="${safe(w.id)}">${safe(w.name)} · ${w.kind==='seller'?'FBS':'WB'}</option>`).join('');el('stockWarehouse').value=l.warehouses.some(w=>w.id===old&&(w.tracked||rows().some(p=>p.id===w.id&&p.work)))?old:'all';
   status(`Получено ${date(result.fetched_at)} · ${result.status==='loading'?'обновляем на сервере':'автообновление раз в сутки'}`);
   el('stockDemandPeriod').textContent=l.demand?`Спрос: ${l.demand.from} — ${l.demand.to}. ${[l.demand.wb_error?'Склады WB: '+l.demand.wb_error:'',l.demand.seller_error?'FBS: '+l.demand.seller_error:''].filter(Boolean).join(' ')||(!l.demand.wb||!l.demand.seller?'По части складов прогноз недоступен — проверьте права ключа «Статистика» и «Маркетплейс».':'')}`:'Спрос по отдельным складам ещё не собран. Он появится после обновления, если ключ позволяет читать заказы.';
   table();
  }else status(result.status==='not_connected'?'Для остатков нужно подключение API WB. Обратитесь к владельцу магазина.':'Собираем остатки и спрос по складам. Можно закрыть страницу — загрузка продолжится на сервере.');
  el('stockWarning').hidden=!(result.error||result.stale&&l);el('stockWarning').textContent=result.error||'Снимок остатков устарел. До завершения обновления показаны ранее полученные данные.';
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
 function openList(next){if(!enabled()||!logistics())return;segment=next.segment||'all';el('stockSearch').value='';el('stockWarehouse').value=next.warehouse||'all';listFocusPending=true;closeNotifications();document.dispatchEvent(new CustomEvent('wb-open-stocks'));table();requestAnimationFrame(focusList);}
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
 el('stockWarehouseSearch').addEventListener('input',()=>{const q=el('stockWarehouseSearch').value.trim().toLocaleLowerCase('ru-RU');for(const row of el('stockWarehouseRules').querySelectorAll('[data-stock-warehouse]'))row.hidden=!row.textContent.toLocaleLowerCase('ru-RU').includes(q);});
 for(const [id,on] of [['stockSelectAll',true],['stockSelectNone',false]])el(id).addEventListener('click',()=>{if(busy||saving)return;for(const row of el('stockWarehouseRules').querySelectorAll('[data-stock-warehouse]'))if(!row.hidden)row.querySelector('[data-rule=tracked]').checked=on;settingsEdited();el('stockSettingsStatus').textContent='Есть несохранённые изменения';controls();});
 el('stockRefresh').addEventListener('click',()=>load(true));
 el('stockSearch').addEventListener('input',table);el('stockSort').addEventListener('change',table);el('stockWarehouse').addEventListener('change',table);
 el('stockSegments').addEventListener('click',e=>{const b=e.target.closest('[data-stock-segment]');if(b){segment=b.dataset.stockSegment;table();}});
 el('stockRows').addEventListener('click',e=>{if(window.getSelection?.().toString())return;const b=e.target.closest('[data-stock-product]')||e.target.closest('[data-stock-row]')?.querySelector('[data-stock-product]');if(!b)return;selected=b.dataset.stockProduct;table();animation?.cancel();if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches)animation=el('stockDetail').animate?.([{opacity:.7,transform:'translateY(6px)'},{opacity:1,transform:'translateY(0)'}],{duration:220,easing:'cubic-bezier(.16,1,.3,1)'});focusDetail();});
 el('stockBack').addEventListener('click',()=>{[...el('stockRows').querySelectorAll('[data-stock-product]')].find(b=>b.dataset.stockProduct===selected)?.focus();});
 el('stockTrackToggle').addEventListener('click',()=>{const p=selectedRow();if(p)mutate('stocks_tracking',{nm_id:p.nm_id,excluded:!p.excluded},p.excluded?'Товар снова отслеживается.':'Товар исключён на всех складах. Вернуть можно через «Исключённые».');});
 el('stockWorkForm').addEventListener('submit',e=>{e.preventDefault();const p=selectedRow(),quantity=Number(el('stockWorkQuantity').value);if(!p||el('stockWorkQuantity').value===''||!Number.isInteger(quantity)||quantity<0||quantity>1000000)return;mutate('stocks_work',{warehouse_id:p.id,nm_id:p.nm_id,quantity,release:false},'Позиция сохранена в списке поставки.');});
 el('stockReleaseWork').addEventListener('click',()=>{const p=selectedRow();if(p)mutate('stocks_work',{warehouse_id:p.id,nm_id:p.nm_id,quantity:0,release:true},'Позиция снята с работы. Сигнал о дефиците остаётся до пополнения.');});
 function settingsEdited(){if(!dirty)draftRevision=data?.settings.revision??0;dirty=true;}
 el('stockResetSettings').addEventListener('click',()=>load(false,true));
 el('stockSettingsForm').addEventListener('input',()=>{settingsEdited();el('stockSettingsStatus').textContent='Есть несохранённые изменения';controls();});
 el('stockSettingsForm').addEventListener('submit',async e=>{
  e.preventDefault();const warehouse_rules={};for(const row of el('stockWarehouseRules').querySelectorAll('[data-stock-warehouse]')){const get=k=>row.querySelector('[data-rule="'+k+'"]');warehouse_rules[row.dataset.stockWarehouse]={tracked:get('tracked').checked,alert_days:Number(get('alert_days').value),target_days:Number(get('target_days').value)};}
  const alert_days=Number(el('stockAlertDays').value),target_days=Number(el('stockTargetDays').value),valid=r=>Number.isInteger(r.alert_days)&&r.alert_days>=1&&r.alert_days<=180&&Number.isInteger(r.target_days)&&r.target_days>=r.alert_days&&r.target_days<=365;
  if(!valid({alert_days,target_days})||!Object.values(warehouse_rules).every(valid)){el('stockSettingsStatus').textContent='Срок: 1–180 дней. Целевой запас — от срока до 365 дней.';return;}
  const ticket=epoch;if(await mutate('stocks_settings',{alert_days,target_days,warehouse_rules,revision:draftRevision},'Настройки складов сохранены для сотрудников магазина.')&&ticket===epoch)el('stockSettingsStatus').textContent='Сохранено';
 });
 el('stockExport').addEventListener('click',()=>{
  const list=rows().filter(p=>p.work);if(!list.length)return;
  // Protect spreadsheets from formula-like seller articles/names.
  const cell=v=>'"'+String(v??'').replace(/^[\s\uFEFF]*[=+@-]/,"'$&").replace(/"/g,'""')+'"';
  const table=[['Склад','Схема','Артикул','Товар','Остаток','К поставке','Срок предупреждения, дней','Данные об остатке','Снимок остатков'],...list.map(p=>[p.warehouse,p.kind==='seller'?'FBS':'FBO',p.article,p.name,p.quantity,p.work.quantity,p.alert_days,p.missing?'Нет в последнем снимке':!p.tracked?'Склад не отслеживается':data.stale?'Снимок устарел':'Получены из WB',data.fetched_at])];
  const url=URL.createObjectURL(new Blob(['\uFEFF'+table.map(row=>row.map(cell).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='Поставка-'+new Date().toISOString().slice(0,10)+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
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
 el('stockNotificationList').addEventListener('click',e=>{const b=e.target.closest('[data-stock-notify]');if(!b)return;segment='all';el('stockSearch').value='';el('stockWarehouse').value='all';selected=b.dataset.stockNotify;closeNotifications();document.dispatchEvent(new CustomEvent('wb-open-stocks'));table();focusDetail();});
 el('stockOpenAttention').addEventListener('click',()=>{segment='attention';el('stockSearch').value='';el('stockWarehouse').value='all';closeNotifications();document.dispatchEvent(new CustomEvent('wb-open-stocks'));table();});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!el('stockNotifications').hidden){e.preventDefault();closeNotifications(true);}});
 document.addEventListener('pointerdown',e=>{if(!el('stockNotifications').hidden&&!el('stockNotifications').contains(e.target)&&!el('stockBell').contains(e.target))closeNotifications();});
 document.addEventListener('visibilitychange',()=>{clearTimeout(timer);animation?.cancel();if(!document.hidden&&canRead())load();else closeNotifications();});
 window.addEventListener('resize',()=>closeNotifications());window.WBStock={allowed,setContext,setOverview:on=>{if(context){context.overview=on===true;dashboard?.setContext({enabled:enabled(),active,overview:context.overview});}}};
})();
