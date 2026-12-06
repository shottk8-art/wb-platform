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
   el('Campaigns').value=JSON.stringify([{id:'26160005',nm_id:'',composition_verified:false,economics_date:null,revenue:null,before_ads:null,cohort_orders:null,cohort_buyouts:null}],null,2);
   set('Заполни ID товара. Экономику можно оставить пустой: в этом случае будет только статистика.');
 };
 el('Save').onclick=()=>{
   let campaigns;try{campaigns=JSON.parse(el('Campaigns').value);}catch{set('Не удалось прочитать JSON кампаний.');return;}
   run('operator_config',{enabled:el('Enabled').checked,target_margin:el('Margin').valueAsNumber/100,campaigns},true);
 };
 el('Run').onclick=()=>run('operator_run',{});

 // Separate credential: never replace the analytics key. Hide unless the
 // dedicated endpoint confirms the same logged-in GREEN FLOW owner.
 const enroll=document.createElement('section');
 enroll.className='card wb-api-card';enroll.hidden=true;el('').append(enroll);
 node('h3','Управление рекламой GREEN FLOW',enroll);
 node('p','Лимит по магазину: 5 000 ₽ в сутки. Подключение ключа само по себе ничего не запускает.',enroll);
 const keyLabel=node('label','Персональный ключ WB: только «Продвижение», чтение и запись',enroll);
 const apiKey=document.createElement('input');
 apiKey.id='gfPromotionKey';apiKey.type='password';apiKey.autocomplete='off';apiKey.spellcheck=false;
 apiKey.maxLength=10000;keyLabel.htmlFor=apiKey.id;enroll.append(apiKey);
 const saveKey=node('button','Подключить ключ управления',enroll);saveKey.type='button';saveKey.className='primary';
 const removeKey=node('button','Отключить ключ управления',enroll);removeKey.type='button';removeKey.className='ghost';removeKey.hidden=true;
 const keyStatus=node('p','',enroll);keyStatus.setAttribute('role','status');keyStatus.setAttribute('aria-live','polite');
 let keySeq=0;
 async function keyAction(action,key){
   const id=api.shopId,stamp=++keySeq;
   if(!api.canManage||!id)return;
   saveKey.disabled=true;removeKey.disabled=true;
   if(action!=='status')keyStatus.textContent='Проверяю…';
   try{
    const session=await window.WBAuth.getSession();
    if(!session)throw new Error('Войди в платформу.');
    const res=await fetch(window.WB_CONFIG.SUPABASE_URL+'/functions/v1/gf-promo-connection',{
     method:'POST',cache:'no-store',signal:AbortSignal.timeout(24000),
     headers:{Authorization:'Bearer '+session.access_token,apikey:window.WB_CONFIG.SUPABASE_ANON_KEY,'Content-Type':'application/json'},
     body:JSON.stringify({shop_id:id,action,...(key?{api_key:key}:{})}),
    });
    const p=await res.json();
    if(stamp!==keySeq||id!==api.shopId)return;
    if(!res.ok)throw new Error(p.error||'Не удалось проверить ключ.');
    enroll.hidden=false;removeKey.hidden=!p.connected;
    keyStatus.textContent=p.connected?'Ключ сохранён, действует до '+new Date(p.expires_at).toLocaleDateString('ru-RU')+'. Изменения в WB пока не выполняются.':'Ключ управления не подключён.';
   }catch(e){if(stamp===keySeq&&id===api.shopId&&action!=='status')keyStatus.textContent=e.message;}
   finally{if(stamp===keySeq){saveKey.disabled=false;removeKey.disabled=false;}}
 }
 const syncKey=()=>{
  ++keySeq;apiKey.value='';enroll.hidden=true;keyStatus.textContent='';removeKey.hidden=true;
  if(api.canManage&&api.shopId)keyAction('status');
 };
 saveKey.onclick=()=>{const value=apiKey.value.trim();apiKey.value='';if(value)keyAction('connect',value);};
 removeKey.onclick=()=>{if(confirm('Отключить ключ управления рекламой? Ключ аналитики останется.'))keyAction('disconnect');};
 api.subscribeContext(syncKey);syncKey();
})();
