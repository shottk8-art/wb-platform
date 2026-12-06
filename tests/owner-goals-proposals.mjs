import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {ownerGoalsHandler} from '../supabase/functions/owner-goals/handler.ts';
const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');
const db=await PGlite.create();
const prefix=new URL('../supabase/migrations/',import.meta.url);
await db.exec(`
 create role anon; create role authenticated; create role service_role bypassrls;
 create table public.shops(id uuid primary key,owner_id uuid not null,name text not null);
 create table public.wb_operator_access(shop_id uuid primary key references public.shops(id),user_id uuid not null);
`);
await db.exec(await readFile(new URL('20261206143815_owner_goals.sql',prefix),'utf8'));
await db.exec(await readFile(new URL('20261206152200_owner_goal_proposals.sql',prefix),'utf8'));

const a='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', b='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const green='11111111-1111-4111-8111-111111111111', o2='22222222-2222-4222-8222-222222222222';
const bGreen='33333333-3333-4333-8333-333333333333';
await db.query("insert into public.shops values ($1,$2,'GREEN FLOW'),($3,$2,'O2'),($4,$5,'GREEN FLOW')",[green,a,o2,bGreen,b]);
await db.query("insert into public.wb_operator_access values ($1,$2),($3,$2),($4,$5)",[green,a,o2,bGreen,b]);

for (const role of ['anon','authenticated','service_role']){
 await db.exec('set role '+role);
 for (const table of ['owner_goal_proposals','owner_goal_approval_jobs']){
  await assert.rejects(db.query('select count(*) from public.'+table),e=>e.code==='42501');
 }
 if(role!=='service_role'){
  await assert.rejects(db.query('select public.owner_goals_decide_proposal($1,$2,1,$3)',[a,o2,'approve']),e=>e.code==='42501');
 }
 await db.exec('reset role');
}
await db.exec('set role service_role');
const call=async(name,args)=> (await db.query(
 'select public.'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') value',args
)).rows[0].value;
const create=(owner,shop,title)=>call('owner_goals_create',[owner,shop,title,'Цель кампании','009']);
const goal=await create(a,'GREEN FLOW','Цель GREEN FLOW');
const o2Goal=await create(a,'O2','Цель O2');
const actions=[{kind:'cpc_bid_test',title:'Ставка CPC',details:'17 → 19 руб.',scope:{article:'009',nm_id:'123',campaign_id:'456',before_bid_kopecks:1700,after_bid_kopecks:1900}}];
const iso=t=>new Date(t).toISOString().replace(/\.\d{3}Z$/,'Z');
const plan={start_not_before:iso(Date.now()),end_at:iso(Date.now()+86400000),
 daily_spend_cap_kopecks:100000,total_spend_cap_kopecks:80000,
 stop_rules:'Остановить при выходе за лимит.',rollback:'Вернуть 1700 коп.',metrics:'Заказы и ДРР.',period:'1 день',change:'Изменить ставку с 17 на 19 ₽.',guardrails:'Не повышать общий лимит.'};
const publish=(id,key,p=plan,x=actions)=>call('owner_goals_publish_proposal',[a,id,'Пробный тест','Описание',JSON.stringify(x),key,JSON.stringify(p)]);
const list=()=>call('owner_goals_list',[a]);
const decide=(owner,id,v,d='approve')=>call('owner_goals_decide_proposal',[owner,id,v,d]);
const assertStale=x=>assert.rejects(x,e=>e.code==='P0001'&&e.message==='owner_goal_proposal_stale');

await assert.rejects(publish(goal,'violating',{...plan,daily_spend_cap_kopecks:500001}),e=>e.code==='22023');
await assert.rejects(publish(goal,'too-long',{...plan,end_at:iso(Date.now()+86400000*9)}),e=>e.code==='22023');
await assert.rejects(publish(goal,'no-rollback',{...plan,rollback:''}),e=>e.code==='22023');
await assert.rejects(publish(goal,'no-guardrails',{...plan,guardrails:''}),e=>e.code==='22023');
await assert.rejects(publish(goal,'wrong-product',plan,[{...actions[0],scope:{...actions[0].scope,article:'other'}}]),e=>e.code==='22023');
await assert.rejects(publish(o2Goal,'forbidden-live'),e=>e.code==='42501');

const p1=await publish(goal,'run1');
assert.equal(await publish(goal,'run1'),p1);
await assert.rejects(publish(goal,'run1',{...plan,metrics:'Changed'}),e=>e.message==='owner_goal_source_conflict');
assert.deepEqual((await list()).jobs,[],'No job is queued until explicit approval');
assert.equal((await list()).proposals[0].can_approve,true);
await assertStale(decide(a,p1,2));
await assert.rejects(decide(b,p1,1),e=>e.code==='P0002');
const job1=await decide(a,p1,1);
assert.equal(await decide(a,p1,1),job1);
assert.equal((await list()).jobs.filter(x=>x.status==='queued').length,1);
await db.exec('reset role');
let persisted=(await db.query('select approved_plan from public.owner_goal_approval_jobs where id=$1',[job1])).rows[0].approved_plan;
assert.deepEqual(persisted.actions,actions);
assert.deepEqual(persisted.plan,plan);
assert.equal(persisted.version,1);
await assert.rejects(db.query("update public.owner_goal_proposals set title='modified' where id=$1",[p1]),e=>e.message==='immutable_proposal');
await assert.rejects(db.query("update public.owner_goal_approval_jobs set approved_plan='{}' where id=$1",[job1]),e=>e.message==='immutable_approved_plan');
await db.exec('set role service_role');

// Both orderings of the shared-goal lock invariant:
// approve then replace cancels the old queued snapshot;
// replace then approve cannot re-create consent for the replaced proposal.
const p2=await publish(goal,'run2',{...plan,change:'Revised'});
assert.equal((await list()).jobs[0].status,'cancelled');
assert.equal((await list()).proposals.find(x=>x.id===p1).status,'superseded');
await assertStale(decide(a,p1,1));
assert.equal((await list()).jobs.filter(x=>x.status==='queued').length,0);
const job2=await decide(a,p2,2);
assert.equal(await decide(a,p2,2,'reject'),p2);
assert.equal(await decide(a,p2,2,'reject'),p2);
await assertStale(decide(a,p2,2));
assert.equal((await list()).jobs.find(x=>x.id===job2).status,'cancelled');

const p3=await publish(goal,'run3');
const job3=await decide(a,p3,3);
await call('owner_goals_archive',[a,goal]);
await assertStale(decide(a,p3,3));
assert.equal((await list()).jobs.find(x=>x.id===job3).status,'cancelled');
assert.equal((await list()).proposals.find(x=>x.id===p3).status,'superseded');

const read=await publish(o2Goal,'only-analysis',{gap:'Не запускается'},[]);
assert.equal((await list()).proposals.find(x=>x.id===read).can_approve,false);
await assert.rejects(decide(a,read,1),e=>e.code==='42501');
assert.equal(await decide(a,read,1,'reject'),read);
await call('owner_goals_append_event',[a,o2Goal,'source_data','Рекламный срез','fixture:ads',JSON.stringify({reference:'fixture',branch:'ads',status:'ready'})]);
assert.deepEqual((await list()).analyses.map(x=>[x.branch,x.status]),[['ads','ready']]);
const other=(await call('owner_goals_list',[b]));
assert.deepEqual([other.proposals,other.jobs,other.analyses],[[],[],[]]);

// The browser cannot inject an owner, alternate operation or plan. It can
// send only the frozen version key through the verified session.
let rpcCalls=[];
const handler=ownerGoalsHandler({user:async()=>({id:a,role:'authenticated'}),rpc:async(name,args)=>{
 rpcCalls.push({name,args});
 return {data:{}};
}});
const req=x=>new Request('https://example.invalid',{method:'POST',headers:{Authorization:'Bearer valid-token-fixture','Content-Type':'application/json'},body:JSON.stringify(x)});
assert.equal((await handler(req({action:'approve',proposal_id:p1}))).status,400);
assert.equal((await handler(req({action:'approve',proposal_id:p1,version:1,owner_id:b,actions:[{kind:'arbitrary'}]}))).status,200);
assert.deepEqual(rpcCalls[0],{name:'owner_goals_decide_proposal',args:{p_owner:a,p_proposal:p1,p_version:1,p_decision:'approve'}});

await db.exec('reset role');
await db.query('delete from public.wb_operator_access where shop_id=$1',[green]);
await db.exec('set role service_role');
assert.deepEqual((await list()).jobs,[],'Revocation denies all historical jobs');
assert.deepEqual((await list()).proposals.map(x=>x.id),[read]);
await assert.rejects(decide(a,p1,1),e=>e.code==='P0002');
await db.close();
console.log('owner-goals proposals: consent boundary, frozen plan, version and owner isolation, dedup, queue cancellation, O2 read-only, and HTTP binding PASS');
