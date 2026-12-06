import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// npm install --ignore-scripts --prefix /tmp/wb-goal-testdeps @electric-sql/pglite@0.3.15
// PGLITE_MODULE=/tmp/wb-goal-testdeps/node_modules/@electric-sql/pglite/dist/index.js node tests/owner-goals-sql.mjs
const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');
const db=await PGlite.create();
await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create table public.shops(id uuid primary key,owner_id uuid not null,name text not null);
  create table public.wb_operator_access(shop_id uuid primary key references public.shops(id), user_id uuid not null);
`);
await db.exec(await readFile(new URL('../supabase/migrations/20261206143815_owner_goals.sql',import.meta.url),'utf8'));
const a='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const b='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const member='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const green='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const o2='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const bGreen='ffffffff-ffff-4fff-8fff-ffffffffffff';
const unsupported='eeeeeeee-eeee-4eee-8eee-000000000000';
await db.query('insert into public.shops values ($1,$2,$3),($4,$2,$5),($6,$7,$3),($8,$2,$9)',[
  green,a,'GREEN FLOW',o2,'O2',bGreen,b,unsupported,'UNRELATED',
]);
await db.query('insert into public.wb_operator_access values ($1,$2),($3,$2),($4,$5),($6,$2)',[green,a,o2,bGreen,b,unsupported]);

for(const role of ['anon','authenticated','service_role']){
  await db.exec('set role '+role);
  for(const table of ['owner_goals','owner_goal_events','owner_goal_reports','owner_goal_knowledge']){
    await assert.rejects(db.query('select count(*) from public.'+table),e=>e.code==='42501');
  }
  if(role!=='service_role') await assert.rejects(db.query('select public.owner_goals_list($1)',[a]),e=>e.code==='42501');
  await db.exec('reset role');
}
await db.exec('set role service_role');
const call=async(name,args)=>(await db.query(
  'select public.'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') value',args
)).rows[0].value;
const list=owner=>call('owner_goals_list',[owner]);
const create=(owner,shop,title='Title',text='Objective',article='0123')=>call('owner_goals_create',[owner,shop,title,text,article]);
await assert.rejects(list(member),e=>e.code==='42501');
await assert.rejects(create(a,'UNRELATED'),e=>e.code==='42501');
const goal=await create(a,'GREEN FLOW',' A ',' Draft\nObjective ',' 123 ');
assert.equal(await create(a,'GREEN FLOW','A','Draft\nObjective','123'),goal);
const second=await create(a,'O2');
const other=await create(b,'GREEN FLOW');
assert.notEqual(goal,other);
assert.deepEqual((await list(a)).goals.map(g=>g.shop).sort(),['GREEN FLOW','O2']);
assert.equal((await list(a)).events.length,2);
assert.equal((await list(b)).goals.length,1);
assert.equal((await list(b)).goals[0].id,other);
await assert.rejects(call('owner_goals_archive',[b,goal]),e=>e.code==='P0002');
await assert.rejects(call('owner_goals_archive',[member,goal]),e=>e.code==='42501');

const event=(owner,id,kind,key,source={})=>call('owner_goals_append_event',[
  owner,id,kind,'No external action was taken',key,JSON.stringify(source),
]);
assert.equal(await event(a,goal,'recommendation','run:1:recommendation'),true);
assert.equal(await event(a,goal,'recommendation','run:1:recommendation'),false);
await assert.rejects(event(a,goal,'owner_objective','run:1:objective'),e=>e.code==='22023');
await assert.rejects(event(a,goal,'status','owner:archive'),e=>e.code==='22023');
await assert.rejects(event(a,goal,'real_action','run:1:action',{reference:'receipt'}),e=>e.code==='22023');
assert.equal(await event(a,goal,'real_action','run:1:verified-action',{reference:'synthetic-receipt',confirmed:true}),true);
await assert.rejects(event(b,goal,'recommendation','run:1:wrong-owner'),e=>e.code==='P0002');

const day='2026-12-06';
const report=(uid,text,shops)=>call('owner_goals_save_report',[uid,day,text,shops]);
assert.equal(await report(a,'Consolidated private report',['O2','GREEN FLOW']),true);
assert.equal(await report(a,'no duplicate',['GREEN FLOW']),false);
await assert.rejects(report(b,'not my shop',['O2']),e=>e.code==='42501');
assert.equal(await report(b,'Other report',['GREEN FLOW']),true);
const knowledge=(uid,ref)=>call('owner_goals_save_knowledge',[uid,'example','hypothesis','Short private paraphrase',
  JSON.stringify({source_kind:'private_channel',reference:ref}),'unverified']);
const rule=await knowledge(a,'fixture-reference');
assert.equal(await knowledge(a,'duplicate'),rule);
assert.equal((await call('owner_goals_list_knowledge',[a]))[0].provenance.reference,'fixture-reference');
assert.deepEqual(await call('owner_goals_list_knowledge',[b]),[]);
assert(!('knowledge' in await list(a)));

assert.equal(await call('owner_goals_archive',[a,second]),second);
assert.equal(await call('owner_goals_archive',[a,second]),second);
assert.equal((await list(a)).goals.find(x=>x.id===second).status,'archived');
assert.equal((await list(a)).events.filter(x=>x.goal_id===second&&x.kind==='status').length,1);
await assert.rejects(event(a,second,'recommendation','archived'),e=>e.code==='P0002');
await db.exec('reset role');
await db.query('delete from public.wb_operator_access where shop_id=$1',[o2]);
await db.exec('set role service_role');
const reduced=await list(a);
assert.deepEqual(reduced.goals.map(x=>x.id),[goal]);
assert.deepEqual(reduced.reports,[],'Consolidated reports never reveal a revoked shop');
assert.deepEqual(reduced.events.map(x=>x.goal_id),[goal,goal,goal]);
await db.close();
console.log('owner-goals SQL isolation, event/report dedup, revocation, and knowledge provenance PASS');
