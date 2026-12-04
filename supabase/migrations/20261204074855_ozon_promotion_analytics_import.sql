-- Statistical SKU breakdowns stay separate from financial advertising charges.
alter table public.uploads drop constraint uploads_kind_check;
alter table public.uploads add constraint uploads_kind_check check(kind in ('summary','sales','costs','ads','wb_financial_details','wb_media','ozon_accruals','ozon_ads','ozon_ad_stats'));
alter table public.ozon_ad_reports add column report_type text not null default 'expenses' check(report_type in('expenses','promotion'));
create index ozon_ad_reports_type_recent_idx on public.ozon_ad_reports(shop_id,report_type,created_at desc);

create function public.import_ozon_promotion(p_shop_id uuid,p_filename text,p_model jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p jsonb;b jsonb;entries jsonb;cs jsonb:='[]';ss jsonb:='[]';clean jsonb;part jsonb;
 m date;f date;t date;amount numeric;rowcount integer;journal uuid;hash text;
 money_pattern text:='^-?[0-9]{1,13}\.[0-9]{6}$';
begin
 if auth.uid() is null or not public.app_section_allowed('reports') or not
  (public.user_is_shop_owner(p_shop_id,auth.uid()) or public.user_is_shop_member(p_shop_id,auth.uid())) then raise exception 'Forbidden' using errcode='42501';end if;
 if p_filename is null or length(p_filename) not between 1 and 300 or p_model->>'version' is distinct from '1'
  or p_model->>'source' is distinct from 'promotion' or octet_length(p_model::text)>1000000
  or jsonb_typeof(p_model->'periods') is distinct from 'array' or jsonb_array_length(p_model->'periods')<>1
  or not coalesce(p_model->>'expense' ~ money_pattern,false)
  or not coalesce(p_model->>'row_count' ~ '^[1-9][0-9]{0,5}$',false) then raise exception 'Invalid promotion report';end if;
 p:=p_model->'periods'->0;rowcount:=(p_model->>'row_count')::integer;amount:=(p_model->>'expense')::numeric;
 m:=make_date((p->>'year')::integer,(p->>'month')::integer,1);
 if not coalesce(p->>'from' ~ '^\d{4}-\d{2}-\d{2}$' and p->>'to' ~ '^\d{4}-\d{2}-\d{2}$',false) then raise exception 'Missing promotion period';end if;
 f:=(p->>'from')::date;t:=(p->>'to')::date;
 if m<'2000-01-01' or m>'2100-12-01' or f<m or t>=m+interval '1 month' or f>t or rowcount>100000
  or p_model->>'date_from' is distinct from f::text or p_model->>'date_to' is distinct from t::text
  or p->>'expense' is distinct from p_model->>'expense' or p->>'rows' is distinct from p_model->>'row_count' then raise exception 'Invalid promotion coverage';end if;
 foreach entries in array array[p->'campaigns',p->'skus'] loop
  if jsonb_typeof(entries) is distinct from 'array' or jsonb_array_length(entries) not between 1 and 10000 then raise exception 'Empty promotion breakdown';end if;
  for b in select * from jsonb_array_elements(entries) loop
   if not coalesce(b->>'sku' ~ '^[0-9]{1,20}$' and b->>'expense' ~ money_pattern and b->>'rows' ~ '^[1-9][0-9]{0,5}$',false)
    or length(coalesce(b->>'name',''))>400 or (b->>'sku'<>'0' and length(coalesce(b->>'name',''))<1) then raise exception 'Invalid promotion SKU';end if;
  end loop;
  if (select sum((x->>'expense')::numeric) from jsonb_array_elements(entries)x)<>amount
   or (select sum((x->>'rows')::integer) from jsonb_array_elements(entries)x)<>rowcount then raise exception 'Promotion totals differ';end if;
 end loop;
 for b in select * from jsonb_array_elements(p->'campaigns') loop
  if not coalesce(b->>'id' ~ '^[0-9]{1,20}$',false) or length(coalesce(b->>'tool','')) not between 1 and 400
   or b->>'placement' is null or length(b->>'placement')>400 then raise exception 'Invalid promotion campaign';end if;
  cs:=cs||jsonb_build_array(jsonb_build_object('sku',b->>'sku','id',b->>'id','name',coalesce(b->>'name',''),'tool',b->>'tool','placement',b->>'placement','rows',(b->>'rows')::integer,'expense',((b->>'expense')::numeric(22,6))::text));
 end loop;
 if (select count(distinct jsonb_build_array(x->>'sku',x->>'id',x->>'tool',x->>'placement')) from jsonb_array_elements(cs)x)<>jsonb_array_length(cs) then raise exception 'Duplicate promotion campaign';end if;
 for b in select * from jsonb_array_elements(p->'skus') loop
  if (select sum((x->>'expense')::numeric) from jsonb_array_elements(cs)x where x->>'sku'=b->>'sku') is distinct from (b->>'expense')::numeric
   or (select sum((x->>'rows')::integer) from jsonb_array_elements(cs)x where x->>'sku'=b->>'sku') is distinct from (b->>'rows')::integer
   or exists(select 1 from jsonb_array_elements(cs)x where x->>'sku'=b->>'sku' and x->>'name' is distinct from coalesce(b->>'name','')) then raise exception 'Promotion SKU allocation differs';end if;
  ss:=ss||jsonb_build_array(jsonb_build_object('sku',b->>'sku','name',coalesce(b->>'name',''),'rows',(b->>'rows')::integer,'expense',((b->>'expense')::numeric(22,6))::text));
 end loop;
 if (select count(distinct x->>'sku') from jsonb_array_elements(ss)x)<>jsonb_array_length(ss)
  or exists(select 1 from jsonb_array_elements(cs)c where not exists(select 1 from jsonb_array_elements(ss)s where s->>'sku'=c->>'sku')) then raise exception 'Duplicate or missing promotion SKU';end if;
 part:=jsonb_build_object('year',extract(year from m)::integer,'month',extract(month from m)::integer,'from',f::text,'to',t::text,'expense',amount::numeric(22,6)::text,'rows',rowcount,'skus',ss,'campaigns',cs);
 clean:=jsonb_build_object('version',1,'source','promotion','date_from',f::text,'date_to',t::text,'expense',amount::numeric(22,6)::text,'row_count',rowcount,'periods',jsonb_build_array(part));
 hash:=md5(clean::text);
 perform pg_advisory_xact_lock(hashtextextended('ozon-ad-import:'||p_shop_id::text,0));
 select upload_id into journal from public.ozon_ad_reports where shop_id=p_shop_id and source_hash=hash and model=clean;
 if journal is not null then return jsonb_build_object('id',journal,'duplicate',true);end if;
 insert into public.uploads(shop_id,marketplace,kind,filename,periods,row_count)
  values(p_shop_id,'ozon','ozon_ad_stats',p_filename,jsonb_build_array(part-array['skus','campaigns']),rowcount) returning id into journal;
 insert into public.ozon_ad_reports(upload_id,shop_id,report_type,source_hash,model) values(journal,p_shop_id,'promotion',hash,clean);
 return jsonb_build_object('id',journal,'duplicate',false);
end;$$;
revoke all on function public.import_ozon_promotion(uuid,text,jsonb) from public,anon;
grant execute on function public.import_ozon_promotion(uuid,text,jsonb) to authenticated;

-- One bounded, RLS-protected read; never fetch the entire import history.
create function public.get_ozon_ad_reports(p_shop_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 with latest as (
  select distinct on(report_type) upload_id,report_type,model,created_at from public.ozon_ad_reports
  where shop_id=p_shop_id order by report_type,created_at desc,upload_id desc
 ), periods as (
  select distinct (p->>'year')::integer y,(p->>'month')::integer m from latest l cross join lateral jsonb_array_elements(l.model->'periods') p
 )
 select jsonb_build_object('sources',coalesce((select jsonb_agg(to_jsonb(l)) from latest l),'[]'::jsonb),
  'reports',coalesce((select jsonb_agg(jsonb_build_object('year',r.year,'month',r.month,'ads_spend',r.ads_spend))
   from public.monthly_reports r join periods p on r.year=p.y and r.month=p.m where r.shop_id=p_shop_id and r.marketplace='ozon'),'[]'::jsonb));
$$;
revoke all on function public.get_ozon_ad_reports(uuid) from public,anon;
grant execute on function public.get_ozon_ad_reports(uuid) to authenticated;
