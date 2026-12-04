begin;
create temporary table promotion_fixture(owner_a uuid,owner_b uuid,shop_a uuid,shop_b uuid,model jsonb,before_report jsonb);
grant select on promotion_fixture to authenticated,service_role;
do $$declare a uuid;b uuid;sa uuid:=gen_random_uuid();sb uuid:=gen_random_uuid();p jsonb;m jsonb;begin
 select owner_id into a from public.shops where owner_id<>'bbb002c4-cd7a-490d-b9c0-72aed5424261' and public.app_section_allowed('reports',owner_id) order by created_at limit 1;
 select id into b from auth.users where id<>a limit 1;
 if a is null or b is null then raise exception 'Two users required';end if;
 insert into public.shops(id,owner_id,name,slug)values(sa,a,'__promotion_a__',sa::text),(sb,b,'__promotion_b__',sb::text);
 insert into public.monthly_reports(shop_id,marketplace,year,month,sales_amount,transfer_total,ads_spend)values(sa,'ozon',2026,11,500,250,50);
 p:='{"year":2026,"month":11,"from":"2026-11-01","to":"2026-11-30","rows":2,"expense":"12.123456","skus":[{"sku":"0","name":"","rows":1,"expense":"2.000000"},{"sku":"1","name":"Synthetic","rows":1,"expense":"10.123456"}],"campaigns":[{"sku":"0","id":"0","name":"","tool":"Orders","placement":"","rows":1,"expense":"2.000000"},{"sku":"1","id":"1","name":"Synthetic","tool":"CPC","placement":"Search","rows":1,"expense":"10.123456"}]}'::jsonb;
 m:=jsonb_build_object('version',1,'source','promotion','date_from','2026-11-01','date_to','2026-11-30','row_count',2,'expense','12.123456','periods',jsonb_build_array(p));
 insert into promotion_fixture values(a,b,sa,sb,m,(select to_jsonb(r) from public.monthly_reports r where shop_id=sa));
end;$$;
set local role authenticated;
do $$declare f record;begin
 select * into f from promotion_fixture;perform set_config('request.jwt.claims',jsonb_build_object('sub',f.owner_a,'role','authenticated')::text,true);
 perform public.import_ozon_promotion(f.shop_a,'first.xlsx',f.model);
 perform public.import_ozon_promotion(f.shop_a,'partial.xlsx',jsonb_set(jsonb_set(f.model,'{date_from}','"2026-11-02"'),'{periods,0,from}','"2026-11-02"'));
 if has_function_privilege('authenticated','public.read_ozon_unit_ad_sources(uuid,jsonb)','execute') or has_function_privilege('anon','public.read_ozon_unit_ad_sources(uuid,jsonb)','execute') then raise exception 'Server source read exposed';end if;
end;$$;
reset role;
set local role service_role;
do $$declare f record;v jsonb;ranges jsonb;begin
 select * into f from promotion_fixture;
 ranges:='[{"month":"2026-11","date_from":"2026-11-01","date_to":"2026-11-30"}]'::jsonb;
 v:=public.read_ozon_unit_ad_sources(f.shop_a,ranges);
 if jsonb_array_length(v)<>1 or v->0->'model'->>'date_from' is distinct from '2026-11-01' then raise exception 'A newer partial source hid the exact full-month source';end if;
 v:=public.read_ozon_unit_ad_sources(f.shop_a,'[{"month":"2026-11","date_from":"2026-11-10","date_to":"2026-11-15"}]');
 if v->0->'model' is distinct from 'null'::jsonb or v->0->>'has_other_period' is distinct from 'true' then raise exception 'Monthly source was prorated or misused for daily period';end if;
 v:=public.read_ozon_unit_ad_sources(f.shop_b,ranges);
 if v->0->'model' is distinct from 'null'::jsonb then raise exception 'Source crossed shop boundary';end if;
 if (select to_jsonb(r) from public.monthly_reports r where shop_id=f.shop_a) is distinct from f.before_report then raise exception 'Financial source changed';end if;
end;$$;
reset role;
rollback;
select 'PASS: exact source coverage, independent latest per period, bounded reads, tenant binding, service-only access and unchanged finance' as checks;
