-- Wear Plus only. Cache one validated seller-analytics response per Moscow
-- day and one independent stock snapshot. No raw order, user or token data.
create table public.wb_chart_days (
  shop_id uuid not null references public.shops(id) on delete cascade
    check (shop_id='02969ba6-12e3-42df-b126-68ae9ebb00e1'),
  day date not null, funnel jsonb, fetched_at timestamptz, stock jsonb,
  primary key(shop_id,day)
);
create table public.wb_chart_queue (
  shop_id uuid primary key references public.shops(id) on delete cascade
    check (shop_id='02969ba6-12e3-42df-b126-68ae9ebb00e1'),
  day date, pending jsonb not null default '[]', lease uuid, lease_until timestamptz,
  used boolean not null default false, next_run timestamptz default now() not null
);
alter table public.wb_chart_days enable row level security;
alter table public.wb_chart_queue enable row level security;
revoke all on public.wb_chart_days,public.wb_chart_queue from anon,authenticated,public;
grant select,insert,update on public.wb_chart_days,public.wb_chart_queue to service_role;

create function public.wb_chart_dispatch() returns void
language plpgsql security definer set search_path='' as $$
declare
  pilot constant uuid := '02969ba6-12e3-42df-b126-68ae9ebb00e1';
  today date := (now() at time zone 'Europe/Moscow')::date;
  wanted date;
  capability uuid := gen_random_uuid();
begin
  if not exists(select 1 from public.wb_api_connections c where c.shop_id=pilot
    and (c.expires_at is null or c.expires_at>now()) and (c.next_request_at is null or c.next_request_at<=now())) then return; end if;
  insert into public.wb_chart_queue(shop_id) values(pilot) on conflict do nothing;
  select q.day into wanted from public.wb_chart_queue q
    where q.shop_id=pilot and q.next_run<=now() and (q.lease_until is null or q.lease_until<now())
    for update skip locked;
  if not found then return; end if;
  if wanted is null then
    -- Refresh open cohorts as cancellations and buyouts settle, then backfill.
    -- No work once all dates and scheduled revisions are present.
    select today-i into wanted from generate_series(1,364) i
    left join public.wb_chart_days d on d.shop_id=pilot and d.day=today-i
    where today-i >= (date_trunc('month',today)-interval '11 months')::date
      and (d.fetched_at is null or (i in (1,3,7,14,30,60)
        and (d.fetched_at at time zone 'Europe/Moscow')::date<today))
    order by case when i<=7 then 0 when i in (14,30,60) then 1 else 2 end,i limit 1;
    if wanted is null then return; end if;
  end if;
  delete from public.wb_chart_days where shop_id=pilot and day<today-366;
  update public.wb_chart_queue set day=wanted,lease=capability,lease_until=now()+interval '3 minutes',used=false where shop_id=pilot;
  perform net.http_post(url:='https://qhvrdqcixglxopwrzeha.supabase.co/functions/v1/wb-api',
    headers:=jsonb_build_object('Content-Type','application/json','X-WB-Chart-Lease',capability::text),
    body:='{}'::jsonb,timeout_milliseconds:=45000);
end $$;
revoke all on function public.wb_chart_dispatch() from public,anon,authenticated;
select cron.schedule('wear-plus-charts','*/3 * * * *','select public.wb_chart_dispatch();');
