import {ApiError,cents,rub,validatePeriod} from './core.ts';

export const LOYALTY_SHOP='853b81a0-e0e2-4195-bc80-1cdc362af946';
export const LOYALTY_ID=4414;
export const LOYALTY_FIELDS=['loyaltyId','loyaltyDiscount'];
const month=(s:string)=>s.slice(0,7)+'-01';
const last=(s:string)=>new Date(Date.UTC(+s.slice(0,4),+s.slice(5,7),0)).toISOString().slice(0,10);
const next=(s:string)=>new Date(Date.UTC(+s.slice(0,4),+s.slice(5,7),1)).toISOString().slice(0,10);
const keys=['sold_qty','returned_qty','sold_discount','returned_discount'];
const empty=(day:string)=>({day,sold_qty:0,returned_qty:0,sold_discount:'0.00',returned_discount:'0.00'});
type LoyaltyResult={status:string,period:any,loyalty_id:number,missing_months:string[],loading_months:string[],error_months:string[],fetched_at:string|null,totals:any,days:any[]};

// Seller-funded loyalty is included in retailPriceWithDisc. Reverse ONLY
// this percentage, not WB's own discounts/cashback or the combined KVV fee.
export function loyaltyDiscount(price:any,percent:any){
  const match=String(percent??'').match(/^(\d{1,2})(?:\.(\d{1,4}))?$/);
  if(!match)throw new ApiError(502,'WB не вернул размер скидки лояльности');
  const p=BigInt(match[1])*10000n+BigInt((match[2]||'').padEnd(4,'0')),denominator=1000000n-p;
  if(p<=0n||denominator<=0n||price==null||price==='')throw new ApiError(502,'Неполные данные скидки лояльности');
  const amount=cents(price);if(amount<0n)throw new ApiError(502,'Некорректная цена скидки лояльности');
  return (amount*p+denominator/2n)/denominator;
}
export function aggregateLoyalty(rows:any[],cursor:string,range:any){
  const buckets=new Map<string,any>();let covered=0,unallocated=0;
  for(const row of rows){
    const op=String(row.sellerOperName??'').trim().toLowerCase();
    if(!['продажа','возврат'].includes(op)){covered++;continue;}
    if(!Object.hasOwn(row,'loyaltyId')||row.loyaltyId==null||row.loyaltyId===''||!Number.isSafeInteger(Number(row.loyaltyId))||Number(row.loyaltyId)<0)continue;
    covered++;
    if(Number(row.loyaltyId)!==LOYALTY_ID)continue;
    const qty=Number(row.quantity);
    if(row.quantity==null||!Number.isSafeInteger(qty)||qty<0)throw new ApiError(502,'Неполное количество товаров со скидкой лояльности');
    const discount=loyaltyDiscount(row.retailPriceWithDisc,row.loyaltyDiscount)*BigInt(qty);
    const day=String(row.rrDate||'').slice(0,10),date=Date.parse(day+'T00:00:00Z');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(date)||new Date(date).toISOString().slice(0,10)!==day||day<range.dateFrom||day>range.dateTo){unallocated++;continue;}
    const b=buckets.get(day)||empty(day),prefix=op==='возврат'||String(row.docTypeName).trim().toLowerCase()==='возврат'?'returned':'sold';
    b[prefix+'_qty']+=qty;b[prefix+'_discount']=rub(cents(b[prefix+'_discount'])+discount);
    if(!Number.isSafeInteger(b[prefix+'_qty']))throw new ApiError(502,'Слишком большое количество товаров');
    buckets.set(day,b);
  }
  return {version:1,loyalty_id:LOYALTY_ID,cursor_id:cursor,row_count:rows.length,covered_rows:covered,unallocated_rows:unallocated,buckets:[...buckets.values()]};
}
export function mergeLoyalty(previous:any,page:any,previousRows=0){
  const buckets=new Map<string,any>((previous?.buckets||[]).map((b:any)=>[b.day,{...b}]));
  for(const b of page.buckets){const old=buckets.get(b.day)||empty(b.day);for(const k of keys)old[k]=k.endsWith('_qty')?old[k]+b[k]:rub(cents(old[k])+cents(b[k]));buckets.set(b.day,old);}
  return {...page,row_count:(previous?.row_count??previousRows)+page.row_count,covered_rows:(previous?.covered_rows||0)+page.covered_rows,
    unallocated_rows:(previous?.unallocated_rows||0)+page.unallocated_rows,buckets:[...buckets.values()]};
}
function valid(job:any){const m=job.model;return job.status==='complete'&&m?.version===1&&m.loyalty_id===LOYALTY_ID&&m.row_count===Number(job.row_count)&&m.cursor_id===String(job.cursor_id)&&m.covered_rows===m.row_count&&m.unallocated_rows===0&&Array.isArray(m.buckets);}
export function collectLoyalty(jobs:any[],p:any):LoyaltyResult{
  const selected=[],missing=[],loading=[],errors=[];let fetched:string|null=null;
  for(let start=month(p.dateFrom);start<=month(p.dateTo);start=next(start)){
    const finish=[last(start),p.dateTo].sort()[0],candidates=jobs.filter(j=>j.date_from===start&&j.date_to>=finish).sort((a,b)=>b.created_at.localeCompare(a.created_at));
    const saved=candidates.find(valid),pending=candidates.find(j=>j.status==='loading');
    if(saved){selected.push(saved);if(!fetched||saved.updated_at<fetched)fetched=saved.updated_at;}
    else {missing.push(start.slice(0,7));if(pending)loading.push(start.slice(0,7));else if(candidates.some(j=>j.source!=='finance'&&(j.status==='error'||j.status==='complete'&&j.model?.version===1)))errors.push(start.slice(0,7));}
  }
  if(missing.length)return {status:loading.length?'loading':errors.length?'error':'needs_preparation',period:p,loyalty_id:LOYALTY_ID,missing_months:missing,loading_months:loading,error_months:errors,fetched_at:fetched,totals:null,days:[]};
  const byDay=new Map<string,any>();for(const j of selected)for(const b of j.model.buckets)if(b.day>=p.dateFrom&&b.day<=p.dateTo)byDay.set(b.day,b);
  const days=[];for(let day=p.dateFrom;day<=p.dateTo;day=new Date(Date.parse(day+'T00:00:00Z')+86400000).toISOString().slice(0,10)){
    const b=byDay.get(day)||empty(day);days.push({...b,net_qty:b.sold_qty-b.returned_qty,net_discount:rub(cents(b.sold_discount)-cents(b.returned_discount))});
  }
  const totals:any={sold_qty:0,returned_qty:0,sold_discount:'0.00',returned_discount:'0.00'};
  for(const b of days)for(const k of keys)totals[k]=k.endsWith('_qty')?totals[k]+b[k]:rub(cents(totals[k])+cents(b[k]));
  totals.net_qty=totals.sold_qty-totals.returned_qty;totals.net_discount=rub(cents(totals.sold_discount)-cents(totals.returned_discount));
  return {status:'ready',period:p,loyalty_id:LOYALTY_ID,fetched_at:fetched,missing_months:[],loading_months:[],error_months:[],totals,days};
}
export async function loyaltyAction(admin:any,shopId:string,body:any){
  // Called only AFTER ordinary shop membership + Overview section checks.
  if(shopId!==LOYALTY_SHOP)throw new ApiError(403,'Этот блок доступен только в TOPLASH');
  if(!['loyalty_read','loyalty_prepare'].includes(body.action))throw new ApiError(400,'Неизвестное действие');
  const p=validatePeriod(body.from,body.to),today=new Date(Date.now()+10800000).toISOString().slice(0,10);
  const oldest=new Date(Date.UTC(+today.slice(0,4),+today.slice(5,7)-12,1)).toISOString().slice(0,10);
  if(p.dateFrom<oldest)throw new ApiError(400,'Выберите период за последние 12 месяцев');
  async function read(){
    const [regular,backfill]=await Promise.all([
      admin.from('wb_api_preview_jobs').select('date_from,date_to,status,row_count,cursor_id,created_at,updated_at,model:finance_model->loyalty').eq('shop_id',shopId).gte('date_from',month(p.dateFrom)).lte('date_from',month(p.dateTo)).order('created_at',{ascending:false}),
      admin.from('wb_promo_jobs').select('date_from,date_to,status,row_count,cursor_id,created_at,updated_at,model:model->loyalty').eq('shop_id',shopId).gte('date_from',month(p.dateFrom)).lte('date_from',month(p.dateTo)).order('created_at',{ascending:false})
    ]);
    if(regular.error||backfill.error)throw new ApiError(500,'Не удалось прочитать скидку лояльности. Повторите загрузку');
    return collectLoyalty([...(regular.data||[]).map((j:any)=>({...j,source:'finance'})),...(backfill.data||[]).map((j:any)=>({...j,source:'history'}))],p);
  }
  let result=await read();
  if(body.action==='loyalty_prepare'){
    for(const m of result.missing_months){
      if(result.loading_months.includes(m)||result.error_months.includes(m)&&body.retry!==true)continue;
      // Reuse the durable financial backfill, shared per-seller quota and
      // lease/CAS mechanism. No new queue, raw rows, or direct WB requests.
      const {error}=await admin.rpc('wb_promo_queue_month',{p_month:m+'-01',p_refresh:true});
      if(error)throw new ApiError(500,'Не удалось поставить историю скидки в очередь. Проверьте API TOPLASH в настройках');
    }
    result=await read();
  }
  return {...result,basis:'financial_operation_date',metric:'buyouts',cost_basis:'seller_discount_only',currency:'RUB'};
}
