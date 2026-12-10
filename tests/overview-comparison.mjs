import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {previousDates,readOverviewDates} from '../supabase/functions/wb-api/overview-dates.ts';
import {aggregateFinanceRows,adsSnapshot} from '../supabase/functions/wb-api/cabinet.ts';
import {aggregateDailyFinance} from '../supabase/functions/wb-api/daily.ts';
import {aggregateUnitFinance} from '../supabase/functions/wb-api/unit.ts';
import {fixture,shopId,period} from './fixtures/overview-dates.mjs';

for(const [from,to,dateFrom,dateTo] of [
 ['2026-12-01','2026-12-06','2026-11-01','2026-11-06'],
 ['2026-11-05','2026-11-06','2026-10-05','2026-10-06'],
 ['2026-01-01','2026-01-06','2025-12-01','2025-12-06'],
 ['2026-03-01','2026-03-30','2026-02-01','2026-02-28'],
 ['2024-03-01','2024-03-30','2024-02-01','2024-02-29'],
 ['2026-03-30','2026-03-31','2026-02-28','2026-02-28'],
 ['2026-11-01','2026-11-30','2026-10-01','2026-10-31'],
 ['2026-01-01','2026-02-28','2025-11-01','2025-12-31'],
 ['2026-11-28','2026-12-06','2026-11-19','2026-11-27'],
])assert.deepEqual(previousDates(from,to),{dateFrom,dateTo});

// A profitable early November and a weak late November must not turn a
// December decline into an increase by selecting the wrong comparison days.
const db=fixture(['2026-11','2026-12']);
db.tables.wb_api_preview_jobs=db.tables.wb_api_preview_jobs.map(job=>{
 const month=job.date_from.slice(0,7),p=period(month),cursor=String(job.cursor_id),november=month==='2026-11';
 const sale=(day,price,payout)=>({rrDate:month+'-'+day,vendorCode:'A',sellerOperName:'Продажа',docTypeName:'Продажа',quantity:1,retailPriceWithDisc:price,forPay:payout});
 const rows=november?[sale('05','3000.00','2400.00'),sale('25','100.00','80.00')]:[sale('05','1000.00','800.00')];
 return {...job,row_count:rows.length,finance_model:{...aggregateFinanceRows(rows,cursor),daily:aggregateDailyFinance(rows,p,cursor),unit:aggregateUnitFinance(rows,cursor)},
  summary:{pilot:{finance_complete:true},api_sources:{orders:{status:'downloaded',orders_amount:'0.00'},internal_ads:adsSnapshot([],p.dateFrom,p.dateTo,true),media:{status:'downloaded',amount:'0.00',date_from:p.dateFrom,date_to:p.dateTo}}}};
});
const result=await readOverviewDates(db.admin,shopId,{from:'2026-12-01',to:'2026-12-06',marketplace:'wildberries',source:'api'});
assert.equal(result.current.status,'ready');assert.equal(result.previous.status,'ready');
assert.deepEqual(result.previous.period,{dateFrom:'2026-11-01',dateTo:'2026-11-06'});
assert.equal(result.current.months[0].total.net_profit,'540.00');
assert.equal(result.previous.months[0].total.net_profit,'2020.00');
const context=vm.createContext({window:{},console,Intl,Map,Set,Date,Math,Number,BigInt});
for(const name of ['dashboard.js','period-range.js','daily-range.js','overview-dates.js'])vm.runInContext(readFileSync(new URL('../assets/'+name,import.meta.url),'utf8'),context);
const view=context.window.WBOverviewDates.normalize(result);
assert.equal(view.derived.netProfit-view.previous.netProfit,-1480);
assert.equal(view.trend.find(d=>d.date==='2026-12-05').previous.date,'2026-11-05');
assert.equal(view.trend.find(d=>d.date==='2026-12-05').previous.profit,2020);
assert.equal(context.window.WBOverviewDates.label(view.comparison),'01.11.2026 — 06.11.2026');
const gap=structuredClone(result);gap.period={dateFrom:'2026-03-30',dateTo:'2026-03-31'};gap.previous.period={dateFrom:'2026-02-28',dateTo:'2026-02-28'};
gap.current.months[0].days=gap.current.months[0].days.slice(0,2).map((d,i)=>({...d,date:'2026-03-'+(30+i)}));
gap.previous.months[0].days=[{...gap.previous.months[0].days[0],date:'2026-02-28'}];
assert.ok(context.window.WBOverviewDates.normalize(gap).trend.every(d=>d.previous===null),'missing calendar counterparts cannot point to an unrelated February day');
const missing=fixture(['2026-12']);const absent=await readOverviewDates(missing.admin,shopId,{from:'2026-12-01',to:'2026-12-06',marketplace:'wildberries',source:'api'});
assert.equal(absent.current.status,'ready');assert.equal(context.window.WBOverviewDates.normalize(absent).previous,null,'unavailable prior dates stay unknown');
console.log('Overview comparison PASS: actual same-month days, signed profit delta, matching chart days, exact comparison labels, year/leap/month-end boundaries, cross-month windows and unknown history.');
