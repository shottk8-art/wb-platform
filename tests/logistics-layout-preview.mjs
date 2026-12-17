// Synthetic-only UI fixture for logistics; never contacts WB or Supabase.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {inventoryView} from '../supabase/functions/wb-api/stocks.ts';
import {logisticsView} from '../supabase/functions/wb-api/stock-logistics.ts';
const root=path.resolve(import.meta.dirname,'..'),user='bbb002c4-cd7a-490d-b9c0-72aed5424261',shop='853b81a0-e0e2-4195-bc80-1cdc362af946';
const warehouses=[{id:'wb:1',name:'Коледино',kind:'wb'},{id:'seller:10',name:'Москва · Тихорецкая',kind:'seller'},{id:'seller:11',name:'Санкт-Петербург · Шушары',kind:'seller'},{id:'seller:12',name:'Новосибирск',kind:'seller'}];
const names=['Сыворотка для роста ресниц и бровей 2 мл','Гель для укладки бровей','Керлер для ресниц','Набор сыворотки и туши'];
const snapshot={version:1,wb_checked_at:new Date().toISOString(),seller_checked_at:new Date().toISOString(),demand:{from:'2026-11-08',to:'2026-12-05',days:28},catalogue:names.map((name,i)=>({nm_id:String(i+1),article:'top-'+(112+i),name,orders:280})),rows:warehouses.flatMap((w,j)=>names.map((name,i)=>({nm_id:String(i+1),size_id:String(i+100),warehouse_id:w.id,warehouse:w.name,kind:w.kind,region:'Россия',quantity:(i+j)%4===0?0:(i+j)%3===0?10:90,to_client:2,from_client:1}))),location_demand:{from:'2026-11-08',to:'2026-12-05',days:28,wb:{ready:true,counts:{}},seller:{ready:true,counts:{}}}};
for(const w of warehouses)snapshot.location_demand[w.kind].counts[w.id]=Object.fromEntries(names.map((_,i)=>[String(i+1),28*(i+1)]));
let settings={alert_days:14,target_days:30,revision:0,warehouse_rules:{}},excluded={};
function result(state){const sample=structuredClone(snapshot);if(state==='empty'){sample.rows=[];sample.catalogue=[];}if(state==='unknown'){sample.location_demand.wb.ready=false;sample.location_demand.seller.ready=false;}if(state==='fbs-denied')sample.location_demand.seller={ready:false,counts:{},error:'Для прогноза по FBS-складам в ключе отсутствует категория «Маркетплейс». Замените ключ в настройках магазина, добавив эту категорию с правом чтения.'};if(state==='fbs-zero')sample.location_demand.seller={ready:true,counts:{}};const inv=Object.assign(inventoryView(sample,{...settings,excluded_products:excluded}),{alert_days:settings.alert_days,target_days:settings.target_days});inv.logistics=logisticsView(inv,sample,settings.warehouse_rules);return {status:state==='loading'?'loading':state==='error'?'error':'ready',settings,inventory:state==='loading'?null:inv,fetched_at:sample.wb_checked_at,stale:state==='error',error:state==='error'?'WB временно не отвечает. Сохранён последний снимок.':null};}
http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://localhost');res.setHeader('Cache-Control','no-store');
 if(url.pathname==='/fixture-api'){
  let raw='';for await(const c of req)raw+=c;const {action,payload={},state}=JSON.parse(raw);res.setHeader('Content-Type','application/json');
  if(action==='stocks_settings')settings={...payload,revision:settings.revision+1};
  if(action==='stocks_tracking'){if(payload.excluded)excluded[payload.nm_id]={name:'Товар'};else delete excluded[payload.nm_id];}
  if(action==='stocks_viewers')return res.end(JSON.stringify({viewers:[]}));
  return res.end(JSON.stringify(result(state)));
 }
 const file=path.resolve(root,'.'+(url.pathname==='/'?'/app.html':url.pathname));if(!file.startsWith(root+path.sep)||!url.pathname.startsWith('/assets/')&&!['/app.html','/'].includes(url.pathname)){res.writeHead(404);return res.end();}
 try{let content=fs.readFileSync(file);if(path.extname(file)==='.html'){
  const scripts=`<script src="/assets/corbel.js"></script><script src="/assets/corbel-components.js"></script><script src="/assets/reference.js"></script><script>document.documentElement.dataset.theme=${JSON.stringify(url.searchParams.get('theme')||'light')};document.getElementById('loadingScreen').hidden=true;document.getElementById('appScreen').hidden=false;document.getElementById('emptyShopNotice').hidden=true;document.querySelectorAll('.app-view').forEach(x=>{const on=${JSON.stringify(url.searchParams.get('view')==='overview')}?x.dataset.view==='overview':x.id==='secStocks';x.hidden=!on;x.classList.toggle('is-active',on)});document.getElementById('overviewControls').hidden=true;document.getElementById('pageTitle').textContent='Остатки · тестовые данные';window.WBApi={connected:true,shopId:'${shop}',subscribe(){},cabinet:async(action,month,refresh,payload)=>fetch('/fixture-api',{method:'POST',body:JSON.stringify({action,payload,state:${JSON.stringify(url.searchParams.get('state'))}})}).then(r=>r.json())};if(${JSON.stringify(url.searchParams.get('state')==='cold-error')})WBApi.cabinet=async()=>{throw Error('Нет связи — тестовый сценарий');};</script><script src="/assets/stock-geography.js"></script><script src="/assets/stock-dashboard.js"></script><script src="/assets/stocks.js"></script><script>WBStock.setContext({userId:'${user}',shopId:'${shop}',owner:true,overview:${JSON.stringify(url.searchParams.get('view')==='overview')},active:${JSON.stringify(url.searchParams.get('view')!=='overview')}});document.addEventListener('wb-open-stocks',()=>{document.querySelectorAll('.app-view').forEach(x=>{const on=x.id==='secStocks';x.hidden=!on;x.classList.toggle('is-active',on)});WBStock.setContext({userId:'${user}',shopId:'${shop}',owner:true,overview:false,active:true});});</script>`;
  content=content.toString().replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace('</body>',scripts+'</body>');
 }
 res.setHeader('Content-Type',({'.html':'text/html;charset=utf-8','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2','.png':'image/png'})[path.extname(file)]||'application/octet-stream');res.end(content);
 }catch{res.writeHead(404);res.end();}
}).listen(4194,'127.0.0.1',()=>console.log('Synthetic logistics: http://127.0.0.1:4194/app.html#stocks'));
