(function(){
 'use strict';
 const $=id=>document.getElementById('goals'+id);
 const set=(n,value)=>{n.textContent=value;};
 const add=(root,tag,cls,text)=>{
  const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;root.append(n);return n;
 };
 const shops=new Set(['GREEN FLOW']);
 const knownStatus=new Set(['active','archived']);
 const labelStatus={active:'Действует',archived:'В архиве'};
 const eventLabels={created:'Цель создана',archived:'Цель в архиве',decision:'Решение',status:'Статус',note:'Запись',observation:'Наблюдение',update:'Обновление',report:'Сводка'};
 const dateFmt=new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short'});
 const dayFmt=new Intl.DateTimeFormat('ru-RU',{dateStyle:'long',timeZone:'UTC'});
 const parse=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))?new Date(v):null;
 const day=(v)=>/^\d{4}-\d{2}-\d{2}$/.test(v||'')?parse(v+'T12:00:00Z'):null;
 const text=v=>typeof v==='string'?v:'';
 const newFirst=(a,b)=>(parse(b?.created_at)?.getTime()||0)-(parse(a?.created_at)?.getTime()||0);
 const time=(root,value,isDay=false)=>{
  const stamp=isDay?day(value):parse(value);
  if(!stamp)return;
  add(root,'time','goals-meta',(isDay?dayFmt:dateFmt).format(stamp)).dateTime=value;
 };
 const flow=window.GoalsWorkflow;
 const form=$('Form'),article=$('Article'),objective=$('Objective'),dialog=$('ArchiveDialog'),decision=$('DecisionDialog');
 if(!form)return;
 let source=null,generation=0,busy=false,toArchive=null,toDecide=null,lastUser=null,listFailed=false;
 function note(node,message='',error=false){set(node,message);node.dataset.error=String(error);}
 const lockedFields=new Set(form.querySelectorAll('[disabled]'));
 function formBusy(value){
  for(const field of form.querySelectorAll('fieldset,input,textarea,button'))field.disabled=value||lockedFields.has(field);
  form.setAttribute('aria-busy',String(value));
 }
 function working(value){
  busy=value;$('Refresh').disabled=value;formBusy(value);
  for(const b of $('List').querySelectorAll('button'))b.disabled=value;
 }
 function listBusy(value){$('List').setAttribute('aria-busy',String(value));$('Reports').setAttribute('aria-busy',String(value));}
 function state(title,description,{login=false,retry=false}={}){
  $('Workspace').hidden=true;$('Access').hidden=false;source=null;
  $('List').replaceChildren();$('Reports').replaceChildren();$('Articles').replaceChildren();
  toArchive=null;toDecide=null;
  if(dialog.open)dialog.close();
  if(decision?.open)decision.close();
  $('DecisionDetails')?.replaceChildren();
  set($('AccessTitle'),title);set($('AccessText'),description);
  $('Login').hidden=!login;$('AccessRetry').hidden=!retry;
 }
 const useSession=()=>window.WBAuth?.getSession?.();
 async function request(action,payload={},session){
  if(!session)session=await useSession();
  if(!session?.access_token)throw Object.assign(new Error('Войдите в панель.'),{status:401});
  const url=window.WB_CONFIG?.SUPABASE_URL,key=window.WB_CONFIG?.SUPABASE_ANON_KEY;
  if(!url||!key)throw new Error('Настройки подключения недоступны.');
  let response;
  try{
   response=await fetch(url+'/functions/v1/owner-goals',{
    method:'POST',cache:'no-store',signal:AbortSignal.timeout(17000),
    headers:{Authorization:'Bearer '+session.access_token,apikey:key,'Content-Type':'application/json'},
    body:JSON.stringify({action,...payload}),
   });
  }catch{throw Object.assign(new Error('Нет ответа от сервера.'),{indeterminate:action!=='list'});}
  if(!response.ok){
   const messages={400:'Проверьте артикул и текст цели.',401:'Войдите в панель.',403:'Пульт доступен только владельцу.',404:'Этот раздел или запись пока недоступны.',409:'Запись уже изменилась. Обновите список.',429:'Слишком много запросов. Подожди и обновите список.'};
   throw Object.assign(new Error(messages[response.status]||'Сервис не ответил. Попробуйте позже.'),{status:response.status,indeterminate:action!=='list'&&response.status>=500});
  }
  if(action!=='list')return;
  const data=await response.json();
  if(!Array.isArray(data?.goals)||!Array.isArray(data?.events)||!Array.isArray(data?.reports))
   throw new Error('Не удалось прочитать список целей.');
  return {
   goals:data.goals.filter(g=>g&&typeof g.id==='string'&&shops.has(g.shop)&&knownStatus.has(g.status)),
   events:data.events.filter(e=>e&&typeof e.goal_id==='string'),
   reports:data.reports.filter(r=>r&&typeof r==='object'),
   ...(flow?.normalize(data)||{}),
  };
 }
 function openDecision(action,p,goal){
  if(!flow||!decision||busy||listFailed||decision.open||dialog.open||goal.shop!=='GREEN FLOW'||goal.status!=='active'||p.status!=='proposed')return;
  if(action==='approve'&&!flow.approvalReady(p))return;
  if(action!=='approve'&&action!=='reject')return;
  if(!Number.isSafeInteger(p.version)||p.version<=0)return;
  toDecide={action,id:p.id,version:p.version,goal:goal.id};
  set($('DecisionHeading'),action==='approve'?'Согласовать этот эксперимент?':'Отклонить предложение?');
  set($('DecisionOK'),action==='approve'?'ОК, поставить в очередь':'Отклонить предложение');
  flow.modal($('DecisionDetails'),goal,p,action);
  $('DecisionDetails').scrollTop=0;decision.returnValue='cancel';decision.showModal();
 }
 const selectedShop=()=>form.querySelector('input[name=shop]:checked')?.value||'GREEN FLOW';
 function articleOptions(){
  $('Articles').replaceChildren();
  const seen=new Set();
  for(const g of [...(source?.goals||[])].sort(newFirst)){
   const code=text(g.article);
   if(g.shop!==selectedShop()||!code||seen.has(code))continue;
   seen.add(code);add($('Articles'),'option').value=code;
   if(seen.size>=40)break;
  }
 }
 function renderGoals(){
  const root=$('List');
  const expanded=new Set([...root.querySelectorAll('details[open]')].map(n=>n.dataset.goalId));
  const expandedFlow=new Set([...root.querySelectorAll('details[data-goal-flow]')]
    .map(n=>(n.open?'':'collapsed:')+n.dataset.goalFlow));
  root.replaceChildren();
  if(!source)return;
  const filterShop=$('ShopFilter').value,filterStatus=$('StatusFilter').value;
  const goals=source.goals.filter(g=>(!filterShop||g.shop===filterShop)&&(!filterStatus||g.status===filterStatus)).sort(newFirst);
  set($('Count'),goals.length?('Показано: '+goals.length+' из '+source.goals.length):'Показано: 0');
  if(!goals.length){
   add(root,'p','goals-empty',source.goals.length?'Нет целей с такими фильтрами.':'Целей пока нет. Добавьте первую в форме выше.');
   return;
  }
  for(const g of goals){
   const card=add(root,'article','goals-entry');
   const pills=add(card,'div','goals-pills');
   add(pills,'span','goals-pill',g.shop);
   add(pills,'span','goals-pill','WB '+(text(g.article)||'не указан'));
   add(pills,'span','goals-pill'+(g.status==='active'?' goals-pill--active':''),labelStatus[g.status]);
   const name=text(g.title);
   const intent=text(g.objective);
   add(card,'h3','',name||'Цель без названия');
   if(intent&&intent!==name)add(card,'p','',intent);
   flow?.render(card,g,source,(action,proposal)=>openDecision(action,proposal,g),expandedFlow);
   const hist=source.events.filter(e=>e.goal_id===g.id).sort(newFirst);
   if(hist.length){
    const details=add(card,'details','goals-events');details.dataset.goalId=g.id;details.open=expanded.has(g.id);
    add(details,'summary','','История и решения · '+hist.length);
    const timeline=add(details,'ol');
    for(const e of hist){
     const entry=add(timeline,'li');
     const header=add(entry,'div','goals-pills');
     add(header,'strong','goals-meta',Object.hasOwn(eventLabels,e.kind)?eventLabels[e.kind]:'Запись');
     time(header,e.created_at);
     if(text(e.text))add(entry,'p','',e.text);
    }
   }else add(card,'p','goals-empty','Решений пока нет.');
   const footer=add(card,'div','goals-card-actions');
   time(footer,g.created_at);
   if(g.status==='active'){
    const button=add(footer,'button','goals-button goals-button--quiet','В архив');button.type='button';button.disabled=busy;
    button.setAttribute('aria-label','В архив: '+(name||text(g.article)));
    button.onclick=()=>{
     if(busy||dialog.open)return;
     toArchive=g.id;
     set($('ArchiveText'),name?('«'+name+'» останется в истории.'): 'Цель останется в истории.');
     dialog.returnValue='cancel';dialog.showModal();
    };
   }
  }
 }
 function renderReports(){
  const root=$('Reports');
  const expanded=new Set([...root.querySelectorAll('details[open]')].map(n=>n.dataset.reportKey));
  root.replaceChildren();
  if(!source?.reports.length){add(root,'p','goals-empty','Сводок пока нет.');return;}
  const reports=[...source.reports].sort((a,b)=>text(b.report_date).localeCompare(text(a.report_date))||newFirst(a,b));
  for(const [i,r] of reports.entries()){
   const details=add(root,'details','goals-report');
   details.dataset.reportKey=[r.report_date,r.created_at].join('|');
   details.open=expanded.size?expanded.has(details.dataset.reportKey):i===0;
   const summary=add(details,'summary');
   if(day(r.report_date))time(summary,r.report_date,true);
   else set(summary,'Сводка без даты');
   add(details,'p','',text(r.body)||'Текст сводки недоступен.');
  }
 }
 async function refresh({submit=false}={}){
  const marker=++generation;
  working(true);listBusy(true);
  if(!submit)note($('ListStatus'));
  try{
   const session=await useSession();
   if(marker!==generation)return false;
   if(!session?.access_token)throw Object.assign(new Error('Войдите в панель.'),{status:401});
   const uid=session.user?.id||null;
   if(lastUser&&uid!==lastUser){
    form.reset();note($('FormStatus'));state('Проверяю доступ','Загружаю данные текущего аккаунта.');
   }
   lastUser=uid;
   const next=await request('list',{},session);
   if(marker!==generation)return false;
   source=next;listFailed=false;
   $('Access').hidden=true;$('Workspace').hidden=false;
   articleOptions();renderGoals();renderReports();
   return true;
  }catch(e){
   if(marker!==generation)return false;
   listFailed=true;
   if(e.status===401||e.status===403){
    lastUser=null;form.reset();note($('FormStatus'));
    state(e.status===401?'Нужно войти':'Нет доступа',e.status===401?'Откройте панель продавца и войдите под своим аккаунтом.':'Пульт доступен только владельцу магазина.',{login:e.status===401});
   }else if(source)note($('ListStatus'),'Не удалось обновить данные. Показан последний полученный список.',true);
   else state('Не удалось загрузить цели',e.message,{retry:true});
   return false;
  }finally{if(marker===generation){listBusy(false);working(false);}}
 }
 async function mutate(action,payload,notice){
  if(busy||!source)return;
  if(listFailed){
   note(notice,'Не удалось подтвердить предыдущий запрос. Обновите список.',true);
   return;
  }
  const marker=generation;
  const proposalDecision=action==='approve'||action==='reject';
  working(true);note(notice,action==='create'?'Сохраняю цель…':proposalDecision?'Записываю решение…':'Переношу в архив…');
  try{
   await request(action,payload);
   if(marker!==generation)return;
   if(action==='create'){article.value='';objective.value='';$('StatusFilter').value='active';$('ShopFilter').value='';}
   const ok=await refresh({submit:true});
   if(!$('Workspace').hidden){
    if(proposalDecision){
     const p=source?.proposals?.find(p=>p.id===payload.proposal_id&&p.version===payload.version);
     const job=p&&flow?.jobState(source,p);
     const info=action==='approve'?
      (ok&&p?.status==='approved'&&job==='queued'?'Эксперимент в очереди. Ничего не применено в WB.':
       ok&&p?.status==='approved'?'Согласование записано; постановка в очередь не подтверждена.':'Не удалось проверить очередь. Обновите список.'):
      (ok&&p?.status==='rejected'?'Предложение отклонено.':'Не удалось проверить решение. Обновите список.');
     note(notice,info,!(ok&&((action==='approve'&&p?.status==='approved')||(action==='reject'&&p?.status==='rejected'))));
    }else note(notice,action==='create'?(ok?'Цель добавлена.':'Цель сохранена. Список пока не обновился.'):
      (ok?'Цель перенесена в архив.':'Цель в архиве. Список пока не обновился.'));
   }
  }catch(e){
   if(marker!==generation)return;
   if(e.status===401||e.status===403){await refresh();return;}
   if(e.indeterminate){listFailed=true;note(notice,'Не удалось подтвердить результат. Обновите список перед повтором.',true);}
   else if(proposalDecision&&e.status===409){listFailed=true;note(notice,'Версия предложения изменилась. Обновите список и прочитайте новый план.',true);}
   else note(notice,e.message,true);
  }finally{if(marker===generation)working(false);}
 }
 form.addEventListener('submit',e=>{
  e.preventDefault();
  const shop=selectedShop(),value=article.value.trim(),intent=objective.value.trim();
  if(!shops.has(shop)||!value||!intent){note($('FormStatus'),'Укажи магазин, артикул и цель.',true);(!value?article:objective).focus();return;}
  const first=intent.split(/\r?\n/).find(line=>line.trim())?.trim()||intent;
  const title=first.length<=80?first:first.slice(0,79).replace(/[\ud800-\udbff]$/,'').trimEnd()+'…';
  void mutate('create',{shop,article:value,objective:intent,title},$('FormStatus'));
 });
 form.addEventListener('change',e=>{if(e.target.name==='shop'){article.value='';articleOptions();}});
 dialog.addEventListener('close',()=>{
  const id=toArchive;toArchive=null;
  if(dialog.returnValue==='archive'&&id)void mutate('archive',{goal_id:id},$('ListStatus'));
 });
 decision?.addEventListener('close',()=>{
  const selected=toDecide;toDecide=null;
  $('DecisionDetails').replaceChildren();
  if(decision.returnValue!=='confirm'||!selected||busy||listFailed)return;
  const g=source?.goals?.find(g=>g.id===selected.goal);
  const p=source?.proposals?.find(p=>p.id===selected.id&&p.goal_id===selected.goal&&p.version===selected.version);
  if(g?.shop!=='GREEN FLOW'||g.status!=='active'||p?.status!=='proposed')return;
  if(selected.action==='approve'&&!flow.approvalReady(p))return;
  void mutate(selected.action,{proposal_id:selected.id,version:selected.version},$('ListStatus'));
 });
 $('AccessRetry').onclick=$('Refresh').onclick=()=>void refresh();
 $('ShopFilter').onchange=$('StatusFilter').onchange=renderGoals;
 const auth=window.supabaseClient?.auth;
 auth?.onAuthStateChange?.((event,session)=>{
  if(event==='SIGNED_OUT'){
   ++generation;lastUser=null;listFailed=false;working(false);form.reset();note($('FormStatus'));
   state('Нужно войти','Сессия завершилась. Войдите заново.',{login:true});
  }else if(event==='SIGNED_IN'&&session?.user?.id!==lastUser){
   ++generation;form.reset();note($('FormStatus'));
   state('Проверяю доступ','Загружаю данные текущего аккаунта.');
   setTimeout(()=>void refresh(),0);
  }
 });
 void refresh();
})();
