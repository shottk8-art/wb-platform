-- Keep the latest replacement per source and month, with a bounded 36-month view.
create or replace function public.get_ozon_ad_reports(p_shop_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 with expanded as (
  select r.upload_id,r.report_type,r.created_at,p,r.model->>'source' source
  from public.ozon_ad_reports r cross join lateral jsonb_array_elements(r.model->'periods') p where r.shop_id=p_shop_id
 ), months as (
  select distinct (p->>'year')::integer y,(p->>'month')::integer m from expanded order by y desc,m desc limit 36
 ), latest as (
  select distinct on(e.report_type,months.y,months.m) e.upload_id,e.report_type,e.created_at,e.p,e.source
  from expanded e join months on (e.p->>'year')::integer=months.y and (e.p->>'month')::integer=months.m
  order by e.report_type,months.y,months.m,e.created_at desc,e.upload_id desc
 )
 select jsonb_build_object('sources',coalesce((select jsonb_agg(jsonb_build_object('upload_id',l.upload_id,'report_type',l.report_type,'created_at',l.created_at,
  'model',jsonb_build_object('version',1,'source',l.source,'periods',jsonb_build_array(l.p)))) from latest l),'[]'::jsonb),
  'reports',coalesce((select jsonb_agg(jsonb_build_object('year',r.year,'month',r.month,'ads_spend',r.ads_spend))
   from public.monthly_reports r join months on r.year=months.y and r.month=months.m where r.shop_id=p_shop_id and r.marketplace='ozon'),'[]'::jsonb));
$$;
