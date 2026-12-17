// Real pages with test shops. Only the ephemeral loopback server and local files are served.
// CHART_JS may point to a local Chart.js UMD bundle instead of an installed chart.js package.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
import {once} from 'node:events';
import {overviewServer} from './overview-date-preview.mjs';

const require=createRequire(import.meta.url);
const {chromium}=require(process.env.GOALS_PLAYWRIGHT||'playwright-core');
const bundle=process.env.CHART_JS||path.join(path.dirname(require.resolve('chart.js')),'chart.umd.js');
const root=path.resolve(import.meta.dirname,'..');
const browser=await chromium.launch({executablePath:process.env.GOALS_CHROMIUM||undefined});
const errors=[];

function publicShop(){
  window.reads=[];
  window.supabase={createClient:()=>({
    rpc:async(_,params)=>({data:params.p_marketplace==='wildberries'?[9,10,11].map(month=>({year:2026,month})):[]}),
    from(table){
      const f={};
      const q={
        select(){return q},eq(k,v){f[k]=v;return q},order(){return q},
        async maybeSingle(){
          if(table==='shops')return {data:{name:'Магазин примера',id:'fixture',slug:'test',tax_rate:6}};
          window.reads.push([table,f.month,f.marketplace]);
          if(f.month===10&&f.marketplace==='wildberries'&&window.delayed)await new Promise(r=>window.finishOld=r);
          if(f.month===9&&window.broken)return {error:new Error('Synthetic error')};
          const value=f.marketplace==='ozon'?50:f.month*1000;
          return {data:{...f,marketplace:f.marketplace,sales_amount:value,bought_qty:10,transfer_total:value-200,transfer_goods:value-100,delivery_cost:100}};
        },
        async range(){return {data:table==='sku_sales'?[{article:'sample',name:'Товар',bought_qty:10,revenue:f.month*1000}]:[{article:'sample',name:'Товар',cost_price:400}]}}
      };return q;
    }
  })};
}

try{
  overviewServer.listen(0,'127.0.0.1');
  await once(overviewServer,'listening');
  const base='http://127.0.0.1:'+overviewServer.address().port;
  const page=await browser.newPage({viewport:{width:1440,height:950},reducedMotion:'reduce'});
  page.setDefaultTimeout(4500);
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>{
    const url=new URL(route.request().url()),file=url.pathname;
    if(file.endsWith('chart.umd.min.js'))return route.fulfill({path:bundle});
    if(url.origin!==base)return route.fulfill({body:'',contentType:'application/javascript'});
    if(file==='/assets/config.js')return route.fulfill({body:'window.WB_CONFIG={};',contentType:'application/javascript'});
    if(['/demo.html','/index.html'].includes(file))return route.fulfill({path:path.join(root,file)});
    return route.continue();
  });
  const $=s=>page.locator(s);
  const search=async q=>{
    await page.keyboard.press('Control+k');
    await $('.finder input').fill(q);
  };
  await page.goto(base+'/demo.html#overview');
  await $('#kpiRow button').first().waitFor();
  assert.equal(await $('#kpiRow button').count(),4);
  await $('#kpiRow [data-trend-metric="profit"]').click();
  assert.equal(await $('#kpiRow .is-selected').getAttribute('data-trend-metric'),'profit');
  await $('#stockOverviewNotice').click();
  await $('#secStocks').waitFor();
  await $('#stockConfigure').click();
  const tracked=$('[data-stock-warehouse="fbs"] [data-rule="tracked"]');
  await tracked.uncheck();
  await $('#stockSaveSettings').click();
  await page.waitForFunction(()=>document.getElementById('stockSettingsStatus').textContent==='Сохранено');
  assert.equal(await tracked.isChecked(),false);
  assert.equal(await $('#stockWarehouse option[value="fbs"]').count(),0);
  assert.equal(await $('#stockWarehouse option[value="wb-cfo"]').count(),1);
  await search('юнит');
  await page.keyboard.press('Enter');
  await $('#unitPane').waitFor();
  assert.equal(await $('#unitTab').getAttribute('aria-selected'),'true');
  await search('serum');
  await page.keyboard.press('Enter');
  const sampleCost=$('#costsBody tr[data-article="serum"] input');
  await sampleCost.fill('430.21');
  await sampleCost.press('Enter');
  await page.waitForFunction(()=>window.WBDemo.sample.state.costs.get('serum')===430.21);
  await $('#costSearch').fill('нет такого товара');
  await $('#costReset').click();
  assert.equal(await $('#costsBody tr:visible').count(),6);
  await $('.shell-actions [data-theme-toggle]').click();
  assert.equal(await $('html').getAttribute('data-theme'),'dark');
  await page.setViewportSize({width:320,height:800});
  for(const view of ['overview','daily','stocks','promos','reports','settings','costs']){
    await $('#mobileMenuBtn').click();
    await $('.side-menu a[data-view="'+view+'"]').click();
    await $('.app-view.is-active[data-view="'+view+'"]').first().waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320,view+' horizontal overflow');
  }
  await page.setViewportSize({width:1366,height:850});
  await page.goto(base+'/app.html#overview');
  await $('#costsBody tr[data-article]').first().waitFor({state:'attached'});
  await search('юнит');
  assert.equal(await $('.finder-results button').count(),0,'hidden daily section');
  await $('.finder input').fill('отчеты');
  await page.keyboard.press('Enter');
  await $('#secUploadForms').waitFor();
  let pickers=0;
  page.on('filechooser',()=>pickers++);
  await $('.dz-period-row .select-trigger').first().press('Enter');
  await page.keyboard.press('Escape');
  assert.equal(pickers,0,'selecting the month cannot open the uploader');
  assert(await $('.dz-period-row .select-value').first().evaluate(e=>e.scrollWidth<=e.clientWidth));
  await page.evaluate(()=>{
    const old=WBUpload.listCosts;
    WBUpload.listCosts=async(...args)=>[...await old(...args),{article:'TEST-102',name:'Тестовый товар',cost_price:0},{article:'TEST-101',name:'Подарок',cost_price:0,zero_cost_confirmed:true}];
    window.saved=[];
    WBUpload.saveCostPrice=async(...args)=>saved.push(args);
    document.dispatchEvent(new CustomEvent('wb:section-access'));
  });
  await $('#costsBody tr[data-article="TEST-102"]').waitFor({state:'attached'});
  await search('тестовый');
  assert.equal(await $('.finder-results button').count(),1);
  await page.keyboard.press('Enter');
  await $('#costSearch').waitFor();
  assert.equal(await $('#costSearch').inputValue(),'TEST-102');
  assert.equal(await $('#costsBody tr:visible').count(),1);
  assert.equal(await $('#costMissing').textContent(),'1');
  assert.equal(await $('#costsBody tr[data-article="TEST-101"] input').inputValue(),'0');
  await $('#costSearch').fill('');
  await $('[data-cost-scope="missing"]').click();
  const field=$('#costsBody tr[data-article="TEST-102"] input');
  assert.equal(await field.inputValue(),'');
  await field.fill('12.245');
  await field.press('Enter');
  assert.equal(await page.evaluate(()=>saved.length),0,'too many decimals');
  await field.fill('12.25');
  await field.press('Enter');
  await page.waitForFunction(()=>document.getElementById('costMissing').textContent==='0');
  assert.equal(await page.evaluate(()=>saved[0][4]),12.25);
  await $('[data-cost-scope="all"]').click();
  await field.fill('');
  await field.press('Enter');
  assert.equal(await page.evaluate(()=>saved.length),1,'empty cost cannot be saved as zero');
  await field.press('Escape');
  assert.equal(await field.inputValue(),'12.25');
  await field.fill('27.33');
  await $('.side-menu a[data-view="reports"]').click();
  await $('#reportMarketplace [data-marketplace="ozon"]').click();
  await $('.side-menu a[data-view="costs"]').click();
  assert.equal(await field.inputValue(),'27.33','report source change keeps draft cost');
  assert.equal(await $('#costEdited').textContent(),'1');
  await field.press('Escape');
  await search('TEST-102');
  await page.evaluate(()=>document.querySelector('.side-menu a[data-view="costs"]').hidden=true);
  await page.waitForFunction(()=>!document.querySelector('.finder-results button'));
  await page.keyboard.press('Escape');

  await page.addInitScript(publicShop);
  await page.goto(base+'/index.html?shop=test');
  const total=async()=>Number((await $('#kpiRow .kpi-number').first().innerText()).replace(/\s/g,''));
  await $('#publicMetrics').waitFor();
  assert.equal(await page.evaluate(()=>reads.some(row=>row[2]==='ozon')),false,'incomplete marketplace excluded');
  await page.evaluate(()=>window.delayed=true);
  await $('#periodSelect').selectOption('2026-10');
  await page.waitForFunction(()=>!!window.finishOld);
  assert.equal(await $('#publicMetrics').isVisible(),false);
  await $('#periodSelect').selectOption('2026-9');
  await $('#publicMetrics').waitFor();
  assert.equal(await total(),9000);
  await page.evaluate(()=>{window.delayed=false;window.finishOld()});
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  assert.equal(await total(),9000,'late October response did not replace September');
  await page.evaluate(()=>window.broken=true);
  await $('#periodSelect').dispatchEvent('change');
  await $('#publicRetry').waitFor();
  assert.equal(await $('#publicMetrics').isVisible(),false);
  await page.evaluate(()=>window.broken=false);
  await $('#publicRetry').click();
  await $('#publicMetrics').waitFor();
  assert.equal(await total(),9000);
  assert.deepEqual(errors,[]);
  console.log('Seller workspace PASS: demo, stocks, dark mobile, navigation permissions, report picker, costs and public period races.');
}finally{
  await browser.close();
  overviewServer.close();
}
