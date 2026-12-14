import assert from 'node:assert/strict';
import {stockPage,mergeStockRows,demandPeriod,demandPage,inventoryView,stockSettings,stockTracking,stocksAction,processStocks,stockFetch} from '../supabase/functions/wb-api/stocks.ts';
import {ApiError} from '../supabase/functions/wb-api/core.ts';
import {DAILY_USER_ID} from '../supabase/functions/wb-api/daily-access.ts';
const DAILY_SHOP_ID='853b81a0-e0e2-4195-bc80-1cdc362af946';
const period=demandPeriod(new Date('2026-11-12T00:00:00Z'));
assert.deepEqual(period,{from:'2026-10-15',to:'2026-11-11',days:28});
assert.deepEqual(demandPeriod(new Date('2026-11-11T22:00:00Z')),period,'completed Moscow days exclude today');
const raw=(quantity=4,nmId=1,chrtId=11,warehouseId=10)=>({nmId,chrtId,warehouseId,warehouseName:'Склад WB РФ ЦФО',regionName:'Россия',quantity,inWayToClient:3,inWayFromClient:2});
const wb=stockPage({data:{items:[raw(),raw(5,1,12),raw(21,2,21)]}},'wb');
const seller=stockPage({data:{items:[raw(1,1,11)]}},'seller');
assert.equal(seller[0].warehouse_id,'seller:10','WB/seller warehouse IDs never collide');
assert.deepEqual(stockPage(null,'wb'),[],'204 is a complete empty source');
for(const value of [-1,1.1,NaN,null,'5',Number.MAX_SAFE_INTEGER+1])assert.throws(()=>stockPage({data:{items:[raw(value)]}},'wb'));
assert.throws(()=>stockPage({data:{items:[raw(),raw()]}},'wb'),/повторил/);
assert.throws(()=>mergeStockRows(wb,[wb[0]]),/пересеклись/);
assert.throws(()=>stockPage({items:[]},'wb'),/формат/);
const catalogue=[{nm_id:'1',article:'A',name:'Товар',orders:28},{nm_id:'2',article:'B',name:'Долгий запас',orders:28},{nm_id:'3',article:'C',name:'Нет на складах',orders:56},{nm_id:'4',article:'D',name:'Без спроса',orders:0}];
const snapshot={rows:[...wb,...seller],catalogue,demand:period};
const view=inventoryView(snapshot,{alert_days:14,target_days:30});
const a=view.products[0];assert.equal(a.quantity,10);assert.equal(a.wb,9);assert.equal(a.seller,1);
assert.equal(a.to_client,6);assert.equal(a.from_client,4);assert.equal(a.days_left,10,'in-transit client goods are not sellable stock');
assert.equal(a.recommended,20);assert.equal(a.status,'low');assert.equal(a.warehouses[0].sizes.length,2,'size stock is preserved');
assert.equal(view.products[1].status,'ok');assert.equal(view.products[2].status,'unknown');assert.equal(view.products[3].days_left,null);
const extra=inventoryView({...snapshot,rows:[...snapshot.rows,...stockPage({data:{items:[raw(20,5,51)]}},'wb')]},{alert_days:14,target_days:30});
assert.equal(extra.products.find(p=>p.nm_id==='5').status,'unknown','missing demand never creates fake coverage');
assert.equal(extra.products.find(p=>p.nm_id==='5').recommended,null);
assert.equal(view.totals.quantity,view.warehouses.reduce((n,w)=>n+w.quantity,0));
assert.equal(inventoryView(snapshot,{alert_days:30,target_days:45}).products[1].status,'low','settings recompute alerts from the same snapshot');
for(const s of [{alert_days:0,target_days:30},{alert_days:14,target_days:10},{alert_days:'14',target_days:30}])assert.throws(()=>stockSettings(s));
const response={data:{products:[{product:{nmId:1,vendorCode:'A',title:'Товар'},statistic:{selected:{period:{start:period.from,end:period.to},orderCount:28}}}]}};
assert.equal(demandPage(response,period)[0].orders,28);
assert.throws(()=>demandPage(response,{...period,to:'2026-11-10'}),/период/);
let reads=0;const never={from(){reads++;throw Error('unauthorized read');},rpc(name){if(name==='app_section_allowed')return {data:false,error:null};reads++;throw Error('unauthorized write');}};
for(const [u,s] of [[DAILY_USER_ID,'invalid-shop'],['other',DAILY_SHOP_ID]])for(const action of ['stocks','stocks_refresh','stocks_settings','stocks_tracking'])await assert.rejects(()=>stocksAction(never,u,s,{action}),e=>e.status===403);
assert.equal(reads,0,'private gate precedes every data read and queue write');
const excluding=inventoryView(snapshot,{alert_days:14,target_days:30,excluded_products:{'1':{article:'A',name:'Товар'},'999':{article:'Retired',name:'Выведенная карточка'}}});
assert.equal(excluding.totals.quantity,21);assert.equal(excluding.totals.products,3);assert.equal(excluding.totals.excluded,2);assert.equal(excluding.totals.low,0);
assert.equal(excluding.warehouses.reduce((n,w)=>n+w.quantity,0),excluding.totals.quantity,'warehouse totals also omit excluded stock');
assert.equal(excluding.products.find(p=>p.nm_id==='999').quantity,null,'a removed excluded card remains restorable without a fabricated zero');
assert.equal(excluding.products.find(p=>p.nm_id==='999').name,'Выведенная карточка');
assert.equal(inventoryView(snapshot,{alert_days:14,target_days:30,excluded_products:{}}).totals.quantity,view.totals.quantity,'restoration returns the unchanged original inventory');
assert.deepEqual(stockTracking({nm_id:'1',excluded:true}),{p_nm_id:'1',p_excluded:true});
for(const body of [{nm_id:1,excluded:true},{nm_id:'0',excluded:true},{nm_id:'1',excluded:'true'},{nm_id:'1;delete',excluded:true}])assert.throws(()=>stockTracking(body));
const token='eyJhbGciOiJIUzI1NiJ9.'+Buffer.from(JSON.stringify({acc:3,exp:Math.floor(Date.now()/1000)+86400})).toString('base64url')+'.'+ 'x'.repeat(64);
let state={shop_id:DAILY_SHOP_ID,stage:'wb',pending:{},page_offset:0,lease_token:'lease',alert_days:14,target_days:30,snapshot:{old:true}};
const writes=[];const admin={rpc:async name=>({data:name==='app_shop_section_enabled'?true:name==='wb_api_read_key'?token:0,error:null}),from(table){if(table==='shops'){const q={select(){return q},eq(){return q},maybeSingle:async()=>({data:{owner_id:DAILY_USER_ID},error:null})};return q;}return {update(patch){const filters={};const q={eq(k,v){filters[k]=v;return q;},then(a,b){assert.equal(filters.shop_id,DAILY_SHOP_ID);assert.equal(filters.lease_token,'lease');writes.push(patch);state={...state,...patch};return Promise.resolve({error:null}).then(a,b);}};return q;}};}};
const endpoints=[];const fetcher=async(t,url,body)=>{endpoints.push(url);assert.equal(t,token);return url.includes('warehouse_remains')?(url.endsWith('/status')?{data:{status:'done'}}:url.endsWith('/download')?[{nmId:1,vendorCode:'A',barcode:'11',techSize:'M',warehouses:[{warehouseName:'Всего находится на складах',quantity:4},{warehouseName:'Склад WB РФ ЦФО',quantity:4}]}]:{data:{taskId:'test-task'}}):url.includes('seller-warehouses')?null:{data:{products:[{...response.data.products[0],statistic:{selected:{period:body.selectedPeriod,orderCount:28}}}]}};};
await processStocks(admin,state,fetcher);assert.deepEqual(state.snapshot,{old:true});assert.equal(state.stage,'wb');
await processStocks(admin,state,fetcher);assert.deepEqual(state.snapshot,{old:true});assert.equal(state.stage,'wb');
await processStocks(admin,state,fetcher);assert.deepEqual(state.snapshot,{old:true});assert.equal(state.stage,'seller');
await processStocks(admin,state,fetcher);assert.deepEqual(state.snapshot,{old:true});assert.equal(state.stage,'demand');
await processStocks(admin,state,fetcher);assert.equal(state.stage,'orders_wb');
await processStocks(admin,state,fetcher,async()=>[]);assert.equal(state.stage,'orders_fbs');
await processStocks(admin,state,fetcher,async()=>({next:0,orders:[]}));assert.equal(state.stage,'idle');assert.equal(state.snapshot.version,1);assert.equal(state.snapshot.rows.length,1);assert.deepEqual(state.pending,{});assert.equal(state.snapshot.stock_history.dates.length,1);assert.equal(state.snapshot.stock_history.series.length,1);assert.equal(inventoryView(state.snapshot,{alert_days:14,target_days:30}).stock_history,undefined,'history stays server-side');
assert.equal(endpoints.length,5,'one bounded upstream request per worker tick');
assert.doesNotMatch(JSON.stringify(state.snapshot),/access_token|lease_token|api_key|Bearer|retailPrice/);
state={...state,stage:'wb',pending:{},failure_count:2};const old=structuredClone(state.snapshot);
await processStocks(admin,state,async()=>{throw Error('secret upstream detail');});
assert.deepEqual(state.snapshot,old);assert.equal(state.stage,'idle');assert.doesNotMatch(state.error_message,/secret/);
// An invalid/revoked key cannot heal through rapid retries. Keep the last good
// inventory and follow the daily schedule, while still allowing a fresh key to
// recover through the existing manual enqueue path.
const originalFetch=globalThis.fetch;
try {
  for(const status of [401,403,402]) {
    state={...state,stage:'wb',pending:{rows:[]},failure_count:1281};
    globalThis.fetch=async()=>new Response(null,{status});
    const before=Date.now();await processStocks(admin,state,stockFetch);
    assert.equal(state.stage,'idle');assert.deepEqual(state.snapshot,old);
    assert.ok(Date.parse(state.next_run_at)>=before+24*3600000,'permission/payment failures must not hammer WB every 15 minutes');
    assert.ok(state.error_message,'the user must see why inventory is stale');
  }
} finally {globalThis.fetch=originalFetch;}
state={...state,stage:'wb',pending:{},failure_count:0};
const limitedBefore=Date.now();
await processStocks(admin,state,async()=>{throw new ApiError(429,'Лимит WB',73);});
assert.equal(state.stage,'wb');assert.equal(state.failure_count,0);
assert.ok(Math.abs(Date.parse(state.next_run_at)-limitedBefore-73000)<1000,'rate limits keep the upstream retry window');
await processStocks(admin,state,fetcher);
assert.equal(state.stage,'wb');assert.ok(state.pending.report_task);assert.equal(state.error_message,null);assert.equal(state.failure_count,0,'a new key/manual enqueue can recover without losing the snapshot');
console.log('Inventory PASS: exact private access, all warehouses and sizes, safe counts, no client-transit double count, completed 28-day demand, true zero/unknowns, stock thresholds, atomic publication, bounded calls, compact private history, no raw orders/secrets and retained last-good snapshot.');

// Forecast enrichment never blocks a complete quantity snapshot on a denied
// optional source, and does not consume an Analytics quota slot for other APIs.
const rpcCalls=[];const originalRpc=admin.rpc;admin.rpc=async(name,args)=>{rpcCalls.push(name);return originalRpc(name,args);};
const currentDemand={...demandPeriod(),checked_at:new Date().toISOString()};
state={...state,stage:'orders_wb',failure_count:0,pending:{rows:wb,catalogue,demand:currentDemand,wb_checked_at:new Date().toISOString(),seller_checked_at:new Date().toISOString(),location_demand:{...currentDemand,wb:{ready:false,counts:{}},seller:{ready:false,counts:{}}}}};
await processStocks(admin,state,fetcher,async()=>{throw new ApiError(400,'Permission denied');});assert.equal(state.stage,'orders_fbs');
await processStocks(admin,state,fetcher,async()=>{throw new ApiError(502,'Incomplete source');});assert.equal(state.stage,'idle');assert.equal(state.snapshot.rows.length,wb.length);assert.equal(state.snapshot.location_demand.wb.ready,false);assert.equal(state.snapshot.location_demand.seller.ready,false);assert.deepEqual(state.pending,{});
assert.ok(!rpcCalls.includes('wb_api_claim_analytics'),'Statistics/Marketplace enrichment leaves Analytics quota available');
state={...state,stage:'orders_wb',pending:{rows:wb,catalogue,demand:currentDemand,wb_checked_at:new Date().toISOString(),location_demand:{...currentDemand,wb:{ready:false,counts:{}},seller:{ready:false,counts:{}}}}};
rpcCalls.length=0;const started=Date.now();await processStocks(admin,state,fetcher,async()=>{throw new ApiError(429,'Rate limit',70);});assert.equal(state.stage,'orders_wb');assert.ok(Date.parse(state.next_run_at)>=started+70000);assert.ok(!rpcCalls.includes('wb_api_defer_request'),'a different endpoint quota does not stall financial collection');
state={...state,stage:'seller',pending:{rows:wb,wb_checked_at:new Date().toISOString()},snapshot:{version:1,rows:wb,catalogue,demand:currentDemand,location_demand:{...currentDemand,checked_at:new Date().toISOString(),wb:{ready:true,counts:{}},seller:{ready:true,counts:{}}}}};
let extraCalls=0;await processStocks(admin,state,async()=>null,async()=>{extraCalls++;throw Error('cached demand must not refetch')});assert.equal(state.stage,'idle');assert.equal(extraCalls,0,'same-period complete per-warehouse demand is reused within the daily cycle');
console.log('Warehouse forecast worker PASS: optional failures retain quantities/unknown forecasts, independent quotas, WB Retry and daily cache reuse');

state={...state,stage:'orders_fbs',pending:{rows:wb,catalogue,demand:currentDemand,wb_checked_at:new Date().toISOString(),location_demand:{...currentDemand,wb:{ready:true,counts:{}},seller:{ready:false,counts:{}}}}};
const fbsCalls=[];await processStocks(admin,state,fetcher,async(t,url)=>{fbsCalls.push(url);return url.endsWith('/status')?{orders:[{id:10,supplierStatus:'complete',wbStatus:'sold'}]}:{next:10,orders:[{id:10,nmId:1,warehouseId:10,deliveryType:'fbs',createdAt:currentDemand.from+'T10:00:00Z'}]};});
assert.equal(fbsCalls.length,2);assert.equal(state.stage,'orders_fbs');assert.equal(state.pending.location_demand.seller.counts['seller:10']['1'],1);assert.ok(!state.pending.seller_page);assert.ok(Date.parse(state.next_run_at)<Date.now()+3000,'Marketplace continuation does not inherit the slower Statistics quota');
console.log('FBS quota PASS: page and statuses share one bounded step with API interval; next page can run at the next cron tick');

// An asynchronous FBW job must never publish a half-report or erase good stock.
state={...state,stage:'wb',failure_count:0,pending:{report_task:{id:'bounded-task',created_at:new Date().toISOString(),polls:0}},snapshot:old};
let calls=0;await processStocks(admin,state,async()=>{calls++;return {data:{status:'processing'}};});
assert.equal(calls,1);assert.equal(state.stage,'wb');assert.equal(state.pending.report_task.polls,1);assert.deepEqual(state.snapshot,old);
state={...state,failure_count:2,pending:{report_task:{...state.pending.report_task,ready:true}}};
await processStocks(admin,state,async()=>[{nmId:1,barcode:'1',warehouses:[{warehouseName:'Всего находится на складах',quantity:8},{warehouseName:'Коледино',quantity:7}]}]);
assert.equal(state.stage,'idle');assert.deepEqual(state.snapshot,old);assert.match(state.error_message,/не совпал/);assert.deepEqual(state.pending,{});
try{
 let request;globalThis.fetch=async(url,init)=>{request=init;return new Response(JSON.stringify({data:{taskId:'get-task'}}),{status:200});};
 await stockFetch(token,'https://seller-analytics-api.wildberries.ru/api/v1/warehouse_remains?locale=ru');
 assert.equal(request.method,'GET');assert.equal(request.body,undefined);
}finally{globalThis.fetch=originalFetch;}
console.log('FBW worker PASS: bounded asynchronous polling, atomic publication, failed balance retains last-good snapshot and GET without request body.');
