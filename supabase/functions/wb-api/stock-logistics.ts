import {ApiError,validateShopId} from './core.ts';
import {authorizeShop} from './access.ts';
import {requireSections} from './sections.ts';
import {stockDepletion,depletionReason} from './stock-history.ts';
import {stockDistrict,monitoredStock} from './stock-scope.ts';
export async function stockAccess(admin:any,userId:string,shopId:string){
 validateShopId(shopId);
 await requireSections(admin,userId,['stocks']);
 const {data:viewer,error}=await admin.from('wb_stock_viewers').select('user_id').eq('shop_id',shopId).eq('user_id',userId).maybeSingle();
 if(error)throw new ApiError(500,'Не удалось проверить доступ к остаткам');
 if(!viewer)await authorizeShop(admin,shopId,userId,'stocks');
}
export function warehouseRules(body:any,warehouses:any[]){
 if(!Number.isSafeInteger(body.revision)||body.revision<0||!body.warehouse_rules||Array.isArray(body.warehouse_rules)||typeof body.warehouse_rules!=='object')throw new ApiError(400,'Не удалось прочитать настройки складов');
 const rules:any={};const ids=new Set(warehouses.map(w=>w.id));
 if(Object.keys(body.warehouse_rules).length>150)throw new ApiError(400,'Выберите не более 150 складов');
 for(const [key,v] of Object.entries(body.warehouse_rules) as [string,any][]){
  if(!ids.has(key)||typeof v?.tracked!=='boolean'||!Number.isInteger(v.alert_days)||v.alert_days<1||v.alert_days>180||!Number.isInteger(v.target_days)||v.target_days<v.alert_days||v.target_days>365)throw new ApiError(400,'Для склада укажите срок 1–180 дней и целевой запас от срока до 365 дней');
  rules[key]={tracked:v.tracked,alert_days:v.alert_days,target_days:v.target_days};
 }
 return rules;
}
// Never treat shop-wide velocity as warehouse velocity. Missing feeds stay unknown.
export function logisticsView(inventory:any,snapshot:any,rules:any={},work:any[]=[]){
 const locations:any[]=[];const warehouseMap=new Map(inventory.warehouses.map((w:any)=>[w.id,w]));
 for(const task of work)if(!warehouseMap.has(task.warehouse_id)){const meta=task.identity||{};const warehouse={id:task.warehouse_id,name:meta.warehouse||task.warehouse_id,kind:meta.kind||(task.warehouse_id.startsWith('seller:')?'seller':'wb'),region:'',quantity:null,missing:true};inventory.warehouses.push(warehouse);warehouseMap.set(task.warehouse_id,warehouse);}
 const feed=snapshot.location_demand,depletion=stockDepletion(snapshot),taskMap=new Map(work.map(t=>[t.warehouse_id+'|'+t.nm_id,t]));
 for(const w of inventory.warehouses){const rule=rules[w.id];w.tracked=monitoredStock(w)&&(rule?rule.tracked===true:stockDistrict(w)!==null||!Object.keys(rules).length);w.alert_days=rule?.alert_days??inventory.alert_days;w.target_days=rule?.target_days??inventory.target_days;}
 for(const p of inventory.products)for(const loc of p.warehouses){
  const w:any=warehouseMap.get(loc.id),covered=w.kind!=='wb'||!snapshot.wb_report||feed?.wb?.coverage?.includes(loc.id)===true;
  if(!monitoredStock(w))continue;
  const known=feed?.[w.kind]?.ready===true&&covered;
  const orders=w.kind==='seller'&&known?(feed[w.kind].counts?.[loc.id]?.[p.nm_id]??0):null;
  const estimate=w.kind==='wb'?depletion.estimates.get(loc.id+'|'+p.nm_id):null;
  const estimated=w.kind==='wb';
  const daily=estimated?estimate?.daily??null:orders==null?null:orders/feed.days;
  const days=daily!=null&&daily>0?loc.quantity/daily:null;
  const task=taskMap.get(loc.id+'|'+p.nm_id)||null;
  locations.push({...loc,key:loc.id+'|'+p.nm_id,nm_id:p.nm_id,name:p.name,article:p.article,warehouse:w.name,kind:w.kind,scope:w.scope||'warehouse',region:w.region,
   forecast_basis:estimated?'stock_change':'orders',forecast_state:estimated?estimate?.state||'collecting':null,
   forecast_reason:estimated?depletionReason(estimate):null,forecast_from:estimated?estimate?.from||depletion.from:feed?.from,forecast_to:estimated?estimate?.to||depletion.to:feed?.to,
   tracked:w.tracked,excluded:p.excluded,alert_days:w.alert_days,target_days:w.target_days,orders,daily_orders:estimated?null:daily,daily_depletion:estimated?daily:null,daily_rate:daily,days_left:days,
   status:loc.quantity===0?'out':days!=null&&days<=w.alert_days?'low':days==null?'unknown':'ok',
   recommended:daily!=null&&daily>0?Math.max(0,Math.ceil(w.target_days*daily-loc.quantity)):null,work:task});
 }
 for(const task of work){const key=task.warehouse_id+'|'+task.nm_id;if(locations.some(p=>p.key===key))continue;const product=inventory.products.find((p:any)=>p.nm_id===task.nm_id),meta=task.identity||{},warehouse:any=warehouseMap.get(task.warehouse_id);locations.push({key,id:task.warehouse_id,nm_id:task.nm_id,name:product?.name||meta.name||'Артикул WB '+task.nm_id,article:product?.article||meta.article||task.nm_id,warehouse:warehouse?.name||meta.warehouse||task.warehouse_id,kind:warehouse?.kind||meta.kind||(task.warehouse_id.startsWith('seller:')?'seller':'wb'),region:warehouse?.region||'',quantity:null,to_client:null,from_client:null,sizes:[],tracked:warehouse?.tracked===true,excluded:product?.excluded===true,missing:true,orders:null,daily_orders:null,days_left:null,recommended:null,status:'unknown',work:task});}
 for(const p of inventory.products)if(p.excluded&&!p.warehouses.length)locations.push({key:'excluded|'+p.nm_id,id:'none',nm_id:p.nm_id,name:p.name,article:p.article,warehouse:'Нет в текущем снимке WB',kind:'wb',missing:true,quantity:null,to_client:null,from_client:null,sizes:[],tracked:false,excluded:true,orders:null,daily_orders:null,days_left:null,recommended:null,status:'unknown',work:null});
 const tracked=locations.filter(p=>p.tracked&&!p.excluded);
 return {locations,warehouses:inventory.warehouses,configured:Object.keys(rules).length>0,
  depletion:{from:depletion.from,to:depletion.to,min_intervals:3},demand:feed?{from:feed.from,to:feed.to,days:feed.days,wb:feed.wb?.ready===true,seller:feed.seller?.ready===true,wb_error:feed.wb?.error||null,seller_error:feed.seller?.error||null}:null,
  totals:{quantity:tracked.some(p=>p.quantity==null)?null:tracked.reduce((s,p)=>s+p.quantity,0),products:new Set(tracked.map(p=>p.nm_id)).size,warehouses:inventory.warehouses.filter((w:any)=>w.tracked).length,
   attention:tracked.filter(p=>p.status==='low'||p.status==='out').length,out:tracked.filter(p=>p.status==='out').length,in_work:locations.filter(p=>p.work).length,unknown:tracked.filter(p=>p.status==='unknown').length}};
}
