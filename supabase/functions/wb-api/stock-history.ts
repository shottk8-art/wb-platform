import {stockDistrict} from './stock-scope.ts';
// A bounded daily history of aggregate SKU/location balances, never raw orders
// or sizes. It travels atomically with the last complete inventory snapshot.
const DAY=86400000, LIMIT=29;
const key=(w:string,n:string)=>w+'|'+n;
const day=(at:string)=>new Date(Date.parse(at)+3*3600000).toISOString().slice(0,10);
export const MIN_STOCK_INTERVALS=3;
function point(snapshot:any){
 const at=snapshot?.wb_checked_at;
 if(snapshot?.wb_report?.source!=='warehouse_remains'||snapshot.wb_report.version!==1||!Number.isFinite(Date.parse(at))||!Array.isArray(snapshot.rows))return null;
 const balances=new Map<string,any>();
 for(const r of snapshot.rows){
  if(!stockDistrict(r))continue;
  if(typeof r.warehouse_id!=='string'||!r.warehouse_id.startsWith('wb:')||!/^[1-9]\d*$/.test(r.nm_id)||!Number.isSafeInteger(r.quantity)||r.quantity<0)return null;
  const k=key(r.warehouse_id,r.nm_id),old=balances.get(k);
  const quantity=(old?.[2]||0)+r.quantity;if(!Number.isSafeInteger(quantity))return null;
  balances.set(k,[r.warehouse_id,r.nm_id,quantity]);
 }
 return {at,balances};
}
export function advanceStockHistory(previous:any,current:any){
 const latest=point(current);if(!latest)return undefined;
 const raw=previous?.stock_history,valid=raw?.version===1&&raw.source==='warehouse_remains'&&Array.isArray(raw.dates)&&Array.isArray(raw.series)&&raw.dates.length<=LIMIT;
 let dates:string[]=valid?raw.dates.filter((at:any,i:number,a:any[])=>typeof at==='string'&&Number.isFinite(Date.parse(at))&&Date.parse(at)<=Date.parse(latest.at)&&(i===0||Date.parse(at)>Date.parse(a[i-1]))):[];
 const series=new Map<string,any>();
 const excluded=new Set([...(previous?.rows||[]),...(current?.rows||[])].filter(r=>r.kind==='wb'&&!stockDistrict(r)).map(r=>r.warehouse_id));
 if(valid&&dates.length===raw.dates.length)for(const row of raw.series){
  if(!Array.isArray(row)||row.length!==3||typeof row[0]!=='string'||!/^[1-9]\d*$/.test(row[1])||!Array.isArray(row[2])||row[2].length!==dates.length||row[2].some((q:any)=>q!==null&&(!Number.isSafeInteger(q)||q<0)))continue;
  if(!excluded.has(row[0]))series.set(key(row[0],row[1]),[row[0],row[1],[...row[2]]]);
 }else dates=[];
 const append=(p:any)=>{
  if(!p||dates.length&&Date.parse(p.at)<=Date.parse(dates.at(-1)!))return;
  const replace=dates.length>0&&day(p.at)===day(dates.at(-1)!);
  if(replace){dates.pop();for(const r of series.values())r[2].pop();}
  const index=dates.length;dates.push(p.at);
  for(const r of series.values())r[2].push(null);
  for(const [k,r] of p.balances){
   if(!series.has(k))series.set(k,[r[0],r[1],Array(dates.length).fill(null)]);
   series.get(k)[2][index]=r[2];
  }
 };
 // Seed the previous complete report on rollout; legacy aggregated sources
 // never become a made-up physical warehouse baseline.
 const baseline=point(previous);
 if(!dates.length&&baseline&&Date.parse(baseline.at)<=Date.parse(latest.at))append(baseline);
 append(latest);
 let start=0;while(start<dates.length&&(dates.length-start>LIMIT||Date.parse(dates[start])<Date.parse(latest.at)-28*DAY))start++;
 dates=dates.slice(start);
 return {version:1,source:'warehouse_remains',dates,series:[...series.values()].map(r=>[r[0],r[1],r[2].slice(start)]).filter(r=>r[2].some((q:any)=>q!==null))};
}
export function stockDepletion(snapshot:any){
 const history=advanceStockHistory(snapshot,snapshot),estimates=new Map<string,any>();
 if(!history)return {estimates,from:null,to:null};
 const {dates}=history;
 const regionalIds=new Set((snapshot.rows||[]).filter(stockDistrict).map((r:any)=>r.warehouse_id));
 for(const [warehouse,nm,quantities] of history.series){
  if(!regionalIds.has(warehouse))continue;
  let units=0,elapsed=0,intervals=0,replenishments=0;
  for(let i=1;i<dates.length;i++){
   const before=quantities[i-1],after=quantities[i],duration=(Date.parse(dates[i])-Date.parse(dates[i-1]))/DAY;
   // Missing locations, long collection gaps and time with no available stock
   // cannot establish demand. Replenishments are excluded from both numerator
   // and denominator; unchanged positive balances are genuine zero depletion.
   if(before===null||after===null||before<=0||duration<20/24||duration>2)continue;
   if(after>before){replenishments++;continue;}
   units+=before-after;elapsed+=duration;intervals++;
  }
  const ready=intervals>=MIN_STOCK_INTERVALS,daily=ready?units/elapsed:null;
  estimates.set(key(warehouse,nm),{daily,intervals,observed_days:elapsed,replenishments,state:!ready?'collecting':units===0?'no_change':'ready',from:dates[0],to:dates.at(-1)});
 }
 return {estimates,from:dates[0]||null,to:dates.at(-1)||null};
}
export function depletionReason(estimate:any){
 const method='Оценочный прогноз по изменению остатков этого товара в конкретном федеральном округе WB. Перемещения, списания и возвраты могут влиять на результат — это не число заказов. Интервалы с ростом остатка и отсутствием товара исключены.';
 return estimate?.state==='ready'?method:estimate?.state==='no_change'?'За время наблюдения остаток не уменьшался. Оценить срок окончания пока нельзя. '+method:'Собираем историю остатков. Прогноз появится после минимум 3 суточных интервалов с доступным товаром и без пополнения. '+method;
}
