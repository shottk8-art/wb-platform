import {ApiError,cents,rub} from './core.ts';
import {authorizeShop} from './access.ts';
import {requireSections} from './sections.ts';
import {articleKey,costCatalogue,hasCostPrice} from './articles.ts';
import {aggregateFinanceRows,cabinetPeriod,readCabinet,readCostPrices} from './cabinet.ts';
import {calculateDaily,operationDay} from './daily.ts';
import {calculateUnit,clipUnitFinance,decodeUnitDaily} from './unit.ts';
import {articleAdvertising,clipArticleAdvertising} from './article-ads.ts';
import {CHART_SHOP,funnelKeys,chartStock} from './chart-collection.ts';

const num=(v:any)=>v==null||v===''||!Number.isFinite(Number(v))?null:Number(v);
const sum=(list:any[],field:string)=>list.some(p=>num(p[field])==null)?null:
  Number(rub(list.reduce((acc,p)=>acc+cents(Number(p[field]).toFixed(2)),0n)));
const matches=(list:any[],key:string)=>key?list.filter(p=>articleKey(p.article)===key):list;
const empty=aggregateFinanceRows([]).totals;

export function funnelTotals(all:any[],key:string){
  const list=matches(all,key);
  if(!list.length)return {};
  const result:any={};
  for(const field of ['orders','orderSum',...funnelKeys])result[field]=sum(list,field);
  return result;
}
export function stockTotals(all:any[],key:string,prices:Map<string,any>){
  const list=matches(all,key);
  if(!list.length)return {};
  const valued=list.map(p=>{
    const cost=prices.get(articleKey(p.article)),q=p.fbw+p.fbs;
    const value=!q?0:hasCostPrice(cost)?Number(cost.cost_price)*q:null;
    return {...p,value,slow:p.orders28==null&&q?null:p.orders28===0?value:0,
      retail:!q?0:p.price>0?q*p.price:null};
  });
  return {fbw:sum(list,'fbw'),fbwKnown:sum(list,'fbw'),fbs:sum(list,'fbs'),stockCost:sum(valued,'value'),potential:sum(valued,'retail'),
    slow:sum(valued,'slow'),orders28:sum(list,'orders28'),sizes:key?sum(list,'sizes'):null,rating:key&&list.length===1?num(list[0].rating):null};
}

function financePoint(p:any,f:any){
  const row:any={sales:num(p.sales),qty:p.quantity,realized:num(f.retailAmount),forPay:num(f.forPay),
    rebate:num(f.cashbackDiscount),cashback:num(f.cashbackAmount),cashFee:num(f.cashbackCommissionChange),
    profit:num(p.net_profit),withheld:num(f.advertisingDeductions)};
  for(const e of p.expenses)row[e.key]=num(e.amount);
  return row;
}
function skuPoint(cabinet:any,bucket:any,key:string,ads:any){
  const b=bucket||{key,article:key,quantity:0,rows:0,totals:empty};
  // Reuse the unit ledger, with no allocation of shop-wide tax rounding.
  const part={...cabinet,finance:b.totals,economy:{...cabinet.economy,tax:null},job:{row_count:b.rows}};
  const p=calculateUnit(part,{version:1,row_count:b.rows,buckets:[b]}).products[0];
  const out=financePoint(p,b.totals),ad=ads?.products.get(key);
  const spend=!ads||ads.unassigned?null:ad?ad.amount:'0.00';
  out.profit=spend==null||p.net_profit==null?null:Number(rub(cents(p.net_profit)+cents(out.internal)-cents(spend)));
  out.internal=num(spend);
  return out;
}

// Clip and validate the entire campaign response once. Index by date to avoid
// 31 repeated scans of campaign history on every article selection.
function adIndex(source:any,period:any,orders:any[],key:string){
  const checked=clipArticleAdvertising(source,period);
  if(!checked)return null;
  const ids=new Map(orders.map((p:any)=>[String(p.nm_id),articleKey(p.vendor_code||p.nm_id)]));
  const campaigns=checked.campaigns.map((c:any)=>({...c,byDate:new Map(c.daily_stats.days.map((d:any)=>[d.date,d]))}));
  const trafficCollected=key?source.traffic_version===1:source.operator_version===1;
  return (date:string)=>{
    const traffic:any[]=[];
    let missing=false;
    const parts=campaigns.map((c:any)=>{
      const day=c.byDate.get(date),totals=c.daily_totals[date]||{};
      if(!day&&Object.keys(totals).length)missing=true;
      if(day){
        if(!key)traffic.push(day.operator?{...day.operator,spend:day.stats_total}:null);
        else for(const nm of day.nms){
          if(!ids.has(nm.nm_id))missing=true;
          if(ids.get(nm.nm_id)===key)traffic.push(nm.traffic?{...nm.traffic,spend:nm.amount}:null);
        }
      }
      return {totals,stats_total:day?.stats_total||'0.00',nms:day?.nms||[],rounding_kopecks:day?.rounding_kopecks||0};
    });
    const data=missing||!trafficCollected&&!traffic.length||traffic.some(p=>!p)?{}:{views:sum(traffic,'views'),clicks:sum(traffic,'clicks'),
      adOrders:sum(traffic,'orders'),adRevenue:sum(traffic,'order_value'),adStats:sum(traffic,'spend')};
    return {data,assigned:key?articleAdvertising({campaigns:parts},orders):null};
  };
}

export function financeChart(cabinet:any,job:any,key:string,notes:Set<string>){
  const model=job.finance_model,s=job.summary.api_sources,orders=s.orders?.rows||[];
  const byDay=new Map<string,any>(),days:any[]=[];
  if(model?.daily?.cursor_id!==String(job.cursor_id))return [];
  const daily=calculateDaily(cabinet,model.daily,s.internal_ads?.daily_totals);
  if(daily.status!=='ready')return [];
  if(daily.media_estimated)notes.add('WB Медиа оценена в 0 ₽ по правилам кабинета.');
  if(daily.unallocated)notes.add('Есть операции без даты. В дневные точки они не входят.');
  if(key){
    if(!cabinet.products.some((p:any)=>articleKey(p.article)===key))return [];
    if(model.unit?.cursor_id!==String(job.cursor_id)||model.unit.row_count!==model.row_count||
        !clipUnitFinance(model.unit,cabinet.period,cabinet.period))return [];
    for(const b of decodeUnitDaily(model.unit)!.buckets)if(b.key===key)byDay.set(b.day,b);
  }
  let ads:ReturnType<typeof adIndex>=null;
  try{ads=adIndex(s.article_ads,cabinet.period,orders,key);}catch{ /* no partial campaign totals */ }
  if(!ads)notes.add('Нет полной детализации рекламы по кампаниям.');
  const details=model.chart_details&&model.chart_details.count===model.row_count?matchesByDay(model.chart_details.items,key):null;
  for(const p of daily.days){
    if(p.date===new Date(Date.now()+10800000).toISOString().slice(0,10)&&!p.rows)continue;
    const f=model.daily.days[p.date]?.totals||empty,ad=ads?.(p.date);
    const out=key?skuPoint(cabinet,byDay.get(p.date),key,ad?.assigned):
      {...financePoint(p,f),payout:num(p.payout),bonus:num(p.promo)};
    if(!key&&p.allocated){
      out.media=null;out.profit=null;
      notes.add('Месячный расход WB Медиа без дат не распределён. Для этих дней прибыль скрыта.');
    }
    if(details)for(const field of ['gross','returns','grossSales','returnSales','acquiring','subscription'])
      out[field]=sum(details.get(p.date)||[],field);
    days.push({date:p.date,...out,...ad?.data});
  }
  return days;
}
function matchesByDay(list:any[],key:string){
  const map=new Map<string,any[]>();
  for(const b of list)if(!key||b.key===key){
    if(!map.has(b.day))map.set(b.day,[]);
    map.get(b.day)!.push(b);
  }
  return map;
}

// The pilot is shared with this shop's members only. This grants no daily/unit or inventory access.
export async function memberCharts(admin:any,shopId:string,userId:string,body:any){
  if(shopId!==CHART_SHOP||body.marketplace!=='wildberries')throw new ApiError(403,'Конструктор недоступен для этого магазина');
  await authorizeShop(admin,shopId,userId,'charts');
  let stocks=true;
  try{await requireSections(admin,userId,['stocks']);}
  catch(e){if(!(e instanceof ApiError&&e.status===403))throw e;stocks=false;}
  return readCharts(admin,shopId,body,stocks);
}

export async function readCharts(admin:any,shopId:string,body:any,stocks:boolean){
  if(shopId!==CHART_SHOP||body.marketplace!=='wildberries')throw new ApiError(403,'Конструктор недоступен для этого магазина');
  if(body.article!=null&&(typeof body.article!=='string'||body.article.length>300))throw new ApiError(400,'Проверьте артикул');
  const key=articleKey(body.article),period=cabinetPeriod(body.month),notes=new Set<string>();
  const [shop,costs,jobs,history,snapshot]=await Promise.all([
    admin.from('shops').select('id,name,tax_rate').eq('id',shopId).single(),readCostPrices(admin,shopId),
    admin.from('wb_api_preview_jobs').select('id,status,summary,row_count,cursor_id,finance_model,updated_at,date_from,date_to')
      .eq('shop_id',shopId).eq('date_from',period.dateFrom).eq('status','complete').order('created_at',{ascending:false}).limit(1),
    admin.from('wb_chart_days').select(stocks?'day,funnel,stock':'day,funnel').eq('shop_id',shopId).gte('day',period.dateFrom).lte('day',period.dateTo),
    stocks&&Date.now()-Date.parse(period.dateTo)<32*86400000?admin.from('wb_stock_snapshots').select('snapshot').eq('shop_id',shopId).maybeSingle():null
  ]);
  if(shop.error||jobs.error||shop.data?.id!==shopId)throw new ApiError(500,'Не удалось получить отчёт магазина');
  const prices=costCatalogue(costs.data),job=jobs.data?.[0],articles=new Map<string,string>(),days=new Map<string,any>();
  const add=(date:string,fields:any)=>days.set(date,{...days.get(date),date,...fields});
  const remember=(p:any)=>{if(articleKey(p.article))articles.set(articleKey(p.article),String(p.article));};
  let month=null;
  if(job){
    const cabinet=await readCabinet(admin,shopId,period,job.id,{job,shop:shop.data,costs:costs.data,settings:[]});
    cabinet.products.forEach(remember);
    const orders=job.summary?.api_sources?.orders;
    if(orders?.status==='downloaded'&&orders.date_from===job.date_from&&orders.date_to===job.date_to){
      const list=orders.rows.map((p:any)=>({...p,article:p.vendor_code||p.nm_id,orders:p.orders_count,orderSum:p.orders_amount}));
      month={from:job.date_from,to:job.date_to,...funnelTotals(list,key)};
    }
    if(cabinet.complete&&cabinet.finance){
      try{
        const rows=financeChart(cabinet,job,key,notes);
        rows.forEach(p=>add(p.date,p));
        if(!rows.length)notes.add('Для выбранного месяца нет полной дневной детализации.');
      }catch(e){
        if(!(e instanceof ApiError))throw e;
        notes.add('Финансовая детализация недоступна. '+e.message);
      }
    }else notes.add('Финансовый отчёт ещё не готов.');
  }else notes.add('Нет завершённого финансового отчёта.');
  if(history.error)notes.add('История воронки пока недоступна.');
  for(const h of history.data||[]){
    if(h.funnel){
      h.funnel.forEach(remember);
      add(h.day,funnelTotals(h.funnel,key));
    }
    if(stocks&&h.stock){h.stock.forEach(remember);add(h.day,stockTotals(h.stock,key,prices));}
  }
  if(stocks&&snapshot?.data?.snapshot){
    const snap=snapshot.data.snapshot,when=operationDay(snap.wb_checked_at),hist=snap.stock_history;
    const use=(day:string|null)=>!!day&&day>=period.dateFrom&&day<=period.dateTo&&days.get(day)?.fbw==null;
    const current=chartStock(snap);
    if(current&&use(when)){current.forEach(remember);add(when!,stockTotals(current,key,prices));}
    if(hist?.version===1&&hist.source==='warehouse_remains'){
      const ids=new Set((snap.catalogue||[]).filter((p:any)=>articleKey(p.article)===key).map((p:any)=>String(p.nm_id)));
      const series=hist.series.filter((r:any)=>!key||ids.has(String(r[1])));
      hist.dates.forEach((at:string,i:number)=>{
        const day=operationDay(at);
        if(!use(day)||!series.length)return;
        const known=series.filter((r:any)=>Number.isSafeInteger(r[2][i]));
        if(!known.length)return;
        const fbwKnown=known.reduce((n:number,r:any)=>n+r[2][i],0);
        add(day!,{fbwKnown,...(known.length===series.length?{fbw:fbwKnown}:{partialStock:true})});
      });
    }
  }
  return {month,stocks,articles:[...articles.values()],days:[...days.values()].sort((a,b)=>a.date.localeCompare(b.date)),
    notes:[...notes],through:job?.date_to||null,updated:job?.updated_at||null};
}
