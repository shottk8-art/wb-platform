import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.GOALS_PLAYWRIGHT||'playwright-core');
const opts={headless:true,args:['--no-sandbox']};
if(process.env.GOALS_CHROMIUM)opts.executablePath=process.env.GOALS_CHROMIUM;
const [doc,css,script]=await Promise.all(['goals.html','assets/goals.css','assets/goals.js'].map(p=>fs.readFile(new URL('../'+p,import.meta.url),'utf8')));
const html=doc.replace(/<script[^>]*>[\s\S]*?<\/script>/g,'')
 .replace(/<link rel="stylesheet"[^>]+>/,'<style>'+css+'<\/style>');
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
   window.goalsMock={reqs,goals,mode};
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
    return {ok:true,status:200,json:async()=>({goals,events,reports})};
   };
  },mode);
  await page.addScriptTag({content:script});
 };
 await inject(page,'active');
 await page.getByRole('heading',{name:'Новая цель',exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320);
 assert(await page.locator('#goalsSave').evaluate(b=>b.getBoundingClientRect().bottom)<780);
 assert.equal(await page.getByRole('link',{name:'Панель продавца'}).getAttribute('href'),'/app.html');
 assert.match(await page.locator('#goalsCount').innerText(),/2 из 2/);
 assert.match(await page.locator('#goalsReports').innerText(),/Отчёт по двум магазинам/);
 await page.getByText('История и решения · 1').click();
 assert.match(await page.locator('#goalsList').innerText(),/Проверить пять регионов/);
 if(process.env.GOALS_SCREENSHOT)await page.screenshot({path:process.env.GOALS_SCREENSHOT,fullPage:true});
 await page.locator('#goalsShopFilter').selectOption('O2');
 assert.match(await page.locator('#goalsCount').innerText(),/1 из 2/);
 await page.getByRole('radio',{name:'O2',exact:true}).check();
 assert.equal(await page.locator('#goalsArticles option').first().getAttribute('value'),'DEMO-002');
 await page.getByLabel('Артикул товара WB').fill('0001-2');
 await page.getByLabel('Чего хочешь добиться?').fill('Вывести маржу из минуса.\nСохранять объём.');
 await page.getByRole('button',{name:'Создать цель'}).click();
 await page.getByRole('heading',{name:'Вывести маржу из минуса.'}).waitFor();
 const calls=await page.evaluate(()=>window.goalsMock.reqs);
 assert.deepEqual(calls.find(r=>r.action==='create'),{action:'create',shop:'O2',article:'0001-2',objective:'Вывести маржу из минуса.\nСохранять объём.',title:'Вывести маржу из минуса.'});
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
 console.log('Goals Chromium: 320px, navigation, create + manual article, history, daily reports, archive, access and error isolation PASS.');
}finally{await browser.close();}
