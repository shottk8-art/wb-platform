-- No WB/network calls; all fixture records roll back.
begin;
do $$
declare owner uuid;shop uuid:=gen_random_uuid();m date:=date_trunc('month',now() at time zone 'Europe/Moscow')::date;
 last_month date:=(m-interval '1 month')::date;old_id uuid;fresh_id uuid;expected text;before_count integer;
begin
 -- The private analyst account deliberately prewarms incomplete unit ledgers;
 -- this fixture tests ordinary queue freshness independently of that feature.
 select owner_id into owner from public.shops where owner_id<>'bbb002c4-cd7a-490d-b9c0-72aed5424261' order by created_at limit 1;
 if owner is null then raise exception 'A non-analyst owner is required for the fixture';end if;
 insert into public.shops(id,owner_id,name,slug)values(shop,owner,'__closed_month_check__',shop::text);
 insert into public.wb_api_connections(shop_id,secret_id,seller_id,seller_name,expires_at)values(shop,gen_random_uuid(),shop::text,'fixture',now()+interval '1 day');
 perform public.wb_api_queue_shop_history(shop);
 select id into old_id from public.wb_api_preview_jobs where shop_id=shop and date_from=last_month;
 update public.wb_api_preview_jobs set status='complete',created_at=case when now()<m+interval '7 days' then now()-interval '2 days' else m::timestamptz end where id=old_id;
 perform public.wb_api_queue_shop_history(shop);
 select id into fresh_id from public.wb_api_preview_jobs where shop_id=shop and date_from=last_month order by created_at desc limit 1;
 if fresh_id=old_id then raise exception 'Stale closed month was not refreshed';end if;
 expected:=case when (now() at time zone 'Europe/Moscow')::date<m+interval '7 days' then 'daily' else 'weekly' end;
 if (select summary->'pilot'->>'finance_period' from public.wb_api_preview_jobs where id=fresh_id)<>expected then raise exception 'Wrong report periodicity';end if;
 select count(*) into before_count from public.wb_api_preview_jobs where shop_id=shop;
 perform public.wb_api_queue_shop_history(shop);
 if (select count(*) from public.wb_api_preview_jobs where shop_id=shop)<>before_count then raise exception 'Loading job duplicated';end if;
 update public.wb_api_preview_jobs set status='complete' where id=fresh_id;
 perform public.wb_api_queue_shop_history(shop);
 if (select count(*) from public.wb_api_preview_jobs where shop_id=shop)<>before_count then raise exception 'Fresh month fetched repeatedly';end if;
 if has_function_privilege('anon','public.wb_api_queue_month(uuid,date,boolean)','execute')or has_function_privilege('authenticated','public.wb_api_queue_shop_history(uuid)','execute')then raise exception 'Private queue exposed';end if;
end;$$;
rollback;
select 'PASS: closed month refresh, correct periodicity, no duplicate loading/fresh requests, existing private access' as checks;
