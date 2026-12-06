-- Read analytics only; deliberately separate from test approvals and any WB writer.
create table public.owner_goal_analysis_jobs (
 goal_id uuid not null references public.owner_goals(id) on delete cascade,
 branch text not null check (branch in ('ads','competitors','economics')),
 status text not null default 'pending' check (status in ('pending','ready','blocked','cancelled')),
 created_at timestamptz not null default now(),
 finished_at timestamptz,
 primary key(goal_id,branch)
);
create index owner_goal_analysis_pending on public.owner_goal_analysis_jobs(created_at,goal_id,branch) where status='pending';
alter table public.owner_goal_analysis_jobs enable row level security;
revoke all on public.owner_goal_analysis_jobs from public,anon,authenticated,service_role;

create function public.owner_goal_analysis_enqueue()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' then
  if new.status='archived' then
   update public.owner_goal_analysis_jobs set status='cancelled',finished_at=clock_timestamp()
   where goal_id=new.id and status='pending';
  end if;
 elsif new.status='active' and exists (
  select 1 from public.owner_goal_scope(new.owner_id) sc where sc.shop_id=new.shop_id and sc.shop='GREEN FLOW'
 ) then
  insert into public.owner_goal_analysis_jobs(goal_id,branch) select new.id,b
  from (values('ads'),('competitors'),('economics')) a(b) on conflict do nothing;
  insert into public.owner_goal_events(goal_id,kind,text,event_key,provenance)
  select new.id,'status',
   case b when 'ads' then 'Реклама: проверка исторических данных поставлена в очередь.'
      when 'competitors' then 'Карточки конкурентов: проверка доступного отчёта WB поставлена в очередь.'
      else 'Экономика: проверка финансовых данных поставлена в очередь.' end,
   'analysis-dispatch:'||b||':queued',jsonb_build_object('branch',b,'status','pending')
  from (values('ads'),('competitors'),('economics')) a(b) on conflict do nothing;
 end if;
 return new;
end;$$;
revoke all on function public.owner_goal_analysis_enqueue() from public,anon,authenticated,service_role;
create trigger owner_goal_analysis_enqueue after insert or update of status on public.owner_goals
for each row execute function public.owner_goal_analysis_enqueue();

-- Existing goals retain their dated observations; do not overwrite them with "queued".
insert into public.owner_goal_analysis_jobs(goal_id,branch)
select g.id,b from public.owner_goals g
cross join lateral public.owner_goal_scope(g.owner_id) sc
cross join (values('ads'),('competitors'),('economics')) a(b)
where g.status='active' and sc.shop_id=g.shop_id and sc.shop='GREEN FLOW'
on conflict do nothing;

create function public.owner_goals_dispatch_analysis()
returns integer language plpgsql security definer set search_path='' as $$
declare j record; g record; sku record; snap jsonb; d record; e record; finance_job record;
 branch_label text; msg text; ref text; state text; cutoff date; start_day date;
 source_meta jsonb; resolved_nm text; tally integer:=0;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('owner-goals-analysis-dispatch-v1',0)) then return 0; end if;
 cutoff:=(clock_timestamp() at time zone 'Europe/Moscow')::date-1;
 start_day:=cutoff-6;
 for j in
  select q.goal_id,q.branch from public.owner_goal_analysis_jobs q where q.status='pending'
  order by q.created_at,q.goal_id,q.branch limit 18
 loop
  -- Lock goal first, same order as archive; scope is locked through result commit.
  select go.id,go.owner_id,go.shop_id,go.article,go.status into g
  from public.owner_goals go where go.id=j.goal_id for update;
  if not found or g.status <> 'active' then
   update public.owner_goal_analysis_jobs set status='cancelled',finished_at=clock_timestamp()
    where goal_id=j.goal_id and branch=j.branch and status='pending';
   continue;
  end if;
  perform 1 from public.shops s join public.wb_operator_access a on a.shop_id=s.id and a.user_id=s.owner_id
   where s.id=g.shop_id and s.owner_id=g.owner_id and s.name='GREEN FLOW' for share of s,a;
  if not found then
   update public.owner_goal_analysis_jobs set status='cancelled',finished_at=clock_timestamp()
    where goal_id=j.goal_id and branch=j.branch and status='pending';
   continue;
  end if;
  if not exists(select 1 from public.owner_goal_analysis_jobs q where q.goal_id=j.goal_id and q.branch=j.branch and q.status='pending') then continue; end if;
  branch_label:=case j.branch when 'ads' then 'Реклама' when 'competitors' then 'Карточки конкурентов' else 'Экономика' end;
  state:='blocked'; ref:=null; resolved_nm:=null; source_meta:='{}'::jsonb;
  msg:='Не удалось подтвердить источник данных.';
  begin
   select snapshot into snap from public.wb_stock_snapshots
    where shop_id=g.shop_id and fetched_at between now()-interval '36 hours' and now()
     and snapshot->>'version'='1' and jsonb_typeof(snapshot->'catalogue')='array';
   select count(*) as n,min(x->>'nm_id') as nm,min(x->>'article') as seller_article into sku
    from jsonb_array_elements(coalesce(snap->'catalogue','[]'::jsonb)) x
    where (x->>'nm_id'=g.article or lower(btrim(x->>'article'))=lower(btrim(g.article)));
   if sku.n=1 and coalesce(sku.nm,'') ~ '^[1-9][0-9]{0,14}$' then resolved_nm:=sku.nm; end if;
   if resolved_nm is null then
    msg:='Нет однозначного соответствия артикула свежему каталогу этого магазина. Нужен точный артикул WB и актуальная выгрузка каталога.';
   elsif j.branch='competitors' then
    -- Scoped, dated, previously verified source only. Never open quota-bearing seller UI.
    select x.text,x.provenance->>'reference' as reference,x.id as id into e
    from public.owner_goal_events x join public.owner_goals prior on prior.id=x.goal_id
    where prior.shop_id=g.shop_id and prior.owner_id=g.owner_id and x.kind='source_data'
     and x.provenance @> '{"branch":"competitors","status":"ready"}'
     and x.provenance->>'reference' is not null
     and x.created_at between now()-interval '14 days' and now()
     and (prior.id=g.id
       or (x.provenance->>'nm_id' is null or x.provenance->>'nm_id'=sku.nm)
       and (prior.article=sku.nm or lower(btrim(prior.article))=lower(btrim(sku.seller_article))))
    order by x.created_at desc,x.id desc limit 1;
    if found and exists(select 1 from public.owner_goal_events x where x.id=e.id and x.goal_id=g.id) then
     update public.owner_goal_analysis_jobs set status='ready',finished_at=clock_timestamp() where goal_id=j.goal_id and branch=j.branch;
     tally:=tally+1;
     continue;
    elsif found then
     msg:=left('Сохранённое сравнение того же товара: '||e.text,1720);
     ref:=e.reference; state:='ready'; source_meta:=jsonb_build_object('prior_event_id',e.id);
    else
     msg:='Нет свежего сохранённого отчёта «Сравнение карточек» WB для этого артикула. Квоту не расходовали; показатели конкурентов не оценивали.';
    end if;
   elsif j.branch='ads' then
    with inputs as (
      select distinct on (cal.dte) cal.dte,
       p.summary#>'{api_sources,article_ads,campaigns}' campaigns
      from (select gs::date as dte from generate_series(start_day::timestamp,cutoff::timestamp,interval '1 day') gs) cal
      join public.wb_api_preview_jobs p on p.shop_id=g.shop_id and p.status='complete'
        and p.date_from<=cal.dte and p.date_to>=cal.dte
      where p.summary#>>'{api_sources,article_ads,status}'='downloaded'
       and p.summary#>>'{api_sources,article_ads,undated}'='false'
       and p.summary#>>'{api_sources,article_ads,operator_version}'='1'
       and p.summary#>>'{api_sources,article_ads,date_from}'=p.date_from::text
       and p.summary#>>'{api_sources,article_ads,date_to}'=p.date_to::text
       and (p.summary#>>'{api_sources,article_ads,fetched_at}')::timestamptz>=((cal.dte+1)::timestamp at time zone 'Europe/Moscow')
       and (p.summary#>>'{api_sources,article_ads,fetched_at}')::timestamptz<=clock_timestamp()
      order by cal.dte,p.updated_at desc,p.id desc
    ), daily as (
      select i.dte, c->>'id' as campaign, r
      from inputs i
      cross join lateral jsonb_array_elements(case when jsonb_typeof(i.campaigns)='array' then i.campaigns else '[]'::jsonb end) c
      cross join lateral jsonb_array_elements(case when jsonb_typeof(c#>'{daily_stats,days}')='array' then c#>'{daily_stats,days}' else '[]'::jsonb end) r
      where r->>'date'=i.dte::text and coalesce(c->>'id','')~'^[1-9][0-9]{0,14}$'
      and coalesce(r->>'stats_total','')~'^[0-9]{1,12}(\.[0-9]{1,2})?$'
      and coalesce(r#>>'{operator,orders}','')~'^[0-9]{1,12}$'
      and coalesce(r#>>'{operator,order_value}','')~'^[0-9]{1,12}(\.[0-9]{1,2})?$'
      and exists (select 1 from jsonb_array_elements(case when jsonb_typeof(r->'nms')='array' then r->'nms' else '[]'::jsonb end) x
        where x->>'nm_id'=sku.nm and case when x->>'amount'~'^[0-9]{1,12}(\.[0-9]{1,2})?$' then (x->>'amount')::numeric>0 else false end)
    ), unique_days as (
     select dte,campaign,min(r->>'stats_total')::numeric as spend,min(r#>>'{operator,orders}')::numeric as orders,
      min(r#>>'{operator,order_value}')::numeric as amount
     from daily group by dte,campaign having count(*)=1
    ), per_campaign as (
     select campaign,count(*) days,sum(spend) spend,sum(orders) orders,sum(amount) amount from unique_days group by campaign
    )
    select count(*) campaigns,(select count(distinct dte) from unique_days) days,
     (select string_agg(format('№%s: %s дн., %s ₽, %s заказов, ДРР %s',z.campaign,z.days,z.spend,z.orders,
       case when z.amount>0 then round(100*z.spend/z.amount,1)::text||'%' else 'нет знаменателя' end),'; ' order by z.spend desc,z.campaign)
      from (select * from per_campaign order by spend desc,campaign limit 4) z) detail into d
    from per_campaign;
    if d.days>0 then
     state:='ready'; ref:='Панель продавца / WB: дневная статистика рекламных кампаний';
     msg:=format('%s–%s МСК. Срез пригоден по %s из 7 дней с расходом на товар, найдено кампаний: %s. %s. Метрики целой кампании могут включать связанные товары. ДРР = расход / сумма приписанных заказов; это не выручка и не прибыль. Отсутствующий день не ноль.',
        to_char(start_day,'DD.MM'),to_char(cutoff,'DD.MM'),d.days,d.campaigns,d.detail);
     source_meta:=jsonb_build_object('from',start_day,'to',cutoff,'days_observed',d.days,'campaigns',d.campaigns);
    else msg:='В последнем семидневном окне нет подтверждённых дневных рекламных строк с расходом по этому артикулу. Нулевой расход не предполагаем.';
    end if;
   else
    select p.date_from,p.date_to,p.updated_at,p.finance_model#>'{unit,daily}' as model into finance_job
    from public.wb_api_preview_jobs p where p.shop_id=g.shop_id and p.status='complete'
     and p.date_from<=cutoff and p.date_to>=start_day
     and p.finance_model#>>'{unit,daily,codec}'='sku_day_sparse_money_v1'
     and p.finance_model#>'{unit,daily,version}'='2'::jsonb
     and p.finance_model#>'{unit,daily,history_complete}'='true'::jsonb
     and p.finance_model#>>'{unit,daily,row_count}' ~ '^[1-9][0-9]{0,12}$'
     and p.finance_model#>'{unit,daily,row_count}'=p.finance_model#>'{unit,daily,covered_rows}'
     and p.finance_model#>'{unit,daily,schema}'='["day","key","rows","quantity","money"]'::jsonb
     and p.finance_model#>>'{unit,daily,money_fields,10}'='salesAmount'
     and jsonb_typeof(p.finance_model#>'{unit,daily,buckets}')='array'
    order by least(p.date_to,cutoff)-greatest(p.date_from,start_day) desc,p.updated_at desc,p.id desc limit 1;
    if found and nullif(btrim(sku.seller_article),'') is not null then
     with raw as (
      select x->>0 as dte,x->>3 as quantity,x#>>'{4,10}' as amount
      from jsonb_array_elements(finance_job.model->'buckets') x
      where x->>1=sku.seller_article and x->>0 between greatest(start_day,finance_job.date_from)::text and least(cutoff,finance_job.date_to)::text
     )
     select count(*) n,count(distinct dte) days,
      count(*) filter(where coalesce(quantity,'')~'^-?[0-9]{1,12}$'
       and (amount~'^-?[0-9]{1,12}(\.[0-9]{1,2})?$' or amount is null and quantity='0')) as valid,
      sum(case when quantity~'^-?[0-9]{1,12}$' then quantity::numeric end) as qty,
      sum(case when amount~'^-?[0-9]{1,12}(\.[0-9]{1,2})?$' then amount::numeric end) as sales
     into d from raw;
     if d.n>0 and d.n=d.days and d.n=d.valid and d.sales is not null then
      state:='ready'; ref:='Панель продавца / WB: финансовые строки по артикулу';
      msg:=format('%s–%s МСК: в доступных строках за %s дн. отражено %s ед. нетто и %s ₽ выручки продавца. Это не прибыль; себестоимость и распределение внутренней рекламы здесь не подтверждены. Отсутствующие дни не приняты за нули.',
        to_char(greatest(start_day,finance_job.date_from),'DD.MM'),to_char(least(cutoff,finance_job.date_to),'DD.MM'),d.days,d.qty,d.sales);
      source_meta:=jsonb_build_object('from',greatest(start_day,finance_job.date_from),'to',least(cutoff,finance_job.date_to),'days_observed',d.days,'profit_verified',false);
     else msg:='Финансовая выгрузка найдена, но строки этого артикула неполны. Выручку и прибыль не оценивали.';
     end if;
    else msg:='Нет подтверждённой финансовой выгрузки с дневными строками этого артикула в сопоставимом окне. Прибыль не оценивали.';
    end if;
   end if;
  exception when data_exception then
   state:='blocked'; ref:=null; source_meta:='{}'::jsonb;
   msg:='Данные источника не прошли проверку формата. Результат не рассчитан.';
  end;
  -- A weak automatic result must not hide a verified dated observation in the owner panel.
  if not exists(
   select 1 from public.owner_goal_events x where x.goal_id=g.id and x.kind in ('source_data','status')
    and x.event_key not like 'analysis-dispatch:%'
    and x.provenance->>'branch'=j.branch and x.provenance->>'status'='ready'
    and x.created_at between now()-interval '14 days' and now()
  ) then
   perform public.owner_goals_append_event(g.owner_id,g.id,case state when 'ready' then 'source_data' else 'blocker' end,
    branch_label||': '||msg,'analysis-dispatch:'||j.branch||':result',source_meta||
    jsonb_build_object('status',state,'branch',j.branch,'reference',ref,'nm_id',resolved_nm,'mode','read_only'));
  end if;
  update public.owner_goal_analysis_jobs set status=state,finished_at=clock_timestamp() where goal_id=j.goal_id and branch=j.branch;
  tally:=tally+1;
 end loop;
 return tally;
end;$$;
revoke all on function public.owner_goals_dispatch_analysis() from public,anon,authenticated,service_role;
grant execute on function public.owner_goals_dispatch_analysis() to service_role;
select cron.schedule('owner-goals-analysis-dispatch','*/5 * * * *','select public.owner_goals_dispatch_analysis();');
