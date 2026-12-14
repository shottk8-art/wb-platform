import {ApiError} from './core.ts';
import {stockDistrict} from './stock-scope.ts';

export const REPORT_URL='https://seller-analytics-api.wildberries.ru/api/v1/warehouse_remains';
export const REPORT_QUERY='?locale=ru&groupByNm=true&groupBySa=true&groupByBarcode=true&groupBySize=true';
export const warehouseName=(v:unknown)=>String(v??'').normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('ru-RU');
const text=(v:unknown)=>String(v??'').trim().slice(0,300);
const aliases={
 total:new Set(['всего находится на складах','всего на складах','total in warehouses']),
 to:new Set(['в пути до получателей','в пути до клиента','to the client']),
 from:new Set(['в пути возвраты на склад wb','в пути от клиента','from the client']),
};
function quantity(v:unknown){if(!Number.isSafeInteger(v)||Number(v)<0)throw new ApiError(502,'WB вернул некорректное количество в отчёте остатков');return Number(v);}
function add(a:number,b:number){return quantity(a+b);}
export function warehouseScope(name:string){
 const n=warehouseName(name);
 if(stockDistrict({kind:'wb',warehouse:name}))return 'region';
 if(/^(?:склад wb (?:сгт )?рф(?: сгт)?|склад пфц рф|warehouse wb (?:sgt )?rus)$/.test(n))return 'country';
 return 'warehouse';
}
// The report has names, not physical warehouse IDs. Keep exact existing IDs
// when possible; otherwise use a stable namespaced name key (never an invented WB ID).
export function reportWarehouseId(name:string,oldRows:any[]=[]){
 const key=warehouseName(name),ids=new Set(oldRows.filter(r=>r.kind==='wb'&&warehouseName(r.warehouse)===key).map(r=>r.warehouse_id));
 if(ids.size===1&&/^wb:(?:-?\d+|report:[a-f0-9]{16})$/.test([...ids][0]))return [...ids][0] as string;
 let hash=14695981039346656037n;
 for(const c of key)hash=BigInt.asUintN(64,(hash^BigInt(c.codePointAt(0)!))*1099511628211n);
 return 'wb:report:'+hash.toString(16).padStart(16,'0');
}
// A job can span a code deployment. Compact the first report's older name keys
// before publication, together with its exact demand associations.
export function compactReportLocations(pending:any){
 if(!pending.wb_report)return;
 const aliases=new Map<string,string>();
 for(const r of pending.rows||[])if(r.kind==='wb'&&r.warehouse_id.startsWith('wb:report:')){
  const id=reportWarehouseId(r.warehouse);aliases.set(r.warehouse_id,id);r.warehouse_id=id;
 }
 for(const w of pending.wb_report.warehouses||[])w.id=aliases.get(w.id)||w.id;
 const feed=pending.location_demand?.wb;
 if(feed?.counts)feed.counts=Object.fromEntries(Object.entries(feed.counts).map(([id,v])=>[aliases.get(id)||id,v]));
 if(feed?.coverage)feed.coverage=feed.coverage.map((id:string)=>aliases.get(id)||id);
}
export function reportTask(raw:any){
 const task=raw?.data?.taskId;
 if(typeof task!=='string'||!/^[a-z0-9-]{1,100}$/i.test(task))throw new ApiError(502,'WB не вернул номер задачи отчёта остатков');
 return task;
}
export function reportInventory(raw:any,oldRows:any[]=[]){
 if(raw===null)raw=[];
 if(!Array.isArray(raw)||raw.length>100000)throw new ApiError(502,'Неожиданный формат отчёта остатков WB');
 const rows:any[]=[],products=new Map<string,any>(),transit:Record<string,any>=Object.create(null),seen=new Set<string>(),warehouses=new Map<string,any>(),ids=new Map<string,string>();
 let checked=0,total=0;
 for(const p of raw){
  const nm=String(p?.nmId),barcode=text(p?.barcode),size=text(p?.techSize);
  if(!/^[1-9]\d{0,19}$/.test(nm)||(typeof p.nmId==='number'&&!Number.isSafeInteger(p.nmId))||!barcode||!Array.isArray(p?.warehouses)||p.warehouses.length>1000)throw new ApiError(502,'В отчёте остатков нет артикула, баркода или складов');
  const identity=nm+'|'+barcode;
  if(seen.has(identity))throw new ApiError(502,'WB повторил баркод в отчёте остатков');seen.add(identity);
  products.set(nm,{nm_id:nm,article:text(p.vendorCode)||nm,name:text(p.vendorCode)||nm,orders:null});
  const names=new Set<string>();let balance:number|null=null,onHand=0,to=0,from=0;
  for(const w of p.warehouses){
   const name=text(w?.warehouseName),key=warehouseName(name),q=quantity(w?.quantity);
   if(!name||names.has(key))throw new ApiError(502,'WB повторил склад или не указал его название');names.add(key);
   if(aliases.total.has(key)){balance=q;continue;}
   if(aliases.to.has(key)){to=q;continue;}
   if(aliases.from.has(key)){from=q;continue;}
   if(!ids.has(key))ids.set(key,reportWarehouseId(name,oldRows));
   const warehouse_id=ids.get(key)!,scope=warehouseScope(name);
   if(warehouses.has(warehouse_id)&&warehouseName(warehouses.get(warehouse_id).name)!==key)throw new ApiError(502,'Не удалось однозначно сопоставить названия складов WB');
   warehouses.set(warehouse_id,{id:warehouse_id,name,kind:'wb',scope,region:scope==='region'?name.replace(/^Склад WB (?:СГТ )?РФ\s+/i,''):''});
   onHand=add(onHand,q);
   rows.push({nm_id:nm,size_id:'barcode:'+barcode,size,barcode,warehouse_id,warehouse:name,kind:'wb',scope,region:warehouses.get(warehouse_id).region,quantity:q,to_client:0,from_client:0});
  }
  if(balance!==null){if(balance!==onHand)throw new ApiError(502,'Итог отчёта WB не совпал с суммой складов. Сохранены предыдущие остатки');checked++;}
  total=add(total,onHand);
  transit[nm]??={to_client:0,from_client:0};
  transit[nm].to_client=add(transit[nm].to_client,to);transit[nm].from_client=add(transit[nm].from_client,from);
  if(rows.length>250000)throw new ApiError(502,'Слишком большой отчёт складских остатков');
 }
 // Retain known product/location pairs that disappeared from this complete
 // sparse report as zero. Never retain obsolete country aggregates alongside
 // the new regional components, which would double-count the same stock.
 const pairs=new Set(rows.map(r=>r.nm_id+'|'+r.warehouse_id));
 for(const r of oldRows){
  if(r.kind!=='wb'||!warehouses.has(r.warehouse_id)||pairs.has(r.nm_id+'|'+r.warehouse_id))continue;
  pairs.add(r.nm_id+'|'+r.warehouse_id);
  rows.push({...r,quantity:0,to_client:0,from_client:0,scope:warehouses.get(r.warehouse_id).scope});
 }
 if(rows.length>250000)throw new ApiError(502,'Слишком большой отчёт складских остатков');
 return {rows,products:[...products.values()],transit,report:{source:'warehouse_remains',version:1,items:raw.length,checked_totals:checked,quantity:total,warehouses:[...warehouses.values()]}};
}
