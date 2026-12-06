-- Shadow mode only: no token reads, advertising writes or financial transfers.
-- Empty by default. Provision exactly one account/shop in production outside
-- version control; client settings cannot extend this allowlist.
create table public.wb_operator_access (
 shop_id uuid primary key references public.shops(id) on delete cascade,
 user_id uuid not null
);
alter table public.wb_operator_access enable row level security;
revoke all on public.wb_operator_access from public,anon,authenticated,service_role;
grant select on public.wb_operator_access to service_role;

create table public.wb_operator_settings (
 shop_id uuid primary key references public.shops(id) on delete cascade,
 owner_id uuid not null,
 enabled boolean not null default false,
 target_margin numeric not null default 0.10 check(target_margin between 0 and 0.50),
 campaigns jsonb not null default '[]' check(jsonb_typeof(campaigns)='array' and jsonb_array_length(campaigns)<=20),
 updated_at timestamptz not null default now()
);
create table public.wb_operator_runs (
 id uuid primary key default gen_random_uuid(),
 shop_id uuid not null references public.shops(id) on delete cascade,
 owner_id uuid not null,
 window_end date not null,
 fingerprint text not null,
 cards jsonb not null,
 created_at timestamptz not null default now(),
 unique(shop_id,owner_id,window_end,fingerprint)
);
create index wb_operator_recent on public.wb_operator_runs(shop_id,owner_id,created_at desc);
create table public.wb_operator_reviews (
 run_id uuid not null references public.wb_operator_runs(id) on delete cascade,
 campaign_id text not null,
 owner_id uuid not null,
 verdict text not null check(verdict in('keep','investigate','reject')),
 note text not null check(length(note)<=500),
 created_at timestamptz not null default now(),
 primary key(run_id,campaign_id)
);
create table public.wb_operator_refresh_days (
 shop_id uuid not null references public.shops(id) on delete cascade,
 month date not null,
 refreshed_day date not null,
 primary key(shop_id,month)
);
alter table public.wb_operator_refresh_days enable row level security;
revoke all on public.wb_operator_refresh_days from public,anon,authenticated,service_role;
alter table public.wb_operator_settings enable row level security;
alter table public.wb_operator_runs enable row level security;
alter table public.wb_operator_reviews enable row level security;
revoke all on public.wb_operator_settings,public.wb_operator_runs,public.wb_operator_reviews from public,anon,authenticated,service_role;
grant select,insert,update on public.wb_operator_settings to service_role;
grant select on public.wb_operator_runs to service_role;
grant select,insert on public.wb_operator_reviews to service_role;

create function public.wb_operator_build(p_shop uuid,p_owner uuid,p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 s public.wb_operator_settings%rowtype;
 cutoff date:=(p_now at time zone 'Europe/Moscow')::date-2;
 lowdate date:=cutoff-13;
 stock jsonb; stock_at timestamptz; x jsonb; prod jsonb;
 options jsonb:='[]'; measured record; r record;
 units numeric; fbo numeric; fbs numeric; days_supply numeric;
 cap_low numeric; cap_high numeric; cost_per_order numeric; cohort_p numeric;
 center_p numeric; radius_p numeric; denom numeric; quota numeric;
 campaign text; nm text; rev numeric; margin numeric; n numeric; k numeric;
 source_ok boolean; assignment_ok boolean;
 status text; run_ref uuid; digest text;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('wb-operator:'||p_shop::text,0)) then
   return jsonb_build_object('status','busy');
 end if;
 select c.* into s from public.wb_operator_settings c
 join public.shops a on a.id=c.shop_id and a.owner_id=c.owner_id
 join public.wb_operator_access access on access.shop_id=c.shop_id and access.user_id=c.owner_id
 where c.shop_id=p_shop and c.owner_id=p_owner and c.enabled;
 if not found then return jsonb_build_object('status','disabled'); end if;
 if not exists(select 1 from public.wb_api_connections q where q.shop_id=p_shop and (q.expires_at is null or q.expires_at>p_now)) then
   return jsonb_build_object('status','connection_required');
 end if;
 if not public.app_shop_section_enabled(p_shop,'daily') then
   return jsonb_build_object('status','section_required');
 end if;
 select snapshot,fetched_at into stock,stock_at from public.wb_stock_snapshots where shop_id=p_shop;
 for x in select value from jsonb_array_elements(s.campaigns) loop
  campaign:=x->>'id'; nm:=x->>'nm_id';
  select
    count(*) filter(where usable and d>=cutoff-6) as current_days,
    count(*) filter(where usable and d<cutoff-6) as previous_days,
    sum(amount) filter(where usable and d>=cutoff-6) as spend,
    sum(amount) filter(where usable and d<cutoff-6) as prev_spend,
    sum(paid) filter(where usable and d>=cutoff-6) as cash_spend,
    sum(bonus) filter(where usable and d>=cutoff-6) as bonus_spend,
    bool_and(debit_ok) filter(where usable and d>=cutoff-6) as all_debits,
    sum(orders) filter(where usable and d>=cutoff-6) as orders,
    sum(orders) filter(where usable and d<cutoff-6) as prev_orders,
    sum(order_value) filter(where usable and d>=cutoff-6) as order_value,
    sum(order_value) filter(where usable and d<cutoff-6) as prev_order_value,
    sum(views) filter(where usable and d>=cutoff-6) as views,
    sum(clicks) filter(where usable and d>=cutoff-6) as clicks,
    bool_and(sku_match) filter(where usable and d>=cutoff-6) as single_sku,
    coalesce(jsonb_agg(distinct job_id) filter(where usable),'[]'::jsonb) as jobs
  into measured
  from (select g.d::date,job.id as job_id,
     (daily->'operator'->>'orders')::numeric as orders,
     (daily->'operator'->>'views')::numeric as views,
     (daily->'operator'->>'clicks')::numeric as clicks,
     (daily->'operator'->>'order_value')::numeric as order_value,
     (daily->>'stats_total')::numeric as amount,
     coalesce(debit.paid,0) as paid,coalesce(debit.bonus,0) as bonus,
     coalesce(debit.valid,true) and abs(coalesce(debit.paid,0)+coalesce(debit.bonus,0)-(daily->>'stats_total')::numeric)
       <= .01*greatest(1,coalesce((daily->>'rounding_kopecks')::numeric,0)) as debit_ok,
     -- Scope is proven by every observed leaf, not inferred from a SKU name.
     jsonb_array_length(coalesce(daily->'nms','[]'::jsonb))=1 and daily#>>'{nms,0,nm_id}'=nm as sku_match,
     jsonb_typeof(daily->'operator')='object'
      and daily->'operator'->>'orders' is not null
      and daily->'operator'->>'order_value' is not null
      and daily->'operator'->>'views' is not null
      and daily->'operator'->>'clicks' is not null
      and daily->>'stats_total' is not null as usable
   from generate_series(lowdate::timestamp,cutoff::timestamp,interval '1 day') g(d)
   left join lateral (
    select j.id,j.summary#>'{api_sources,article_ads}' as ads
    from public.wb_api_preview_jobs j
    where j.shop_id=p_shop and j.status='complete'
      and j.date_from<=g.d::date and j.date_to>=g.d::date
      and (j.summary#>>'{api_sources,article_ads,fetched_at}')::timestamptz>=((g.d::date+1)::timestamp at time zone 'Europe/Moscow')
      and j.summary#>>'{api_sources,article_ads,status}'='downloaded'
      and j.summary#>>'{api_sources,article_ads,undated}'='false'
      and j.summary#>>'{api_sources,article_ads,date_from}'=j.date_from::text
      and j.summary#>>'{api_sources,article_ads,date_to}'=j.date_to::text
    order by j.updated_at desc,j.id desc limit 1
   ) job on true
   left join lateral (
     select a as camp from jsonb_array_elements(coalesce(job.ads->'campaigns','[]')) a
     where a->>'id'=campaign limit 1
   ) cp on true
   left join lateral (
     select v as daily from jsonb_array_elements(coalesce(cp.camp#>'{daily_stats,days}','[]')) v
     where v->>'date'=g.d::date::text limit 1
   ) ds on true
   left join lateral (
     select sum(amount) filter(where kind in('баланс','счет')) paid,
      sum(amount) filter(where kind in('бонусы','промобонусы','кэшбэк','кешбэк')) bonus,
      bool_and(amount>=0 and (amount=0 or kind in('баланс','счет','бонусы','промобонусы','кэшбэк','кешбэк'))) valid
     from (select replace(lower(trim(key)),'ё','е') kind,(value->>'amount')::numeric amount
       from jsonb_each(coalesce(cp.camp->'daily_totals'->(g.d::date::text),'{}'))) charges
   ) debit on true
  ) agg;
  units:=null; fbo:=null; fbs:=null; days_supply:=null;
  cap_low:=null; cap_high:=null; cost_per_order:=null;
  if stock_at<=p_now and stock_at>=p_now-interval '36 hours' and stock->>'version'='1' then
   select p into prod from jsonb_array_elements(coalesce(stock->'catalogue','[]')) p where p->>'nm_id'=nm limit 1;
   if prod is not null then
     select coalesce(sum(qty),0),coalesce(sum(qty) filter(where kind='wb'),0),
      coalesce(sum(qty) filter(where kind='seller'),0)
     into units,fbo,fbs from (
       select (i->>'quantity')::numeric qty, i->>'kind' kind
       from jsonb_array_elements(coalesce(stock->'rows','[]')) i where i->>'nm_id'=nm
     ) rows;
     if (prod->>'orders')::numeric>0 and (stock#>>'{demand,days}')::numeric>0 then
       days_supply:=units*(stock#>>'{demand,days}')::numeric/(prod->>'orders')::numeric;
     end if;
   end if;
  end if;
  source_ok:=measured.current_days=7;
  assignment_ok:=measured.single_sku is true and x->>'composition_verified'='true';
  rev:=(x->>'revenue')::numeric; margin:=(x->>'before_ads')::numeric;
  n:=(x->>'cohort_orders')::numeric; k:=(x->>'cohort_buyouts')::numeric;
  status:='observe';
  if source_ok and measured.orders>0 then cost_per_order:=measured.spend/measured.orders; end if;
  if not source_ok then status:='missing_ads';
  elsif units is null then status:='missing_stock';
  elsif units<=0 or days_supply<5 then status:='low_stock';
  elsif measured.all_debits is not true then status:='missing_debits';
  elsif not assignment_ok then status:='check_composition';
  elsif rev is null or margin is null or n is null or k is null
       or x->>'economics_date' is null or (x->>'economics_date')::date<cutoff-14
       or (x->>'economics_date')::date>cutoff then status:='missing_economics';
  else
   quota:=margin-s.target_margin*rev;
   if quota<=0 then status:='no_room_for_ads';
   elsif n<30 or measured.spend<=0 then status:='small_sample';
   else
    cohort_p:=k/n; denom:=1+3.8416/n;
    center_p:=(cohort_p+3.8416/(2*n))/denom;
    radius_p:=1.96*sqrt((cohort_p*(1-cohort_p)+3.8416/(4*n))/n)/denom;
    cap_low:=quota*greatest(0,center_p-radius_p);
    cap_high:=quota*least(1,center_p+radius_p);
    if measured.orders=0 and measured.spend>=3*cap_high then status:='inspect_no_orders';
    elsif measured.orders<10 then status:='small_sample';
    elsif cost_per_order>cap_high then status:='inspect_cost';
    elsif measured.orders>=20 and days_supply>=10 and cost_per_order<=cap_low then status:='candidate'; -- only a manual candidate, region/size checks still required
    end if;
   end if;
  end if;
  options:=options||jsonb_build_array(jsonb_build_object(
   'campaign',campaign,'nm_id',nm,'status',status,'days_observed',measured.current_days,
   'spend',case when source_ok then measured.spend end,
   'cash_spend',case when source_ok and measured.all_debits is true then measured.cash_spend end,
   'bonus_spend',case when source_ok and measured.all_debits is true then measured.bonus_spend end,
   'orders',case when source_ok then measured.orders end,
   'drr',case when source_ok then round(measured.spend/nullif(measured.order_value,0)*100,2) end,
   'previous_drr',case when measured.previous_days=7 then round(measured.prev_spend/nullif(measured.prev_order_value,0)*100,2) end,
   'previous_orders',case when measured.previous_days=7 then measured.prev_orders end,
   'ctr',case when source_ok then round(measured.clicks/nullif(measured.views,0)*100,2) end,
   'cpo',round(cost_per_order,2),'cpo_low',round(cap_low,2),'cpo_high',round(cap_high,2),
   'fbo',fbo,'fbs',fbs,'days_supply',round(days_supply,1),'stock_at',stock_at,
   'source_job_ids',measured.jobs,'economics_date',x->>'economics_date','cohort_orders',n,
   'target_margin',s.target_margin,'policy','shadow-v1'));
 end loop;
 digest:=md5(options::text);
 insert into public.wb_operator_runs(shop_id,owner_id,window_end,fingerprint,cards)
 values(p_shop,p_owner,cutoff,digest,options)
 on conflict(shop_id,owner_id,window_end,fingerprint) do nothing returning id into run_ref;
 if run_ref is null then
   select id into run_ref from public.wb_operator_runs where shop_id=p_shop and owner_id=p_owner and window_end=cutoff and fingerprint=digest;
 end if;
 return jsonb_build_object('status','complete','id',run_ref);
end;$$;

create function public.wb_operator_tick(p_refresh boolean)
returns integer language plpgsql security definer set search_path='' as $$
declare s record; m date; latest record; booked integer; changed integer:=0;
 t date:=(now() at time zone 'Europe/Moscow')::date;
begin
 for s in select c.shop_id,c.owner_id from public.wb_operator_settings c
   join public.shops w on w.id=c.shop_id and w.owner_id=c.owner_id
   join public.wb_operator_access access on access.shop_id=c.shop_id and access.user_id=c.owner_id
   join public.wb_api_connections k on k.shop_id=c.shop_id and(k.expires_at is null or k.expires_at>now())
   where c.enabled and public.app_shop_section_enabled(c.shop_id,'daily')
   order by c.shop_id limit 20
 loop
   if p_refresh then
     -- Reuse the ordinary history queue and its existing key budget. Upgrade
     -- the last closed month once if it is needed for the two-week comparison.
     for m in select distinct date_trunc('month',d::timestamp)::date
       from unnest(array[t,t-15]) as dates(d) loop
       insert into public.wb_operator_refresh_days(shop_id,month,refreshed_day)
       values(s.shop_id,m,t)
       on conflict(shop_id,month) do update set refreshed_day=excluded.refreshed_day
       where public.wb_operator_refresh_days.refreshed_day<excluded.refreshed_day;
       get diagnostics booked = row_count;
       if booked=0 then continue; end if;
       select j.status,j.summary#>>'{api_sources,article_ads,operator_version}' as op_version
        into latest from public.wb_api_preview_jobs j where j.shop_id=s.shop_id and j.date_from=m
        order by j.updated_at desc,j.id desc limit 1;
       if latest.status='error' then continue; end if;
       perform public.wb_api_queue_month(s.shop_id,m,
        coalesce(latest.status='complete' and latest.op_version is distinct from '1',false));
     end loop;
   else
     perform public.wb_operator_build(s.shop_id,s.owner_id,now());
   end if;
   changed:=changed+1;
 end loop;
 return changed;
end;$$;
revoke all on function public.wb_operator_build(uuid,uuid,timestamptz),public.wb_operator_tick(boolean) from public,anon,authenticated,service_role;
grant execute on function public.wb_operator_build(uuid,uuid,timestamptz) to service_role;

-- These jobs do nothing until an owner explicitly enables a shop.
select cron.schedule('wb-operator-ingest','40 5 * * *','select public.wb_operator_tick(true);');
select cron.schedule('wb-operator-shadow','15 7,10 * * *','select public.wb_operator_tick(false);');
