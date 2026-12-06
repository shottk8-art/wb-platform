-- Owner-only objective journal: no credential reads, scheduling or WB writes.
create table public.owner_goals (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  shop_id uuid not null references public.shops(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  objective text not null check (char_length(objective) between 1 and 1200),
  article text not null check (char_length(article) between 1 and 64),
  status text not null default 'active' check (status in ('active','archived')),
  created_at timestamptz not null default now(),
  archived_at timestamptz,
  check ((status='archived')=(archived_at is not null))
);
create index owner_goals_recent on public.owner_goals(owner_id,status,created_at desc,id desc);

create table public.owner_goal_events (
  id uuid primary key default gen_random_uuid(),
  goal_id uuid not null references public.owner_goals(id) on delete cascade,
  kind text not null check (kind in ('owner_objective','source_data','recommendation','real_action','status','blocker')),
  text text not null check (char_length(text) between 1 and 1800),
  event_key text not null check (char_length(event_key) between 1 and 120),
  provenance jsonb not null default '{}'::jsonb check (jsonb_typeof(provenance)='object' and octet_length(provenance::text)<=2000),
  created_at timestamptz not null default now(),
  unique(goal_id,event_key)
);
create index owner_goal_events_recent on public.owner_goal_events(goal_id,created_at desc,id desc);

create table public.owner_goal_reports (
  owner_id uuid not null,
  report_date date not null,
  shop_ids uuid[] not null check (cardinality(shop_ids) between 1 and 2 and array_position(shop_ids,null) is null),
  body text not null check (char_length(body) between 1 and 6000),
  created_at timestamptz not null default now(),
  primary key(owner_id,report_date)
);

create table public.owner_goal_knowledge (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  rule_key text not null check (char_length(rule_key) between 1 and 120),
  note_kind text not null check (note_kind in ('rule','hypothesis')),
  summary text not null check (char_length(summary) between 1 and 1000),
  provenance jsonb not null check (
    jsonb_typeof(provenance)='object' and octet_length(provenance::text)<=1400
    and coalesce(char_length(provenance->>'source_kind'),0) between 1 and 50
    and coalesce(char_length(provenance->>'reference'),0) between 1 and 500
  ),
  verification text not null default 'unverified' check (verification in ('unverified','verified','superseded')),
  created_at timestamptz not null default now(),
  unique(owner_id,rule_key)
);
alter table public.owner_goals enable row level security;
alter table public.owner_goal_events enable row level security;
alter table public.owner_goal_reports enable row level security;
alter table public.owner_goal_knowledge enable row level security;
revoke all on public.owner_goals,public.owner_goal_events,public.owner_goal_reports,public.owner_goal_knowledge
  from public,anon,authenticated,service_role;

-- Exact names and both predicates are required. Swapping owner or removing the
-- allowlist also denies historical access. No team or platform-admin shortcut.
create function public.owner_goal_scope(p_owner uuid)
returns table(shop_id uuid,shop text)
language sql stable security definer set search_path='' as $$
  select s.id,s.name
  from public.shops s join public.wb_operator_access a on a.shop_id=s.id and a.user_id=s.owner_id
  where s.owner_id=p_owner and s.name in ('GREEN FLOW','O2')
$$;
revoke all on function public.owner_goal_scope(uuid) from public,anon,authenticated,service_role;

create function public.owner_goals_list(p_owner uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare out_goals jsonb; out_events jsonb; out_reports jsonb; authorized uuid[];
begin
  select array_agg(s.shop_id) into authorized from public.owner_goal_scope(p_owner) s;
  if authorized is null then raise exception 'owner_goals_forbidden' using errcode='42501'; end if;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id desc),'[]'::jsonb) into out_goals
  from (
    select g.id,g.title,g.objective,g.article,s.shop,g.status,g.created_at
    from public.owner_goals g join public.owner_goal_scope(p_owner) s on s.shop_id=g.shop_id
    where g.owner_id=p_owner
    order by (g.status='active') desc,g.created_at desc,g.id desc limit 100
  ) x;

  select coalesce(jsonb_agg(jsonb_build_object('goal_id',x.goal_id,'kind',x.kind,'text',x.text,'created_at',x.created_at)
     order by x.created_at desc,x.id desc),'[]'::jsonb) into out_events
  from (
    select e.id,e.goal_id,e.kind,e.text,e.created_at
    from public.owner_goal_events e join public.owner_goals g on g.id=e.goal_id
    where g.owner_id=p_owner and g.shop_id=any(authorized)
      and exists(select 1 from jsonb_array_elements(out_goals) v where v->>'id'=g.id::text)
    order by e.created_at desc,e.id desc limit 200
  ) x;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.report_date desc),'[]'::jsonb) into out_reports
  from (
    select r.report_date,r.body,r.created_at
    from public.owner_goal_reports r
    where r.owner_id=p_owner and r.shop_ids<@authorized
    order by r.report_date desc limit 30
  ) x;
  return jsonb_build_object('goals',out_goals,'events',out_events,'reports',out_reports);
end;$$;

create function public.owner_goals_create(p_owner uuid,p_shop text,p_title text,p_objective text,p_article text)
returns uuid language plpgsql security definer set search_path='' as $$
declare scoped_shop uuid; goal uuid;
begin
  -- Lock ownership + allowlist through commit before recording a new goal.
  begin
    select s.id into strict scoped_shop
    from public.shops s join public.wb_operator_access a on a.shop_id=s.id and a.user_id=s.owner_id
    where s.owner_id=p_owner and s.name=p_shop and s.name in ('GREEN FLOW','O2')
    for share of s,a;
  exception when no_data_found or too_many_rows then
    raise exception 'owner_goals_forbidden' using errcode='42501';
  end;

  p_title:=btrim(p_title,E' \n\r\t');
  p_objective:=btrim(p_objective,E' \n\r\t');
  p_article:=btrim(p_article,E' \n\r\t');
  if coalesce(char_length(p_title),0) not between 1 and 80
     or coalesce(char_length(p_objective),0) not between 1 and 1200
     or coalesce(char_length(p_article),0) not between 1 and 64
     or p_title~'[[:cntrl:]]' or p_article~'[[:cntrl:]]'
     or regexp_replace(p_objective,E'[\t\r\n]','','g')~'[[:cntrl:]]'
  then raise exception 'owner_goals_invalid' using errcode='22023'; end if;

  perform pg_advisory_xact_lock(hashtextextended('owner-goals:'||p_owner::text,0));
  -- A double tap/retry returns the same active goal, without a second event.
  select g.id into goal from public.owner_goals g
  where g.owner_id=p_owner and g.shop_id=scoped_shop and g.status='active'
    and g.title=p_title and g.objective=p_objective and g.article=p_article
  limit 1;
  if goal is not null then return goal; end if;
  if (select count(*) from public.owner_goals g where g.owner_id=p_owner and g.status='active')>=50
    then raise exception 'owner_goals_limit' using errcode='P0001'; end if;
  insert into public.owner_goals(owner_id,shop_id,title,objective,article)
    values(p_owner,scoped_shop,p_title,p_objective,p_article) returning id into goal;
  insert into public.owner_goal_events(goal_id,kind,text,event_key)
    values(goal,'owner_objective',p_objective,'owner:create');
  return goal;
end;$$;

create function public.owner_goals_archive(p_owner uuid,p_goal uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare previous text;
begin
  if not exists(select 1 from public.owner_goal_scope(p_owner))
  then raise exception 'owner_goals_forbidden' using errcode='42501'; end if;
  select g.status into previous from public.owner_goals g
  where g.id=p_goal and g.owner_id=p_owner
    and exists(select 1 from public.owner_goal_scope(p_owner) s where s.shop_id=g.shop_id)
  for update;
  if not found then raise exception 'owner_goals_not_found' using errcode='P0002'; end if;
  if previous='active' then
    update public.owner_goals set status='archived',archived_at=now() where id=p_goal;
    insert into public.owner_goal_events(goal_id,kind,text,event_key)
    values(p_goal,'status','Владелец отправил цель в архив.','owner:archive');
  end if;
  return p_goal;
end;$$;

-- Trusted service only. Source facts, advice, and externally confirmed action
-- are distinct. This routine never executes an action. No unverified action receipts.
create function public.owner_goals_append_event(
  p_owner uuid,p_goal uuid,p_kind text,p_text text,p_event_key text,p_provenance jsonb default '{}'::jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.owner_goals g
  where g.id=p_goal and g.owner_id=p_owner and g.status='active'
    and exists(select 1 from public.owner_goal_scope(p_owner) s where s.shop_id=g.shop_id)
  for update;
  if not found then raise exception 'owner_goals_not_found' using errcode='P0002'; end if;
  if p_kind is null or p_kind not in ('source_data','recommendation','real_action','status','blocker')
    or coalesce(char_length(btrim(p_text)),0) not between 1 and 1800
    or coalesce(char_length(p_event_key),0) not between 1 and 120
    or p_event_key~'^owner:'
    or p_provenance is null or jsonb_typeof(p_provenance)<>'object' or octet_length(p_provenance::text)>2000
    or (p_kind in ('source_data','real_action') and coalesce(char_length(p_provenance->>'reference'),0) not between 1 and 500)
    or (p_kind='real_action' and p_provenance->'confirmed' is distinct from 'true'::jsonb)
  then raise exception 'owner_goals_invalid' using errcode='22023'; end if;
  insert into public.owner_goal_events(goal_id,kind,text,event_key,provenance)
    values(p_goal,p_kind,btrim(p_text),p_event_key,p_provenance)
  on conflict(goal_id,event_key) do nothing;
  return found;
end;$$;

create function public.owner_goals_save_report(p_owner uuid,p_date date,p_body text,p_shops text[])
returns boolean language plpgsql security definer set search_path='' as $$
declare covered uuid[];
begin
  if p_date is null or not isfinite(p_date) or p_date>(now() at time zone 'Europe/Moscow')::date
    or coalesce(char_length(btrim(p_body)),0) not between 1 and 6000
    or coalesce(cardinality(p_shops),0) not between 1 and 2
    or array_position(p_shops,null) is not null
  then raise exception 'owner_goals_invalid' using errcode='22023'; end if;
  select array_agg(s.shop_id order by s.shop_id) into covered
  from public.owner_goal_scope(p_owner) s where s.shop=any(p_shops);
  if coalesce(cardinality(covered),0)<>cardinality(p_shops)
    or (select count(distinct n) from unnest(p_shops) n)<>cardinality(p_shops)
    or exists(select 1 from unnest(p_shops) n where
      (select count(*) from public.owner_goal_scope(p_owner) s where s.shop=n)<>1)
  then raise exception 'owner_goals_forbidden' using errcode='42501'; end if;
  insert into public.owner_goal_reports(owner_id,report_date,shop_ids,body)
    values(p_owner,p_date,covered,btrim(p_body))
  on conflict(owner_id,report_date) do nothing;
  return found;
end;$$;

-- Knowledge is short original summaries only. Never grant the browser access.
create function public.owner_goals_save_knowledge(
  p_owner uuid,p_rule_key text,p_note_kind text,p_summary text,p_provenance jsonb,p_verification text default 'unverified')
returns uuid language plpgsql security definer set search_path='' as $$
declare saved uuid;
begin
  if not exists(select 1 from public.owner_goal_scope(p_owner))
  then raise exception 'owner_goals_forbidden' using errcode='42501'; end if;
  if coalesce(char_length(p_rule_key),0) not between 1 and 120
    or p_note_kind is null or p_note_kind not in ('rule','hypothesis')
    or coalesce(char_length(btrim(p_summary)),0) not between 1 and 1000
    or p_provenance is null or jsonb_typeof(p_provenance)<>'object' or octet_length(p_provenance::text)>1400
    or coalesce(char_length(p_provenance->>'source_kind'),0) not between 1 and 50
    or coalesce(char_length(p_provenance->>'reference'),0) not between 1 and 500
    or p_verification is null or p_verification not in ('unverified','verified','superseded')
  then raise exception 'owner_goals_invalid' using errcode='22023'; end if;
  insert into public.owner_goal_knowledge(owner_id,rule_key,note_kind,summary,provenance,verification)
  values(p_owner,p_rule_key,p_note_kind,btrim(p_summary),p_provenance,p_verification)
  on conflict(owner_id,rule_key) do nothing returning id into saved;
  if saved is null then select k.id into saved from public.owner_goal_knowledge k
    where k.owner_id=p_owner and k.rule_key=p_rule_key; end if;
  return saved;
end;$$;

create function public.owner_goals_list_knowledge(p_owner uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare data jsonb;
begin
  if not exists(select 1 from public.owner_goal_scope(p_owner))
  then raise exception 'owner_goals_forbidden' using errcode='42501'; end if;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id desc),'[]'::jsonb) into data
  from (select k.id,k.rule_key,k.note_kind,k.summary,k.provenance,k.verification,k.created_at
    from public.owner_goal_knowledge k where k.owner_id=p_owner and k.verification<>'superseded'
    order by k.created_at desc,k.id desc limit 100) x;
  return data;
end;$$;

revoke all on function
  public.owner_goals_list(uuid),public.owner_goals_create(uuid,text,text,text,text),
  public.owner_goals_archive(uuid,uuid),public.owner_goals_append_event(uuid,uuid,text,text,text,jsonb),
  public.owner_goals_save_report(uuid,date,text,text[]),
  public.owner_goals_save_knowledge(uuid,text,text,text,jsonb,text),public.owner_goals_list_knowledge(uuid)
from public,anon,authenticated,service_role;
grant execute on function
  public.owner_goals_list(uuid),public.owner_goals_create(uuid,text,text,text,text),
  public.owner_goals_archive(uuid,uuid),public.owner_goals_append_event(uuid,uuid,text,text,text,jsonb),
  public.owner_goals_save_report(uuid,date,text,text[]),
  public.owner_goals_save_knowledge(uuid,text,text,text,jsonb,text),public.owner_goals_list_knowledge(uuid)
to service_role;
