-- Reject missing month metadata before casting; bounded compact breakdowns.
create or replace function public.import_ozon_ad_expenses(p_shop_id uuid,p_filename text,p_model jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p jsonb; b jsonb; entries jsonb; clean jsonb; parts jsonb:='[]'; cs jsonb; ds jsonb; a jsonb;
 m date; seen date[]:='{}'; n integer:=0; amount numeric:=0; bonus numeric:=0; journal uuid; hash text;
 money_pattern text:='^-?[0-9]{1,13}\.[0-9]{2}$'; first_day date; last_day date;
begin
 if auth.uid() is null or not public.app_section_allowed('reports') or not
  (public.user_is_shop_owner(p_shop_id,auth.uid()) or public.user_is_shop_member(p_shop_id,auth.uid())) then raise exception 'Forbidden' using errcode='42501';end if;
 if p_filename is null or length(p_filename) not between 1 and 300 or p_model->>'version' is distinct from '1'
  or jsonb_typeof(p_model->'periods') is distinct from 'array' or octet_length(p_model::text)>1000000
  or jsonb_array_length(p_model->'periods') not between 1 and 36
  or not coalesce(p_model->>'row_count' ~ '^[1-9][0-9]{0,6}$',false)
  or (p_model->>'row_count')::integer>1000000
  or not coalesce(p_model->>'expense' ~ money_pattern and p_model->>'bonuses' ~ money_pattern,false) then raise exception 'Invalid advertising report';end if;
 for p in select * from jsonb_array_elements(p_model->'periods') loop
  if not coalesce(p->>'year' ~ '^20[0-9]{2}$|^2100$' and p->>'month' ~ '^(?:[1-9]|1[012])$',false) then raise exception 'Invalid advertising month';end if;
  m:=make_date((p->>'year')::integer,(p->>'month')::integer,1);
  if m<'2000-01-01' or m>'2100-12-01' or m=any(seen)
   or not coalesce(p->>'from' ~ '^\d{4}-\d{2}-\d{2}$' and p->>'to' ~ '^\d{4}-\d{2}-\d{2}$',false)
   or (p->>'from')::date<m or (p->>'to')::date>=m+interval '1 month' or (p->>'from')::date>(p->>'to')::date
   or not coalesce(p->>'rows' ~ '^[1-9][0-9]{0,6}$',false)
   or not coalesce(p->>'expense' ~ money_pattern and p->>'bonuses' ~ money_pattern,false) then raise exception 'Invalid advertising period';end if;
  seen:=array_append(seen,m);cs:='[]';ds:='[]';
  foreach entries in array array[p->'campaigns',p->'days'] loop
   if jsonb_typeof(entries) is distinct from 'array' or jsonb_array_length(entries) not between 1 and 10000 then raise exception 'Empty advertising breakdown';end if;
   for b in select * from jsonb_array_elements(entries) loop
    if not coalesce(b->>'expense' ~ money_pattern and b->>'bonuses' ~ money_pattern and b->>'rows' ~ '^[1-9][0-9]{0,6}$',false) then raise exception 'Invalid advertising amount';end if;
   end loop;
   if (select sum((x->>'expense')::numeric) from jsonb_array_elements(entries)x)<>(p->>'expense')::numeric
    or (select sum((x->>'bonuses')::numeric) from jsonb_array_elements(entries)x)<>(p->>'bonuses')::numeric
    or (select sum((x->>'rows')::integer) from jsonb_array_elements(entries)x)<>(p->>'rows')::integer then raise exception 'Advertising breakdown totals differ';end if;
  end loop;
  for b in select * from jsonb_array_elements(p->'campaigns') loop
   if not coalesce(b->>'id' ~ '^[0-9]{1,20}$',false) or length(coalesce(b->>'name','')) not between 1 and 400
    or length(coalesce(b->>'service','')) not between 1 and 400 or length(coalesce(b->>'type','')) not between 1 and 400 then raise exception 'Invalid advertising campaign';end if;
   cs:=cs||jsonb_build_array(jsonb_build_object('id',b->>'id','name',b->>'name','service',b->>'service','type',b->>'type','rows',(b->>'rows')::integer,'expense',(b->>'expense')::numeric::text,'bonuses',(b->>'bonuses')::numeric::text));
  end loop;
  if (select count(distinct jsonb_build_array(x->>'id',x->>'service',x->>'type')) from jsonb_array_elements(cs)x)<>jsonb_array_length(cs) then raise exception 'Duplicate advertising campaign';end if;
  for b in select * from jsonb_array_elements(p->'days') loop
   if not coalesce(b->>'date' ~ '^\d{4}-\d{2}-\d{2}$',false) or (b->>'date')::date<(p->>'from')::date or (b->>'date')::date>(p->>'to')::date then raise exception 'Invalid advertising date';end if;
   ds:=ds||jsonb_build_array(jsonb_build_object('date',b->>'date','rows',(b->>'rows')::integer,'expense',(b->>'expense')::numeric::text,'bonuses',(b->>'bonuses')::numeric::text));
  end loop;
  if (select count(distinct x->>'date') from jsonb_array_elements(ds)x)<>jsonb_array_length(ds)
   or (select min((x->>'date')::date) from jsonb_array_elements(ds)x)<>(p->>'from')::date
   or (select max((x->>'date')::date) from jsonb_array_elements(ds)x)<>(p->>'to')::date then raise exception 'Advertising coverage differs';end if;
  parts:=parts||jsonb_build_array(jsonb_build_object('year',extract(year from m)::integer,'month',extract(month from m)::integer,'from',p->>'from','to',p->>'to','rows',(p->>'rows')::integer,'expense',(p->>'expense')::numeric::text,'bonuses',(p->>'bonuses')::numeric::text,'campaigns',cs,'days',ds));
  n:=n+(p->>'rows')::integer;amount:=amount+(p->>'expense')::numeric;bonus:=bonus+(p->>'bonuses')::numeric;
  first_day:=least(first_day,(p->>'from')::date);last_day:=greatest(last_day,(p->>'to')::date);
 end loop;
 if n<>(p_model->>'row_count')::integer or amount<>(p_model->>'expense')::numeric or bonus<>(p_model->>'bonuses')::numeric
  or first_day::text is distinct from p_model->>'date_from' or last_day::text is distinct from p_model->>'date_to' then raise exception 'Advertising report totals differ';end if;
 clean:=jsonb_build_object('version',1,'row_count',n,'expense',amount::text,'bonuses',bonus::text,'date_from',first_day::text,'date_to',last_day::text,'periods',parts);
 hash:=md5(clean::text);
 perform pg_advisory_xact_lock(hashtextextended('ozon-ad-import:'||p_shop_id::text,0));
 select upload_id into journal from public.ozon_ad_reports where shop_id=p_shop_id and source_hash=hash and model=clean;
 if journal is not null then return jsonb_build_object('id',journal,'duplicate',true);end if;
 insert into public.uploads(shop_id,marketplace,kind,filename,periods,row_count)
  values(p_shop_id,'ozon','ozon_ads',p_filename,(select jsonb_agg(x-array['campaigns','days']) from jsonb_array_elements(parts)x),n) returning id into journal;
 insert into public.ozon_ad_reports(upload_id,shop_id,source_hash,model) values(journal,p_shop_id,hash,clean);
 return jsonb_build_object('id',journal,'duplicate',false);
end;$$;

create or replace function public.import_ozon_promotion(p_shop_id uuid,p_filename text,p_model jsonb)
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
 if not coalesce(p->>'year' ~ '^20[0-9]{2}$|^2100$' and p->>'month' ~ '^(?:[1-9]|1[012])$',false) then raise exception 'Invalid promotion month';end if;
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
