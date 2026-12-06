(function(){
 const el=id=>document.getElementById('wbOperator'+id);
 const api=window.WBApi;
 if(!el('')||!api)return;
 const labels={
  missing_ads:'Стоп: неполный рекламный срез',
  missing_debits:'Стоп: статистика и списания не сверились',
  missing_stock:'Стоп: отсутствует актуальный остаток',
  missing_economics:'Стоп: нет свежей экономики зрелой когорты',
  check_composition:'Проверь состав кампании',
  low_stock:'Не масштабировать: малый запас',
  no_room_for_ads:'При заданной марже нет бюджета на рекламу',
  small_sample:'Недостаточно заказов для решения',
  inspect_no_orders:'Проверь лаг атрибуции; расход есть, заказов нет',
  inspect_cost:'Разбери кластеры: CPO выше верхней оценки',
  candidate:'Кандидат на согласованный ограниченный тест',
  observe:'Наблюдать без изменений',
 };
 const states={disabled:'Сначала включи режим в настройках.',connection_required:'Ключ WB отключён или просрочен.',section_required:'Источники дневных данных не включены.',busy:'Проверка уже идёт; обнови срез позже.'};
 const fmt=(v,s='')=>v==null?'—':new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(v)+s;
 let shop=null,generation=0,busy=false;
 const set=s=>{el('Status').textContent=s;};
 const node=(tag,text,root)=>{const n=document.createElement(tag);n.textContent=text;root.append(n);return n;};
 function view(payload,loadForm){
  const r=el('Results');r.replaceChildren();
  if(loadForm&&payload.settings){
   el('Enabled').checked=payload.settings.enabled;
   el('Margin').value=Number(payload.settings.target_margin)*100;
   el('Campaigns').value=JSON.stringify(payload.settings.campaigns,null,2);
  }
  if(payload.state){set(states[payload.state]||'Срез пока недоступен.');return;}
  set(payload.run?(payload.archived?'Архив. ':'')+'Данные по '+payload.run.window_end+' включительно. Сегодня и вчера исключены; более поздняя атрибуция возможна.':'Срезов пока нет. Сохрани настройки и запусти проверку.');
  if(!payload.run)return;
  for(const c of payload.run.cards||[]){
   const card=document.createElement('div');card.className='card wb-api-card';r.append(card);
   node('h3','Кампания '+c.campaign+' · WB '+c.nm_id,card);
   node('p',labels[c.status]||'Проверь источник',card);
   node('p','Покрытие '+c.days_observed+'/7 дн. · '+fmt(c.spend,' ₽')+' · заказы '+fmt(c.orders)+' ('+fmt(c.previous_orders)+' ранее) · ДРР '+fmt(c.drr,'%')+' ('+fmt(c.previous_drr,'%')+' ранее) · CTR '+fmt(c.ctr,'%'),card);
   node('p','Списания: деньги '+fmt(c.cash_spend,' ₽')+' · бонусы '+fmt(c.bonus_spend,' ₽')+'; не складываются с расходом статистики.',card);
   node('p','CPO '+fmt(c.cpo,' ₽')+' · лимит '+fmt(c.cpo_low)+'–'+fmt(c.cpo_high,' ₽')+' · ФБО '+fmt(c.fbo)+' / ФБС '+fmt(c.fbs)+' · запас '+fmt(c.days_supply,' дн.'),card);
   const verdictLabels={keep:'Без изменений',investigate:'Разобрать вручную',reject:'Отклонено'};
   const prev=(payload.reviews||[]).find(v=>v.campaign_id===c.campaign);
   if(prev){node('p','Запись владельца: '+(verdictLabels[prev.verdict]||prev.verdict)+(prev.note?' · '+prev.note:''),card);continue;}
   if(payload.archived)continue;
   const note=document.createElement('input');note.maxLength=500;note.placeholder='Необязательное пояснение';note.setAttribute('aria-label','Комментарий к кампании '+c.campaign);card.append(note);
   for(const verdict of Object.keys(verdictLabels)){
     const b=node('button',verdictLabels[verdict],card);b.type='button';b.className='ghost small';
     b.onclick=()=>run('operator_review',{run_id:payload.run.id,campaign:c.campaign,verdict,note:note.value});
   }
  }
  if(payload.history?.length){
   const list=node('details','',r);
   node('summary','История срезов и решений',list);
   const latest=node('button','Последний срез',list);latest.type='button';latest.className='ghost small';latest.onclick=()=>run('operator_status',{});
   for(const h of payload.history){
    const b=node('button',new Date(h.created_at).toLocaleString('ru-RU'),list);
    b.type='button';b.className='ghost small';b.onclick=()=>run('operator_history',{run_id:h.id});
   }
  }
 }
 async function run(action,data,loadForm=false){
   if(busy||!shop||api.shopId!==shop)return;
   const stamp=++generation;busy=true;
   set('Проверяю…');
   try{
    const payload=await api.cabinet(action,null,false,data);
    if(stamp===generation)view(payload,loadForm);
   }catch(e){if(stamp===generation)set(e.message);}
   finally{if(stamp===generation)busy=false;}
 }
 const sync=()=>{
   const next=api.canManage?api.shopId:null;
   if(next===shop)return;
   shop=next;generation++;busy=false;el('').hidden=true;el('Results').replaceChildren();
   el('Enabled').checked=false;el('Margin').value=10;el('Campaigns').value='';set('');
   if(!shop)return;
   const stamp=generation;
   api.cabinet('operator_status',null,false,{}).then(payload=>{
    if(stamp!==generation||api.shopId!==shop)return;
    el('').hidden=false;
    view(payload,true);
   }).catch(()=>{/* no feature surface on unsuccessful authorization */});
 };
 api.subscribeContext(sync);sync();
 el('').addEventListener('toggle',()=>{if(el('').open&&shop)run('operator_status',{},true);});
 el('Template').onclick=()=>{
   if(el('Campaigns').value.trim()&&!['[]','[ ]'].includes(el('Campaigns').value.trim())){set('Пример не перезаписывает настройки. Формат: [{"id":"ID кампании","nm_id":"ID товара","composition_verified":false}].');return;}
   el('Campaigns').value=JSON.stringify([{id:'12345678',nm_id:'',composition_verified:false,economics_date:null,revenue:null,before_ads:null,cohort_orders:null,cohort_buyouts:null}],null,2);
   set('Заполни ID товара. Экономику можно оставить пустой: в этом случае будет только статистика.');
 };
 el('Save').onclick=()=>{
   let campaigns;try{campaigns=JSON.parse(el('Campaigns').value);}catch{set('Не удалось прочитать JSON кампаний.');return;}
   run('operator_config',{enabled:el('Enabled').checked,target_margin:el('Margin').valueAsNumber/100,campaigns},true);
 };
 el('Run').onclick=()=>run('operator_run',{});

 // Dedicated, owner-only connection. Nothing in this card changes campaigns.
 const section=tag('section','gf-promo');section.hidden=true;
 section.setAttribute('aria-labelledby','gfPromoTitle');
 el('').insertBefore(section,el('').querySelector('summary')?.nextSibling||null);
 const top=tag('div','gf-promo__header',section);
 const title=tag('div','',top);
 tag('p','gf-promo__eyebrow',title,'GREEN FLOW · WILDBERRIES');
 const heading=tag('h3','',title,'Управление рекламой');heading.id='gfPromoTitle';
 const refresh=button('Обновить срез','ghost',top);
 const metrics=tag('dl','gf-promo__metrics',section);
 const summary=tag('p','gf-promo__summary',section);
 const refreshStatus=tag('p','gf-promo__refresh-status',section);refreshStatus.setAttribute('role','status');
 const list=tag('ul','gf-promo__campaigns',section);list.setAttribute('aria-label','Кампании в срезе');
 const controls=tag('details','gf-promo__controls',section);
 const controlTitle=tag('summary','',controls,'Ключ управления');
 const connectionStatus=tag('p','gf-promo__notice',controls);
 connectionStatus.setAttribute('role','status');
 tag('p','gf-promo__help',controls,'Отдельный персональный ключ WB: только «Продвижение», чтение и запись. Ключ аналитики не меняется.');
 const label=tag('label','',controls,'Персональный ключ WB');label.htmlFor='gfPromotionKey';
 const input=tag('input','',controls);input.id=label.htmlFor;input.type='password';input.autocomplete='off';
 input.spellcheck=false;input.maxLength=10000;input.autocapitalize='none';
 const buttons=tag('div','gf-promo__buttons',controls);
 const saveKey=button('Подключить ключ','primary',buttons);
 const removeKey=button('Отключить ключ','ghost',buttons);removeKey.hidden=true;
 let keySeq=0;
 const asAmount=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:null;
 const minor=v=>asAmount(v)===null?null:v/100;
 const asId=v=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0||typeof v==='string'&&/^[1-9]\d*$/.test(v)?String(v):null;
 const rub=v=>fmt(v,' ₽');
 const checkTime=new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Moscow'});
 const checkDate=new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeZone:'Europe/Moscow'});
 const parseDate=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))?new Date(value):null;
 const textDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(value||'')&&parseDate(value+'T12:00:00Z')?
  checkDate.format(parseDate(value+'T12:00:00Z')):null;
 const reasons={
  wb_429:'WB временно ограничил запросы.',
  minimum_above_safe_cap:'Минимум WB превышает рассчитанный лимит.',
  limit_write_not_confirmed:'WB пока не подтвердил запись лимита.',
  focus_cap_not_verified:'WB не подтвердил действующий лимит.',
  focus_stats_partial:'У WB ещё не все данные о расходах.',
  active_set_changed_after_write:'Состав активных кампаний изменился.',
 };
 function tag(name,cls,parent,content){
  const n=document.createElement(name);
  if(cls)n.className=cls;
  if(content)n.textContent=content;
  parent?.append(n);
  return n;
 }
 function button(value,cls,parent){
  const b=tag('button',cls,parent,value);b.type='button';return b;
 }
 function metric(label,value){
  const cell=tag('div','gf-promo__metric',metrics);
  tag('dt','',cell,label);
  tag('dd','',cell,rub(value));
 }
 function drawCampaigns(guard){
  list.replaceChildren();
  const cards=new Map();
  for(const c of Array.isArray(guard.campaigns)?guard.campaigns:[]){
   const id=asId(c?.id);
   if(id)cards.set(id,{campaign:c});
  }
  for(const l of Array.isArray(guard.limits)?guard.limits:[]){
   const id=asId(l?.advertId);
   if(id)cards.set(id,{...cards.get(id),limit:l});
  }
  for(const a of Array.isArray(guard.actions)?guard.actions:[]){
   if(a?.action==='pause'&&a.state==='verified'){
    const id=asId(a.id);if(id)cards.set(id,{...cards.get(id),paused:true});
   }
  }
  list.hidden=!cards.size;
  for(const [id,{campaign,limit,paused}] of cards){
   const row=tag('li','gf-promo__campaign',list);
   const info=tag('div','',row);
   tag('strong','',info,'Кампания '+id);
   const type=campaign?.type==='cpc'?'За клики':campaign?.type==='cpm'?'За показы':'';
   const nms=(Array.isArray(campaign?.nms)?campaign.nms:[]).map(asId).filter(Boolean);
   if(type||nms.length)tag('p','gf-promo__help',info,[type,nms.length?'WB '+nms.join(', '):null].filter(Boolean).join(' · '));
   const confirmed=limit?.currency==='RUB'&&limit.enabled===true&&limit.valid===true&&limit.carryOverEnabled===false&&minor(limit.dailyLimit)!==null;
   const badge=tag('span','gf-promo__badge',row,paused?'Пауза подтверждена':
    Number(campaign?.status)===9?'Активна на момент проверки':confirmed?'Лимит подтверждён':'Статус не подтверждён');
   if(paused)badge.dataset.tone='neutral';
   else if(confirmed)badge.dataset.tone='good';
   if(paused)continue;
   if(confirmed||limit){
    const item=tag('p','gf-promo__campaign-budget',row,confirmed?'Подтверждённый лимит: '+rub(minor(limit.dailyLimit))+' / сутки':'Действующий лимит не подтверждён');
    const spent=limit?.currency==='RUB'?minor(limit.spentToday):null;
    if(spent!==null)item.append(document.createTextNode(' · Расход по кампании: '+rub(spent)));
   }else if(Number(campaign?.status)===9)tag('p','gf-promo__campaign-budget',row,'Подтверждённого лимита нет в срезе.');
  }
 }
 function renderGuard(p){
  const guard=p.guard&&typeof p.guard==='object'?p.guard:null;
  metrics.replaceChildren();
  metric('Потолок по магазину / сутки',asAmount(guard?.ceiling_rub)??asAmount(p.daily_ceiling));
  metric('Лимиты подтверждены в WB',asAmount(guard?.campaign_limit_rub));
  if(!guard){
   summary.textContent='Подтверждённого среза расходов ещё нет.';
   list.replaceChildren();list.hidden=true;return;
  }
  metric('Расход на момент среза',asAmount(guard.spent_rub));
  if(asAmount(guard.headroom_rub)!==null)metric('До потолка по расходу',guard.headroom_rub);
  const when=parseDate(guard.checked_at),date=textDate(guard.day);
  const headline=guard.state==='verified'?'Лимиты проверены в WB.':guard.state==='ready'?'Проверка доступна, план не применялся.':
   guard.state==='blocked'?(reasons[guard.reason]||'Проверка не завершена.'):'Данные требуют сверки.';
  summary.textContent=[headline,when?'Проверено '+checkTime.format(when)+' МСК.':null,
   date?'Расход за '+date+' (МСК).':null].filter(Boolean).join(' ');
  drawCampaigns(guard);
 }
 const setKeyBusy=busy=>{
  for(const el of [refresh,saveKey,removeKey,input])el.disabled=busy;
  section.setAttribute('aria-busy',String(busy));
 };
 async function keyAction(action,key){
  const id=api.shopId,stamp=++keySeq;
  if(!api.canManage||!id)return;
  setKeyBusy(true);
  if(action==='status'&&!section.hidden)refreshStatus.textContent='Запрашиваю последний сохранённый срез…';
  if(action!=='status')connectionStatus.textContent='Проверяю…';
  try{
   const session=await window.WBAuth.getSession();
   if(!session)throw new Error('Войди в платформу.');
   if(stamp!==keySeq||id!==api.shopId||!api.canManage)return;
   const res=await fetch(window.WB_CONFIG.SUPABASE_URL+'/functions/v1/gf-promo-connection',{
    method:'POST',cache:'no-store',signal:AbortSignal.timeout(24000),
    headers:{Authorization:'Bearer '+session.access_token,apikey:window.WB_CONFIG.SUPABASE_ANON_KEY,'Content-Type':'application/json'},
    body:JSON.stringify({shop_id:id,action,...(key?{api_key:key}:{})}),
   });
   const p=await res.json();
   if(stamp!==keySeq||id!==api.shopId||!api.canManage)return;
   if(res.status===401||res.status===403){section.hidden=true;return;}
   if(!res.ok)throw new Error(p.error||'Не удалось проверить подключение.');
   const date=parseDate(p.expires_at);
   controlTitle.textContent=p.connected?'Ключ управления подключён':'Подключить ключ управления';
   connectionStatus.textContent=p.connected?'Ключ подключён'+(date?' до '+checkDate.format(date):'')+'.':
    date?'Ключ управления недействителен. Обнови его.':'Ключ управления не подключён.';
   saveKey.textContent=p.connected?'Заменить ключ':'Подключить ключ';
   removeKey.hidden=!p.connected&&!date;
   if(p.connected&&action==='connect')controls.open=false;
   renderGuard(p);refreshStatus.textContent='';section.hidden=false;
  }catch(e){
   if(stamp!==keySeq||id!==api.shopId)return;
   if(action==='status'){
    if(!section.hidden)refreshStatus.textContent='Не удалось обновить срез. Показаны последние полученные данные.';
   }else connectionStatus.textContent=e.message;
  }finally{if(stamp===keySeq)setKeyBusy(false);}
 }
 const syncKey=()=>{
  ++keySeq;input.value='';section.hidden=true;controls.open=false;
  metrics.replaceChildren();list.replaceChildren();summary.textContent='';refreshStatus.textContent='';connectionStatus.textContent='';removeKey.hidden=true;
  setKeyBusy(false);
  if(api.canManage&&api.shopId)keyAction('status');
 };
 refresh.onclick=()=>keyAction('status');
 saveKey.onclick=()=>{
  const value=input.value.trim();input.value='';
  if(value)keyAction('connect',value);
  else{connectionStatus.textContent='Вставь ключ управления WB.';input.focus();}
 };
 removeKey.onclick=()=>{if(confirm('Отключить ключ управления? Ключ аналитики останется. Кампании в WB от этого не остановятся.'))keyAction('disconnect');};
 api.subscribeContext(syncKey);syncKey();
})();
