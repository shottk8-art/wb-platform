import {locationFetch,wbOrdersPage,sellerOrdersPage,sellerStatuses,finishSeller} from './stock-demand.ts';
import {authorizeShop} from './access.ts';
import { ApiError, validateKey, validateShopId } from './core.ts';
import { privateShopAllowed } from './daily-access.ts';
import {CHART_SHOP,chartStock} from './chart-collection.ts';
import {stockAccess,warehouseRules,logisticsView} from './stock-logistics.ts';
import {deferRequest,retrySeconds} from './rate-limit.ts';
import {REPORT_URL,REPORT_QUERY,reportTask,reportInventory,compactReportLocations} from './stock-report.ts';
import {advanceStockHistory} from './stock-history.ts';
import {monitoredStock,stockDistrict} from './stock-scope.ts';

export const STOCK_INTERVAL = 24 * 60 * 60 * 1000;
// WB: /sales-funnel/products is updated once every two hours. Stock quantities
// retain their independent daily cycle. Cache only a complete exact period.
const DEMAND_INTERVAL = 2 * 60 * 60 * 1000;
const PAGE = 10000, MAX_ROWS = 250000;
const COLUMNS = 'snapshot,fetched_at,stage,next_run_at,error_message,alert_days,target_days,updated_at';
const txt = (v: unknown) => String(v ?? '').trim().slice(0, 300);
function id(v: unknown) {
  if ((typeof v === 'number' && !Number.isSafeInteger(v)) || !/^-?\d+$/.test(String(v))) throw new ApiError(502, 'WB вернул некорректный идентификатор остатков');
  return String(v);
}
function count(v: unknown) {
  if (!Number.isSafeInteger(v) || Number(v) < 0) throw new ApiError(502, 'WB вернул некорректное количество товара');
  return Number(v);
}
function sum(a: number, b: number) { return count(a + b); }
export function stockPage(response: any, kind: 'wb' | 'seller') {
  if (response === null) return [];
  const items = response?.data?.items;
  if (!Array.isArray(items) || items.length > PAGE) throw new ApiError(502, 'Неожиданный формат остатков WB');
  const seen = new Set();
  return items.map((p: any) => {
    const row = { nm_id: id(p?.nmId), size_id: id(p?.chrtId), warehouse_id: `${kind}:${id(p?.warehouseId)}`, kind,
      warehouse: txt(p.warehouseName), region: txt(p.regionName), quantity: count(p.quantity),
      to_client: kind === 'wb' ? count(p.inWayToClient) : 0, from_client: kind === 'wb' ? count(p.inWayFromClient) : 0 };
    if (!row.warehouse || BigInt(row.nm_id) <= 0n || BigInt(row.size_id) <= 0n) throw new ApiError(502, 'Неполные данные остатков WB');
    const key = [row.nm_id,row.size_id,row.warehouse_id].join(':');
    if (seen.has(key)) throw new ApiError(502, 'WB повторил размер товара на одном складе');
    seen.add(key); return row;
  });
}
export function mergeStockRows(old: any[], page: any[]) {
  const rows = new Map(old.map(p => [[p.nm_id,p.size_id,p.warehouse_id].join(':'),p]));
  for (const row of page) {
    const key = [row.nm_id,row.size_id,row.warehouse_id].join(':');
    if (rows.has(key)) throw new ApiError(502, 'Страницы остатков WB пересеклись. Повторим полную загрузку');
    rows.set(key,row);
  }
  if (rows.size > MAX_ROWS) throw new ApiError(400, 'Объём остатков превышает лимит тестового раздела');
  return [...rows.values()];
}
export function demandPeriod(now = new Date()) {
  const today = new Date(new Date(now.getTime()+3*3600000).toISOString().slice(0,10)+'T00:00:00Z');
  return { from: new Date(+today-28*86400000).toISOString().slice(0,10), to: new Date(+today-86400000).toISOString().slice(0,10), days: 28 };
}
// A corrected key should recover a denied warehouse forecast immediately,
// reusing the quantity snapshot instead of reloading all Analytics stock pages.
export async function queueForecastRecovery(admin:any,shopId:string,now=Date.now()){
 validateShopId(shopId);if(!await privateShopAllowed(admin,shopId,'stocks'))return false;
 const {data:state,error}=await admin.from('wb_stock_snapshots').select('snapshot,stage,fetched_at,updated_at,lease_token').eq('shop_id',shopId).maybeSingle();
 const failure=()=>new ApiError(500,'Ключ сохранён. Не удалось запустить прогноз остатков. Повторите обновление в разделе «Остатки».');
 if(error)throw failure();if(state&&(state.stage!=='idle'||state.lease_token))return false;
 const s=state?.snapshot,age=now-Date.parse(state?.fetched_at);
 if(s?.version===1&&Array.isArray(s.rows)&&Array.isArray(s.catalogue)&&s.demand?.days===28&&/^\d{4}-\d{2}-\d{2}$/.test(s.demand.from)&&/^\d{4}-\d{2}-\d{2}$/.test(s.demand.to)&&Number.isFinite(age)&&age>=0&&age<STOCK_INTERVAL){
  const old=s.location_demand,matching=old?.from===s.demand.from&&old?.to===s.demand.to&&old?.days===28;
  if(matching&&old.wb?.ready===true&&old.seller?.ready===true)return false;
  const wb=matching&&old.wb?.ready===true?old.wb:{ready:false,counts:{}};
  const pending={rows:s.rows,catalogue:s.catalogue,demand:s.demand,wb_checked_at:s.wb_checked_at,seller_checked_at:s.seller_checked_at,...(s.wb_report?{wb_report:s.wb_report,wb_transit:s.wb_transit}:{}),location_demand:{...s.demand,checked_at:new Date(now).toISOString(),wb,seller:{ready:false,counts:{}}}};
  const {data:changed,error:saveError}=await admin.from('wb_stock_snapshots').update({pending,stage:wb.ready?'orders_fbs':'orders_wb',page_offset:0,failure_count:0,error_message:null,next_run_at:new Date(now).toISOString(),updated_at:new Date(now).toISOString()}).eq('shop_id',shopId).eq('stage','idle').eq('updated_at',state.updated_at).is('lease_token',null).select('shop_id');
  if(saveError)throw failure();return !!changed?.length;
 }
 const {error:queueError}=await admin.rpc('wb_stock_enqueue',{p_shop_id:shopId});if(queueError)throw failure();return true;
}
function reusableDemand(snapshot:any,now=Date.now()) {
  const period=demandPeriod(new Date(now)),demand=snapshot?.demand;
  const age=now-Date.parse(demand?.checked_at);
  if(snapshot?.version!==1||demand?.from!==period.from||demand?.to!==period.to||demand?.days!==period.days
    ||!Number.isFinite(age)||age<0||age>=DEMAND_INTERVAL||!Array.isArray(snapshot.catalogue))return false;
  const seen=new Set();
  return snapshot.catalogue.every((p:any)=>{
    if(!/^[1-9]\d*$/.test(p.nm_id)||seen.has(p.nm_id)||!Number.isSafeInteger(p.orders)||p.orders<0)return false;
    seen.add(p.nm_id);return true;
  });
}
export function demandPage(response: any, period: any, charts=false) {
  const products = response?.data?.products;
  if (!Array.isArray(products) || products.length > 1000) throw new ApiError(502, 'Не удалось прочитать спрос по товарам');
  const seen = new Set();
  return products.map((p: any) => {
    const nm = id(p?.product?.nmId), s = p.statistic?.selected;
    if (BigInt(nm)<=0n || seen.has(nm) || s?.period?.start!==period.from || s?.period?.end!==period.to) throw new ApiError(502, 'Не удалось проверить период спроса WB');
    seen.add(nm);
    return {nm_id:nm,article:txt(p.product.vendorCode)||nm,name:txt(p.product.title)||txt(p.product.vendorCode)||nm,orders:count(s.orderCount),...(charts&&Number.isFinite(p.product.feedbackRating)?{rating:p.product.feedbackRating}:{}),...(charts&&s.orderCount>0&&Number.isFinite(s.orderSum)&&s.orderSum>0?{price28:s.orderSum/s.orderCount}:{})};
  });
}
export function stockSettings(body: any) {
  const alert = body.alert_days, target = body.target_days;
  if (!Number.isInteger(alert) || alert<1 || alert>180 || !Number.isInteger(target) || target<alert || target>365) throw new ApiError(400, 'Порог: 1–180 дней. Целевой запас: от порога до 365 дней');
  return {alert_days:alert,target_days:target};
}
export function stockTracking(body: any) {
  if(typeof body.nm_id!=='string'||!/^[1-9]\d{0,19}$/.test(body.nm_id)||typeof body.excluded!=='boolean')throw new ApiError(400,'Выберите товар и действие отслеживания');
  return {p_nm_id:body.nm_id,p_excluded:body.excluded};
}
export function inventoryView(snapshot: any, settings: any) {
  if (!snapshot) return null;
  const products = new Map<string,any>(), warehouses = new Map<string,any>();
  for (const p of snapshot.catalogue || []) products.set(p.nm_id,{nm_id:p.nm_id,article:p.article,name:p.name,orders:p.orders,quantity:0,wb:0,seller:0,to_client:0,from_client:0,warehouses:[]});
  for (const row of snapshot.rows) {
    if(!monitoredStock(row))continue;
    if (!products.has(row.nm_id)) products.set(row.nm_id,{nm_id:row.nm_id,article:row.nm_id,name:`Артикул WB ${row.nm_id}`,orders:null,quantity:0,wb:0,seller:0,to_client:0,from_client:0,warehouses:[]});
    const p = products.get(row.nm_id);
    if (!warehouses.has(row.warehouse_id)) warehouses.set(row.warehouse_id,{id:row.warehouse_id,name:row.warehouse,kind:row.kind,scope:row.kind==='wb'?'region':'warehouse',region:stockDistrict(row)||row.region,quantity:0});
    const w = warehouses.get(row.warehouse_id);w.quantity=sum(w.quantity,row.quantity);
    p.quantity=sum(p.quantity,row.quantity);p[row.kind]=sum(p[row.kind],row.quantity);
    p.to_client=sum(p.to_client,row.to_client);p.from_client=sum(p.from_client,row.from_client);
    let location=p.warehouses.find((x:any)=>x.id===row.warehouse_id);
    if (!location) {location={id:row.warehouse_id,quantity:0,to_client:0,from_client:0,sizes:[]};p.warehouses.push(location);}
    location.quantity=sum(location.quantity,row.quantity);location.to_client=sum(location.to_client,row.to_client);location.from_client=sum(location.from_client,row.from_client);
    location.sizes.push({id:row.size_id,label:row.size||null,barcode:row.barcode||null,quantity:row.quantity});
  }
  // Report transit is per product, not per warehouse. Add it once and never
  // include either transit direction in the available stock quantity.
  for(const [nm,t] of Object.entries(snapshot.wb_transit||{}) as [string,any][]){const p=products.get(nm);if(p){p.to_client=sum(p.to_client,t.to_client);p.from_client=sum(p.from_client,t.from_client);}}
  const exclusions=settings.excluded_products||{};
  for(const [nm,meta] of Object.entries(exclusions) as [string,any][])if(!products.has(nm))products.set(nm,{nm_id:nm,article:meta.article||nm,name:meta.name||`Артикул WB ${nm}`,orders:null,quantity:null,wb:null,seller:null,to_client:null,from_client:null,warehouses:[],missing:true});
  const rows=[...products.values()].map(p=>{
    // A catalogue-only product has no confirmed balance in the monitored scope.
    if(!p.warehouses.length){p.quantity=null;p.wb=null;p.seller=null;}
    const daily=p.orders==null?null:p.orders/snapshot.demand.days;
    const days=p.quantity!=null&&daily!=null&&daily>0?p.quantity/daily:null;
    return {...p,excluded:Object.hasOwn(exclusions,p.nm_id),daily_orders:daily,days_left:days,status:p.quantity===0?'out':days!=null&&days<=settings.alert_days?'low':days==null?'unknown':'ok',
      recommended:p.quantity!=null&&daily!=null&&daily>0?Math.max(0,Math.ceil(settings.target_days*daily-p.quantity)):null};
  });
  const tracked=rows.filter(p=>!p.excluded),trackedWarehouses=new Set(tracked.flatMap(p=>p.warehouses.map((w:any)=>w.id)));
  for(const w of warehouses.values())w.quantity=0;
  for(const p of tracked)for(const location of p.warehouses){const w=warehouses.get(location.id);w.quantity=sum(w.quantity,location.quantity);}
  if(snapshot.wb_report)for(const p of products.values())for(const location of p.warehouses){if(warehouses.get(location.id)?.kind==='wb'){location.to_client=null;location.from_client=null;}}
  return {products:rows,warehouses:[...warehouses.values()].sort((a,b)=>a.name.localeCompare(b.name,'ru')),demand:snapshot.demand,
    monitoring_scope:'fbw_districts_fbs_warehouses',regional_missing:snapshot.rows.some((r:any)=>r.kind==='wb')&&![...warehouses.values()].some(w=>w.kind==='wb'),
    wb_checked_at:snapshot.wb_checked_at,seller_checked_at:snapshot.seller_checked_at,wb_report:snapshot.wb_report?{source:snapshot.wb_report.source,version:snapshot.wb_report.version,
      named_quantity:[...warehouses.values()].filter(w=>w.kind==='wb'&&w.scope==='warehouse').reduce((n,w)=>sum(n,w.quantity),0),
      regional_quantity:[...warehouses.values()].filter(w=>w.kind==='wb'&&w.scope==='region').reduce((n,w)=>sum(n,w.quantity),0),
      country_quantity:[...warehouses.values()].filter(w=>w.kind==='wb'&&w.scope==='country').reduce((n,w)=>sum(n,w.quantity),0)}:null,
    totals:{quantity:tracked.filter(p=>p.warehouses.length).reduce((n,p)=>sum(n,p.quantity),0),products:tracked.length,all_products:rows.length,excluded:rows.length-tracked.length,warehouses:trackedWarehouses.size,
      low:tracked.filter(p=>p.status==='low').length,out:tracked.filter(p=>p.status==='out').length,unknown:tracked.filter(p=>p.status==='unknown').length}};
}
export async function readStocks(admin:any,shopId:string) {
  const [{data:s,error},{data:tracking,error:trackingError}]=await Promise.all([
    admin.from('wb_stock_snapshots').select(COLUMNS).eq('shop_id',shopId).maybeSingle(),
    admin.from('wb_stock_tracking').select('excluded_products,warehouse_rules,revision').eq('shop_id',shopId).maybeSingle(),
  ]);
  if(error||trackingError)throw new ApiError(500,'Не удалось прочитать остатки и правила отслеживания');
  if(!s)return {status:'not_connected',settings:{alert_days:14,target_days:30},inventory:null};
  const {data:work,error:workError}=await admin.from('wb_stock_work').select('warehouse_id,nm_id,quantity,user_id,updated_at,identity').eq('shop_id',shopId);
  if(workError)throw new ApiError(500,'Не удалось прочитать список поставок');
  const inventory=inventoryView(s.snapshot,{...s,excluded_products:tracking?.excluded_products||{}});
  if(inventory){Object.assign(inventory,{alert_days:s.alert_days,target_days:s.target_days});(inventory as any).logistics=logisticsView(inventory,s.snapshot,tracking?.warehouse_rules||{},work||[]);}
  return {status:s.stage!=='idle'?'loading':s.error_message?'error':'ready',fetched_at:s.fetched_at,next_update_at:s.next_run_at,
    stale:!s.fetched_at || Date.now()-Date.parse(s.fetched_at)>STOCK_INTERVAL+10*60000,error:s.error_message,
    settings:{alert_days:s.alert_days,target_days:s.target_days,warehouse_rules:tracking?.warehouse_rules||{},revision:tracking?.revision||0},inventory};
}
export async function stocksAction(admin:any,userId:string,shopId:string,body:any) {
  if(typeof shopId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(shopId))throw new ApiError(403,'Магазин недоступен');
  await stockAccess(admin,userId,shopId);
  if(body.action==='stocks_connection'){const {data,error}=await admin.from('wb_api_connections').select('shop_id').eq('shop_id',shopId).maybeSingle();if(error)throw new ApiError(500,'Не удалось проверить подключение');return {connection:data?{connected:true}:null};}
  if(body.action==='stocks_viewers'){
    const shop=await authorizeStockOwner(admin,userId,shopId);
    if(body.username){const username=String(body.username).trim().replace(/^@/,'').toLowerCase();if(!/^[a-z0-9_]{5,32}$/.test(username))throw new ApiError(400,'Укажите корректный ник Telegram');
      const q=admin.from('wb_stock_viewers');const {error}=body.remove===true?await q.delete().eq('shop_id',shop.id).eq('telegram_username',username):await q.upsert({shop_id:shop.id,telegram_username:username},{onConflict:'shop_id,telegram_username',ignoreDuplicates:true});if(error)throw new ApiError(500,'Не удалось изменить доступ');}
    const {data,error}=await admin.from('wb_stock_viewers').select('telegram_username,user_id,created_at').eq('shop_id',shopId).order('created_at');if(error)throw new ApiError(500,'Не удалось прочитать доступы');return {viewers:data||[]};
  }
  if(body.action==='stocks_work'){
    const current=await readStocks(admin,shopId),location=(current.inventory as any)?.logistics.locations.find((p:any)=>p.id===body.warehouse_id&&p.nm_id===body.nm_id);
    if(!location||!location.work&&(!location.tracked||location.excluded||location.missing))throw new ApiError(400,'Выберите отслеживаемый товар и склад');
    if(!Number.isInteger(body.quantity)||body.quantity<0||body.quantity>1000000||typeof body.release!=='boolean')throw new ApiError(400,'Укажите количество от 0 до 1 000 000');
    const {data,error}=await admin.rpc('wb_stock_take_work',{p_shop_id:shopId,p_warehouse:body.warehouse_id,p_nm:body.nm_id,p_user:userId,p_quantity:body.quantity,p_release:body.release});
    if(error)throw new ApiError(500,'Не удалось сохранить поставку');if(!data)throw new ApiError(409,'Этот товар уже взял в работу другой сотрудник. Обновите список');
  } else if(body.action==='stocks_refresh') {
    const {error}=await admin.rpc('wb_stock_enqueue',{p_shop_id:shopId});
    if(error)throw new ApiError(500,'Не удалось запустить обновление остатков');
  } else if(body.action==='stocks_settings') {
    const settings=stockSettings(body);
    const current=await readStocks(admin,shopId);
    const rules={...(current.settings.warehouse_rules||{}),...warehouseRules(body,[...(current.inventory?.warehouses||[]),...Object.keys(current.settings.warehouse_rules||{}).map(id=>({id}))])};
    const {error}=await admin.rpc('wb_stock_save_rules',{p_shop_id:shopId,p_revision:body.revision,p_alert:settings.alert_days,p_target:settings.target_days,p_rules:rules});
    if(error)throw new ApiError(error.code==='40001'?409:500,error.code==='40001'?'Правила изменил другой сотрудник. Обновите раздел и повторите изменения':'Не удалось сохранить настройки складов');
  } else if(body.action==='stocks_tracking') {
    const {error}=await admin.rpc('wb_stock_set_tracking',{p_shop_id:shopId,...stockTracking(body)});
    if(error)throw new ApiError(500,'Не удалось изменить отслеживание товара. Повторите попытку');
  }
  return readStocks(admin,shopId);
}
export async function stockFetch(token:string,url:string,body?:any) {
  let r:Response;
  try {r=await fetch(url,{method:body===undefined?'GET':'POST',headers:{Authorization:`Bearer ${token}`,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(25000),redirect:'error'});}
  catch {throw new ApiError(502,'WB временно не отвечает. Обновление остатков будет повторено');}
  if(!r.ok) {
    const retry=retrySeconds(r.headers,60);await r.body?.cancel();
    if(r.status===429)throw new ApiError(429,'WB ограничил частоту обновления остатков',retry);
    if(r.status===401||r.status===403)throw new ApiError(400,'WB не разрешил загрузку остатков. Проверьте срок ключа и категорию «Аналитика» в настройках API');
    if(r.status===402)throw new ApiError(400,'WB требует оплату доступа к этому методу API');
    throw new ApiError(502,'Не удалось получить остатки из WB. Повторим обновление');
  }
  if(r.status===204)return null;
  try{return await r.json();}catch{throw new ApiError(502,'WB вернул нечитаемый отчёт об остатках');}
}
export async function processStocks(admin:any,state:any,fetcher=stockFetch,demandFetcher=locationFetch) {
  if(!await privateShopAllowed(admin,state.shop_id,'stocks'))throw new ApiError(403,'Доступ запрещён');
  const save=async(patch:any)=>{
    const {error}=await admin.from('wb_stock_snapshots').update({...patch,updated_at:new Date().toISOString()}).eq('shop_id',state.shop_id).eq('lease_token',state.lease_token);
    if(error)throw new ApiError(500,'Не удалось сохранить обновление остатков');
  };
  try {
    // Stock and monthly workers share the same seller credential. A long WB
    // Retry must also protect demand reads made by the inventory worker.
    if(['wb','seller','demand'].includes(state.stage)){
      const {data:wait,error:claimError}=await admin.rpc('wb_api_claim_analytics',{p_shop_id:state.shop_id});
      if(claimError)throw new ApiError(500,'Не удалось проверить время ожидания WB');
      if(Number(wait)>0){await save({next_run_at:new Date(Date.now()+Number(wait)*1000).toISOString()});return {processed:false,retry_after:Number(wait)};}
    }
    const {data:key,error}=await admin.rpc('wb_api_read_key',{p_shop_id:state.shop_id});
    if(error||!key)throw new ApiError(400,'Подключите API магазина в настройках');
    const {token}=validateKey(String(key));
    const pending=structuredClone(state.pending||{}),offset=state.page_offset||0;
    const publish=async()=>{
      compactReportLocations(pending);
      const catalogue=new Map((pending.report_catalogue||[]).map((p:any)=>[p.nm_id,p]));
      for(const p of pending.catalogue||[])catalogue.set(p.nm_id,p);
      const snapshot={version:1,rows:pending.rows||[],catalogue:[...catalogue.values()],demand:pending.demand,wb_checked_at:pending.wb_checked_at,seller_checked_at:pending.seller_checked_at,
        ...(pending.wb_report?{wb_report:pending.wb_report,wb_transit:pending.wb_transit}:{}),...(pending.location_demand?{location_demand:pending.location_demand}:{})};
      Object.assign(snapshot,{stock_history:advanceStockHistory(state.snapshot,snapshot)});
      inventoryView(snapshot,{alert_days:state.alert_days,target_days:state.target_days});
      await save({snapshot,fetched_at:pending.wb_checked_at,stage:'idle',pending:{},page_offset:0,failure_count:0,error_message:null,next_run_at:new Date(Date.parse(pending.wb_checked_at)+STOCK_INTERVAL).toISOString()});
      if(state.shop_id===CHART_SHOP){
        try{
          const day=new Date(Date.parse(pending.wb_checked_at)+10800000).toISOString().slice(0,10);
          const stock=chartStock(snapshot);
          if(stock){
            const {error}=await admin.from('wb_chart_days').upsert({shop_id:CHART_SHOP,day,stock},{onConflict:'shop_id,day'});
            if(error)console.warn('chart stock snapshot unavailable');
          }
        }catch{console.warn('chart stock snapshot unavailable');}
      }
    };
    const startLocations=async()=>{
      // Refresh the complete 28-day operational view once daily, not on navigation.
      const old=state.snapshot?.location_demand,age=Date.now()-Date.parse(old?.checked_at);
      if(!pending.wb_report&&old?.wb?.ready&&old?.seller?.ready&&old.from===pending.demand.from&&old.to===pending.demand.to&&Number.isFinite(age)&&age>=0&&age<STOCK_INTERVAL){pending.location_demand=old;await publish();return;}
      pending.location_demand={...pending.demand,checked_at:new Date().toISOString(),wb:{ready:false,counts:{}},seller:{ready:false,counts:{}}};
      await save({pending,stage:'orders_wb',page_offset:0,failure_count:0,error_message:null,next_run_at:new Date(Date.now()+63000).toISOString()});
    };
    if(['orders_wb','orders_fbs','orders_status'].includes(state.stage)){
      const next=async(stage:string)=>save({pending,stage,page_offset:0,failure_count:0,error_message:null,next_run_at:new Date(Date.now()+(stage==='orders_wb'?63000:1000)).toISOString()});
      try{
        if(state.stage==='orders_wb'){
          const raw=await demandFetcher(token,'https://statistics-api.wildberries.ru/api/v1/supplier/orders?dateFrom='+encodeURIComponent(pending.order_cursor||pending.demand.from)+'&flag=0');
          if(wbOrdersPage(raw,pending))await next('orders_fbs');else await next('orders_wb');
        }else if(state.stage==='orders_fbs'){
          const from=Math.floor(Date.parse(pending.demand.from+'T00:00:00+03:00')/1000),to=Math.floor(Date.parse(pending.demand.to+'T23:59:59+03:00')/1000);
          const raw=await demandFetcher(token,`https://marketplace-api.wildberries.ru/api/v3/orders?limit=1000&next=${pending.seller_cursor||0}&dateFrom=${from}&dateTo=${to}`);
          const hasPage=sellerOrdersPage(raw,pending);
          if(hasPage){
            // Marketplace permits 300 requests/minute (200 ms interval).
            // Read this page's statuses before publishing, even when next=0
            // marks a nonempty final page.
            await new Promise(resolve=>setTimeout(resolve,250));
            const statuses=await demandFetcher(token,'https://marketplace-api.wildberries.ru/api/v3/orders/status',{orders:pending.seller_page.map((p:any)=>p.id)});
            sellerStatuses(statuses,pending);
          }
          if(pending.seller_end){finishSeller(pending);await publish();}
          else await next('orders_fbs');
        }else{
          const raw=await demandFetcher(token,'https://marketplace-api.wildberries.ru/api/v3/orders/status',{orders:pending.seller_page.map((p:any)=>p.id)});
          sellerStatuses(raw,pending);await next('orders_fbs');
        }
      }catch(e){
        if(e instanceof ApiError&&e.status===429)throw e;
        // A supplementary forecast must never discard a complete quantity snapshot
        // or turn a denied/partial feed into zero demand. Retry the feed tomorrow.
        if(state.stage==='orders_wb'){pending.location_demand.wb={ready:false,counts:{},error:e instanceof ApiError?e.message:'Не удалось обновить спрос WB'};delete pending.wb_order_ids;delete pending.order_cursor;await next('orders_fbs');}
        else{pending.location_demand.seller={ready:false,counts:{},error:e instanceof ApiError?e.message:'Не удалось обновить спрос FBS'};delete pending.seller_seen;delete pending.seller_cursor;delete pending.seller_page;delete pending.seller_end;await publish();}
      }
    }else if(state.stage==='wb') {
      // Durable asynchronous report: one bounded WB request per worker tick.
      // Never append the previous aggregated source to this report's components.
      const task=pending.report_task;
      const wait=async()=>save({pending,page_offset:0,failure_count:0,error_message:null,next_run_at:new Date(Date.now()+60000).toISOString()});
      if(!task){
        const raw=await fetcher(token,REPORT_URL+REPORT_QUERY);
        pending.report_task={id:reportTask(raw),created_at:new Date().toISOString(),polls:0};await wait();
      }else if(Date.now()-Date.parse(task.created_at)>90*60000||task.polls>30){
        throw new ApiError(502,'WB не подготовил отчёт остатков вовремя. Сохранены предыдущие данные');
      }else if(!task.ready){
        const raw=await fetcher(token,REPORT_URL+'/tasks/'+encodeURIComponent(task.id)+'/status'),status=raw?.data?.status;
        if(status==='done')task.ready=true;
        else if(!['new','pending','processing'].includes(status))throw new ApiError(502,'WB не смог сформировать отчёт остатков. Сохранены предыдущие данные');
        task.polls++;await wait();
      }else{
        const raw=await fetcher(token,REPORT_URL+'/tasks/'+encodeURIComponent(task.id)+'/download');
        const result=reportInventory(raw,state.snapshot?.rows||[]);
        pending.rows=result.rows;pending.report_catalogue=result.products;pending.wb_transit=result.transit;pending.wb_report=result.report;pending.wb_checked_at=new Date().toISOString();delete pending.report_task;
        await save({pending,stage:'seller',page_offset:0,failure_count:0,error_message:null,next_run_at:new Date(Date.now()+60000).toISOString()});
      }
    }else if(state.stage==='seller') {
      const kind=state.stage,raw=await fetcher(token,`https://seller-analytics-api.wildberries.ru/api/analytics/v1/stocks-report/${kind==='wb'?'wb':'seller'}-warehouses`,{limit:PAGE,offset});
      const page=stockPage(raw,kind);pending.rows=mergeStockRows(pending.rows||[],page);
      pending[`${kind}_checked_at`] ||= new Date().toISOString();
      if(page.length===PAGE)await save({pending,page_offset:offset+PAGE,failure_count:0,error_message:null,next_run_at:new Date(Date.now()+60000).toISOString()});
      else if(kind==='seller'&&reusableDemand(state.snapshot)){
        pending.catalogue=state.snapshot.catalogue;pending.demand=state.snapshot.demand;
        await startLocations(); // Do not reset checked_at: a cache hit never extends TTL.
      } else await save({pending,stage:kind==='wb'?'seller':'demand',page_offset:0,failure_count:0,error_message:null,next_run_at:new Date(Date.now()+60000).toISOString()});
    } else if(state.stage==='demand') {
      pending.demand ||= {...demandPeriod(),checked_at:new Date().toISOString()};
      const raw=await fetcher(token,'https://seller-analytics-api.wildberries.ru/api/analytics/v3/sales-funnel/products',{selectedPeriod:{start:pending.demand.from,end:pending.demand.to},skipDeletedNm:true,limit:1000,offset});
      const page=demandPage(raw,pending.demand,state.shop_id===CHART_SHOP),catalogue=pending.catalogue||[],seen=new Set(catalogue.map((p:any)=>p.nm_id));
      if(page.some((p:any)=>seen.has(p.nm_id)))throw new ApiError(502,'Страницы каталога WB пересеклись. Повторим загрузку');
      pending.catalogue=[...catalogue,...page];
      if(pending.catalogue.length>100000)throw new ApiError(400,'Слишком большой каталог для тестового раздела');
      if(page.length===1000)await save({pending,page_offset:offset+1000,failure_count:0,error_message:null,next_run_at:new Date(Date.now()+60000).toISOString()});
      else await startLocations();
    } else throw new ApiError(400,'Некорректный этап загрузки остатков');
    return {processed:true};
  } catch(e) {
    const limited=e instanceof ApiError&&e.status===429,failures=Number(state.failure_count||0)+(limited?0:1);
    const permanent=e instanceof ApiError&&e.status===400;
    const terminal=permanent || failures>=3;
    if(limited&&['wb','seller','demand'].includes(state.stage))await deferRequest(admin,state.shop_id,(e as ApiError).retryAfter);
    // A failed/incomplete snapshot never replaces the last complete inventory.
    await save({...(terminal?{stage:'idle',pending:{},page_offset:0}:{}),failure_count:failures,
      error_message:e instanceof ApiError?e.message:'Не удалось обновить остатки. Повторим загрузку',
      // Invalid credentials, missing permissions or payment cannot recover by
      // retrying every 15 minutes. Manual enqueue still permits key recovery.
      next_run_at:new Date(Date.now()+(limited?(e as ApiError).retryAfter*1000:permanent?STOCK_INTERVAL:terminal?15*60000:2**failures*60000)).toISOString()});
    return {processed:false};
  }
}

async function authorizeStockOwner(admin:any,userId:string,shopId:string){const shop=await authorizeShop(admin,shopId,userId,'stocks');if(shop.owner_id!==userId)throw new ApiError(403,'Доступом логистов управляет владелец');return shop;}
