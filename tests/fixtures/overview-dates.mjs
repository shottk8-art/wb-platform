import {aggregateFinanceRows,adsSnapshot} from '../../supabase/functions/wb-api/cabinet.ts';
import {aggregateDailyFinance} from '../../supabase/functions/wb-api/daily.ts';
import {aggregateUnitFinance} from '../../supabase/functions/wb-api/unit.ts';
export const shopId='853b81a0-e0e2-4195-bc80-1cdc362af946';
export const period=month=>({dateFrom:month+'-01',dateTo:new Date(Date.UTC(+month.slice(0,4),+month.slice(5),0)).toISOString().slice(0,10)});
export function job(month){
 const p=period(month),rows=[
 {rrDate:month+'-05',vendorCode:'A',title:'Сыворотка для ресниц',sellerOperName:'Продажа',docTypeName:'Продажа',quantity:2,retailPriceWithDisc:'1000.00',forPay:'1600.00'},
 {rrDate:month+'-06',vendorCode:'a',sellerOperName:'Возврат',docTypeName:'Возврат',quantity:1,retailPriceWithDisc:'1000.00',forPay:'800.00',deliveryService:'50.00'},
 {rrDate:month+'-06',vendorCode:'B',title:'Гель для бровей',sellerOperName:'Продажа',docTypeName:'Продажа',quantity:3,retailPriceWithDisc:'500.00',forPay:'1200.00',paidStorage:'10.00'},
 {rrDate:month+'-06',sellerOperName:'Удержание',bonusTypeName:'WB Медиа',deduction:'20.00'},
 {rrDate:month+'-20',vendorCode:'B',sellerOperName:'Продажа',docTypeName:'Продажа',quantity:1,retailPriceWithDisc:'1000.00',forPay:'800.00'},
 ];
 const ad=adsSnapshot([{updTime:month+'-05T12:00:00+03:00',updSum:50,paymentType:'Баланс'},{updTime:month+'-06T12:00:00+03:00',updSum:10,paymentType:'Промобонусы'}],p.dateFrom,p.dateTo,true),cursor='99';
 return {id:'job-'+month,shop_id:shopId,status:'complete',date_from:p.dateFrom,date_to:p.dateTo,cursor_id:cursor,row_count:rows.length,updated_at:p.dateTo+'T12:00:00Z',
 finance_model:{...aggregateFinanceRows(rows,cursor),daily:aggregateDailyFinance(rows,p,cursor),unit:aggregateUnitFinance(rows,cursor)},
 summary:{pilot:{finance_complete:true},api_sources:{orders:{status:'downloaded',orders_amount:'9000.00',rows:[]},internal_ads:ad,media:{status:'downloaded',amount:'20.00',date_from:p.dateFrom,date_to:p.dateTo}}}};
}
export function fixture(months=['2026-10','2026-11'],settings={}){
 const tables={shops:[{id:shopId,name:'Локальный тест',tax_rate:6}],sku_costs:[{shop_id:shopId,article:'A',cost_price:'200.00'},{shop_id:shopId,article:'B',cost_price:'100.00'}],
 wb_api_month_settings:months.map(m=>({shop_id:shopId,month:m+'-01',operational_expenses:'0.00',external_promotion_expenses:'0.00',dated_expenses:[],expenses_revision:0,...settings})),wb_api_preview_jobs:months.map(job),ozon_analytics_months:[],monthly_reports:[]};
 const calls=[];
 const admin={rpc:async()=>{throw Error('No WB calls, preparation or key access permitted')},from(table){
  if(!tables[table])throw Error('Unexpected table '+table);const filters=[],orders=[];let offset=0,limit=Infinity,single=false,write=null;
  const run=()=>{calls.push({table,filters:structuredClone(filters),write});
    if(!filters.some(([op,k,v])=>op==='eq'&&k===(table==='shops'?'id':'shop_id')&&v===tables.shops[0].id))throw Error('Unscoped read');
    let rows=tables[table].filter(r=>filters.every(([op,k,v])=>op==='eq'?r[k]===v:op==='gte'?r[k]>=v:r[k]<=v));
    if(write){if(write.insert){if(tables[table].some(r=>r.shop_id===write.value.shop_id&&r.month===write.value.month))return {error:{code:'23505'}};const row={...write.value,expenses_revision:0};tables[table].push(row);rows=[row];}else for(const row of rows)Object.assign(row,write.value,{expenses_revision:row.expenses_revision+1});}
    for(const [key,ascending] of orders)rows=rows.slice().sort((a,b)=>String(a[key]).localeCompare(String(b[key]))*(ascending?1:-1));
    rows=rows.slice(offset,offset+limit);return {data:structuredClone(single?(rows[0]??null):rows),error:null};};
  const q={select(){return q},eq(k,v){filters.push(['eq',k,v]);return q},gte(k,v){filters.push(['gte',k,v]);return q},lte(k,v){filters.push(['lte',k,v]);return q},order(k,o={}){orders.push([k,o.ascending!==false]);return q},limit(n){limit=n;return q},range(a,b){offset=a;limit=b-a+1;return q},single(){single=true;return q},maybeSingle(){single=true;return q},update(v){write={value:v};return q},insert(v){filters.push(['eq','shop_id',v.shop_id]);write={insert:true,value:v};return q},then(a,b){return Promise.resolve().then(run).then(a,b)}};return q;
 }};
 return {admin,tables,calls};
}
