import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.GOALS_PLAYWRIGHT||'playwright-core');
const opts={headless:true,args:['--no-sandbox']};
if(process.env.GOALS_CHROMIUM)opts.executablePath=process.env.GOALS_CHROMIUM;
const [doc,theme,reference,css,script,workflow]=await Promise.all(['goals.html','assets/corbel.css','assets/reference.css','assets/goals.css','assets/goals.js','assets/goals-workflow.js'].map(p=>fs.readFile(new URL('../'+p,import.meta.url),'utf8')));
const html=doc.replace(/<script[^>]*>[\s\S]*?<\/script>/g,'')
 .replace(/<link rel="stylesheet"[^>]+>/g,'').replace('</head>','<style>'+theme+reference+css+'<\/style></head>');
const browser=await chromium.launch(opts);
try{
 const page=await browser.newPage({viewport:{width:320,height:780}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const inject=async(page,mode)=>{
  await page.setContent(html);
  await page.evaluate(mode=>{
   const reqs=[];const goals=[
    {id:'a',shop:'GREEN FLOW',title:'Хлорофилл: выкупы',objective:'Повысить выкупы без потери прибыли',article:'1000010001',status:'active',created_at:'2026-12-06T12:00:00Z'},
    {id:'b',shop:'O2',title:'Новая цель O2',objective:'Сверить остатки',article:'DEMO-002',status:'active',created_at:'2026-12-05T09:00:00Z'},
   ];
   const events=[{goal_id:'a',kind:'decision',text:'Проверить пять регионов.',created_at:'2026-12-06T14:10:00Z'}];
   const reports=[{report_date:'2026-12-06',body:'Отчёт по двум магазинам.',created_at:'2026-12-06T15:05:00Z'}];
   const fields={version:2,status:'proposed',can_approve:true,start_not_before:'2026-12-07T09:00:00Z',end_at:'2026-12-10T15:00:00Z',daily_spend_cap_kopecks:250000,total_spend_cap_kopecks:750000,title:'Тест ставки WB',summary:'Проверить выкупы хлорофилла',period:'7–10 декабря (МСК)',change:'Изменить ставку 15 → 16 ₽',guardrails:'Не превышать 2 500 ₽ в сутки.',metrics:'Выкупы и прибыль после рекламы.',stop_rules:'Остановить при достижении лимита.',rollback:'Вернуть ставку 15 ₽.',gap:'Когорта созревает с задержкой.',evidence:'Срез 6 декабря.',
    actions:[{kind:'bid',title:'Только кампания 40000123',details:'15 → 16 ₽, без изменения бюджета',scope:{campaign_id:'40000123',shop:'GREEN FLOW'}}],created_at:'2026-12-06T14:10:00Z'};
   const proposals=[{...fields,id:'proposal-a',goal_id:'a'},{...fields,id:'proposal-b',goal_id:'b',title:'O2 только читать'},
     {...fields,id:'proposal-gap',goal_id:'a',title:'Неполный план',period:null},
     {...fields,id:'proposal-blocked',goal_id:'a',title:'Сервер не дал доступ',can_approve:false}];
   const analyses=[{goal_id:'a',branch:'ads',status:'ready',text:'Подтверждён CPC.'},{goal_id:'a',branch:'competitors',status:'blocked',text:'Нет доказуемого среза.'}];
   const jobs=[];
   window.goalsMock={reqs,goals,mode,proposals,jobs};
   window.WB_CONFIG={SUPABASE_URL:'https://fixture.invalid',SUPABASE_ANON_KEY:'fixture'};
   window.WBAuth={getSession:async()=>window.goalsMock.mode==='signed-out'?null:{access_token:'test-session',user:{id:'fixture'}}};
   window.fetch=async(url,params)=>{
    if(!url.endsWith('/functions/v1/owner-goals'))throw Error('Wrong owner goals path');
    const data=JSON.parse(params.body);
    reqs.push(data);
    if(window.goalsMock.mode==='denied')return {ok:false,status:403};
    if(window.goalsMock.mode==='offline')throw Error('No network');
    if(data.action==='create')goals.unshift({...data,id:'c',status:'active',created_at:'2026-12-06T16:05:00Z'});
    if(data.action==='archive')goals.find(g=>g.id===data.goal_id).status='archived';
    if(data.action==='approve'||data.action==='reject'){
     const p=proposals.find(p=>p.id===data.proposal_id);
     if(!p||p.version!==data.version)return {ok:false,status:409};
     p.status=data.action==='approve'?'approved':'rejected';
     if(data.action==='approve')jobs.push({id:'job',proposal_id:p.id,goal_id:p.goal_id,status:'queued',created_at:'2026-12-06T16:00:00Z'});
    }
    return {ok:true,status:200,json:async()=>({goals,events,reports,analyses,proposals,jobs})};
   };
  },mode);
  await page.addScriptTag({content:workflow});
  await page.addScriptTag({content:script});
 };
 await inject(page,'active');
 await page.getByRole('heading',{name:'Новая цель',exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320);
 assert(await page.locator('#goalsSave').evaluate(b=>b.getBoundingClientRect().bottom)<780);
 assert.equal(await page.getByRole('link',{name:'Панель продавца'}).getAttribute('href'),'/app.html');
 assert.match(await page.locator('#goalsCount').innerText(),/1 из 1/);
 assert.match(await page.locator('#goalsReports').innerText(),/Отчёт по двум магазинам/);
 await page.getByText('История и решения · 1').click();
 assert.match(await page.locator('#goalsList').innerText(),/Проверить пять регионов/);
 const green=page.locator('article').filter({has:page.getByRole('heading',{name:'Хлорофилл: выкупы'})});
 await green.getByText('Анализ: реклама, карточки, экономика').click();
 assert.match(await green.innerText(),/Подтверждён CPC|Нет доказуемого среза/);
 assert.match(await green.innerText(),/Экономика\s*Нет данных/);
 assert.equal(await page.getByRole('heading',{name:'Новая цель O2'}).count(),0);
 assert.equal(await page.getByRole('radio',{name:'O2',exact:true}).count(),0);
 assert.equal(await page.getByRole('radio',{name:'Wear Plus',exact:true}).isDisabled(),true);
 assert.equal(await green.getByRole('button',{name:'ОК, согласовать тест'}).count(),1);
 assert.match(await green.innerText(),/Согласование недоступно/);
 assert.match(await green.innerText(),/Черновик — запуск недоступен/);
 assert.match(await green.innerText(),/Готов к согласованию/);
 await green.getByRole('button',{name:'ОК, согласовать тест'}).click();
 const approval=page.getByRole('dialog');
 assert.match(await approval.innerText(),/Версия 2/);
 assert.match(await approval.innerText(),/7–10 декабря|15 → 16/);
 assert.match(await approval.innerText(),/Потолок на весь тест\s*7\s500\s*₽/);
 assert.match(await approval.innerText(),/Не раньше\s*07\.12\.2026, 12:00 МСК/);
 assert.match(await approval.innerText(),/Когда остановить/);
 assert.match(await approval.innerText(),/Как откатить/);
 assert.equal((await page.evaluate(()=>window.goalsMock.reqs)).filter(r=>r.action==='approve').length,0);
 await approval.getByRole('button',{name:'Отмена',exact:true}).click();
 await green.getByRole('button',{name:'ОК, согласовать тест'}).click();
 await approval.getByRole('button',{name:'ОК, поставить в очередь',exact:true}).click();
 await page.getByText('Эксперимент в очереди. Ничего не применено в WB.').waitFor();
 assert.deepEqual((await page.evaluate(()=>window.goalsMock.reqs)).find(r=>r.action==='approve'),{action:'approve',proposal_id:'proposal-a',version:2});
 assert.equal(await green.getByText('В очереди на запуск',{exact:true}).count(),1);
 assert.match(await green.innerText(),/Запуск проверяется автоматически в согласованном окне/);
 const draftStates=[
  ['running',{},'Проверяется запуск'],
  ['applied',{},'Нужна сверка с WB'],
  ['applied',{initial:{status:'verified',checked_at:'2026-12-07T09:02:00Z',verified_after_kopecks:1600}},'В WB применено'],
  ['rolling_back',{},'Откат проверяется'],
  ['completed',{},'Нужна сверка с WB'],
  ['completed',{rollback:{status:'verified',checked_at:'2026-12-10T15:01:00Z',verified_after_kopecks:1500}},'Тест завершён'],
  ['blocked',{},'Заблокировано'],
  ['uncertain',{},'Нужна сверка с WB']
 ];
 for(const [status,execution,label] of draftStates){
  await page.evaluate(([status,execution])=>Object.assign(window.goalsMock.jobs[0],{status,execution}),[status,execution]);
  await page.getByRole('button',{name:'Обновить',exact:true}).click();
  await green.getByText(label,{exact:true}).waitFor();
  assert.equal(await green.getByText('В WB применено',{exact:true}).count(),label==='В WB применено'?1:0);
  assert.equal(await green.getByText('Тест завершён',{exact:true}).count(),label==='Тест завершён'?1:0);
 }

 assert.doesNotMatch(await green.innerText(),/Выполнено|Применён в WB/);
 if(process.env.GOALS_SCREENSHOT)await page.screenshot({path:process.env.GOALS_SCREENSHOT,fullPage:true});
 await page.locator('#goalsShopFilter').selectOption('GREEN FLOW');
 assert.match(await page.locator('#goalsCount').innerText(),/1 из 1/);
 assert.equal(await page.locator('#goalsArticles option').first().getAttribute('value'),'1000010001');
 await page.getByLabel('Артикул товара WB').fill('0001-2');
 await page.getByLabel('Чего хотите добиться?').fill('Вывести маржу из минуса.\nСохранять объём.');
 await page.getByRole('button',{name:'Создать цель'}).click();
 await page.getByRole('heading',{name:'Вывести маржу из минуса.'}).waitFor();
 const calls=await page.evaluate(()=>window.goalsMock.reqs);
 assert.deepEqual(calls.find(r=>r.action==='create'),{action:'create',shop:'GREEN FLOW',article:'0001-2',objective:'Вывести маржу из минуса.\nСохранять объём.',title:'Вывести маржу из минуса.'});
 await page.getByRole('button',{name:'В архив: Вывести маржу из минуса.'}).click();
 const modal=page.getByRole('dialog');
 await modal.getByRole('button',{name:'В архив',exact:true}).click();
 await page.getByText('Цель перенесена в архив.').waitFor();
 await page.locator('#goalsStatusFilter').selectOption('archived');
 await page.getByRole('heading',{name:'Вывести маржу из минуса.'}).waitFor();
 assert.match(await page.locator('#goalsList').innerText(),/В архиве/);
 assert.deepEqual((await page.evaluate(()=>window.goalsMock.reqs)).find(r=>r.action==='archive'),{action:'archive',goal_id:'c'});
 await page.evaluate(()=>window.goalsMock.mode='offline');
 await page.getByRole('button',{name:'Обновить',exact:true}).click();
 await page.getByText('Не удалось обновить данные. Показан последний полученный список.').waitFor();
 assert.match(await page.locator('#goalsList').innerText(),/Вывести маржу из минуса/);
 assert.deepEqual(errors,[]);
 const guest=await browser.newPage();
 await inject(guest,'signed-out');
 await guest.getByRole('heading',{name:'Нужно войти'}).waitFor();
 assert.equal(await guest.evaluate(()=>window.goalsMock.reqs.length),0);
 assert.equal(await guest.locator('#goalsWorkspace').isVisible(),false);
 await inject(guest,'denied');
 await guest.getByRole('heading',{name:'Нет доступа'}).waitFor();
 assert.equal(await guest.locator('#goalsWorkspace').isVisible(),false);
 console.log('Goals Chromium: 320px, navigation, create, exact-version GREEN FLOW queue approval, shop picker hides O2 and blocks Wear Plus without access, history, reports, archive and auth isolation PASS.');
}finally{await browser.close();}
