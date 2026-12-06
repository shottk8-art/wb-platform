-- Analysis -> versioned proposal -> explicit owner approval -> private queue.
-- No consumer, WB write, credential read, claim RPC, or automatic execution.
create table public.owner_goal_proposals (
 id uuid primary key default gen_random_uuid(),
 goal_id uuid not null references public.owner_goals(id) on delete cascade,
 owner_id uuid not null,
 version integer not null check (version>0),
 source_key text not null check (char_length(source_key) between 1 and 120),
 title text not null check (char_length(title) between 1 and 120),
 summary text not null check (char_length(summary) between 1 and 1600),
 actions jsonb not null check (jsonb_typeof(actions)='array' and jsonb_array_length(actions)<=1),
 plan jsonb not null check (jsonb_typeof(plan)='object' and octet_length(plan::text)<=14000),
 status text not null default 'proposed' check (status in ('proposed','approved','rejected','superseded')),
 created_at timestamptz not null default now(),
 decided_at timestamptz,
 unique(goal_id,version),
 unique(goal_id,source_key)
);
create unique index owner_goal_one_current_proposal on public.owner_goal_proposals(goal_id)
 where status in ('proposed','approved');

create table public.owner_goal_approval_jobs (
 id uuid primary key default gen_random_uuid(),
 proposal_id uuid not null unique references public.owner_goal_proposals(id) on delete cascade,
 goal_id uuid not null references public.owner_goals(id) on delete cascade,
 owner_id uuid not null,
 shop_id uuid not null references public.shops(id) on delete cascade,
 proposal_version integer not null check (proposal_version>0),
 approved_plan jsonb not null check (jsonb_typeof(approved_plan)='object'),
 status text not null default 'queued' check (status in ('queued','cancelled')),
 created_at timestamptz not null default now(),
 cancelled_at timestamptz,
 check ((status='cancelled')=(cancelled_at is not null))
);
create index owner_goal_queue_scope on public.owner_goal_approval_jobs(owner_id,shop_id,created_at desc,id desc);

alter table public.owner_goal_proposals enable row level security;
alter table public.owner_goal_approval_jobs enable row level security;
revoke all on public.owner_goal_proposals,public.owner_goal_approval_jobs from public,anon,authenticated,service_role;

create function public.owner_goal_lock_snapshot()
returns trigger language plpgsql set search_path='' as $$
begin
 if tg_table_name='owner_goal_proposals' then
  if (to_jsonb(new)-array['status','decided_at']) is distinct from
      (to_jsonb(old)-array['status','decided_at']) then raise exception 'immutable_proposal'; end if;
  if new.status=old.status or not (
      (old.status='proposed' and new.status in ('approved','rejected','superseded')) or
      (old.status='approved' and new.status in ('rejected','superseded'))
  ) then raise exception 'invalid_proposal_transition'; end if;
 else
  if (to_jsonb(new)-array['status','cancelled_at']) is distinct from
      (to_jsonb(old)-array['status','cancelled_at']) then raise exception 'immutable_approved_plan'; end if;
  if old.status<>'queued' or new.status<>'cancelled' then raise exception 'invalid_queue_transition'; end if;
 end if;
 return new;
end;$$;
revoke all on function public.owner_goal_lock_snapshot() from public,anon,authenticated,service_role;
create trigger owner_goal_proposal_immutable before update on public.owner_goal_proposals
 for each row execute function public.owner_goal_lock_snapshot();
create trigger owner_goal_job_immutable before update on public.owner_goal_approval_jobs
 for each row execute function public.owner_goal_lock_snapshot();

-- All publish/decide/archive paths serialize on the same goal row first.
-- Lock both real ownership and the allowlist on each decision, not just at sign-in.
create function public.owner_goal_proposal_scope(p_owner uuid,p_goal uuid)
returns table(goal_id uuid,shop_id uuid,shop text,article text,goal_status text)
language sql security definer set search_path='' as $$
 select g.id,g.shop_id,s.name,g.article,g.status
 from public.owner_goals g join public.shops s on s.id=g.shop_id and s.owner_id=g.owner_id
 join public.wb_operator_access a on a.shop_id=s.id and a.user_id=s.owner_id
 where g.id=p_goal and g.owner_id=p_owner and s.name in ('GREEN FLOW','O2')
 for update of g for share of s,a
$$;
revoke all on function public.owner_goal_proposal_scope(uuid,uuid) from public,anon,authenticated,service_role;

create function public.owner_goal_validate_executable(p_shop text,p_article text,p_actions jsonb,p_plan jsonb)
returns void language plpgsql set search_path='' as $$
declare a jsonb; s jsonb; starts timestamptz; ends timestamptz; daily integer; whole integer;
begin
 if p_shop<>'GREEN FLOW' or jsonb_array_length(p_actions)<>1 then
  raise exception 'owner_goal_read_only' using errcode='42501';
 end if;
 a:=p_actions->0; s:=a->'scope';
 if a->>'kind' is distinct from 'cpc_bid_test' or jsonb_typeof(s) is distinct from 'object'
  or s->>'article' is distinct from p_article
  or coalesce(s->>'nm_id','') !~ '^[1-9][0-9]{0,14}$'
  or coalesce(s->>'campaign_id','') !~ '^[1-9][0-9]{0,14}$'
  or jsonb_typeof(s->'campaign_id') is distinct from 'string'
  or jsonb_typeof(s->'nm_id') is distinct from 'string'
  or jsonb_typeof(s->'before_bid_kopecks') is distinct from 'number'
  or jsonb_typeof(s->'after_bid_kopecks') is distinct from 'number'
  or coalesce(s->>'before_bid_kopecks','') !~ '^[1-9][0-9]{0,5}$'
  or coalesce(s->>'after_bid_kopecks','') !~ '^[1-9][0-9]{0,5}$'
  or s->>'before_bid_kopecks'=s->>'after_bid_kopecks'
  or (s-array['article','nm_id','campaign_id','before_bid_kopecks','after_bid_kopecks'])<>'{}'::jsonb
  or jsonb_typeof(p_plan->'daily_spend_cap_kopecks') is distinct from 'number'
  or jsonb_typeof(p_plan->'total_spend_cap_kopecks') is distinct from 'number'
  or coalesce(p_plan->>'daily_spend_cap_kopecks','') !~ '^[1-9][0-9]{0,5}$'
  or coalesce(p_plan->>'total_spend_cap_kopecks','') !~ '^[1-9][0-9]{0,5}$'
  or coalesce(p_plan->>'start_not_before','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(Z|[+-][0-9]{2}:[0-9]{2})$'
  or coalesce(p_plan->>'end_at','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(Z|[+-][0-9]{2}:[0-9]{2})$'
  or coalesce(char_length(btrim(p_plan->>'stop_rules')),0) not between 1 and 1400
  or coalesce(char_length(btrim(p_plan->>'rollback')),0) not between 1 and 1400
  or coalesce(char_length(btrim(p_plan->>'metrics')),0) not between 1 and 1400
  or coalesce(char_length(btrim(p_plan->>'period')),0) not between 1 and 1400
  or coalesce(char_length(btrim(p_plan->>'change')),0) not between 1 and 1400
  or coalesce(char_length(btrim(p_plan->>'guardrails')),0) not between 1 and 1400
 then raise exception 'owner_goal_plan_invalid' using errcode='22023'; end if;
 starts:=(p_plan->>'start_not_before')::timestamptz;
 ends:=(p_plan->>'end_at')::timestamptz;
 daily:=(p_plan->>'daily_spend_cap_kopecks')::integer;
 whole:=(p_plan->>'total_spend_cap_kopecks')::integer;
 if ends<=starts or ends>starts+interval '7 days' or daily>500000 or whole>daily
     or (s->>'after_bid_kopecks')::integer>whole
 then raise exception 'owner_goal_plan_invalid' using errcode='22023'; end if;
 if ends<=clock_timestamp() then raise exception 'owner_goal_proposal_stale' using errcode='P0001'; end if;
exception when invalid_datetime_format or datetime_field_overflow then
 raise exception 'owner_goal_plan_invalid' using errcode='22023';
end;$$;
revoke all on function public.owner_goal_validate_executable(text,text,jsonb,jsonb) from public,anon,authenticated,service_role;

create function public.owner_goals_publish_proposal(
 p_owner uuid,p_goal uuid,p_title text,p_summary text,p_actions jsonb,p_source_key text,p_plan jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare g record; prev public.owner_goal_proposals%rowtype; next_version integer; proposal uuid; k text;
begin
 select * into g from public.owner_goal_proposal_scope(p_owner,p_goal);
 if not found then raise exception 'owner_goals_not_found' using errcode='P0002'; end if;
 if coalesce(char_length(btrim(p_title)),0) not between 1 and 120
  or coalesce(char_length(btrim(p_summary)),0) not between 1 and 1600
  or coalesce(char_length(p_source_key),0) not between 1 and 120
  or jsonb_typeof(p_actions) is distinct from 'array'
  or jsonb_typeof(p_plan) is distinct from 'object'
  or octet_length(p_actions::text)>4500 or octet_length(p_plan::text)>14000
 then raise exception 'owner_goal_plan_invalid' using errcode='22023'; end if;
 if jsonb_array_length(p_actions)>1
  or (p_plan-array['start_not_before','end_at','daily_spend_cap_kopecks','total_spend_cap_kopecks',
     'period','change','guardrails','metrics','stop_rules','rollback','gap','evidence'])<>'{}'::jsonb
 then raise exception 'owner_goal_plan_invalid' using errcode='22023'; end if;
 foreach k in array array['period','change','guardrails','metrics','stop_rules','rollback','gap','evidence'] loop
  if p_plan?k and (jsonb_typeof(p_plan->k) is distinct from 'string' or char_length(p_plan->>k)>1400)
  then raise exception 'owner_goal_plan_invalid' using errcode='22023'; end if;
 end loop;
 if jsonb_array_length(p_actions)=1 and (
   jsonb_typeof(p_actions->0) is distinct from 'object'
   or ((p_actions->0)-array['kind','title','details','scope'])<>'{}'::jsonb
   or jsonb_typeof(p_actions#>'{0,title}') is distinct from 'string'
   or jsonb_typeof(p_actions#>'{0,details}') is distinct from 'string'
   or coalesce(char_length(btrim(p_actions#>>'{0,title}')),0) not between 1 and 120
   or coalesce(char_length(btrim(p_actions#>>'{0,details}')),0) not between 1 and 1200
 ) then raise exception 'owner_goal_plan_invalid' using errcode='22023'; end if;

 select * into prev from public.owner_goal_proposals where goal_id=p_goal and source_key=p_source_key;
 if found then
   if prev.title is distinct from btrim(p_title) or prev.summary is distinct from btrim(p_summary)
      or prev.actions is distinct from p_actions or prev.plan is distinct from p_plan
   then raise exception 'owner_goal_source_conflict' using errcode='P0001'; end if;
   return prev.id;
 end if;
 if g.goal_status<>'active' then raise exception 'owner_goal_proposal_stale' using errcode='P0001'; end if;
 if jsonb_array_length(p_actions)>0 then
  perform public.owner_goal_validate_executable(g.shop,g.article,p_actions,p_plan);
 end if;
 select coalesce(max(version),0)+1 into next_version from public.owner_goal_proposals where goal_id=p_goal;
 update public.owner_goal_approval_jobs set status='cancelled',cancelled_at=now() where goal_id=p_goal and status='queued';
 update public.owner_goal_proposals set status='superseded',decided_at=now() where goal_id=p_goal and status in ('proposed','approved');
 insert into public.owner_goal_proposals(goal_id,owner_id,version,source_key,title,summary,actions,plan)
 values(p_goal,p_owner,next_version,p_source_key,btrim(p_title),btrim(p_summary),p_actions,p_plan) returning id into proposal;
 insert into public.owner_goal_events(goal_id,kind,text,event_key,provenance)
 values(p_goal,'recommendation','Подготовлен план версии '||next_version||'. Ничего не запущено.',
   'proposal:publish:'||proposal::text,jsonb_build_object('proposal_id',proposal,'version',next_version));
 return proposal;
end;$$;

create function public.owner_goals_decide_proposal(p_owner uuid,p_proposal uuid,p_version integer,p_decision text)
returns uuid language plpgsql security definer set search_path='' as $$
declare g record; p public.owner_goal_proposals%rowtype; goal uuid; job uuid;
begin
 if p_decision is null or p_decision not in ('approve','reject') or coalesce(p_version,0)<=0
 then raise exception 'owner_goal_plan_invalid' using errcode='22023'; end if;
 select goal_id into goal from public.owner_goal_proposals where id=p_proposal and owner_id=p_owner;
 if not found then raise exception 'owner_goals_not_found' using errcode='P0002'; end if;
 select * into g from public.owner_goal_proposal_scope(p_owner,goal);
 if not found then raise exception 'owner_goals_not_found' using errcode='P0002'; end if;
 -- Re-read after taking the goal lock: we must not use an earlier snapshot.
 select * into p from public.owner_goal_proposals where id=p_proposal and owner_id=p_owner;
 if not found or p.version<>p_version or p.status='superseded' or g.goal_status<>'active'
 then raise exception 'owner_goal_proposal_stale' using errcode='P0001'; end if;
 if p_decision='approve' then
  if g.shop<>'GREEN FLOW' or jsonb_array_length(p.actions)=0
  then raise exception 'owner_goal_read_only' using errcode='42501'; end if;
  if p.status='approved' then
   select id into job from public.owner_goal_approval_jobs where proposal_id=p.id and status='queued';
   if job is null then raise exception 'owner_goal_proposal_stale' using errcode='P0001'; end if;
   return job;
  end if;
  if p.status<>'proposed' then raise exception 'owner_goal_proposal_stale' using errcode='P0001'; end if;
  perform public.owner_goal_validate_executable(g.shop,g.article,p.actions,p.plan);
  insert into public.owner_goal_approval_jobs(proposal_id,goal_id,owner_id,shop_id,proposal_version,approved_plan)
  values(p.id,goal,p_owner,g.shop_id,p.version,jsonb_build_object('schema_version',1,'shop',g.shop,
    'article',g.article,'proposal_id',p.id,'version',p.version,'title',p.title,'summary',p.summary,
    'actions',p.actions,'plan',p.plan)) returning id into job;
  update public.owner_goal_proposals set status='approved',decided_at=now() where id=p.id;
  insert into public.owner_goal_events(goal_id,kind,text,event_key,provenance)
  values(goal,'status','Владелец согласовал точный план. Тест поставлен в очередь, не запущен.',
   'proposal:approve:'||p.id::text,jsonb_build_object('proposal_id',p.id,'version',p.version,'job_id',job));
  return job;
 end if;

 if p.status='rejected' then return p.id; end if;
 update public.owner_goal_approval_jobs set status='cancelled',cancelled_at=now() where proposal_id=p.id and status='queued';
 update public.owner_goal_proposals set status='rejected',decided_at=now() where id=p.id;
 insert into public.owner_goal_events(goal_id,kind,text,event_key,provenance)
 values(goal,'status','Владелец отклонил план. Неисполненное согласование отменено.',
   'proposal:reject:'||p.id::text,jsonb_build_object('proposal_id',p.id,'version',p.version));
 return p.id;
end;$$;

create or replace function public.owner_goals_archive(p_owner uuid,p_goal uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare g record;
begin
 if not exists(select 1 from public.owner_goal_scope(p_owner))
 then raise exception 'owner_goals_forbidden' using errcode='42501'; end if;
 select * into g from public.owner_goal_proposal_scope(p_owner,p_goal);
 if not found then raise exception 'owner_goals_not_found' using errcode='P0002'; end if;
 if g.goal_status='active' then
  update public.owner_goal_approval_jobs set status='cancelled',cancelled_at=now() where goal_id=p_goal and status='queued';
  update public.owner_goal_proposals set status='superseded',decided_at=now() where goal_id=p_goal and status in ('proposed','approved');
  update public.owner_goals set status='archived',archived_at=now() where id=p_goal;
  insert into public.owner_goal_events(goal_id,kind,text,event_key)
   values(p_goal,'status','Владелец отправил цель в архив. Неисполненные согласования отменены.','owner:archive');
 end if;
 return p_goal;
end;$$;

alter function public.owner_goals_list(uuid) rename to owner_goals_list_base;
revoke all on function public.owner_goals_list_base(uuid) from public,anon,authenticated,service_role;
create function public.owner_goals_list(p_owner uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare data jsonb; proposals jsonb; jobs jsonb; analyses jsonb; visible uuid[];
begin
 data:=public.owner_goals_list_base(p_owner);
 select array_agg((v->>'id')::uuid) into visible from jsonb_array_elements(data->'goals') v;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.version desc),'[]'::jsonb) into proposals
 from (
  select p.id,p.goal_id,p.version,p.title,p.summary,p.actions,p.status,p.created_at,p.decided_at,
    p.plan->>'period' as period,p.plan->>'change' as change,p.plan->>'guardrails' as guardrails,
    p.plan->>'metrics' as metrics,p.plan->>'stop_rules' as stop_rules,p.plan->>'rollback' as rollback,
    p.plan->>'gap' as gap,p.plan->>'evidence' as evidence,
    p.plan->>'start_not_before' as start_not_before,p.plan->>'end_at' as end_at,
    p.plan->'daily_spend_cap_kopecks' as daily_spend_cap_kopecks,
    p.plan->'total_spend_cap_kopecks' as total_spend_cap_kopecks,
    case when p.status='proposed' and g.status='active' and sc.shop='GREEN FLOW' and jsonb_array_length(p.actions)>0
      then (p.plan->>'end_at')::timestamptz>now() else false end as can_approve
  from public.owner_goal_proposals p join public.owner_goals g on g.id=p.goal_id
  join public.owner_goal_scope(p_owner) sc on sc.shop_id=g.shop_id
  where p.owner_id=p_owner and g.owner_id=p_owner and p.goal_id=any(visible)
  order by (p.status in ('proposed','approved')) desc,p.created_at desc,p.version desc limit 200
 ) x;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]'::jsonb) into jobs
 from (
   select j.id,j.proposal_id,j.goal_id,j.status,j.created_at
   from public.owner_goal_approval_jobs j join public.owner_goal_scope(p_owner) sc on sc.shop_id=j.shop_id
   where j.owner_id=p_owner and j.goal_id=any(visible)
   order by (j.status='queued') desc,j.created_at desc,j.id desc limit 200
 ) x;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]'::jsonb) into analyses
 from (
  select distinct on (e.goal_id,e.provenance->>'branch')
    e.goal_id,e.provenance->>'branch' as branch,e.provenance->>'status' as status,e.text,e.created_at
  from public.owner_goal_events e join public.owner_goals g on g.id=e.goal_id
  where g.owner_id=p_owner and g.id=any(visible)
    and e.kind in ('source_data','recommendation','blocker','status')
    and e.provenance->>'branch' in ('ads','competitors','economics')
    and e.provenance->>'status' in ('ready','blocked','pending')
  order by e.goal_id,e.provenance->>'branch',e.created_at desc,e.id desc
 ) x;
 return data||jsonb_build_object('proposals',proposals,'jobs',jobs,'analyses',analyses);
end;$$;

revoke all on function public.owner_goals_publish_proposal(uuid,uuid,text,text,jsonb,text,jsonb),
 public.owner_goals_decide_proposal(uuid,uuid,integer,text),
 public.owner_goals_archive(uuid,uuid),public.owner_goals_list(uuid)
from public,anon,authenticated,service_role;
grant execute on function public.owner_goals_publish_proposal(uuid,uuid,text,text,jsonb,text,jsonb),
 public.owner_goals_decide_proposal(uuid,uuid,integer,text),
 public.owner_goals_archive(uuid,uuid),public.owner_goals_list(uuid) to service_role;
