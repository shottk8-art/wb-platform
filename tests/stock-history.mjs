import assert from 'node:assert/strict';
import {advanceStockHistory,stockDepletion} from '../supabase/functions/wb-api/stock-history.ts';
import {inventoryView} from '../supabase/functions/wb-api/stocks.ts';
import {logisticsView} from '../supabase/functions/wb-api/stock-logistics.ts';
const DAY=86400000,at=i=>new Date(Date.parse('2026-11-01T10:00:00Z')+i*DAY).toISOString();
const snap=(i,a,b=500)=>({version:1,wb_checked_at:at(i),wb_report:{source:'warehouse_remains',version:1},demand:{from:'2026-10-04',to:'2026-10-31',days:28},catalogue:[{nm_id:'1',name:'Товар',article:'SKU',orders:2800}],rows:[
 {kind:'wb',warehouse_id:'wb:1',warehouse:'Склад WB РФ ЦФО',scope:'region',nm_id:'1',size_id:'1',quantity:a,to_client:0,from_client:0},
 {kind:'wb',warehouse_id:'wb:2',warehouse:'Склад WB РФ ПФО',scope:'region',nm_id:'1',size_id:'1',quantity:b,to_client:0,from_client:0},
 {kind:'seller',warehouse_id:'seller:1',warehouse:'FBS',nm_id:'1',size_id:'1',quantity:100,to_client:0,from_client:0}],
 location_demand:{from:'2026-10-04',to:'2026-10-31',days:28,wb:{ready:true,coverage:[],counts:{}},seller:{ready:true,counts:{'seller:1':{'1':28}}}}});
function sequence(values,second=500){let previous=null;for(let i=0;i<values.length;i++){const current=snap(i,values[i],second);current.stock_history=advanceStockHistory(previous,current);previous=current;}return previous;}
let s=sequence([40,30,20,10]);let d=stockDepletion(s).estimates.get('wb:1|1');
assert.equal(d.daily,10);assert.equal(d.state,'ready');assert.equal(d.intervals,3);
let l=logisticsView(Object.assign(inventoryView(s,{alert_days:14,target_days:30}),{alert_days:14,target_days:30}),s);
let p=l.locations.find(p=>p.id==='wb:1');assert.equal(p.days_left,1);assert.equal(p.daily_depletion,10);assert.equal(p.daily_orders,null);assert.equal(p.orders,null);assert.equal(p.status,'low');assert.equal(p.recommended,290);assert.equal(p.forecast_basis,'stock_change');
assert.equal(l.locations.find(p=>p.id==='wb:2').forecast_state,'no_change');assert.equal(l.locations.find(p=>p.id==='wb:2').days_left,null);
assert.equal(l.locations.find(p=>p.kind==='seller').daily_orders,1);assert.equal(l.locations.find(p=>p.kind==='seller').forecast_basis,'orders');
assert.equal(stockDepletion(sequence([40,30,20])).estimates.get('wb:1|1').state,'collecting');
// Flat days reduce the average; replenishment days cannot mask consumption.
assert.equal(stockDepletion(sequence([40,40,30,20])).estimates.get('wb:1|1').daily,20/3);
d=stockDepletion(sequence([40,30,100,90,80])).estimates.get('wb:1|1');assert.equal(d.daily,10);assert.equal(d.replenishments,1);assert.equal(d.intervals,3);
// Time at zero cannot establish zero demand. Missing warehouses are not zero.
d=stockDepletion(sequence([20,10,0,0,0])).estimates.get('wb:1|1');assert.equal(d.state,'collecting');assert.equal(d.intervals,2);
let missing=sequence([40,30]);let next=snap(2,20);next.rows=next.rows.filter(r=>r.warehouse_id!=='wb:1');next.stock_history=advanceStockHistory(missing,next);assert.equal(next.stock_history.series.find(r=>r[0]==='wb:1')[2].at(-1),null);
let returned=snap(3,10);returned.stock_history=advanceStockHistory(next,returned);assert.equal(stockDepletion(returned).estimates.get('wb:1|1').intervals,1);
// Aggregate sizes before measuring a change, and never mix FBS or warehouses.
next=snap(4,10);next.rows.push({...next.rows[0],size_id:'2',quantity:7});next.stock_history=advanceStockHistory(s,next);assert.equal(next.stock_history.series.find(r=>r[0]==='wb:1')[2].at(-1),17);assert.ok(next.stock_history.series.every(r=>r[0].startsWith('wb:')));
// Same-day refreshes replace a point, not add intervals; identical source
// timestamps (forecast recovery) do not change history at all.
next=snap(3.1,8);next.stock_history=advanceStockHistory(s,next);assert.equal(next.stock_history.dates.length,4);assert.equal(next.stock_history.series[0][2].at(-1),8);
assert.deepEqual(advanceStockHistory(s,s),s.stock_history);
const older=snap(1,30);assert.ok(advanceStockHistory(s,older).dates.every(x=>Date.parse(x)<=Date.parse(older.wb_checked_at)));
// Long gaps are omitted rather than disguised as a normal daily observation.
next=snap(8,5);next.stock_history=advanceStockHistory(s,next);assert.equal(stockDepletion(next).estimates.get('wb:1|1').intervals,3);
const legacy={...snap(0,100),wb_report:undefined};assert.equal(advanceStockHistory(null,legacy),undefined);assert.equal(advanceStockHistory(legacy,snap(1,20)).dates.length,1);
const many=sequence(Array.from({length:70},(_,i)=>500-i));assert.equal(many.stock_history.dates.length,29);assert.ok(many.stock_history.series.every(r=>r[2].length===29));
const independent=advanceStockHistory(null,snap(3,999));assert.equal(independent.series[0][2].length,1,'a new shop has no other shop history');
// FBW districts keep the regional stock-change estimate even when a feed claims coverage.
s.location_demand.wb={ready:true,coverage:['wb:1'],counts:{'wb:1':{'1':28}}};
l=logisticsView(Object.assign(inventoryView(s,{alert_days:14,target_days:30}),{alert_days:14,target_days:30}),s);p=l.locations.find(p=>p.id==='wb:1');assert.equal(p.daily_orders,null);assert.equal(p.days_left,1);assert.equal(p.forecast_basis,'stock_change','district forecasts never substitute an order feed from another granularity');
console.log('Stock history PASS: per-district estimates, regional-granularity safety, restocks, flat days, zero stock, gaps, missing locations, sizes, same-day refresh, bounded storage and shop isolation.');
