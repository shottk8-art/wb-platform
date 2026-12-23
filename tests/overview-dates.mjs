import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {readOverviewDates,previousDates,buildOverviewMonth} from '../supabase/functions/wb-api/overview-dates.ts';
import {saveManualExpenseDates,manualExpenseSlice,expenseEntries} from '../supabase/functions/wb-api/manual-expenses.ts';
import {calculateDaily} from '../supabase/functions/wb-api/daily.ts';
import {readCabinet} from '../supabase/functions/wb-api/cabinet.ts';
import {actionSections} from '../supabase/functions/wb-api/sections.ts';
import {CHART_SHOP} from '../supabase/functions/wb-api/chart-collection.ts';
import {fixture,shopId,period} from './fixtures/overview-dates.mjs';
const body={marketplace:'wildberries',source:'api',from:'2026-11-05',to:'2026-11-06'};
const f=fixture(),r=await readOverviewDates(f.admin,shopId,body),m=r.current.months[0];
assert.equal(r.current.status,'ready');assert.equal(m.total.sales,'2500.00');assert.equal(m.total.quantity,4);assert.equal(m.total.cogs,'500.00');assert.equal(m.total.internal_ads,'50.00');assert.equal(m.total.media_ads,'20.00');assert.equal(m.total.orders_amount,null);
assert.equal(m.products.find(p=>p.article.toLowerCase()==='a').sales,'1000.00');assert.equal(m.total.net_profit,'1220.00');assert.equal(m.total.payout,'1920.00');
assert.equal(f.calls.filter(c=>c.table==='wb_api_preview_jobs'&&c.filters.some(([,k,v])=>k==='date_from'&&v==='2026-11-01')).length,1,'daily and products reuse one complete model read');
assert.equal(f.calls.filter(c=>c.table==='sku_costs').length,1,'one cost catalogue per request');
const wb=vm.createContext({window:{},console,Intl,Map,Set,Date,Math,Number,BigInt});
for(const file of ['dashboard.js','period-range.js','daily-range.js','overview-dates.js'])vm.runInContext(readFileSync(new URL('../assets/'+file,import.meta.url),'utf8'),wb);
const normalized=wb.window.WBOverviewDates.normalize(r);assert.equal(normalized.derived.netProfit,1220);assert.ok(Math.abs(normalized.derived.rates.drrSales-2.8)<1e-12);assert.equal(normalized.trend.length,2);assert.equal(normalized.trend[0].date,body.from);
assert.equal(normalized.derived.skuRows.reduce((n,p)=>n+p.revenue,0),2500,'SKU revenue matches the selected days');
// Exercise the real pilot path through the overview and its chart without contacting WB.
const wbPilot=fixture();
for(const [table,rows] of Object.entries(wbPilot.tables))for(const row of rows){
 if(table==='shops')row.id=CHART_SHOP;
 if(row.shop_id===shopId)row.shop_id=CHART_SHOP;
}
const history=wbPilot.tables.wb_chart_days=[
 {shop_id:CHART_SHOP,day:body.from,funnel:[{orderSum:299.75},{orderSum:200.25}]},
 {shop_id:CHART_SHOP,day:body.to,funnel:[{orderSum:1500}]},
 {shop_id:shopId,day:body.to,funnel:[{orderSum:99999}]}
];
const pilotOverview=async()=>wb.window.WBOverviewDates.normalize(await readOverviewDates(wbPilot.admin,CHART_SHOP,body));
const pilot=await pilotOverview();
assert.equal(pilot.derived.rep.orders_amount,2000);
assert.ok(Math.abs(pilot.derived.rates.drrOrders-3.5)<1e-10);
assert.equal(pilot.trend[0].drrOrders,10);
assert.equal(pilot.previous.rates.drrOrders,null);
assert.equal(wbPilot.calls.filter(c=>c.table==='wb_chart_days').length,1);
const series=wb.window.WBOverviewDates.interaction(pilot.trend,'drrOrders',{unit:'%'});
assert.equal(series.summary,3.5);
for(const partial of [null,[],[{orderSum:500},{orderSum:null}],[{orderSum:-1}]]){
 history[1].funnel=partial;
 const result=await pilotOverview();
 assert.equal(result.derived.rates.drrOrders,null);assert.equal(result.trend[1].drrOrders,null);
 assert.equal(result.trend[0].drrOrders,10);
}
history[1].funnel=[{orderSum:0}];
const zero=await pilotOverview();
assert.equal(zero.derived.rep.orders_amount,500);assert.equal(zero.trend[1].drrOrders,null);
assert.equal(wb.window.WBOverviewDates.interaction(zero.trend,'drrOrders',{unit:'%'}).summary,14);
const entry={id:'expense-00001',date:'2026-11-06',kind:'operating',amount:'100.25',note:'Упаковка'};
const dated=fixture(undefined,{operational_expenses:'100.25',dated_expenses:[entry]});
const rd=await readOverviewDates(dated.admin,shopId,body);assert.equal(rd.current.months[0].total.net_profit,'1119.75');assert.equal(rd.current.months[0].total.operating,'100.25');
const outside=await readOverviewDates(dated.admin,shopId,{...body,to:'2026-11-05'});assert.equal(outside.current.months[0].total.operating,'0.00','a future expense is not attributed to earlier days');
const legacy=fixture(undefined,{operational_expenses:'300.00',dated_expenses:[entry]});
const rl=await readOverviewDates(legacy.admin,shopId,body);assert.equal(rl.current.months[0].total.net_profit,null);assert.equal(rl.current.months[0].total.operating,null);assert.match(rl.current.months[0].notes.join(' '),/нет даты/);
const full=await readOverviewDates(legacy.admin,shopId,{...body,from:'2026-11-01',to:'2026-11-30'});
const cabinet=await readCabinet(legacy.admin,shopId,period('2026-11'));assert.equal(full.current.months[0].total.net_profit,cabinet.net_profit,'full date month equals unchanged monthly accounting including old undated costs');
assert.equal(full.current.months[0].total.orders_amount,'9000.00');assert.ok(full.current.months[0].days.every(d=>d.net_profit===null),'undated costs do not generate false daily profits');
assert.deepEqual(previousDates('2026-11-01','2026-11-30'),{dateFrom:'2026-10-01',dateTo:'2026-10-31'});
assert.deepEqual(previousDates('2026-11-05','2026-11-06'),{dateFrom:'2026-10-05',dateTo:'2026-10-06'});
assert.deepEqual(previousDates('2026-01-01','2026-02-28'),{dateFrom:'2025-11-01',dateTo:'2025-12-31'});
const cross=await readOverviewDates(fixture().admin,shopId,{...body,from:'2026-10-30',to:'2026-11-06'});assert.equal(cross.current.status,'ready');assert.equal(cross.current.months.length,2);
const missing=await readOverviewDates(fixture(['2026-10']).admin,shopId,body);assert.equal(missing.current.status,'incomplete');assert.equal(missing.current.months.length,0);
const files=await readOverviewDates(fixture().admin,shopId,{...body,source:'files'});assert.equal(files.current.pending[0].status,'needs_api');
await assert.rejects(()=>readOverviewDates(fixture().admin,shopId,{...body,to:'2026-11-31'}),/Некорректная дата/);
assert.deepEqual(actionSections('overview_dates'),['overview']);assert.deepEqual(actionSections('manual_expenses_save'),['overview']);
const raw=await readCabinet(f.admin,shopId,period('2026-11')),job=f.tables.wb_api_preview_jobs[1];
const daily={...calculateDaily(raw,job.finance_model.daily,job.summary.api_sources.internal_ads.daily_totals),period:raw.period};
const media=structuredClone(daily);media.media_allocation=true;assert.equal(buildOverviewMonth(media,{dateFrom:body.from,dateTo:body.to},raw.settings,[]).total.media_ads,null,'month-only Media is never silently prorated');
const unallocated=structuredClone(daily);unallocated.unallocated={...daily.days[0],date:'unallocated'};assert.equal(buildOverviewMonth(unallocated,{dateFrom:body.from,dateTo:body.to},raw.settings,[]).total.sales,null);
const save=fixture(),payload={month:'2026-11',source:'api',marketplace:'wildberries',revision:0,operating:'50.00',external:'0',entries:[entry]};
await saveManualExpenseDates(save.admin,shopId,payload);assert.equal(save.tables.wb_api_month_settings[1].operational_expenses,'150.25');
await assert.rejects(()=>saveManualExpenseDates(save.admin,shopId,payload),/уже изменены/,'stale edits cannot overwrite another manager');
assert.throws(()=>expenseEntries([entry,entry],'2026-11'),/Проверьте/);assert.throws(()=>expenseEntries([{...entry,date:'2026-10-31'}],'2026-11'),/Проверьте/);
assert.deepEqual(manualExpenseSlice({operational_expenses:'100.25',external_promotion_expenses:0,dated_expenses:[entry]},'2026-11-06','2026-11-06',false),{operating:'100.25',external:'0.00',undated:false,legacy:{operating:'0.00',external:'0.00'}});
// Real app render seam rejects late results after shop, source, scope or mode changes.
const html=readFileSync(new URL('../app.html',import.meta.url),'utf8'),code=html.slice(html.indexOf('  async function renderDatePeriod('),html.indexOf('  async function renderRangePeriod('));
for(const mutate of [s=>s.shop.id='other',s=>s.session.user.id='other',s=>s.dashboardRequest++,s=>s.overviewScope='ozon',s=>s.window.WBOverviewDates.active=false,s=>s.api=false]){
 let resolve;const pending=new Promise(r=>resolve=r),paints=[];const s={session:{user:{id:'test'}},dashboardRequest:1,shop:{id:shopId},overviewScope:'wildberries',api:true,usesApiData:()=>s.api,window:{WBOverviewDates:{active:true,load:()=>pending}},renderDashboardKpis:d=>paints.push(d)};vm.createContext(s);vm.runInContext(code,s);const promise=s.renderDatePeriod(1,{id:shopId},'wildberries');mutate(s);resolve({ready:true});await promise;assert.equal(paints.length,0);
}
console.log('Overview dates PASS: exact days, returns, actual ads, dated/legacy costs, unchanged full-month totals, SKU ledger, weighted DRR, prior periods, bounded model reads, no WB calls, missing data, races and permissions.');
// Ozon uses the real manual accrual writer and the same store-level payout.
const builderWindow={};vm.runInNewContext(readFileSync(new URL('../assets/ozon-model.js',import.meta.url),'utf8'),{window:builderWindow,Map,BigInt,Number,Date});
const oz=fixture(),builder=builderWindow.WBOzonModel,model=builder.create({from:'2026-11-01',to:'2026-11-30',declared:true});
for(const row of [{date:'2026-11-05',article:'A',name:'Сыворотка',quantity:2,amount:2000,type:'Выручка',group:'Продажи'}, {date:'2026-11-06',article:'A',quantity:1,amount:-1000,type:'Возврат выручки',group:'Возвраты'}, {date:'2026-11-06',article:'A',quantity:0,amount:-100,group:'Продвижение и реклама'}, {date:'2026-11-06',article:'B',quantity:0,amount:-50,group:'Услуги доставки'}])builder.add(model,row);
const savedModel=JSON.parse(JSON.stringify(builder.finish(model)));
oz.tables.ozon_analytics_months.push({shop_id:shopId,month:'2026-11-01',model:savedModel});
oz.tables.monthly_reports.push({shop_id:shopId,marketplace:'ozon',year:2026,month:11,sales_amount:'1000.00',transfer_total:'950.00',ads_spend:'100.00',bought_qty:1,operational_expenses:'100.25',external_promotion_expenses:'0',dated_expenses:[entry]});
const ozResult=await readOverviewDates(oz.admin,shopId,{...body,marketplace:'ozon',source:'files'});
assert.equal(ozResult.current.status,'ready');assert.equal(ozResult.current.months[0].total.sales,'1000.00');assert.equal(ozResult.current.months[0].total.payout,'850.00');assert.equal(ozResult.current.months[0].total.internal_ads,'100.00');assert.equal(ozResult.current.months[0].total.net_profit,'489.75','accrual ads deducted once; dated expenses apply once');
assert.equal(ozResult.current.months[0].products.find(p=>p.article==='A').quantity,1);
assert.equal(ozResult.current.months[0].total.orders_amount,null);
console.log('Overview Ozon PASS: real accrual writer, exact dates, net payout, ads once and dated manual expense once.');
const fileExpense=fixture();fileExpense.tables.monthly_reports.push({shop_id:shopId,marketplace:'ozon',year:2026,month:11,operational_expenses:'0',external_promotion_expenses:'0',dated_expenses:[],expenses_revision:0,sales_amount:'123.45'});
await saveManualExpenseDates(fileExpense.admin,shopId,{...payload,source:'files',marketplace:'ozon'});
assert.equal(fileExpense.tables.monthly_reports[0].operational_expenses,'150.25');assert.equal(fileExpense.tables.monthly_reports[0].sales_amount,'123.45');assert.equal(fileExpense.tables.wb_api_month_settings[1].operational_expenses,'0.00','Ozon dates cannot change API WB costs');
await assert.rejects(()=>saveManualExpenseDates(fileExpense.admin,shopId,{...payload,source:'api',marketplace:'ozon'}),/Проверьте/);
console.log('File expense save PASS: marketplace/source isolation and original financial report fields preserved.');
