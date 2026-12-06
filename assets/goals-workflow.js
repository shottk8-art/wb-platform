(function(){
 'use strict';
 const statuses={ready:'Данные есть',blocked:'Не хватает данных',pending:'Ожидает данных'};
 const branches={ads:'Реклама',competitors:'Карточки конкурентов',economics:'Экономика'};
 const labels={draft:'Черновик — запуск недоступен',proposed:'Готов к согласованию',approved:'Согласовано',rejected:'Отклонено',superseded:'Заменено'};
 const jobLabels={
  queued:['В очереди на запуск','Запуск проверяется автоматически в согласованном окне. Применение в WB пока не подтверждено.','warn'],
  running:['Проверяется запуск','Исполнитель обрабатывает запуск. Подтверждения применения в WB пока нет.','warn'],
  applied:['В WB применено','Чтение настроек WB подтвердило изменение. Это не итог эксперимента.','good'],
  rolling_back:['Откат проверяется','Исполнитель проверяет возврат настроек. Откат в WB пока не подтверждён.','warn'],
  completed:['Тест завершён','Возврат настроек подтверждён чтением WB. Результаты теста смотри в анализе и сводках.','good'],
  blocked:['Заблокировано','Проверки не позволили продолжить. Этот статус не подтверждает применение в WB.','warn'],
  uncertain:['Нужна сверка с WB','Последний результат не подтверждён. Повторять изменение до сверки нельзя.','warn'],
  cancelled:['Очередь отменена','Постановка в очередь отменена.','']
 };
 const fields=[
  ['period','Период'],['change','Что изменится'],['guardrails','Ограничения'],
  ['metrics','Метрики'],['stop_rules','Когда остановить'],
  ['rollback','Как откатить'],['gap','Чего не хватает'],['evidence','На чём основано']
 ];
 const hardLabels=[
  ['start_not_before','Не раньше'],['end_at','Крайний срок'],
  ['daily_spend_cap_kopecks','Потолок за сутки'],['total_spend_cap_kopecks','Потолок на весь тест']
 ];
 const hardDate=new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Moscow'});
 function hardBoundary(key,v){
  if(key.endsWith('_kopecks'))return Number.isSafeInteger(v)&&v>=0?
   new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',minimumFractionDigits:v%100?2:0}).format(v/100):'';
  return typeof v==='string'&&Number.isFinite(Date.parse(v))?hardDate.format(new Date(v))+' МСК':'';
 }
 const scopeLabels={shop:'Магазин',article:'Артикул',nm_id:'Товар WB',campaign_id:'Кампания',campaign_ids:'Кампании',daily_limit_rub:'Лимит в сутки, ₽',budget_rub:'Бюджет, ₽',from:'С',to:'До',old_value:'Текущее значение',new_value:'Новое значение'};
 const isSecret = key=>/(?:^|[_-])(token|secret|password|authorization|bearer|api[_-]?key|access[_-]?key)(?:$|[_-])/i.test(key)||/^(?:accesstoken|refreshtoken|apikey|accesskey|authorizationheader)$/i.test(key);
 const value=s=>typeof s==='string'?s.trim():'';
 const asId=s=>typeof s==='string'&&s.trim()!=='';
 const array=x=>Array.isArray(x)?x:[];
 const object=x=>x&&typeof x==='object'&&!Array.isArray(x);
 const add=(root,tag,cls,label)=>{
  const n=document.createElement(tag);if(cls)n.className=cls;if(label!==undefined)n.textContent=label;
  root.append(n);return n;
 };
 function cleanScope(x,depth=0){
  if(depth>6)return 'Не показано: вложенные данные';
  if(Array.isArray(x))return x.map(y=>cleanScope(y,depth+1));
  if(object(x))return Object.fromEntries(Object.entries(x).filter(([k])=>!isSecret(k)).map(([k,y])=>[k,cleanScope(y,depth+1)]));
  return x;
 }
 function readable(x,depth=0){
  if(depth>6)return false;
  if(Array.isArray(x))return x.every(v=>readable(v,depth+1));
  if(object(x))return Object.entries(x).every(([k,v])=>!isSecret(k)&&readable(v,depth+1));
  return x===null||typeof x==='string'||typeof x==='boolean'||typeof x==='number'&&Number.isFinite(x);
 }
 function scopeText(x){
  if(x===true)return 'Да';if(x===false)return 'Нет';if(x===null)return 'Не указано';
  if(typeof x==='string'||typeof x==='number')return String(x);
  if(Array.isArray(x)&&x.every(z=>typeof z==='string'||typeof z==='number'))return x.join(', ');
  return JSON.stringify(x);
 }
 function approvalReady(p){
  return p?.status==='proposed'&&p.can_approve===true&&asId(p.id)&&Number.isSafeInteger(p.version)&&p.version>0
   && fields.slice(0,6).every(([k])=>Boolean(value(p[k])))
   && hardLabels.every(([k])=>Boolean(hardBoundary(k,p[k])))
   && Date.parse(p.start_not_before)<Date.parse(p.end_at)
   && array(p.actions).length>0&&array(p.actions).every(a=>value(a?.title)&&value(a?.details)&&object(a?.scope)&&
      Object.keys(a.scope).length>0&&readable(a.scope));
 }
 function facts(root,p) {
  const info=add(root,'dl','goals-proposal-facts');
  for(const [key,label] of fields){
   if(key==='evidence'&&!value(p[key]))continue;
   const item=add(info,'div',key==='gap'?'goals-proposal-gap':'');
   add(item,'dt','',label);add(item,'dd','',value(p[key])||(key==='gap'?'Не указано в предложении.':'Нет в предложении.'));
  }
  for(const [key,label] of hardLabels){
   const boundary=hardBoundary(key,p[key]);if(!boundary)continue;
   const item=add(info,'div','goals-proposal-boundary');
   add(item,'dt','',label);add(item,'dd','',boundary);
  }
  const actions=array(p.actions);
  if(!actions.length)return;
  add(root,'p','goals-proposal-kicker','Конкретные действия');
  const list=add(root,'ol','goals-proposal-actions');
  for(const a of actions){
   if(!object(a))continue;
   const li=add(list,'li');
   add(li,'strong','',value(a.title)||'Действие без названия');
   if(value(a.details))add(li,'p','',value(a.details));
   const scope=object(a.scope)?Object.entries(cleanScope(a.scope)):[];
   if(scope.length){
    const dl=add(li,'dl','goals-action-scope');
    for(const [k,x] of scope){
     const entry=add(dl,'div');
     add(entry,'dt','',Object.hasOwn(scopeLabels,k)?scopeLabels[k]:k);
     add(entry,'dd','',scopeText(x)||'Не указано');
    }
   }
  }
 }
 function badge(root,label,tone){
  add(root,'span','goals-flow-badge'+(tone?' goals-flow-badge--'+tone:''),label);
 }
 function control(root,label,primary,callback){
  const b=add(root,'button','goals-button '+(primary?'goals-button--primary':'goals-button--quiet'),label);
  b.type='button';b.addEventListener('click',callback);return b;
 }
 function normalize(data){
  return {
   analyses:array(data?.analyses).filter(a=>asId(a?.goal_id)&&Object.hasOwn(branches,a?.branch)),
   proposals:array(data?.proposals).filter(p=>asId(p?.id)&&asId(p?.goal_id)&&Object.hasOwn(labels,p?.status)),
   jobs:array(data?.jobs).filter(j=>asId(j?.proposal_id)&&asId(j?.goal_id)&&Object.hasOwn(jobLabels,j?.status)),
  };
 }
 function currentJob(source,p) {
  const jobs=array(source.jobs).filter(j=>j.proposal_id===p.id&&j.goal_id===p.goal_id&&Object.hasOwn(jobLabels,j.status));
  return jobs.sort((a,b)=>String(b.updated_at||b.created_at||'').localeCompare(String(a.updated_at||a.created_at||'')))[0]||null;
 }
 function jobState(source,p) {return currentJob(source,p)?.status||null;}
 function displayedJob(job){
  if(job.status==='applied'&&job.execution?.initial?.status!=='verified'||job.status==='completed'&&job.execution?.rollback?.status!=='verified')return jobLabels.uncertain;
  return jobLabels[job.status];
 }
 function verification(root,execution,label){
  if(execution?.status!=='verified')return;
  const line=[hardBoundary('checked_at',execution.checked_at),hardBoundary('verified_kopecks',execution.verified_after_kopecks)].filter(Boolean);
  if(line.length)add(root,'p','goals-flow-note',label+': '+line.join(' · '));
 }
 function byTime(a,b){return String(b.created_at||'').localeCompare(String(a.created_at||''));}
 function render(root,goal,source,onDecision,expanded=new Set()) {
  const available=array(source.analyses).filter(a=>a.goal_id===goal.id).sort(byTime);
  const panel=add(root,'details','goals-analyses');panel.dataset.goalFlow='analysis:'+goal.id;
  panel.open=expanded.has(panel.dataset.goalFlow);
  add(panel,'summary','','Анализ: реклама, карточки, экономика');
  const list=add(panel,'ul','goals-analysis-list');
  for(const [key,label] of Object.entries(branches)){
   const row=add(list,'li');
   const entry=available.find(a=>a.branch===key);
   add(row,'strong','',label);
   badge(row,(entry&&Object.hasOwn(statuses,entry.status)?statuses[entry.status]:'Нет данных'),entry?.status==='ready'?'good':entry?.status==='blocked'?'warn':'');
   add(row,'p','',value(entry?.text)||'По этому направлению пока нет сохранённых результатов.');
  }
  const proposals=array(source.proposals).filter(p=>p.goal_id===goal.id).sort(byTime);
  if(!proposals.length){
   add(root,'p','goals-flow-empty','Предложение эксперимента ещё не сохранено.');
   return;
  }
  for(const p of proposals){
   const card=add(root,'details','goals-proposal');
   const pending=p.status==='proposed', draft=p.status==='draft';
   card.dataset.goalFlow='proposal:'+p.id;
   card.open=expanded.has(card.dataset.goalFlow)||((pending||draft)&&!expanded.has('collapsed:'+card.dataset.goalFlow));
   const header=add(card,'summary','goals-proposal-header');
   const title=add(header,'span','goals-proposal-name');
   add(title,'span','goals-proposal-kicker','Эксперимент');
   add(title,'strong','',value(p.title)||'Предложение без названия');
   const job=goal.shop==='GREEN FLOW'&&p.status==='approved'?currentJob(source,p):null;
   const state=job?displayedJob(job):
    [pending||draft?(goal.shop==='O2'?'Только анализ':goal.status==='active'&&approvalReady(p)?labels.proposed:labels.draft):
       p.status==='approved'?'Согласовано · очередь не подтверждена':labels[p.status],null,pending||draft?'warn':''];
   badge(header,state[0],state[2]);
   const inner=add(card,'div','goals-proposal-body');
   if(value(p.summary))add(inner,'p','',value(p.summary));
   facts(inner,p);
   if(job){
    add(inner,'p','goals-flow-note',state[1]);
    verification(inner,job.execution?.initial,'Сверка запуска WB');
    verification(inner,job.execution?.rollback,'Сверка отката WB');
   }
   if(p.status==='approved'&&!job)add(inner,'p','goals-flow-note','Согласование записано. Запуск не подтверждён.');
   if(draft&&goal.shop==='GREEN FLOW')add(inner,'p','goals-flow-note','Подтверждение появится, когда будут проверены условия и доступ к запуску.');
   if(!pending||goal.status!=='active')continue;
   if(goal.shop!=='GREEN FLOW'){
    add(inner,'p','goals-flow-note','O2 остаётся на чтении: из этой цели нельзя поставить изменения в очередь.');
    continue;
   }
   const controls=add(inner,'div','goals-proposal-buttons');
   if(approvalReady(p))control(controls,'ОК, согласовать тест',true,()=>onDecision('approve',p));
   else add(controls,'p','goals-flow-note',p.can_approve===true?
    'Согласование недоступно: не хватает условий, точного срока, лимита или области действий.':
    'Согласование недоступно: сервер пока не разрешил поставить этот план в очередь.');
   if(Number.isSafeInteger(p.version)&&p.version>0)control(controls,'Отклонить',false,()=>onDecision('reject',p));
  }
 }
 function modal(root,goal,p,action){
  root.replaceChildren();
  const context=[goal.shop,goal.article?'WB '+goal.article:null,'Версия '+p.version].filter(Boolean).join(' · ');
  add(root,'p','goals-proposal-kicker',context);
  add(root,'h3','',value(p.title)||'Предложение без названия');
  if(value(p.summary))add(root,'p','',value(p.summary));
  if(action==='approve')facts(root,p);
  add(root,'p','goals-flow-note',action==='approve'?
   'ОК относится только к этой версии и её действиям. План попадёт в очередь на автоматический запуск в указанном окне при выполнении проверок. Статус «В WB применено» появится только после сверки настроек с WB.':
   'Решение относится только к этой версии предложения.');
 }
 window.GoalsWorkflow={normalize,render,modal,approvalReady,jobState};
})();