import {ApiError, cents, financialDocument, rub, validateKey} from './core.ts';
import {articleKey} from './articles.ts';
import {monitoredStock} from './stock-scope.ts';
import {deferRequest} from './rate-limit.ts';

export const CHART_SHOP='02969ba6-12e3-42df-b126-68ae9ebb00e1';

// Store compact additions to the finance checkpoint. Never treat a legacy
// cursor or a malformed optional statistic as proof of zero returns.
export function chartDetails(previous:any,rows:any[],dateOf:(v:any)=>string|null,saleOf:(v:any)=>bigint|null){
  const before=previous?.chart_details;
  if(previous?.row_count && before?.count!==previous.row_count)return;
  const groups=new Map<string,any>((before?.items||[]).map((b:any)=>[JSON.stringify([b.day,b.key]),b]));
  for(const row of rows){
    const day=dateOf(row.rrDate);
    if(!day)return;
    const key=articleKey(row.vendorCode||row.nmId),id=JSON.stringify([day,key]);
    const b=groups.get(id)||{day,key,gross:0,returns:0,grossSales:'0.00',returnSales:'0.00',acquiring:'0.00',subscription:'0.00'};
    const operation=String(row.sellerOperName||'').trim().toLowerCase();
    const refund=financialDocument(row)==='возврат';
    if(['продажа','возврат'].includes(operation)){
      const sale=saleOf(row);
      if(sale==null)return;
      b[refund?'returns':'gross']+=Number(row.quantity);
      const field=refund?'returnSales':'grossSales';
      b[field]=rub(cents(b[field])+(refund?-sale:sale));
      if(row.acquiringFee==null)b.acquiring=null;
    }
    if(b.acquiring!=null)b.acquiring=rub(cents(b.acquiring)+(refund?-1n:1n)*cents(row.acquiringFee));
    if(/джем/iu.test(String(row.bonusTypeName||row.sellerOperName)))b.subscription=rub(cents(b.subscription)+cents(row.deduction));
    groups.set(id,b);
  }
  return {count:Number(previous?.row_count||0)+rows.length,items:[...groups.values()]};
}

export const funnelKeys=['openCount','cartCount','buyoutCount','buyoutSum','cancelCount','cancelSum','addToWishlist'];
export function funnelExtra(p:any){
  const s=p.statistic.selected;
  const extra:any={};
  for(const k of funnelKeys)extra[k]=Number.isFinite(s[k])&&s[k]>=0?s[k]:null;
  return extra;
}

export function funnelRows(raw:any,day:string,parse:any){
  const products=parse(raw,day,day);
  if(products.length>1000)throw new ApiError(502,'Слишком много карточек WB');
  return products.map((p:any,i:number)=>{
    const source=raw.data.products[i];
    return {nm:p.nm_id,article:p.vendor_code||p.nm_id,orders:p.orders_count,orderSum:Number(p.orders_amount),
      ...funnelExtra(source)};
  });
}

// The scheduler grants a one-use lease for one day and one page. No browser
// operation, filter change or graph refresh triggers a WB request.
export async function collectFunnel(admin:any,lease:string,fetcher:any,parse:any){
  const now=new Date().toISOString();
  const {data:task,error}=await admin.from('wb_chart_queue').update({used:true})
    .eq('shop_id',CHART_SHOP).eq('lease',lease).eq('used',false).gt('lease_until',now)
    .select('day,pending').maybeSingle();
  if(error||!task?.day)throw new ApiError(403,'Недействительное задание');
  const finish=async(patch:any,seconds:number)=>{
    const {error}=await admin.from('wb_chart_queue').update({...patch,lease:null,lease_until:null,
      next_run:new Date(Date.now()+seconds*1000).toISOString()}).eq('lease',lease).eq('shop_id',CHART_SHOP);
    if(error)throw new ApiError(500,'Не удалось завершить задание');
  };
  try{
    const {data:wait,error:blocked}=await admin.rpc('wb_api_claim_analytics',{p_shop_id:CHART_SHOP});
    if(blocked)throw new ApiError(500,'Не удалось проверить лимит WB');
    if(Number(wait)>0){await finish({},Number(wait));return {processed:false};}
    const {data:key,error}=await admin.rpc('wb_api_read_key',{p_shop_id:CHART_SHOP});
    if(error||!key)throw new ApiError(400,'Нет подключения WB');
    const {token}=validateKey(String(key));
    const day=task.day,pending=task.pending||[];
    const raw=await fetcher(token,'https://seller-analytics-api.wildberries.ru/api/analytics/v3/sales-funnel/products',{
      selectedPeriod:{start:day,end:day},nmIds:[],brandNames:[],subjectIds:[],tagIds:[],skipDeletedNm:false,limit:1000,offset:pending.length});
    const page=funnelRows(raw,day,parse),rows=[...pending,...page];
    if(new Set(rows.map(r=>r.nm)).size!==rows.length)throw new ApiError(502,'Повтор карточки WB');
    if(page.length===1000){await finish({pending:rows},60);return {processed:false};}
    const written=await admin.from('wb_chart_days').upsert({shop_id:CHART_SHOP,day,funnel:rows,fetched_at:now},{onConflict:'shop_id,day'});
    if(written.error)throw new ApiError(500,'Не удалось сохранить воронку');
    await finish({day:null,pending:[]},60);
    return {processed:true};
  }catch(e){
    const limited=e instanceof ApiError&&e.status===429,delay=limited?Math.max(120,Number(e.retryAfter)||0):3600;
    await finish(limited?{}:{day:null,pending:[]},delay);
    if(limited)await deferRequest(admin,CHART_SHOP,delay,true);
    return {processed:false};
  }
}

// Only completed inventory snapshots are recorded. No WB calls or raw orders.
export function chartStock(snapshot:any){
  const byId=new Map<string,any>();
  for(const p of snapshot.catalogue||[])byId.set(String(p.nm_id),{nm:String(p.nm_id),article:p.article||String(p.nm_id),fbw:0,fbs:0,
    price:p.price28??null,orders28:p.orders??null,rating:p.rating??null,sizes:new Set()});
  for(const row of snapshot.rows||[]){
    if(!monitoredStock(row))continue;
    const id=String(row.nm_id),p=byId.get(id)||{nm:id,article:id,fbw:0,fbs:0,sizes:new Set()};
    if(!['wb','seller'].includes(row.kind)||!Number.isSafeInteger(row.quantity)||row.quantity<0)return null;
    p.seen=true;
    p[row.kind==='wb'?'fbw':'fbs']+=row.quantity;
    if(row.quantity>0){
      const kind=row.size?'label':row.size_id?(String(row.size_id).startsWith('barcode:')?'barcode':'chrt'):'unknown';
      p.sizeSource=p.sizeSource&&p.sizeSource!==kind?'unknown':kind;
      p.sizes.add(row.size||row.size_id);
    }
    byId.set(id,p);
  }
  return [...byId.values()].filter(p=>p.seen||p.orders28>0).map(({sizes,sizeSource,seen,...p})=>
    seen?{...p,sizes:sizeSource==='unknown'?null:sizes.size,sizesVerified:true,demandVersion:2}:
      {nm:p.nm,article:p.article,orders28:p.orders28,rating:p.rating,demandOnly:true});
}
