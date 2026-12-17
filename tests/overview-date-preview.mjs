// Full app + actual date/expense backend over synthetic memory only. No WB/DB.
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';
import {fixture,shopId,period} from './fixtures/overview-dates.mjs';
import {readCabinet} from '../supabase/functions/wb-api/cabinet.ts';
import {readOverviewDates} from '../supabase/functions/wb-api/overview-dates.ts';
import {saveManualExpenseDates} from '../supabase/functions/wb-api/manual-expenses.ts';
import {aggregateLoyalty,collectLoyalty} from '../supabase/functions/wb-api/loyalty.ts';
const root=path.resolve(import.meta.dirname,'..'),db=fixture(['2026-09','2026-10','2026-11']),user='00000000-0000-4000-8000-000000000001';
const shops=[{id:shopId,name:'Тест периода · синтетические данные',slug:'date-fixture',owner_id:user,tax_rate:6,share_enabled:false}];
const fields=['overview','daily','stocks','reports','costs','team','settings','account','ai','promocodes'],sectionMap={user_id:user,is_admin:false,sections:Object.fromEntries(fields.map(s=>[s,['overview','settings','account','costs','reports','team'].includes(s)]))};
const bootstrap=`<script>
const fixtureUser={id:'${user}',user_metadata:{full_name:'Локальная проверка'}};
const fixtureSession={user:fixtureUser,access_token:'synthetic-local-only'};
const fixtureShops=${JSON.stringify(shops)};
window.WB_CONFIG={SUPABASE_URL:location.origin,SUPABASE_ANON_KEY:'synthetic-local-only'};
window.supabaseClient={auth:{getSession:async()=>({data:{session:fixtureSession},error:null}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),signOut:async()=>({error:null})},
rpc:async name=>({data:name==='my_section_access'?${JSON.stringify(sectionMap)}:name==='is_admin'?false:[],error:null}),
from(table){let one=false,filters=[];const q={select(){return q},eq(k,v){filters.push([k,v]);return q},neq(){return q},in(){return q},or(){return q},gte(){return q},lte(){return q},order(){return q},range(){return q},limit(){return q},is(){return q},single(){one=true;return q},maybeSingle(){one=true;return q},then(a,b){let rows=table==='shops'?fixtureShops:table==='sku_costs'?${JSON.stringify(db.tables.sku_costs)}:[];rows=rows.filter(r=>filters.every(([k,v])=>r[k]===v));return Promise.resolve({data:one?rows[0]||null:rows,error:null}).then(a,b)}};return q}};
</script>`;
async function api(body){
 const month=body.month||'2026-11';
 if(['loyalty_read','loyalty_prepare'].includes(body.action))return collectLoyalty(['2026-09','2026-10','2026-11'].map(m=>{const rows=Array.from({length:30},(_,i)=>({rrDate:m+'-'+String(i+1).padStart(2,'0'),sellerOperName:i%11===0?'Возврат':'Продажа',quantity:i%7+1,loyaltyId:4414,loyaltyDiscount:10,retailPriceWithDisc:'900.00'}));return {...period(m),date_from:m+'-01',date_to:period(m).dateTo,status:'complete',created_at:'2026-12-01',updated_at:'2026-12-01',cursor_id:'30',row_count:30,model:aggregateLoyalty(rows,'30',period(m))};}),{dateFrom:body.from,dateTo:body.to});
 if(body.action==='status')return {connection:{seller_id:'synthetic',seller_name:'Локальный тест',checked_at:new Date().toISOString()}};
 if(body.action==='cabinet')return {cabinet:await readCabinet(db.admin,shopId,period(month))};
 if(body.action==='cabinet_status')return {history_loading:false,revision:'local',jobs:[]};
 if(body.action==='cabinet_trend')return {trend:await Promise.all(['2026-09','2026-10','2026-11'].map(async m=>{const c=await readCabinet(db.admin,shopId,period(m));return {year:+m.slice(0,4),month:+m.slice(5),sales:Number(c.finance.salesAmount),quantity:c.finance.bought_qty,transfer:Number(c.economy.payout),profit:Number(c.net_profit),orders:9000,internalAds:50,mediaAds:20,promo:10,drrSales:c.economy.drr_sales,drrOrders:c.economy.drr_orders};}))};
 if(body.action==='overview_dates')return readOverviewDates(db.admin,shopId,body);
 if(body.action==='manual_expenses_save')return saveManualExpenseDates(db.admin,shopId,body);
 if(body.action==='operator_status')return {allowed:false,config:null};
 throw Error('Fixture forbids '+body.action);
}
export const overviewServer=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://localhost');res.setHeader('Cache-Control','no-store');
 if(url.pathname==='/functions/v1/wb-api'){let raw='';for await(const chunk of req)raw+=chunk;try{const result=await api(JSON.parse(raw));res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));}catch(e){res.writeHead(e.status||500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:e.message}));}return;}
 if(url.pathname==='/responsive.html'){const width=Math.max(320,Math.min(2560,Number(url.searchParams.get('width'))||390)),height=Number(url.searchParams.get('height'))||844;res.setHeader('Content-Type','text/html;charset=utf-8');res.end(`<meta charset="utf-8"><style>body{margin:0}iframe{border:0;display:block}</style><iframe title="Проверка обзора" width="${width}" height="${height}" src="/app.html#overview"></iframe>`);return;}
 const file=path.resolve(root,'.'+(url.pathname==='/'?'/app.html':url.pathname));if(!file.startsWith(root+path.sep)||!url.pathname.startsWith('/assets/')&&!['/','/app.html'].includes(url.pathname)){res.writeHead(404);return res.end();}
 try{let content=fs.readFileSync(file);if(file.endsWith('app.html'))content=content.toString().replace(/<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase[^>]*><\/script>/,bootstrap).replace(/<script src="\/assets\/(?:config|supabaseClient)\.js"><\/script>/g,'');res.setHeader('Content-Type',({'.html':'text/html;charset=utf-8','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2','.png':'image/png'})[path.extname(file)]||'application/octet-stream');res.end(content);}catch{res.writeHead(404);res.end();}
});
if(process.argv[1]===import.meta.filename)overviewServer.listen(Number(process.env.PORT||4197),'127.0.0.1',()=>console.log('Synthetic full app: http://127.0.0.1:'+Number(process.env.PORT||4197)+'/app.html'));
