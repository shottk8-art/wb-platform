import assert from 'node:assert/strict';
import {processStocks,inventoryView} from '../supabase/functions/wb-api/stocks.ts';
import {sellerOrdersPage,locationFetch} from '../supabase/functions/wb-api/stock-demand.ts';
import {logisticsView} from '../supabase/functions/wb-api/stock-logistics.ts';

// Replay WB's int64 cursor as JSON text. Creating this value as a JS number
// first would already lose precision and make the reproduction misleading.
const cursor='9223372036854775001',shop='02969ba6-12e3-42df-b126-68ae9ebb00e1';
const period={from:'2026-11-10',to:'2026-12-07',days:28};
const token='header.'+Buffer.from(JSON.stringify({acc:3,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.'+'x'.repeat(80);
const order=(id,warehouseId)=>({id,warehouseId,nmId:1,deliveryType:'fbs',createdAt:period.from+'T10:00:00Z',comment:'Keep literal text: "next":9223372036854775001'});
const rows=[10,20].map(id=>({nm_id:'1',size_id:'1',warehouse_id:'seller:'+id,warehouse:'FBS '+id,kind:'seller',region:'',quantity:10,to_client:0,from_client:0}));
let state={shop_id:shop,stage:'orders_fbs',lease_token:'test-lease',alert_days:14,target_days:30,snapshot:{old:true},pending:{rows,catalogue:[{nm_id:'1',article:'SKU',name:'Товар',orders:99999}],demand:period,wb_checked_at:new Date().toISOString(),seller_checked_at:new Date().toISOString(),location_demand:{...period,wb:{ready:true,counts:{}},seller:{ready:false,counts:{}}}}};
const admin={rpc:async name=>({data:name==='app_shop_section_enabled'?true:name==='wb_api_read_key'?token:0,error:null}),from(table){const q={select(){return q;},eq(k,v){if(k==='shop_id')assert.equal(v,shop);return q;},maybeSingle:async()=>({data:{owner_id:'bbb002c4-cd7a-490d-b9c0-72aed5424261'},error:null}),update(patch){Object.assign(state,patch);return q;},then(resolve,reject){return Promise.resolve({error:null}).then(resolve,reject);}};return q;}};
const original=globalThis.fetch,requests=[];
try{
 globalThis.fetch=async(url,init)=>{
  requests.push(url);assert.equal(init.headers.Authorization,token);
  if(url.endsWith('/status'))return Response.json({orders:JSON.parse(init.body).orders.map(id=>({id,supplierStatus:id===2?'cancel':'complete',wbStatus:id===2?'canceled':'sold'}))});
  const next=new URL(url).searchParams.get('next');
  if(next==='0')return new Response('{"next":'+cursor+',"orders":'+JSON.stringify([order(1,10),order(2,10),order(4,10)])+'}');
  assert.equal(next,cursor,'next request must carry the original int64 digits exactly');
  return Response.json({next:0,orders:[order(3,20)]});
 };
 await processStocks(admin,state);
 assert.equal(state.stage,'orders_fbs','valid int64 cursor must continue instead of publishing a failed forecast');
 assert.equal(state.pending.seller_cursor,cursor);assert.deepEqual(state.snapshot,{old:true});
 await processStocks(admin,state);
 assert.equal(state.stage,'idle');assert.equal(state.snapshot.location_demand.seller.ready,true);
 assert.deepEqual(state.snapshot.location_demand.seller.counts,{'seller:10':{'1':2},'seller:20':{'1':1}},'last-page statuses count noncancelled orders before publication');
 assert.equal(requests.length,4,'terminal next=0 does not start another collection or discard the last page');
 const inv=Object.assign(inventoryView(state.snapshot,{alert_days:14,target_days:30}),{alert_days:14,target_days:30});
 const result=logisticsView(inv,state.snapshot);assert.equal(result.locations.find(p=>p.id==='seller:10').days_left,140);assert.equal(result.locations.find(p=>p.id==='seller:20').days_left,280);
 assert.doesNotMatch(JSON.stringify(state.snapshot),/seller_cursor|comment|createdAt|supplierStatus|test-lease/);
 const comment='Literal "next":9223372036854775001 and escaped \\ text';
 globalThis.fetch=async()=>new Response('{"next":'+cursor+',"orders":[{"comment":'+JSON.stringify(comment)+',"price":123,"offset":1.25}]}');
 const decoded=await locationFetch(token,'https://marketplace-api.wildberries.ru/api/v3/orders');
 assert.equal(decoded.next,cursor);assert.equal(decoded.orders[0].comment,comment);assert.equal(decoded.orders[0].price,123);assert.equal(decoded.orders[0].offset,1.25,'ordinary values and quoted content stay unchanged');
 globalThis.fetch=async()=>new Response('{'+cursor+':1,"next":'+cursor+',"orders":[]}');
 await assert.rejects(()=>locationFetch(token,'https://marketplace-api.wildberries.ru/api/v3/orders'),/Не удалось прочитать/,'lossless conversion must never repair invalid JSON into an accepted response');
}finally{globalThis.fetch=original;}
for(const next of [Number(cursor),-1,1.5,'9223372036854775808','01','-1','1e9','bad'])assert.throws(()=>sellerOrdersPage({next,orders:[]},{location_demand:period}),/Некорректные заказы FBS/);
console.log('FBS int64 pagination PASS: lossless raw JSON cursor, exact continuation, terminal page/statuses, cancellation, warehouse coverage and malformed-cursor rejection.');
