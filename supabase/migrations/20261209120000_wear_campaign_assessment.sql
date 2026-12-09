CREATE OR REPLACE FUNCTION public.wear_plus_campaign_registry()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ begin
if auth.uid() is null or not coalesce(public.is_admin(auth.uid()),false) then raise insufficient_privilege; end if;
return jsonb_build_object('rows',(with latest as (
 select distinct on (a->>'advertId') a,j.updated_at
 from wear_pilot.api_jobs j cross join lateral jsonb_array_elements(j.result->'adverts') a
 where j.op in ('list','details') and j.state='done' and a->>'advertId' is not null and a->'settings' is not null
 order by a->>'advertId',j.updated_at desc,j.id desc
), groups as (
 select a->>'advertId' id,a#>>'{settings,name}' name,(a->>'status')::int status,updated_at as checked, a#>>'{timestamps,started}' as started,
 a#>>'{settings,paymentType}' payment, 
 (select jsonb_agg(n->>'nmId') from jsonb_array_elements(a->'nms') n) skus,
 coalesce(a#>>'{settings,bidType}'='unified' or a->>'bid_type'='unified' or a#>'{settings,placements}' ? 'combined' or jsonb_path_exists(a,'$.nms[*].bids[*] ? (@.type == "combined")'),false) unified
 from latest)
, direct_stats as (
 select distinct on (v->>'advertId') v->>'advertId' id,jsonb_build_object('orders',v->'orders','revenue',v->'sum_price','spend',v->'sum') stats,
 (select jsonb_agg(jsonb_build_array(left(d->>'date',10),d->'sum',d->'orders',d->'sum_price',d->'views') order by d->>'date') from jsonb_array_elements(v->'days') d) days
 from wear_pilot.api_jobs j cross join lateral jsonb_array_elements(case when jsonb_typeof(j.result)='array' then j.result else '[]' end) v
 where j.op='stats' and j.state='done' and j.args->>'to'=to_char((now() at time zone 'Europe/Moscow')::date-1,'YYYY-MM-DD') and j.args->>'from'=to_char((now() at time zone 'Europe/Moscow')::date-28,'YYYY-MM-DD') order by v->>'advertId',j.updated_at desc
)
select coalesce(jsonb_agg(to_jsonb(g)||jsonb_build_object('ownerWatch',g.id='33494653','stats28',d.stats,'days',d.days) order by g.id),'[]'::jsonb) from groups g left join direct_stats d using(id) where not exists(select from wear_pilot.excluded_campaigns e where e.campaign_id=g.id)),'asOfDay',to_char((now() at time zone 'Europe/Moscow')::date-1,'YYYY-MM-DD'),'preferences',public.wear_plus_observation_settings(), 'skuChecks',(
  with reports as (
    select id, date_to, date_from, updated_at, summary#>'{api_sources,orders,rows}' as rows
    from public.wb_api_preview_jobs where shop_id='02969ba6-12e3-42df-b126-68ae9ebb00e1'
      and status='complete' and date_to between (now() at time zone 'Europe/Moscow')::date-28 and (now() at time zone 'Europe/Moscow')::date
      and jsonb_typeof(summary#>'{api_sources,orders,rows}')='array'
  ), latest_reports as (
    select distinct on (date_from,date_to) * from reports order by date_from,date_to,updated_at desc
  ), prices as (
    select date_to,date_from, r->>'nm_id' sku,sum((r->>'orders_amount')::numeric)/sum((r->>'orders_count')::numeric) avg_price
    from latest_reports cross join lateral jsonb_array_elements(rows) r
    where r->>'nm_id' is not null and (r->>'orders_count')::numeric>0 and (r->>'orders_amount')::numeric>0
    group by 1,2,3
  )
  select coalesce(jsonb_object_agg(sku,avg_price),'{}'::jsonb) from (
    select distinct on (sku) sku,avg_price from prices order by sku,date_to desc,date_from
  ) by_sku
)); end $function$;
