import assert from 'node:assert/strict';
import {stockDistrict,monitoredStock} from '../supabase/functions/wb-api/stock-scope.ts';
import {reportInventory} from '../supabase/functions/wb-api/stock-report.ts';
import {inventoryView} from '../supabase/functions/wb-api/stocks.ts';
import {logisticsView} from '../supabase/functions/wb-api/stock-logistics.ts';
import {advanceStockHistory} from '../supabase/functions/wb-api/stock-history.ts';
import {createRequire} from 'node:module';
const geo=createRequire(import.meta.url)('../assets/stock-geography.js');
for(const name of ['Склад WB РФ ЦФО','Склад WB РФ ЦФО СГТ','Склад WB СГТ РФ ЦФО']){const r={kind:'wb',warehouse:name,scope:'warehouse'};assert.equal(stockDistrict(r),'ЦФО');assert.equal(geo.monitored(r),true);}
for(const name of ['Коледино','Электросталь','СК Ереван','Склад WB РФ','Склад ПФЦ РФ','Неизвестный склад']){const r={kind:'wb',warehouse:name,scope:'region',region:'ЦФО'};assert.equal(monitoredStock(r),false,'a raw district identity is required');assert.equal(geo.monitored(r),false);}
assert.equal(monitoredStock({kind:'seller',warehouse:'Коледино'}),true);
const item={nmId:1,vendorCode:'A',barcode:'001',techSize:'M',warehouses:[{warehouseName:'Всего находится на складах',quantity:1060},...Object.entries({'Склад WB РФ ЦФО':10,'Склад WB РФ ПФО':0,'Коледино':1000,'СК Ереван':20,'Склад ПФЦ РФ':30}).map(([warehouseName,quantity])=>({warehouseName,quantity}))]};
const parsed=reportInventory([item]),cfo=parsed.rows.find(r=>r.warehouse.endsWith('ЦФО')),pfo=parsed.rows.find(r=>r.warehouse.endsWith('ПФО')),affected=parsed.rows.find(r=>r.warehouse==='Коледино');
const dates=[1,2,3,4].map(day=>`2026-12-0${day}T10:00:00Z`),snapshot={version:1,rows:[...parsed.rows,{kind:'seller',warehouse_id:'seller:1',warehouse:'Москва FBS',nm_id:'1',size_id:'10',quantity:20,to_client:0,from_client:0}],catalogue:[{nm_id:'1',name:'Товар',article:'A',orders:280}],demand:{days:28,from:'2026-11-01',to:'2026-11-28'},wb_report:parsed.report,wb_checked_at:dates[3],stock_history:{version:1,source:'warehouse_remains',dates,series:[[cfo.warehouse_id,'1',[40,30,20,10]],[affected.warehouse_id,'1',[1000,1000,1000,1000]]]},location_demand:{days:28,from:'2026-11-01',to:'2026-11-28',wb:{ready:true,coverage:[cfo.warehouse_id],counts:{[cfo.warehouse_id]:{'1':2800}}},seller:{ready:true,counts:{'seller:1':{'1':28}}}}};
const before=JSON.stringify(snapshot),settings={alert_days:14,target_days:30},base=()=>Object.assign(inventoryView(snapshot,settings),settings);
assert.equal(base().totals.quantity,30);assert.equal(base().wb_report.regional_quantity,10);assert.equal(base().wb_report.named_quantity,0);assert.equal(base().warehouses.length,3);assert.equal(parsed.report.quantity,1060,'source reconciliation remains complete');
const legacyRules={[affected.warehouse_id]:{tracked:true,alert_days:3,target_days:7},'seller:1':{tracked:false,alert_days:5,target_days:20}};
let l=logisticsView(base(),snapshot,legacyRules),region=l.locations.find(r=>r.id===cfo.warehouse_id);
assert.equal(region.tracked,true);assert.equal(region.alert_days,14);assert.equal(region.daily_orders,null);assert.equal(region.daily_depletion,10);assert.equal(region.days_left,1);assert.equal(region.recommended,290);assert.equal(l.totals.quantity,10);assert.equal(l.locations.find(r=>r.kind==='seller').tracked,false,'FBS choices are unchanged');assert.equal(l.locations.find(r=>r.id===pfo.warehouse_id).status,'out');
l=logisticsView(base(),snapshot,{...legacyRules,[cfo.warehouse_id]:{tracked:false,alert_days:7,target_days:21}});assert.equal(l.locations.find(r=>r.id===cfo.warehouse_id).tracked,false,'explicit district opt-out survives');
const history=advanceStockHistory(snapshot,snapshot);assert.ok(history.series.every(r=>r[0]!==affected.warehouse_id));assert.deepEqual(history.series.find(r=>r[0]===cfo.warehouse_id)[2],[40,30,20,10]);assert.equal(JSON.stringify(snapshot),before);
const noDistricts=inventoryView({...snapshot,rows:snapshot.rows.filter(r=>!stockDistrict(r))},settings);assert.equal(noDistricts.regional_missing,true);assert.equal(noDistricts.totals.quantity,20);
const affectedOnly=inventoryView({...snapshot,rows:[affected]},settings);assert.equal(affectedOnly.products[0].quantity,null);assert.equal(affectedOnly.products[0].status,'unknown');assert.equal(affectedOnly.totals.out,0,'affected-only rows never create fabricated zero-stock alerts');
console.log('Regional monitoring PASS: exact scope, affected/country/foreign exclusion, FBS independence, rule transition, opt-outs, retained history, totals and no fabricated zeros');
