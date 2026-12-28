// Local real page, deterministic read-only substitute for WBApi.cabinet.
const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {join,resolve}=require('node:path');
const root=resolve(__dirname,'..');
const pilot='02969ba6-12e3-42df-b126-68ae9ebb00e1';
const fixture=fs.readFileSync(join(root,'app.html'),'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')
 .replace('</body>', ['corbel','corbel-components','reference','promo-range','daily-range','chart-metrics','chart-builder','daily-analytics']
   .map(name=>'<script src="/assets/'+name+'.js"></script>').join('')+'</body>');
async function run(engine,width,theme){
 const browser=await engine.launch({headless:true,executablePath:process.env[engine.name().toUpperCase()+'_PATH']});
 try {
 const page=await browser.newPage({viewport:{width,height:1100}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async r=>{
   const url=new URL(r.request().url()),path=decodeURIComponent(url.pathname);
   if(url.host!=='localhost:3000')return r.abort();
   if(path==='/app.html')return r.fulfill({contentType:'text/html',body:fixture});
   if(!path.startsWith('/assets/')||path.includes('..')||!fs.existsSync(join(root,path)))return r.abort();
   return r.fulfill({path:join(root,path)});
 });
 await page.goto('http://localhost:3000/app.html#daily');
 await page.evaluate(({pilot,theme})=>{
  document.documentElement.dataset.theme=theme;
  const e=id=>document.getElementById(id);
  e('loadingScreen').hidden=true;e('appScreen').hidden=false;
  document.querySelectorAll('.app-view').forEach(x=>{const on=x.id==='secDailyAnalytics';x.hidden=!on;x.classList.toggle('is-active',on)});
  e('overviewControls').hidden=true;e('pageTitle').textContent='Углублённая аналитика';
  window.WBAccess={allowed:()=>true};
  WBDayRange.bounds=()=>({min:'2026-02-01',max:'2027-01-16'});
  window.calls=0;
  window.WBApi={shopId:pilot,cabinet:async(action,month,refresh,payload)=>{
    if(action!=='charts'){if(window.limited)throw Error('Unexpected protected request '+action);return {months:[],status:'loading'};}
    calls++;
    const D=WBDayRange,first=month+'-01',days=[];
    let i=0;
    for(let date=first;date<=D.last(D.serial(first));date=D.add(date,1)){
      const sales=(payload.article?1:10)*(12400+Math.round(5200*Math.cos(++i*2.7)));
      days.push({date,sales,profit:Math.round(sales*(.12+Math.sin(i)*.08)),qty:23+i,orders:i===9?null:84+Math.round(20*Math.sin(i/2)),buyoutCount:22+Math.round(16*Math.cos(i/2)),cancelCount:24+Math.round(18*Math.sin(i/2)),internal:1000,media:0,logistics:100,commission:800,cogs:1100,fbw:120,fbs:42,orders28:72});
    }
    for(const row of days)Object.assign(row,{clicks:0,adStats:0});
    if(month==='2027-01'){
      for(const row of days)if(row.date>'2027-01-14'){delete row.sales;delete row.profit;}
      days.length=16;
      days[15].orders=null;
    }
    return {days,...(month==='2027-01'?{through:'2027-01-14',requestedTo:'2027-01-16'}:{}),
      articles:['B','Ёлка','Елка','SKU WB 125 — очень длинное название товара с размерами 46–48','<img src=x onerror=alert()>'],stocks:!window.limited,notes:[]};
  }};
  window.ctx={userId:'local-only',shopId:pilot,active:true,marketplace:'wildberries'};
  WBDaily.setContext(ctx);
 },{pilot,theme});
 const el=id=>page.locator('#charts'+id);
 await el('Tab').click({timeout:3000});
 await el('Plot').locator('svg').waitFor({timeout:3000});
 await page.evaluate(()=>document.fonts.ready);
 assert.equal(await el('To').inputValue(),'2027-01-14');
 assert.match(await el('Freshness').textContent(),/Финансы по 14.01/);
 await el('RangeToggle').click();
 await el('RangeFrom').fill('01.01.2027');await el('RangeTo').fill('16.01.2027');
 await el('RangeApply').click();
 await el('Coverage').getByRole('button',{name:'Показать по 14.01'}).waitFor({timeout:3000});
 assert.equal(await el('Cards').locator('strong').first().textContent(),'—');
 await el('Coverage').getByRole('button').click();
 await el('Plot').locator('svg').waitFor({timeout:3000});
 assert.equal(await el('To').inputValue(),'2027-01-14');
 assert(await el('Coverage').isHidden());
 const layout=async()=>{
   const overflow=await page.evaluate(()=>[...document.querySelectorAll('#advancedTabs,#chartsPane,#chartsCards,#chartsLegend,#chartsLegend button,#chartsPane .cb-tools,#chartsPane .cb-card>button:first-child,#chartsDialog[open]')].filter(e=>e.scrollWidth>e.clientWidth+2||e.getBoundingClientRect().right>innerWidth+1).map(e=>[e.id,e.className,e.scrollWidth,e.clientWidth]));
   assert.deepEqual(overflow,[]);
 };
 const checkPeriod=async(a,b,expected)=>{
   await el('RangeToggle').click();
   await el('RangeFrom').fill(a);await el('RangeTo').fill(b);
   await el('RangeApply').click();
   await el('Plot').locator('svg').waitFor({timeout:3000});
   assert.equal(await el('Compared').textContent(),expected);
   assert.deepEqual(await el('Cards').locator('.cb-period span').allTextContents(),Array(3).fill(expected));
   assert((await el('Legend').textContent()).includes(expected));
   await layout();
 };
 await checkPeriod('01.01.2027','14.01.2027','18.12.2026–31.12.2026');
 await checkPeriod('20.12.2026','20.12.2026','19.12');
 await el('Presets').getByText('Заказы').click();
 assert.match(await el('Coverage').textContent(),/Без выкупа и отмены/);
 await el('RangeToggle').click();
 await el('RangeFrom').fill('10.01.2027');await el('RangeTo').fill('16.01.2027');
 await el('RangeApply').click();
 await el('Coverage').getByRole('button',{name:'Показать по 15.01'}).click({timeout:3000});
 assert.equal(await el('To').inputValue(),'2027-01-15');
 await el('Presets').getByText('Прибыль').click();
 await checkPeriod('07.12.2026','20.12.2026','23.11–06.12');
 assert.equal(await el('Legend').locator('i').count(),3);
 await el('Presets').getByText('Заказы').click();
 assert.match(await el('Coverage').textContent(),/13 из 14/);
 assert.equal(await el('Cards').locator('strong').first().textContent(),'—');
 const callsBeforeFocus=await page.evaluate(()=>calls);
 const selectedCard=el('Cards').getByRole('button',{name:/^Отменено из заказов/});
 const ordersLegend=el('Legend').getByRole('button',{name:/^Заказали,/});
 await selectedCard.click();
 const svg=el('Plot').locator('svg');
 assert.equal(await svg.locator('.cb-active[data-line="2"]').count(),2);
 assert.equal(await svg.locator('g[data-line]').last().getAttribute('class'),'cb-current cb-active');
 assert.equal(await el('Legend').locator('[aria-pressed=true]').textContent(),'Отменено из заказов, шт.');
 await page.waitForFunction(()=>{
   const line=(i,role)=>getComputedStyle(document.querySelector('#chartsPlot .'+role+'[data-line="'+i+'"]'));
   return +line(2,'cb-current').opacity===1&&+line(0,'cb-current').opacity<.4&&
     parseFloat(line(2,'cb-current').strokeWidth)>3&&+line(2,'cb-previous').opacity>.7&&+line(0,'cb-previous').opacity<.25;
 },null,{timeout:2500});
 await layout();
 if(process.env.CHART_PREVIEW)await page.locator('#secDailyAnalytics').screenshot({animations:'disabled',path:process.env.CHART_PREVIEW+'-orders-'+width+'.png'});
 await svg.press('ArrowRight');
 assert.match(await el('Tip').locator('.cb-tip-active').textContent(),/Отменено из заказов/);
 await svg.press('End');
 assert.match(await el('Tip').locator('b').textContent(),/20\.12.*06\.12/);
 await svg.press('Home');
 assert.match(await el('Tip').locator('b').textContent(),/07\.12.*23\.11/);
 assert.equal(await el('Table').getAttribute('data-focus'),'2');
 assert.equal(await el('Table').locator('tbody tr').count(),14);
 assert.equal(await el('Table').locator('tbody tr:first-child th small').textContent(),'23.11');
 assert.equal(await el('Table').locator('tfoot tr').count(),1);
 await svg.press('Escape');
 await ordersLegend.click();
 assert.equal(await svg.locator('.cb-active[data-line="0"]').count(),2);
 assert.equal(await selectedCard.getAttribute('aria-pressed'),'false');
 await ordersLegend.press('Enter');
 assert.equal(await svg.locator('.cb-active').count(),0);
 assert(!(await svg.getAttribute('class')||'').includes('cb-focused'));
 assert.equal(await page.evaluate(()=>calls),callsBeforeFocus);
 await el('Presets').getByText('Прибыль').click();
 assert(await el('Coverage').isHidden());
 await el('Cards').getByRole('button',{name:/^Чистая прибыль/}).click();
 assert.equal(await el('Cards').locator('[aria-pressed=true]').count(),1);
 await el('Cards').getByRole('button',{name:/^Сумма продаж/}).click();
 if(process.env.CHART_PREVIEW)await page.locator('#secDailyAnalytics').screenshot({animations:'disabled',path:process.env.CHART_PREVIEW+'-'+width+'.png'});
 const before=await page.evaluate(()=>calls);
 await el('Plot').evaluate(p=>p.scrollIntoView({block:'center',behavior:'instant'}));
 await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 await el('Plot').hover({position:{x:145,y:102}});
 assert(await el('Tip').isVisible());
 const tip=await el('Tip').boundingBox();
 assert(tip.x>=0&&tip.x+tip.width<=width&&tip.y>=0&&tip.y+tip.height<=1100);
 assert.equal(await el('Tip').locator('strong').count(),3);
 if(process.env.CHART_PREVIEW)await page.screenshot({path:process.env.CHART_PREVIEW+'-tip-'+width+'.png',animations:'disabled'});
 await el('Tab').hover();
 assert(!await el('Tip').isVisible());
 // Click the X itself, including when its checkbox is hidden by the search.
 const removeChip=async id=>{
   const chip=el('Selected').locator('[data-drop="'+id+'"]');
   await chip.scrollIntoViewIfNeeded();
   const icon=await chip.locator('svg').boundingBox();
   await page.mouse.click(icon.x+icon.width/2,icon.y+icon.height/2);
   assert.equal(await chip.count(),0);
 };
 await el('Choose').click();
 await el('Choices').locator('input[value=qty]').check();
 await el('Apply').click();
 assert.equal(await el('Plot').locator('svg > g[stroke]').count(),8);
 await el('Choose').click();
 await el('Search').fill('Логистика');
 await removeChip('qty');
 assert.equal(await el('Cards').locator('.cb-card').count(),3,'X removes the card immediately');
 assert.equal(await el('Plot').locator('svg > g[stroke]').count(),6);
 assert.equal(await el('Count').textContent(),'3 / 4');
 assert(!(await el('Legend').textContent()).includes('Выкупили'));
 assert(!(await el('Table').textContent()).includes('Выкупили'));
 assert(await el('Choices').locator('input[value=logistics]').isEnabled());
 await page.keyboard.press('Escape');
 assert.equal(await el('Cards').locator('.cb-card').count(),3);
 await el('Step').getByText('Недели').click();
 await el('Choose').click();await layout();
 assert.equal(await el('Selected').getByRole('button').count(),3);
 if(process.env.CHART_PREVIEW)await el('Dialog').screenshot({path:process.env.CHART_PREVIEW+'-modal-'+width+'.png',animations:'disabled'});
 await el('Search').fill('Логистика');
 await el('Choices').locator('input[value=logistics]').check();
 assert.equal(await el('Counter').textContent(),'Выбрано 4 из 4');
 await el('Selected').getByRole('button',{name:'Убрать Логистика'}).click();
 assert(!await el('Choices').locator('input[value=logistics]').isChecked());
 await el('Choices').locator('input[value=logistics]').check();
 await el('Apply').click();assert.equal(await el('Cards').locator('.cb-card').count(),4);
 await el('Cards').getByRole('button',{name:'Убрать Логистика'}).click();
 await el('Choose').click();
 await el('Choices').locator('input[value=profit]').uncheck();
 assert.equal(await el('Count').textContent(),'2 / 4');
 await removeChip('margin');
 await removeChip('sales');
 assert.equal(await el('Count').textContent(),'0 / 4');
 assert.equal(await el('Plot').locator('svg').count(),0);
 await el('Close').click();
 assert(await el('Cards').locator('.cb-empty').isVisible());
 await el('Choose').click();
 assert.equal(await el('Selected').getByRole('button').count(),0);
 await el('Choices').locator('input[value=profit]').check();
 await el('Close').click();
 assert.equal(await el('Cards').locator('.cb-card').count(),1);
 await el('Cards').getByRole('button',{name:'Убрать Чистая прибыль'}).click();
 assert(await el('Cards').locator('.cb-empty').isVisible());
 await el('Presets').getByText('Реклама',{exact:true}).click();
 assert.equal(await el('Cards').locator('strong').last().textContent(),'—');
 assert.match(await el('Cards').locator('.cb-detail').last().textContent(),/Клики по рекламе = 0/);
 assert.doesNotMatch(await el('Note').textContent(),/нет полной статистики кампаний/);
 await el('Presets').getByText('Остатки').click();
 assert.equal(await page.evaluate(()=>calls),before);
 await el('RangeToggle').click();
 await el('RangePopover').getByText('Последние 7 дней').click();
 await page.keyboard.press('Escape');
 for(const name of ['Елка','Ёлка']){
   const fetched=await page.evaluate(()=>calls);
   await el('Article').click();await el('Search').fill('елка');
   assert.equal(await el('Choices').getByRole('button').count(),2);
   await el('Choices').getByRole('button',{name,exact:true}).click();
   await el('Plot').locator('svg').waitFor({timeout:3000});
   assert((await page.evaluate(()=>calls))>fetched);
 }
 await el('Article').click();
 await el('Search').fill('SKU');await el('Choices').locator('button').first().click();
 await el('Plot').locator('svg').waitFor({timeout:3000});
 await layout();
 await el('Compare').uncheck();
 await el('Plot').locator('svg').waitFor({timeout:3000});
 assert.equal(await el('Cards').locator('.cb-period').count(),0);
 assert.equal(await el('Legend').locator('.cb-prior').count(),0);
 assert.equal(await el('Table').locator('small').count(),0);
 await el('Legend').locator('button').first().click();
 assert.equal(await el('Plot').locator('.cb-active').count(),1);
 assert.equal(await el('Plot').locator('.cb-previous').count(),0);
 await el('Step').getByText('Месяцы').click();
 await el('Table').locator('summary').click();
 assert(await el('Table').locator('table').isVisible());
 if(width<=640)assert(await el('Table').locator('div').evaluate(p=>p.scrollWidth<=p.clientWidth+1));
 await page.evaluate(()=>WBDaily.setContext({...ctx,marketplace:'ozon'}));
 assert(await el('Tab').isHidden());assert(await el('Pane').isHidden());
 assert.equal(await el('Cards').textContent(),'');
 await page.evaluate(()=>WBDaily.setContext({...ctx,shopId:'11111111-1111-4111-8111-111111111111'}));
 assert(await el('Tab').isHidden());
 // A member without Daily or Stocks lands directly on the WB chart, even after leaving Ozon.
 await page.evaluate(()=>{
   window.limited=true;WBAccess.allowed=()=>false;
   window.member={...ctx,userId:'member',marketplace:'ozon',chartsAllowed:true,stocksAllowed:false};
   WBDaily.setContext(member);
 });
 await el('Plot').locator('svg').waitFor({timeout:3000});
 assert.equal(await page.locator('#dailyAnalyticsLink span').textContent(),'Конструктор графиков');
 assert(await page.locator('#advancedTabs').isHidden());
 assert(await page.locator('#advancedScope').isHidden());
 assert(await page.locator('#dailyPane').isHidden());assert(await page.locator('#unitPane').isHidden());
 assert.equal(await el('Presets').getByText('Остатки').count(),0);
 await page.evaluate(()=>document.querySelector('#unitTab').click());
 assert(await el('Pane').isVisible());
 await layout();
 if(width===390||width===375){
   await page.setViewportSize({width:740,height:320});
   await el('Choose').click();
   await layout();
   assert((await el('Choices').boundingBox()).height>65);
   assert((await el('Apply').boundingBox()).y<285);
   await el('Close').click();
 }
 await page.evaluate(()=>WBDaily.setContext({...member,stockOnly:true}));
 assert(await el('Pane').isHidden());assert.equal(await el('Cards').textContent(),'');
 await page.evaluate(()=>WBDaily.setContext({...member,shopId:'11111111-1111-4111-8111-111111111111'}));
 assert(await el('Tab').isHidden());assert(await page.locator('#dailyAnalyticsLink').isHidden());
 if(width===1440||width===390){
   // Rapid filter changes must neither read the same month twice nor
   // publish the first account's delayed response into the next session.
   await page.evaluate(()=>{
     window.waiting=[];
     const api=WBApi.cabinet;
     WBApi.cabinet=(...args)=>new Promise(resolve=>waiting.push({month:args[1],resolve:()=>resolve(api(...args))}));
     WBDaily.setContext(member);
     document.getElementById('chartsCompare').click();
     document.getElementById('chartsCompare').click();
     document.getElementById('chartsReload').click();
   });
   assert.deepEqual(await page.evaluate(()=>waiting.map(r=>r.month).sort()),['2026-12','2027-01']);
   assert.equal(await el('Cards').textContent(),'');
   await page.evaluate(()=>{WBDaily.setContext({...member,userId:'second-member'});});
   assert.equal(await page.evaluate(()=>waiting.length),4);
   await page.evaluate(()=>{waiting[0].resolve();waiting[1].resolve();});
   assert.equal(await el('Cards').textContent(),'');
   assert.equal(await el('Pane').getAttribute('aria-busy'),'true');
   await page.evaluate(()=>{waiting[3].resolve();waiting[2].resolve();});
   await el('Plot').locator('svg').waitFor({timeout:3000});
   assert.equal(await el('Pane').getAttribute('aria-busy'),'false');
   assert.equal(await el('To').inputValue(),'2027-01-14');
   await page.evaluate(()=>{WBApi.cabinet=async()=>{throw Error('Сеть временно недоступна')};});
   await el('Reload').click();
   await el('Status').getByText(/Сеть временно/).waitFor({timeout:2000});
   assert.equal(await el('Cards').textContent(),'');
   assert.equal(await el('Table').locator('table').count(),0);
   assert.equal(await el('Plot').locator('svg').count(),0);
 }
 assert.deepEqual(errors,[]);
 console.log(engine.name(),width,theme,'OK');
 }finally{await browser.close();}
}
(async()=>{for(const t of [[chromium,1440,'light'],[chromium,375,'light'],[webkit,390,'dark'],[chromium,768,'dark'],[chromium,320,'light'],[webkit,1280,'dark']])await run(...t)})().catch(e=>{console.error(e);process.exitCode=1;});
