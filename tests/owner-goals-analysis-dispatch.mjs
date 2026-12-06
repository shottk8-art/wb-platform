import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');
const db=await PGlite.create();
const base=process.env.OWNER_GOALS_BASE||new URL('../supabase/migrations/',import.meta.url).pathname;
const migration='./../supabase/migrations/20261206152700_owner_goal_analysis_dispatch.sql';
await db.exec(`
create role anon;create role authenticated;create role service_role;
create table public.shops(id uuid primary key,owner_id uuid,name text);
create table public.wb_operator_access(shop_id uuid primary key,user_id uuid);
create table public.wb_stock_snapshots(shop_id uuid primary key,fetched_at timestamptz,snapshot jsonb);
create table public.wb_api_preview_jobs(id uuid default gen_random_uuid(),shop_id uuid,status text,
 date_from date,date_to date,summary jsonb,finance_model jsonb,updated_at timestamptz default now());
create schema cron;
create function cron.schedule(text,text,text) returns integer language sql as $$select 1$$;
`);
for(const filename of ['20261206143815_owner_goals.sql','20261206152200_owner_goal_proposals.sql'])
 await db.exec(await readFile(base+'/'+filename,'utf8'));
const owner='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', stranger='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaab';
const gf='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', o2='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
await db.query("insert into shops values ($1,$2,'GREEN FLOW'),($3,$2,'O2')",[gf,owner,o2]);
await db.query("insert into wb_operator_access values($1,$2),($3,$2)",[gf,owner,o2]);
const one=async(sql,args=[]) => (await db.query(sql,args)).rows[0].v;
const goal=(shop,title,article='100004')=>one("select owner_goals_create($1,$2,$3,'Моя цель',$4) v",[owner,shop,title,article]);
const list=()=>one('select owner_goals_list($1) v',[owner]);
const branches=async g=>Object.fromEntries((await list()).analyses.filter(x=>x.goal_id===g).map(x=>[x.branch,x]));
const day=await one("select ((now() at time zone 'Europe/Moscow')::date - 1)::text v");
const prev=await one("select ((now() at time zone 'Europe/Moscow')::date - 2)::text v");
const today=await one("select ((now() at time zone 'Europe/Moscow')::date)::text v");
const before=await goal('GREEN FLOW','Ранее сохранённая цель');
await db.query("select owner_goals_append_event($1,$2,'source_data','Проверено в отчёте','workstream:competitors:fixture',$3)",[owner,before,{branch:'competitors',status:'ready',reference:'WB Сравнение карточек',nm_id:'100004'}]);
await db.exec(await readFile(new URL(migration,import.meta.url),'utf8'));
assert.equal(await one('select count(*)::int v from owner_goal_analysis_jobs where goal_id=$1',[before]),3);
assert.equal((await branches(before)).competitors.text,'Проверено в отчёте');
const target=await goal('GREEN FLOW','Запуск по артикулу','seller/a');
assert.equal(await goal('GREEN FLOW','Запуск по артикулу','seller/a'),target);
assert.deepEqual(Object.keys(await branches(target)).sort(),['ads','competitors','economics']);
assert.ok(Object.values(await branches(target)).every(x=>x.status==='pending'));
const missing=await goal('GREEN FLOW','Другой артикул','100005');
const wrong=await goal('GREEN FLOW','Не мой артикул','900005');
const archived=await goal('GREEN FLOW','Архив до запуска');
const o2Goal=await goal('O2','Отдельный кабинет');
assert.deepEqual(await branches(o2Goal),{});
await db.query("select owner_goals_archive($1,$2)",[owner,archived]);
assert.equal(await one("select count(*)::int v from owner_goal_analysis_jobs where goal_id=$1 and status='cancelled'",[archived]),3);
await db.query("insert into wb_stock_snapshots values ($1,now(),$2),($3,now(),$4)",[gf,{version:1,catalogue:[{nm_id:'100004',article:'seller/a'},{nm_id:'100005',article:'seller/b'}]},o2,{version:1,catalogue:[{nm_id:'900005',article:'seller/a'}]}]);
const daily=(date,orders,amount,spend,nm='100004')=>({date,operator:{orders,order_value:amount},stats_total:spend,nms:[{nm_id:nm,amount:spend}]});
const source={api_sources:{article_ads:{status:'downloaded',undated:false,operator_version:1,
 date_from:prev,date_to:today,fetched_at:new Date(Date.now()-10000).toISOString(),
 campaigns:[{id:1234,daily_stats:{days:[daily(prev,1,'500.00','52.00'),daily(day,2,'500.00','98.00'),daily(today,99,'90000.00','9999.00')]}}]}}};
const money_fields=Array(11).fill('unused');money_fields[10]='salesAmount';
const model={unit:{daily:{codec:'sku_day_sparse_money_v1',schema:['day','key','rows','quantity','money'],
 version:2,history_complete:true,row_count:4,covered_rows:4,money_fields,
 buckets:[[prev,'seller/a',1,4,{'10':'1000.00'}],[day,'seller/a',1,8,{'10':'2000.00'}],
  [today,'seller/a',1,900,{'10':'900000.00'}],[day,'seller/b',1,6,{'0':'500'}]]}}};
await db.query("insert into wb_api_preview_jobs(shop_id,status,date_from,date_to,summary,finance_model) values($1,'complete',$2,$3,$4,$5),($6,'complete',$2,$3,$4,$5)",[gf,prev,today,source,model,o2]);
assert.equal(await one('select owner_goals_dispatch_analysis() v'),12);
assert.equal(await one('select owner_goals_dispatch_analysis() v'),0);
const bt=await branches(target);
assert.equal(bt.ads.status,'ready');
assert.match(bt.ads.text,/№1234: 2 дн\., 150\.00 ₽, 3 заказов, ДРР 15\.0%/);
assert.doesNotMatch(bt.ads.text,/9999|90000/);
assert.equal(bt.economics.status,'ready');
assert.match(bt.economics.text,/12 ед\. нетто и 3000\.00 ₽/);
assert.equal(bt.competitors.status,'ready');
assert.match(bt.competitors.text,/Проверено в отчёте/);
assert.equal((await branches(before)).competitors.text,'Проверено в отчёте');
assert.equal((await branches(missing)).competitors.status,'blocked');
assert.equal((await branches(missing)).economics.status,'blocked');
assert.equal((await branches(wrong)).ads.status,'blocked');
assert.match((await branches(wrong)).ads.text,/нет однозначного/i);
await assert.rejects(()=>one('select owner_goals_list($1) v',[stranger]),/owner_goals_forbidden/);
assert.equal(await one("select has_table_privilege('authenticated','public.owner_goal_analysis_jobs','SELECT') v"),false);
assert.equal(await one("select has_function_privilege('authenticated','public.owner_goals_dispatch_analysis()','EXECUTE') v"),false);
assert.equal(await one("select count(*)::int v from owner_goal_approval_jobs"),0);

const revoked=await goal('GREEN FLOW','Отозван доступ');
await db.query("delete from wb_operator_access where shop_id=$1",[gf]);
assert.equal(await one('select owner_goals_dispatch_analysis() v'),0);
assert.equal(await one("select count(*)::int v from owner_goal_analysis_jobs where goal_id=$1 and status='cancelled'",[revoked]),3);
assert.deepEqual(await branches(revoked),{});
console.log('PASS queue & dedup; three scoped branches; chronology; source gaps; O2 skipped; archive/revocation; privilege separation; no approval jobs.');
await db.close();
