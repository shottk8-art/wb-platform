import {requireSections,actionSections} from '../supabase/functions/wb-api/sections.ts';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import * as core from '../supabase/functions/wb-api/core.ts';
import {authorizeShop} from '../supabase/functions/wb-api/access.ts';
import {authorizeDaily,DAILY_USER_ID} from '../supabase/functions/wb-api/daily-access.ts';
const DAILY_SHOP_ID='853b81a0-e0e2-4195-bc80-1cdc362af946';
import {stocksAction,processStocks} from '../supabase/functions/wb-api/stocks.ts';
let handler;const upstream=[],forecastRecovery=[];
const second='63175e7a-5b26-425e-893f-68889b32f02f',foreign='00000000-0000-4000-8000-000000000001';
let currentUser=DAILY_USER_ID;let permissionGranted=false;const scopedReads=[],privateReads=[];
const admin={rpc:async(name,args)=>name==='app_section_allowed'?{data:permissionGranted,error:null}:name==='app_shop_section_enabled'?{data:[DAILY_SHOP_ID,second].includes(args.p_shop_id),error:null}:name==='wb_stock_accept_lease'?{data:[],error:null}:{data:null,error:null},from(table){const filters={};const q={select(){return q},eq(k,v){filters[k]=v;return q},maybeSingle:async()=>{scopedReads.push({table,filters});return {data:table==='shops'?{id:filters.id,owner_id:filters.id===foreign?'other-owner':DAILY_USER_ID}:table==='shop_members'&&currentUser==='member'?{user_id:'member'}:table==='wb_stock_viewers'&&currentUser==='logistic'&&filters.shop_id===second?{user_id:'logistic'}:null,error:null}},order(){return q},limit(){return q},then(a,b){return Promise.resolve({data:[],error:null}).then(a,b)}};return q;}};
const user={auth:{getUser:async()=>({data:{user:{id:currentUser}},error:null})}};
const source=readFileSync(new URL('../supabase/functions/wb-api/index.ts',import.meta.url),'utf8').replace(/^import .*?;\n/gm,'');
const context=vm.createContext({requireSections,actionSections,...core,authorizeShop,authorizeDaily,stocksAction,processStocks,queueForecastRecovery:async(a,shop)=>forecastRecovery.push(shop),atob,
  readOzonDaily:async(a,shop)=>{privateReads.push(shop);return {marketplace:'ozon',shop}},readOzonUnit:async(a,shop)=>{privateReads.push(shop);return {marketplace:'ozon',shop}},readOzonMonths:async(a,shop)=>({months:['2026-10']}),readDaily:async(a,shop)=>{privateReads.push(shop);return {shop}},readUnit:async(a,shop)=>{privateReads.push(shop);return {shop}},cabinetPeriod:m=>({dateFrom:m+'-01',dateTo:m+'-28'}),
  Request,Response,AbortSignal,console,Set,createClient:(url,key,options)=>options?.global?user:admin,
  fetch:async(url,opts)=>{upstream.push(url);return new Response(JSON.stringify(url.includes('seller-info')?{sid:'seller',name:'Test'}:{}),{status:200,headers:{'Content-Type':'application/json'}})},
  Deno:{env:{get:name=>name},serve:fn=>{handler=fn;}}});
vm.runInContext(stripTypeScriptTypes(source,{mode:'strip'}),context);
const request=(body,headers={})=>new Request('https://test.invalid',{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
assert.equal((await handler(request({action:'stocks',shop_id:DAILY_SHOP_ID}))).status,401);
assert.equal((await handler(request({shop_id:DAILY_SHOP_ID},{'X-WB-Stock-Lease':'00000000-0000-0000-0000-000000000001'}))).status,403,'fake stock worker reaches the private lease verifier');
assert.equal((await handler(request({shop_id:DAILY_SHOP_ID},{'Origin':'https://wb-platform.netlify.app','X-WB-Stock-Lease':'00000000-0000-0000-0000-000000000001'}))).status,403,'browser requests cannot enter the worker');
assert.equal((await handler(request({action:'stocks',shop_id:DAILY_SHOP_ID},{Authorization:'Bearer session'}))).status,200);
// Execute the ordinary WB helper too: a misplaced worker branch must not break
// the financial integration by accidentally referencing the handler's req/json.
const ordinary=await vm.runInContext("wbFetch('test-token','https://common-api.wildberries.ru/api/v1/seller-info')",context);
assert.equal(ordinary.sid,'seller');assert.equal(upstream.length,1);
console.log('Stock route PASS: bearer auth, one-use worker seam, forbidden browser worker, ordinary WB requests remain functional.');

for(const shop of [DAILY_SHOP_ID,second])for(const action of ['stocks','daily','unit']){
 assert.equal((await handler(request({action,shop_id:shop,month:'2026-11'},{Authorization:'Bearer session'}))).status,200);
}
const beforePrivate=privateReads.length;
for(const who of ['member','other-owner']){
 currentUser=who;
 for(const action of ['stocks','stocks_refresh','stocks_settings','stocks_tracking','daily','daily_start','unit'])assert.equal((await handler(request({action,shop_id:second,month:'2026-11'},{Authorization:'Bearer session'}))).status,403);
}
currentUser=DAILY_USER_ID;
assert.equal((await handler(request({action:'stocks',shop_id:foreign},{Authorization:'Bearer session'}))).status,403,'public visibility is not authorization for Karl');
assert.equal(privateReads.length,beforePrivate,'forbidden accounts never enter private analytics reads');
assert.ok(scopedReads.filter(r=>['wb_stock_snapshots','wb_stock_tracking','wb_stock_work'].includes(r.table)).every(r=>[DAILY_SHOP_ID,second].includes(r.filters.shop_id)));
console.log('Private route scope PASS: account across shops, members/other owners denied, normal shop authorization preserved.');

for(const action of ['daily','unit','ozon_months']){
 const r=await handler(request({action,shop_id:second,month:'2026-10',marketplace:'ozon'},{Authorization:'Bearer session'}));assert.equal(r.status,200);
}
assert.equal((await handler(request({action:'daily_start',shop_id:second,month:'2026-10',marketplace:'ozon'},{Authorization:'Bearer session'}))).status,409,'Ozon never queues a WB download');
currentUser='member';
for(const action of ['daily','unit','ozon_months'])assert.equal((await handler(request({action,shop_id:second,month:'2026-10',marketplace:'ozon'},{Authorization:'Bearer session'}))).status,403);
console.log('Ozon routes PASS: account gate, scoped reads without WB connection, and no WB enqueue for manual Ozon.');

currentUser='member';permissionGranted=true;
for(const action of ['stocks','daily','unit'])assert.equal((await handler(request({action,shop_id:second,month:'2026-11'},{Authorization:'Bearer session'}))).status,200,'explicit grant opens the section for an existing member');
currentUser='stranger';
for(const action of ['stocks','daily','unit'])assert.equal((await handler(request({action,shop_id:second,month:'2026-11'},{Authorization:'Bearer session'}))).status,403,'section permission never grants membership');
console.log('Granted section routes PASS: authorized member enabled; stranger with identical section grant remains denied.');

currentUser='logistic';permissionGranted=true;
for(const action of ['stocks','stocks_connection'])assert.equal((await handler(request({action,shop_id:second},{Authorization:'Bearer session'}))).status,200);
for(const action of ['status','cabinet_status','daily','unit','connect','stocks_viewers'])assert.equal((await handler(request({action,shop_id:second},{Authorization:'Bearer session'}))).status,403);
assert.equal((await handler(request({action:'stocks',shop_id:foreign},{Authorization:'Bearer session'}))).status,403);
console.log('Logistics-only routes PASS: scoped inventory and minimal connection; financial/API/admin routes and other shops denied.');

currentUser=DAILY_USER_ID;
const token=['header',Buffer.from(JSON.stringify({acc:3,s:1073741856,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url'),'x'.repeat(80)].join('.');
const connected=await handler(request({action:'connect',shop_id:second,api_key:token},{Authorization:'Bearer session'}));
assert.equal(connected.status,200);assert.deepEqual(forecastRecovery,[second],'successful key save recovers only the selected shop forecast');
assert.deepEqual(upstream.slice(-2),['https://common-api.wildberries.ru/api/v1/seller-info','https://finance-api.wildberries.ru/ping'],'recovery enqueue makes no extra WB calls in the connection request');
assert.doesNotMatch(await connected.text(),new RegExp(token.replace(/\./g,'\\.')),'connection response never returns the key');
console.log('Key-save route PASS: authenticated owner starts exact-shop forecast recovery after the existing connection checks.');
