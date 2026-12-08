// Daily operational demand. Only compact SKU/warehouse counts survive publication.
// No money, buyer details, delivery addresses or raw orders enter a stock response.
import {ApiError} from './core.ts';
import {warehouseName} from './stock-report.ts';
import {retrySeconds} from './rate-limit.ts';
const LIMIT=250000;
const ident=(v:any)=>{if(!Number.isSafeInteger(Number(v))||Number(v)<1)throw new ApiError(502,'Неполные данные спроса по складам');return String(v);};
// Token claims only explain an upstream denial; WB still authenticates every
// request. Never publish the token, seller identity or raw upstream body.
export function demandPermissions(token:string){
 try{const part=token.split('.')[1],payload=JSON.parse(atob(part.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(part.length/4)*4,'=')));
  const s=payload.s;if(!(typeof s==='string'&&/^\d+$/.test(s)||Number.isSafeInteger(s)&&s>=0))return null;
  const mask=BigInt(s);return {marketplace:!!(mask&(1n<<4n)),statistics:!!(mask&(1n<<5n)),read_only:!!(mask&(1n<<30n))};
 }catch{return null;}
}
function deniedMessage(token:string,url:string,status:number){
 const seller=new URL(url).hostname==='marketplace-api.wildberries.ru',source=seller?'FBS-заказов':'заказов WB';
 if(status===402)return `WB требует оплату доступа к истории ${source}.`;
 if(status===401)return `WB не принял ключ для чтения ${source} (401). Проверьте срок ключа в настройках магазина.`;
 const permissions=demandPermissions(token),category=seller?'Маркетплейс':'Статистика',has=seller?permissions?.marketplace:permissions?.statistics;
 return has===false?`Для прогноза ${seller?'по FBS-складам':'складов WB'} в ключе отсутствует категория «${category}». Замените ключ в настройках магазина, добавив эту категорию с правом чтения.`:
  `WB не разрешил чтение ${source} (403). ${has===true?`Категория «${category}» в ключе включена; проверьте доступ к этому методу в кабинете WB.`:`Проверьте категорию «${category}» и право чтения в ключе магазина.`}`;
}
export async function locationFetch(token:string,url:string,body?:any){
 let r:Response;try{r=await fetch(url,{method:body?'POST':'GET',headers:{Authorization:token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(25000),redirect:'error'});}catch{throw new ApiError(502,'Не удалось обновить спрос по складам');}
 if(!r.ok){const retry=retrySeconds(r.headers,63);await r.body?.cancel();throw new ApiError(r.status===429?429:[401,402,403].includes(r.status)?400:502,r.status===429?'WB ограничил обновление спроса':[401,402,403].includes(r.status)?deniedMessage(token,url,r.status):'Не удалось полностью загрузить спрос по складам',retry);}
 try{
  const text=await r.text(),raw=JSON.parse(text);
  // Marketplace's opaque int64 cursor can exceed JS's exact integer range.
  // Validate the original JSON first, then preserve integer lexemes outside
  // strings. Never stringify a rounded Number to build the following request.
  if(new URL(url).pathname==='/api/v3/orders'&&typeof raw?.next==='number'&&!Number.isSafeInteger(raw.next))return JSON.parse(text.replace(/"(?:\\.|[^"\\])*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/g,value=>value[0]!== '"'&&/^-?(?:0|[1-9]\d*)$/.test(value)&&!Number.isSafeInteger(Number(value))?JSON.stringify(value):value));
  return raw;
 }catch{throw new ApiError(502,'Не удалось прочитать спрос по складам');}
}
function add(counts:any,warehouse:string,nm:string){counts[warehouse]??={};counts[warehouse][nm]=(counts[warehouse][nm]||0)+1;}
export function wbOrdersPage(raw:any,pending:any){
 if(!Array.isArray(raw)||raw.length>80000)throw new ApiError(502,'Некорректный ответ заказов WB');
 const feed=pending.location_demand,orders=Object.assign(Object.create(null),pending.wb_order_ids||{}),from=feed.from,to=feed.to;
 const warehouses=new Map<string,string[]>();
 for(const w of pending.rows.filter((r:any)=>r.kind==='wb')){const key=warehouseName(w.warehouse);const ids=warehouses.get(key)||[];if(!ids.includes(w.warehouse_id))ids.push(w.warehouse_id);warehouses.set(key,ids);}
 let cursor=pending.order_cursor||from;
 for(const row of raw){
  if(typeof row.lastChangeDate!=='string'||!/^\d{4}-\d{2}-\d{2}T/.test(row.lastChangeDate))throw new ApiError(502,'Нет даты обновления заказа');
  cursor=row.lastChangeDate;
  if(typeof row.srid!=='string'||row.srid.length>100||typeof row.isCancel!=='boolean')throw new ApiError(502,'Неполный заказ WB');
  // Use srid to remove pagination overlap and cancellations; never save prices.
  delete orders[row.srid];
  if(typeof row.date!=='string'||!/^\d{4}-\d{2}-\d{2}T/.test(row.date)||!Number.isFinite(Date.parse(row.date)))throw new ApiError(502,'Нет даты заказа WB');
  const day=row.date.slice(0,10);
  if(day<from||day>to||row.warehouseType!=='Склад WB')continue;
  const ids=warehouses.get(warehouseName(row.warehouseName));
  if(ids?.length===1){pending.wb_coverage??={};pending.wb_coverage[ids[0]]=true;}
  if(row.isCancel)continue;
  if(ids?.length===1)orders[row.srid]={w:ids[0],n:ident(row.nmId)};
 }
 if(Object.keys(orders).length>LIMIT)throw new ApiError(502,'Превышен объём спроса');
 pending.wb_order_ids=orders;
 // The endpoint has no dateTo and stays live while a busy seller receives
 // orders. Freeze this collection's upper bound; otherwise pagination can chase
 // new changes forever. lastChangeDate without an offset is Moscow time (WB).
 const cursorAt=Date.parse(cursor+(/(?:Z|[+-]\d{2}:\d{2})$/.test(cursor)?'':'+03:00'));
 const cutoff=Date.parse(feed.checked_at);
 const reachedCutoff=Number.isFinite(cutoff)&&Number.isFinite(cursorAt)&&cursorAt>=cutoff;
 if(raw.length&&!reachedCutoff){if(cursor===(pending.order_cursor||from))throw new ApiError(502,'WB повторил страницу заказов');pending.order_cursor=cursor;return false;}
 const counts:any={};for(const row of Object.values(orders) as any[])add(counts,row.w,row.n);
 feed.wb={ready:true,counts,coverage:Object.keys(pending.wb_coverage||{})};delete pending.wb_order_ids;delete pending.order_cursor;delete pending.wb_coverage;return true;
}
export function sellerOrdersPage(raw:any,pending:any){
 const cursor=typeof raw?.next==='string'?raw.next:Number.isSafeInteger(raw?.next)&&raw.next>=0?String(raw.next):null;
 if(!Array.isArray(raw?.orders)||raw.orders.length>1000||cursor===null||!/^(?:0|[1-9]\d{0,18})$/.test(cursor)||BigInt(cursor)>9223372036854775807n)throw new ApiError(502,'Некорректные заказы FBS');
 const seen=pending.seller_seen||{},page:any[]=[];
 for(const row of raw.orders){const id=ident(row.id);if(seen[id])throw new ApiError(502,'WB повторил страницу FBS');seen[id]=true;
  if(typeof row.createdAt!=='string'||!Number.isFinite(Date.parse(row.createdAt)))throw new ApiError(502,'Нет даты заказа FBS');
  const day=new Date(row.createdAt).toLocaleDateString('sv-SE',{timeZone:'Europe/Moscow'});
  if(day<pending.location_demand.from||day>pending.location_demand.to||row.deliveryType!=='fbs'||row.isZeroOrder===true)continue;
  page.push({id:Number(id),n:ident(row.nmId),w:'seller:'+ident(row.warehouseId)});
 }
 if(Object.keys(seen).length>LIMIT)throw new ApiError(502,'Превышен объём FBS');
 if(raw.orders.length&&cursor!=='0'&&BigInt(cursor)<=BigInt(pending.seller_cursor||0))throw new ApiError(502,'WB не продвинул страницу FBS');
 pending.seller_seen=seen;pending.seller_page=page;pending.seller_cursor=cursor;pending.seller_end=raw.orders.length===0||cursor==='0';
 return page.length>0;
}
export function sellerStatuses(raw:any,pending:any){
 if(!Array.isArray(raw?.orders))throw new ApiError(502,'Некорректные статусы FBS');
 const statuses=new Map(raw.orders.map((x:any)=>[x.id,x]));if(statuses.size!==pending.seller_page.length||raw.orders.length!==statuses.size)throw new ApiError(502,'Статусы FBS неполные');
 const counts=pending.location_demand.seller.counts;
 for(const row of pending.seller_page){const status:any=statuses.get(row.id);if(!status||!['new','confirm','complete','cancel','cancel_carrier'].includes(status.supplierStatus)||!['waiting','sorted','sold','canceled','canceled_by_client','declined_by_client','defect','ready_for_pickup','postponed_delivery','accepted_by_carrier','sent_to_carrier','delivering_by_carrier','canceled_by_carrier'].includes(status.wbStatus))throw new ApiError(502,'Нет статуса FBS');
  if(['cancel','cancel_carrier'].includes(status.supplierStatus)||['canceled','canceled_by_client','declined_by_client','defect','canceled_by_carrier'].includes(status.wbStatus))continue;
  add(counts,row.w,row.n);
 }
 delete pending.seller_page;
}
export function finishSeller(pending:any){pending.location_demand.seller.ready=true;delete pending.seller_seen;delete pending.seller_cursor;delete pending.seller_page;delete pending.seller_end;}
