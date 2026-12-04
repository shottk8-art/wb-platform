-- Independent, compact advertising breakdowns. No financial report mutation.
alter table public.uploads drop constraint uploads_kind_check;
alter table public.uploads add constraint uploads_kind_check check(kind in ('summary','sales','costs','ads','wb_financial_details','wb_media','ozon_accruals','ozon_ads'));

create table public.ozon_ad_reports (
 upload_id uuid primary key references public.uploads(id) on delete cascade,
 shop_id uuid not null references public.shops(id) on delete cascade,
 source_hash text not null,
 model jsonb not null,
 created_at timestamptz not null default now(),
 unique(shop_id,source_hash)
);
create index ozon_ad_reports_recent_idx on public.ozon_ad_reports(shop_id,created_at desc);
alter table public.ozon_ad_reports enable row level security;
revoke all on public.ozon_ad_reports from public,anon,authenticated;
grant select on public.ozon_ad_reports to authenticated;
grant all on public.ozon_ad_reports to service_role;
create policy ozon_ad_reports_read on public.ozon_ad_reports for select to authenticated using (
 (select public.app_section_allowed('reports')) and
 (public.user_is_shop_owner(shop_id,(select auth.uid())) or public.user_is_shop_member(shop_id,(select auth.uid())))
);

create function public.import_ozon_ad_expenses(p_shop_id uuid,p_filename text,p_model jsonb)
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
  m:=make_date((p->>'year')::integer,(p->>'month')::integer,1);
  if m<'2000-01-01' or m>'2100-12-01' or m=any(seen)
   or not coalesce(p->>'from' ~ '^\d{4}-\d{2}-\d{2}$' and p->>'to' ~ '^\d{4}-\d{2}-\d{2}$',false)
   or (p->>'from')::date<m or (p->>'to')::date>=m+interval '1 month' or (p->>'from')::date>(p->>'to')::date
   or not coalesce(p->>'rows' ~ '^[1-9][0-9]{0,6}$',false)
   or not coalesce(p->>'expense' ~ money_pattern and p->>'bonuses' ~ money_pattern,false) then raise exception 'Invalid advertising period';end if;
  seen:=array_append(seen,m);cs:='[]';ds:='[]';
  foreach entries in array array[p->'campaigns',p->'days'] loop
   if jsonb_typeof(entries) is distinct from 'array' or jsonb_array_length(entries)<1 then raise exception 'Empty advertising breakdown';end if;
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
revoke all on function public.import_ozon_ad_expenses(uuid,text,jsonb) from public,anon;
grant execute on function public.import_ozon_ad_expenses(uuid,text,jsonb) to authenticated;
