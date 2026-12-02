-- Financial import integrity and bounded closed-month refresh. Existing access gates remain.
CREATE OR REPLACE FUNCTION public.import_ozon_report(p_shop_id uuid, p_filename text, p_periods jsonb, p_row_count integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p jsonb; m date; journal uuid; seen date[]:='{}'; cards jsonb; count_rows integer;
begin
 if not public.app_section_allowed('reports') then raise exception 'Forbidden'; end if;
 if not exists(select 1 from public.shops s where s.id=p_shop_id and (s.owner_id=auth.uid() or exists(select 1 from public.shop_members t where t.shop_id=s.id and t.user_id=auth.uid()))) then raise exception 'Forbidden'; end if;
 if jsonb_typeof(p_periods) is distinct from 'array' or jsonb_array_length(p_periods) not between 1 and 36
   or octet_length(p_periods::text)>16000000 or p_row_count is null or p_row_count not between 1 and 5000000 or p_filename is null then raise exception 'Invalid report'; end if;
 perform pg_advisory_xact_lock(hashtextextended('ozon-import:'||p_shop_id::text,0));
 insert into public.uploads(shop_id,marketplace,kind,filename,periods,row_count)
  values(p_shop_id,'ozon','ozon_accruals',left(p_filename,300),(select jsonb_agg((x->'report') - array['sales_amount','orders_amount','bought_qty','transfer_goods','transfer_total','delivery_cost','storage_cost','fines','acceptance_ops','damage_comp','return_comp','other_fees','ads_spend','ads_promo_spend']) from jsonb_array_elements(p_periods) x),p_row_count) returning id into journal;
 count_rows:=0;
 for p in select * from jsonb_array_elements(p_periods) loop
  m:=make_date((p->'report'->>'year')::integer,(p->'report'->>'month')::integer,1);
  if m=any(seen) or p->'analytics'->>'version' is distinct from '1' or jsonb_typeof(p->'skus') is distinct from 'array'
   or p->'analytics'->'coverage'->>'from' is null or p->'analytics'->'coverage'->>'to' is null
   or jsonb_typeof(p->'analytics'->'days') is distinct from 'object' or jsonb_typeof(p->'analytics'->'products') is distinct from 'array'
   or (p->'analytics'->'coverage'->>'from')::date<m or (p->'analytics'->'coverage'->>'to')::date>m+interval '1 month'-interval '1 day'
   or (p->'analytics'->'coverage'->>'from')::date>(p->'analytics'->'coverage'->>'to')::date then raise exception 'Invalid monthly coverage'; end if;
  seen:=array_append(seen,m);
  count_rows:=count_rows+(p->'analytics'->'totals'->>'rows')::integer;
  if abs((p->'analytics'->'totals'->>'sales')::numeric-round((p->'report'->>'sales_amount')::numeric,2))>0.011
   or abs((p->'analytics'->'totals'->>'net')::numeric-(round((p->'report'->>'transfer_total')::numeric,2)-round((p->'report'->>'ads_spend')::numeric,2)))>0.011
   or (p->'analytics'->'totals'->>'quantity')::integer<>(p->'report'->>'bought_qty')::integer then raise exception 'Monthly totals differ'; end if;
  -- Reject inconsistent client payloads before publishing any financial data.
  if coalesce((select sum((x->>'bought_qty')::integer) from jsonb_array_elements(p->'skus') x),0)<>(p->'report'->>'bought_qty')::integer
    or round(coalesce((select sum((x->>'revenue')::numeric) from jsonb_array_elements(p->'skus') x),0),2)<>round((p->'report'->>'sales_amount')::numeric,2)
    or round((p->'report'->>'transfer_goods')::numeric-(p->'report'->>'delivery_cost')::numeric-(p->'report'->>'storage_cost')::numeric-(p->'report'->>'fines')::numeric-(p->'report'->>'other_fees')::numeric-(p->'report'->>'ads_spend')::numeric,2)<>(p->'analytics'->'totals'->>'net')::numeric then
    raise exception 'Отчёт Ozon не прошёл автоматическую проверку: итоги по товарам или расходам не совпали';
  end if;
  if exists(select 1 from (
      select value as b from jsonb_array_elements(p->'analytics'->'products')
      union all select value from jsonb_each(p->'analytics'->'days')
    ) buckets where b->>'sales' is null or b->>'net' is null or b->>'quantity' is null or b->>'rows' is null
      or (b->>'sales')::numeric+coalesce((select sum(value::numeric) from jsonb_each_text(b->'groups')),0)<>(b->>'net')::numeric)
    or exists(select 1 from (
      select sum((value->>'sales')::numeric) sales,sum((value->>'net')::numeric) net,sum((value->>'quantity')::integer) quantity,sum((value->>'rows')::integer) rows from jsonb_array_elements(p->'analytics'->'products')
      union all select sum((value->>'sales')::numeric),sum((value->>'net')::numeric),sum((value->>'quantity')::integer),sum((value->>'rows')::integer) from jsonb_each(p->'analytics'->'days')
    ) sums where sales is distinct from (p->'analytics'->'totals'->>'sales')::numeric or net is distinct from (p->'analytics'->'totals'->>'net')::numeric or quantity is distinct from (p->'analytics'->'totals'->>'quantity')::integer or rows is distinct from (p->'analytics'->'totals'->>'rows')::integer) then
    raise exception 'Отчёт Ozon не прошёл автоматическую проверку: дневные и месячные итоги не совпали';
  end if;
  insert into public.monthly_reports(shop_id,marketplace,year,month,sales_amount, orders_amount, bought_qty, transfer_goods, transfer_total, delivery_cost, storage_cost, fines, acceptance_ops, damage_comp, return_comp, other_fees, ads_spend, ads_promo_spend,updated_at)
   values(p_shop_id,'ozon',extract(year from m),extract(month from m),round((p->'report'->>'sales_amount')::numeric,2), round((p->'report'->>'orders_amount')::numeric,2), round((p->'report'->>'bought_qty')::numeric,2), round((p->'report'->>'transfer_goods')::numeric,2), round((p->'report'->>'transfer_total')::numeric,2), round((p->'report'->>'delivery_cost')::numeric,2), round((p->'report'->>'storage_cost')::numeric,2), round((p->'report'->>'fines')::numeric,2), round((p->'report'->>'acceptance_ops')::numeric,2), round((p->'report'->>'damage_comp')::numeric,2), round((p->'report'->>'return_comp')::numeric,2), round((p->'report'->>'other_fees')::numeric,2), round((p->'report'->>'ads_spend')::numeric,2), round((p->'report'->>'ads_promo_spend')::numeric,2),now())
   on conflict(shop_id,marketplace,year,month) do update set sales_amount=excluded.sales_amount, orders_amount=excluded.orders_amount, bought_qty=excluded.bought_qty, transfer_goods=excluded.transfer_goods, transfer_total=excluded.transfer_total, delivery_cost=excluded.delivery_cost, storage_cost=excluded.storage_cost, fines=excluded.fines, acceptance_ops=excluded.acceptance_ops, damage_comp=excluded.damage_comp, return_comp=excluded.return_comp, other_fees=excluded.other_fees, ads_spend=excluded.ads_spend, ads_promo_spend=excluded.ads_promo_spend,updated_at=now();
  delete from public.sku_sales where shop_id=p_shop_id and marketplace='ozon' and year=extract(year from m) and month=extract(month from m);
  insert into public.sku_sales(shop_id,marketplace,year,month,article,name,bought_qty,revenue)
   select p_shop_id,'ozon',extract(year from m),extract(month from m),r.article,r.name,r.bought_qty,r.revenue
    from jsonb_to_recordset(p->'skus') r(article text,name text,bought_qty integer,revenue numeric);
  select jsonb_agg(jsonb_build_object('article',x->>'article','name',x->>'name')) into cards from jsonb_array_elements(p->'skus') x;
  if cards is not null then perform public.seed_cost_cards(p_shop_id,cards); end if;
  insert into public.ozon_analytics_months(shop_id,month,upload_id,model) values(p_shop_id,m,journal,p->'analytics')
   on conflict(shop_id,month) do update set upload_id=excluded.upload_id,model=excluded.model,updated_at=now();
 end loop;
 if count_rows<>p_row_count then raise exception 'Row coverage differs'; end if;
 return cardinality(seen);
end; $function$;


-- Early-month daily financial reports include the preceding month's tail
-- before its last weekly report is published. Never mix periodicities in a job.
create or replace function public.wb_api_queue_month(p_shop_id uuid,p_month date,p_refresh boolean default false)
returns uuid language plpgsql security definer set search_path='' as $$
declare today date:=(now() at time zone 'Europe/Moscow')::date;
 current_month date:=date_trunc('month',today)::date; finish date; existing record; result uuid;
begin
 if not exists(select 1 from public.shops s join public.wb_api_connections c on c.shop_id=s.id where s.id=p_shop_id and(c.expires_at is null or c.expires_at>now()))then raise exception 'Not connected';end if;
 if p_month is null or p_month<>date_trunc('month',p_month)::date or p_month<current_month-interval '11 months' or p_month>current_month then raise exception 'Invalid month';end if;
 perform pg_advisory_xact_lock(hashtextextended('wb-api-month:'||p_shop_id::text||p_month::text,0));
 finish:=least(today,(p_month+interval '1 month - 1 day')::date);
 select id,status into existing from public.wb_api_preview_jobs where shop_id=p_shop_id and date_from=p_month and status='loading' order by created_at desc limit 1;
 if found then
  if p_refresh then update public.wb_api_preview_jobs set summary=jsonb_set(summary,'{pilot,priority}','100'::jsonb) where id=existing.id;end if;
  return existing.id;
 end if;
 select id,status into existing from public.wb_api_preview_jobs where shop_id=p_shop_id and date_from=p_month and date_to=finish order by created_at desc limit 1;
 if found and not p_refresh then return existing.id;end if;
 insert into public.wb_api_preview_jobs(shop_id,date_from,date_to,summary)values(p_shop_id,p_month,finish,jsonb_build_object('pilot',jsonb_build_object('version',2,'stage','finance','orders_offset',0,'priority',case when p_refresh then 100 else 0 end,'finance_period',case when p_month=current_month or(p_month=(current_month-interval '1 month')::date and today<current_month+interval '7 days')then 'daily' else 'weekly' end),'api_sources','{}'::jsonb))returning id into result;
 return result;
end;$$;

create or replace function public.wb_api_queue_shop_history(p_shop_id uuid)
returns integer language plpgsql security definer set search_path='' as $$
declare current_month date:=date_trunc('month',now() at time zone 'Europe/Moscow')::date; i integer; recent record; last_month date:=(current_month-interval '1 month')::date;
begin
 perform 1 from public.wb_api_connections c where c.shop_id=p_shop_id and(c.expires_at is null or c.expires_at>now())for update;
 if not found then return 0;end if;
 for i in 0..11 loop perform public.wb_api_queue_month(p_shop_id,(current_month-i*interval '1 month')::date,false);end loop;
 -- At most one daily refresh during the first week, then one settled weekly
 -- refresh. Keep errors manual and use the existing rate-limited worker.
 select id,status,created_at into recent from public.wb_api_preview_jobs where shop_id=p_shop_id and date_from=last_month order by created_at desc limit 1;
 if recent.status='complete' and (
   (now()<current_month+interval '7 days' and recent.created_at<now()-interval '1 day')
   or(now()>=current_month+interval '7 days' and recent.created_at<current_month+interval '7 days')
 )then perform public.wb_api_queue_month(p_shop_id,last_month,true);end if;
 perform public.wb_api_queue_recent_unit(p_shop_id);
 update public.wb_api_connections set history_queued_at=now() where shop_id=p_shop_id;
 return 12;
end;$$;
revoke all on function public.wb_api_queue_month(uuid,date,boolean),public.wb_api_queue_shop_history(uuid) from public,anon,authenticated;
grant execute on function public.wb_api_queue_month(uuid,date,boolean),public.wb_api_queue_shop_history(uuid) to service_role;
