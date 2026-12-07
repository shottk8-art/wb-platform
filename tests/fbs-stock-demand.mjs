import assert from 'node:assert/strict';
import {locationFetch,sellerOrdersPage,sellerStatuses,finishSeller,demandPermissions} from '../supabase/functions/wb-api/stock-demand.ts';
import {inventoryView} from '../supabase/functions/wb-api/stocks.ts';
import {logisticsView} from '../supabase/functions/wb-api/stock-logistics.ts';

// Contract replay: WB API-key authentication is the token itself, not a
// caller's bearer scheme. Drive the actual fetch/parser/forecast chain.
const token='eyJhbGciOiJIUzI1NiJ9.'+Buffer.from(JSON.stringify({acc:3,s:1073741840,exp:Math.floor(Date.now()/1000)+86400})).toString('base64url')+'.'+'x'.repeat(64);
const from='2026-11-09',to='2026-12-06',original=globalThis.fetch,calls=[];
const order=(id,warehouseId,extra={})=>({id,warehouseId,nmId:1,deliveryType:'fbs',createdAt:from+'T10:00:00Z',...extra});
const source=[...Array.from({length:56},(_,i)=>order(i+1,101)),...Array.from({length:14},(_,i)=>order(i+57,202)),order(71,101),order(72,101,{isZeroOrder:true}),order(73,101,{deliveryType:'dbs'}),order(74,101,{createdAt:'2026-11-08T10:00:00Z'})];
const snapshot={version:1,catalogue:[{nm_id:'1',article:'SKU',name:'Товар',orders:99999}],demand:{from,to,days:28},rows:[101,202].map(id=>({nm_id:'1',size_id:'1',warehouse_id:'seller:'+id,warehouse:'FBS '+id,region:'',kind:'seller',quantity:20,to_client:0,from_client:0}))};
const pending={...structuredClone(snapshot),location_demand:{from,to,days:28,wb:{ready:true,counts:{}},seller:{ready:false,counts:{}}}};
try{
 globalThis.fetch=async(url,init)=>{
  calls.push({url,method:init.method,auth:init.headers.Authorization});
  // A strict API-key gateway rejects a scheme prefix. No real key or buyer data.
  if(init.headers.Authorization!==token)return new Response(null,{status:403});
  const body=url.endsWith('/status')?{orders:JSON.parse(init.body).orders.map(id=>({id,supplierStatus:id===71?'cancel':'complete',wbStatus:id===71?'canceled':'sold'}))}:new URL(url).searchParams.get('next')==='0'?{next:74,orders:source}:{next:74,orders:[]};
  return Response.json(body);
 };
 let next=0;
 do{
  const page=await locationFetch(token,`https://marketplace-api.wildberries.ru/api/v3/orders?next=${next}&limit=1000`);
  const hasOrders=sellerOrdersPage(page,pending);next=pending.seller_cursor;
  if(hasOrders)sellerStatuses(await locationFetch(token,'https://marketplace-api.wildberries.ru/api/v3/orders/status',{orders:pending.seller_page.map(o=>o.id)}),pending);
 }while(!pending.seller_end);
 finishSeller(pending);snapshot.location_demand=pending.location_demand;
 const inventory=Object.assign(inventoryView(snapshot,{alert_days:14,target_days:30}),{alert_days:14,target_days:30});
 const view=logisticsView(inventory,snapshot),a=view.locations.find(p=>p.id==='seller:101'),b=view.locations.find(p=>p.id==='seller:202');
 assert.equal(a.daily_orders,2);assert.equal(a.days_left,10);assert.equal(a.recommended,40);assert.equal(a.status,'low');
 assert.equal(b.daily_orders,.5);assert.equal(b.days_left,40);assert.equal(b.recommended,0);assert.equal(b.status,'ok');
 assert.equal(calls.length,3);assert.ok(calls.every(c=>c.auth===token));assert.doesNotMatch(JSON.stringify(snapshot),/Bearer|createdAt|supplierStatus|isZeroOrder/);
 console.log('FBS forecast PASS: real fetch/parser/model chain; own-warehouse velocity; cancellations, zero orders, DBS and outside dates excluded; read-only token supported; no shop-wide fallback.');
}finally{globalThis.fetch=original;}

const keyFor=s=>'eyJhbGciOiJIUzI1NiJ9.'+Buffer.from(JSON.stringify({s})).toString('base64url')+'.test';
assert.deepEqual(demandPermissions(token),{marketplace:true,statistics:false,read_only:true});
assert.equal(demandPermissions(keyFor('16')).marketplace,true);assert.equal(demandPermissions(keyFor(32)).statistics,true);assert.equal(demandPermissions(keyFor('not-a-mask')),null);assert.equal(demandPermissions('malformed'),null);
try{
 globalThis.fetch=async()=>Response.json({detail:'private upstream data must never escape'},{status:403});
 await assert.rejects(()=>locationFetch(keyFor(32),'https://marketplace-api.wildberries.ru/api/v3/orders'),e=>e.status===400&&/отсутствует категория «Маркетплейс»/.test(e.message)&&!e.message.includes('private'));
 await assert.rejects(()=>locationFetch(keyFor(16),'https://marketplace-api.wildberries.ru/api/v3/orders'),e=>/категория «Маркетплейс» в ключе включена/i.test(e.message));
 await assert.rejects(()=>locationFetch(keyFor(16),'https://statistics-api.wildberries.ru/api/v1/supplier/orders'),e=>/отсутствует категория «Статистика»/.test(e.message));
 globalThis.fetch=async()=>new Response(null,{status:429,headers:{'X-Ratelimit-Retry':'91'}});
 await assert.rejects(()=>locationFetch(token,'https://marketplace-api.wildberries.ru/api/v3/orders'),e=>e.status===429&&e.retryAfter===91);
}finally{globalThis.fetch=original;}
console.log('FBS permissions PASS: read-only scope metadata, actionable category-specific errors, private upstream details stripped and Retry preserved.');
