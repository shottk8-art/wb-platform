-- Read at most one exact-period advertising source per requested month.
-- This is called only by the authenticated analytics server, never by clients.
alter table public.ozon_ad_reports alter column created_at set default clock_timestamp();
create index ozon_ad_reports_coverage_idx on public.ozon_ad_reports
 (shop_id,(model->>'date_from'),(model->>'date_to'),created_at desc) where report_type='promotion';
create function public.read_ozon_unit_ad_sources(p_shop_id uuid,p_ranges jsonb)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare r jsonb;
begin
 if jsonb_typeof(p_ranges) is distinct from 'array' or jsonb_array_length(p_ranges) not between 1 and 36 then raise exception 'Invalid advertising ranges';end if;
 for r in select * from jsonb_array_elements(p_ranges) loop
  if not coalesce(r->>'month' ~ '^20[0-9]{2}-(0[1-9]|1[012])$' and r->>'date_from' ~ '^\d{4}-\d{2}-\d{2}$' and r->>'date_to' ~ '^\d{4}-\d{2}-\d{2}$',false)
   or (r->>'date_from')::date>(r->>'date_to')::date or left(r->>'date_from',7) is distinct from r->>'month' or left(r->>'date_to',7) is distinct from r->>'month' then raise exception 'Invalid advertising coverage';end if;
 end loop;
 return (
  select jsonb_agg(jsonb_build_object('month',x.month,'upload_id',s.upload_id,'model',s.model,
   'has_other_period',s.upload_id is null and exists(select 1 from public.ozon_ad_reports a where a.shop_id=p_shop_id and a.report_type='promotion' and left(a.model->>'date_from',7)=x.month)))
  from jsonb_to_recordset(p_ranges) x(month text,date_from text,date_to text)
  left join lateral (
   select a.upload_id,a.model from public.ozon_ad_reports a
   where a.shop_id=p_shop_id and a.report_type='promotion' and a.model->>'date_from'=x.date_from and a.model->>'date_to'=x.date_to
   order by a.created_at desc,a.upload_id desc limit 1
  ) s on true
 );
end;$$;
revoke all on function public.read_ozon_unit_ad_sources(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.read_ozon_unit_ad_sources(uuid,jsonb) to service_role;
