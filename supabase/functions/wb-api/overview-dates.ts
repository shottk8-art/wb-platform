import {ApiError,cents,rub,validatePeriod} from './core.ts';
import {cabinetPeriod,readCabinet,readCostPrices} from './cabinet.ts';
import {calculateDaily} from './daily.ts';
import {clipUnitFinance} from './unit.ts';
import {calculateOzonDaily,selectedModel,sources as ozonSources,validateOzonModel} from './ozon.ts';
import {articleKey,hasCostPrice} from './articles.ts';
import {CHART_SHOP} from './chart-collection.ts';
import {manualExpenseSlice} from './manual-expenses.ts';

const add=(d:string,n:number)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
const end=(m:string)=>new Date(Date.UTC(+m.slice(0,4),+m.slice(5),0)).toISOString().slice(0,10);
export function dateMonths(from:string,to:string){
  const a=new Date(from+'T00:00:00Z'),months:string[]=[];a.setUTCDate(1);
  for(;a.toISOString().slice(0,7)<=to.slice(0,7);a.setUTCMonth(a.getUTCMonth()+1)){months.push(a.toISOString().slice(0,7));if(months.length>26)throw new ApiError(400,'Выберите период до одного года');}
  return months;
}
export function previousDates(from:string,to:string){
  if(from.endsWith('-01')&&to===end(to.slice(0,7))){const count=dateMonths(from,to).length,a=new Date(from+'T00:00:00Z');a.setUTCMonth(a.getUTCMonth()-count);return {dateFrom:a.toISOString().slice(0,10),dateTo:add(from,-1)};}
  if(from.slice(0,7)===to.slice(0,7)){
    const start=new Date(from.slice(0,7)+'-01T00:00:00Z');start.setUTCMonth(start.getUTCMonth()-1);
    const month=start.toISOString().slice(0,7),last=+end(month).slice(-2);
    const sameDay=(date:string)=>month+'-'+String(Math.min(+date.slice(-2),last)).padStart(2,'0');
    return {dateFrom:sameDay(from),dateTo:sameDay(to)};
  }
  const count=Math.round((Date.parse(to)-Date.parse(from))/86400000)+1;
  return {dateFrom:add(from,-count),dateTo:add(from,-1)};
}
const sum=(rows:any[],key:string)=>rows.some(p=>p[key]==null)?null:rub(rows.reduce((n,p)=>n+cents(p[key]),0n));
function expenseSum(rows:any[]) {
  const entries=new Map<string,any>();
  for(const row of rows)for(const e of row.expenses||[]){const old=entries.get(e.key);entries.set(e.key,{...e,amount:old?.amount===null||e.amount==null?null:rub(cents(old?.amount??0)+cents(e.amount))});}
  return [...entries.values()];
}
// Reuse the completed daily funnel, one read for both ranges. Missing data is never a zero.
async function orderHistory(admin:any,shopId:string,from:string,to:string){
  const amounts=new Map<string,string>();
  const {data,error}=await admin.from('wb_chart_days').select('day,funnel')
    .eq('shop_id',shopId).gte('day',from).lte('day',to);
  if(error)return amounts;
  for(const {day,funnel} of data||[]){
    if(!Array.isArray(funnel)||!funnel.length||funnel.some(p=>
      !Number.isFinite(p?.orderSum)||p.orderSum<0||!/^\d+(?:\.\d{1,2})?$/.test(String(p.orderSum))))continue;
    amounts.set(day,rub(funnel.reduce((s,p)=>s+cents(p.orderSum),0n)));
  }
  return amounts;
}
// Never assign undated monthly costs to arbitrary days.
export function buildOverviewMonth(daily:any,range:any,settings:any,products:any,orders:any=null,history?:Map<string,string>) {
  const full=range.dateFrom.endsWith('-01')&&range.dateTo===end(range.dateTo.slice(0,7));
  const matched=daily.days.filter((d:any)=>d.date>=range.dateFrom&&d.date<=range.dateTo);
  const count=Math.round((Date.parse(range.dateTo)-Date.parse(range.dateFrom))/86400000)+1;
  if(matched.length!==count)return {status:'needs_preparation',period:range,reason:'coverage'};
  const wholeSnapshot=range.dateFrom<=daily.period.dateFrom&&range.dateTo>=daily.period.dateTo;
  const manual=manualExpenseSlice(settings,range.dateFrom,range.dateTo,full),undatedFinance=!!daily.unallocated&&!wholeSnapshot;
  const mediaWithoutDates=!!daily.media_allocation&&daily.days.some((d:any)=>d.media_ads!=null&&cents(d.media_ads)!==0n);
  const days=matched.map((d:any)=>{
    const manualDay=manualExpenseSlice(settings,d.date,d.date,false);
    const expenses=[...d.expenses,{key:'operating',label:'Операционные расходы',amount:manualDay.operating},{key:'external',label:'Внешнее продвижение',amount:manualDay.external}];
    return {...d,expenses,orders_amount:history?.get(d.date)??null,operating:manualDay.operating,external:manualDay.external,
      internal_ads:d.internal_ads??expenses.find(e=>e.key==='internal')?.amount??'0.00',promo:d.promo??'0.00',media_ads:d.media_ads??'0.00',
      net_profit:d.net_profit==null?null:rub(cents(d.net_profit)-cents(manualDay.operating)-cents(manualDay.external))};
  });
  const rows=wholeSnapshot&&daily.unallocated?[...days,daily.unallocated]:days;
  const total:any=Object.fromEntries(['sales','payout','cogs','tax','internal_ads','promo','media_ads','net_profit'].map(k=>[k,sum(rows,k)]));
  total.quantity=rows.reduce((n:number,d:any)=>n+d.quantity,0);total.expenses=expenseSum(rows);
  total.operating=manual.operating;total.external=manual.external;total.orders_amount=sum(days,'orders_amount')??(full?orders:null);
  // The rows already include dated costs. Only the undated remainder is extra.
  if(full){for(const [kind,label] of [['operating','Операционные расходы'],['external','Внешнее продвижение']]){
    const legacy=(manual.legacy as any)[kind];const e=total.expenses.find((e:any)=>e.key===kind);if(e)e.amount=rub(cents(e.amount)+cents(legacy));
    if(total.net_profit!=null)total.net_profit=rub(cents(total.net_profit)-cents(legacy));
  }}
  const undatedManual=cents(manual.legacy.operating)!==0n||cents(manual.legacy.external)!==0n;
  const notes:string[]=[];
  if(manual.undated){total.net_profit=null;if(cents(manual.legacy.operating)!==0n)total.operating=null;if(cents(manual.legacy.external)!==0n)total.external=null;total.expenses.find((e:any)=>e.key==='operating').amount=total.operating;total.expenses.find((e:any)=>e.key==='external').amount=total.external;notes.push('У части ручных расходов нет даты. Укажите даты в режиме «Месяц» — без них точная прибыль за часть месяца недоступна.');}
  if(mediaWithoutDates){notes.push('WB Медиа сохранена суммой за месяц без дневной детализации.');if(!full){total.media_ads=null;total.net_profit=null;const e=total.expenses.find((e:any)=>e.key==='media');if(e)e.amount=null;}}
  if(undatedFinance){for(const k of ['sales','payout','cogs','tax','net_profit'])total[k]=null;total.quantity=null;for(const e of total.expenses)e.amount=null;products=null;notes.push('В финансовом отчёте есть операции без даты: точный итог за часть месяца недоступен.');}
  // A monthly advertising charge without a date cannot be attributed to an individual day.
  const unallocatedAds=['internal_ads','media_ads'].some(k=>cents(daily.unallocated?.[k])!==0n);
  if(unallocatedAds&&!wholeSnapshot)total.orders_amount=null;
  for(const day of days){
    if(cents(manual.legacy.external)!==0n||unallocatedAds)day.orders_amount=null;
    if(undatedManual||undatedFinance||mediaWithoutDates)day.net_profit=null;
    if(mediaWithoutDates)day.media_ads=null;
    day.note=notes.join(' ');
  }
  if(wholeSnapshot&&daily.unallocated)notes.push('Операции без даты включены в итог периода и не нанесены на график.');
  if(products===null)notes.push('Для продаж по товарам за эти даты нужна дневная детализация отчёта.');
  return {status:'ready',period:range,total,days,products,notes,media_estimated:!!daily.media_estimated};
}
export async function readOverviewDates(admin:any,shopId:string,body:any) {
  const period=validatePeriod(body.from,body.to);
  if(Date.parse(period.dateTo)-Date.parse(period.dateFrom)>365*86400000)throw new ApiError(400,'Выберите диапазон до одного года');
  if(!['wildberries','ozon','all'].includes(body.marketplace)||!['api','files'].includes(body.source))throw new ApiError(400,'Выберите площадку и источник');
  const previous=previousDates(period.dateFrom,period.dateTo),allMonths=dateMonths(previous.dateFrom,period.dateTo);
  // The combined request can span two years (current + comparison).
  const wb=body.marketplace!=='ozon',ozon=body.marketplace!=='wildberries';
  const [shop,settings,costs,history]=await Promise.all([
    admin.from('shops').select('id,name,tax_rate').eq('id',shopId).single(),
    wb&&body.source==='api'?admin.from('wb_api_month_settings').select('month,operational_expenses,external_promotion_expenses,dated_expenses,expenses_revision').eq('shop_id',shopId):{data:[],error:null},
    wb&&body.source==='api'||ozon?readCostPrices(admin,shopId):{data:[],error:null},
    shopId===CHART_SHOP&&wb&&!ozon&&body.source==='api'
      ?orderHistory(admin,shopId,previous.dateFrom,period.dateTo):undefined]);
  if(shop.error||!shop.data||settings.error||costs.error)throw new ApiError(500,'Не удалось прочитать данные обзора');
  const ozonData=ozon?await ozonSources(admin,shopId,allMonths[0],allMonths.at(-1)!,{shop:shop.data,costs:costs.data}):null;
  const cache=new Map<string,Promise<any>>();
  const readMonth=(marketplace:string,m:string)=>{
    const key=marketplace+':'+m;if(cache.has(key))return cache.get(key)!;
    const promise=(async()=>{
      if(marketplace==='ozon'){
        const data=ozonData!,snapshot=data.snapshots.find((s:any)=>s.month.slice(0,7)===m),report=data.reports.find((r:any)=>r.year===+m.slice(0,4)&&r.month===+m.slice(5));
        if(!snapshot||!validateOzonModel(snapshot.model,report))return {status:'needs_import'};
        const daily=calculateOzonDaily(snapshot.model,report,data.prices,data.rate);
        return {...daily,period:{dateFrom:snapshot.model.coverage.from,dateTo:snapshot.model.coverage.to},settings:report,model:snapshot.model,prices:data.prices};
      }
      if(body.source!=='api')return {status:'needs_api'};
      let job:any;
      const cabinet=await readCabinet(admin,shopId,cabinetPeriod(m),undefined,{shop:shop.data,settings:settings.data,costs:costs.data,capture:(j:any)=>job=j});
      if(!cabinet.complete||!job)return {status:(cabinet.refresh_job||cabinet.job)?.status==='loading'?'loading':'needs_preparation'};
      if(job.finance_model?.daily?.cursor_id!==String(job.cursor_id))return {status:'needs_preparation'};
      const daily=calculateDaily(cabinet,job.finance_model.daily,job.summary?.api_sources?.internal_ads?.daily_totals);
      return {...daily,period:cabinet.period,settings:cabinet.settings,unit:job.finance_model.unit,cabinet};
    })();cache.set(key,promise);return promise;
  };
  const read=async(range:any)=>{
    const out:any[]=[],pending:any[]=[];
    for(const m of dateMonths(range.dateFrom,range.dateTo))for(const marketplace of wb&&ozon?['wildberries','ozon']:ozon?['ozon']:['wildberries']){
      const selected={dateFrom:range.dateFrom>m+'-01'?range.dateFrom:m+'-01',dateTo:range.dateTo<end(m)?range.dateTo:end(m)};
      let raw:any;try{raw=await readMonth(marketplace,m);}catch(e){if(!(e instanceof ApiError)||e.status>=500)throw e;raw={status:'needs_preparation',message:e.message};}
      if(raw.status!=='ready'){pending.push({month:m,marketplace,status:raw.status,message:raw.message});continue;}
      let products:any=null;
      if(marketplace==='ozon'){
        const clipped=selectedModel(raw.model,selected);
        if(clipped)products=clipped.products.filter((p:any)=>p.article).map((p:any)=>{const cost=raw.prices.get(articleKey(p.article));return {article:p.article,name:p.name,quantity:p.quantity,sales:p.sales,cogs:p.quantity===0?'0.00':hasCostPrice(cost)?rub(BigInt(p.quantity)*cents(cost.cost_price)):null,cost_price:cost?.cost_price??null};});
      }else{
        const clipped=clipUnitFinance(raw.unit,raw.period,selected);
        if(!clipped&&selected.dateFrom===raw.period.dateFrom&&selected.dateTo===raw.period.dateTo)
          products=raw.cabinet.products.map((p:any)=>({article:p.article,name:p.name,quantity:p.bought_qty,sales:p.revenue,cost_price:p.cost_price,cogs:p.bought_qty===0?'0.00':hasCostPrice(p)?rub(BigInt(p.bought_qty)*cents(p.cost_price)):null}));
        if(clipped){const prices=new Map<string,any>(raw.cabinet.products.map((p:any)=>[articleKey(p.article),p]));products=clipped.buckets.filter((p:any)=>p.article).map((p:any)=>{const cost=prices.get(p.key);return {article:p.article,name:cost?.name||p.name,quantity:p.quantity,sales:p.totals.salesAmount,cogs:p.quantity===0?'0.00':hasCostPrice(cost)?rub(BigInt(p.quantity)*cents(cost.cost_price)):null,cost_price:cost?.cost_price??null};});}
      }
      const result=buildOverviewMonth(raw,selected,raw.settings,products,raw.cabinet?.sources.orders?.amount??null,history);
      if(result.status!=='ready')pending.push({month:m,marketplace,status:result.status});else out.push({...result,marketplace,month:m});
    }
    return {status:pending.length?'incomplete':'ready',period:range,months:pending.length?[]:out,pending};
  };
  const current=await read(period);
  let before:any={status:'incomplete',period:previous,months:[],pending:[]};
  if(current.status==='ready')try{before=await read(previous);}catch(e){if(!(e instanceof ApiError))throw e;before={...before,error:'Не удалось прочитать предыдущий период'};}
  return {current,previous:before,period,date_basis:'financial_operation_date',timezone:'Europe/Moscow'};
}
