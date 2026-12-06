-- Collect real local WB evidence for active goals. No keys, no WB/network writes.
create function public.owner_goals_collect_evidence()
returns integer language plpgsql security definer set search_path='' as $$
declare
 g record; s record; sku record; b record; key text; local_day text;
 changed integer:=0;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('owner-goals-evidence-v1',0)) then return 0; end if;
 local_day:=(now() at time zone 'Europe/Moscow')::date::text;
 for g in
   select q.id,q.owner_id,q.shop_id,q.article,q.created_at
   from public.owner_goals q join public.shops st on st.id=q.shop_id and st.owner_id=q.owner_id
   join public.wb_operator_access a on a.shop_id=q.shop_id and a.user_id=q.owner_id
   where q.status='active' and st.name in('GREEN FLOW','O2')
   order by q.created_at desc,q.id limit 100
 loop
  select snapshot,fetched_at into s from public.wb_stock_snapshots where shop_id=g.shop_id;
  if s.fetched_at is null or s.fetched_at>now() or s.fetched_at<now()-interval '36 hours'
     or s.snapshot->>'version' is distinct from '1'
     or jsonb_typeof(s.snapshot->'catalogue') is distinct from 'array'
     or jsonb_typeof(s.snapshot->'rows') is distinct from 'array' then
    if public.owner_goals_append_event(g.owner_id,g.id,'blocker',
      'Агент остатков: нет актуального полного среза. Наличие не принимаю за ноль.',
      'inventory:stale:'||local_day,jsonb_build_object('source_kind','seller_panel')) then
      changed:=changed+1;
    end if;
    continue;
  end if;
  select count(*) as matches, min(x->>'nm_id') as nm
   into sku from jsonb_array_elements(s.snapshot->'catalogue') x
   where x->>'nm_id'=g.article or lower(btrim(x->>'article'))=lower(btrim(g.article));
  if sku.matches<>1 or sku.nm is null then
    if public.owner_goals_append_event(g.owner_id,g.id,'blocker',
      case when sku.matches=0 then 'Агент остатков: артикул не найден в свежем каталоге этого магазина.'
       else 'Агент остатков: артикул неоднозначен. Нужен точный номер товара WB.' end,
      'inventory:resolve:'||local_day,jsonb_build_object('source_kind','seller_panel')) then changed:=changed+1; end if;
    continue;
  end if;
  select
    count(*) as rows_total,
    count(*) filter(where (p->>'quantity')!~'^[0-9]{1,12}$' or p->>'quantity' is null or p->>'kind' is null or p->>'kind' not in ('wb','seller')) as invalid_rows,
    sum(case when p->>'quantity'~'^[0-9]{1,12}$' and p->>'kind'='wb' then (p->>'quantity')::numeric end) as fbo,
    sum(case when p->>'quantity'~'^[0-9]{1,12}$' and p->>'kind'='seller' then (p->>'quantity')::numeric end) as fbs
   into b from jsonb_array_elements(s.snapshot->'rows') p where p->>'nm_id'=sku.nm;
  key:='inventory:fact:'||to_char(s.fetched_at at time zone 'UTC','YYYYMMDDHH24MISSUS');
  if b.invalid_rows>0 or b.rows_total=0 then
   if public.owner_goals_append_event(g.owner_id,g.id,'blocker',
     'Агент остатков: товар найден, но складские строки отсутствуют или неполны. Остаток пока неизвестен.',
     'inventory:partial:'||local_day,jsonb_build_object('source_kind','seller_panel')) then changed:=changed+1; end if;
   continue;
  end if;
  if public.owner_goals_append_event(g.owner_id,g.id,'source_data',
    format('Агент остатков · %s МСК. ФБО: %s; ФБС: %s. Это доступные строки среза WB, не гарантия наличия во всех регионах.',
      to_char(s.fetched_at at time zone 'Europe/Moscow','DD.MM HH24:MI'),
      coalesce(b.fbo::text||' шт.','нет строки'),coalesce(b.fbs::text||' шт.','нет строки')),
    key,jsonb_build_object('source_kind','seller_panel','reference','WB / Остатки','fetched_at',s.fetched_at,'nm_id',sku.nm)) then changed:=changed+1; end if;
 end loop;
 return changed;
end;$$;
revoke all on function public.owner_goals_collect_evidence() from public,anon,authenticated,service_role;
grant execute on function public.owner_goals_collect_evidence() to service_role;
select cron.schedule('owner-goals-evidence','23 * * * *','select public.owner_goals_collect_evidence();');
