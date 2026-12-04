begin;
create temporary table promotion_fixture(owner_a uuid,owner_b uuid,shop_a uuid,shop_b uuid,model jsonb,before_report jsonb);
grant select on promotion_fixture to authenticated;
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
do $$declare f record;answer jsonb;again jsonb;accepted boolean;result jsonb;bad jsonb;begin
 select * into f from promotion_fixture;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',f.owner_a,'role','authenticated')::text,true);
 answer:=public.import_ozon_promotion(f.shop_a,'synthetic.xlsx',f.model);
 again:=public.import_ozon_promotion(f.shop_a,'repeat.xlsx',f.model);
 if answer->>'id' is distinct from again->>'id' or again->>'duplicate' is distinct from 'true' then raise exception 'Import duplicated';end if;
 result:=public.get_ozon_ad_reports(f.shop_a);
 if jsonb_array_length(result->'sources')<>1 or result->'reports'->0->>'ads_spend' is distinct from '50' then raise exception 'Bounded read failed';end if;
 if (result->'sources'->0->'model'->'periods'->0->>'expense')::numeric<>12.123456 then raise exception 'Precision lost';end if;
 accepted:=false;begin perform public.import_ozon_promotion(f.shop_b,'wrong.xlsx',f.model);accepted:=true;exception when insufficient_privilege then null;end;
 if accepted then raise exception 'Cross-shop write allowed';end if;
 foreach bad in array array[
  jsonb_set(f.model,'{periods,0,skus,1,expense}','"10.000000"'),
  jsonb_set(f.model,'{periods,0,from}','"2026-10-01"'),
  jsonb_set(f.model,'{periods,0,skus}',(f.model->'periods'->0->'skus')||jsonb_build_array(f.model->'periods'->0->'skus'->0)),
  jsonb_set(f.model,'{periods,0,year}','null'),
  f.model-'expense'
 ] loop
  accepted:=false;begin perform public.import_ozon_promotion(f.shop_a,'broken.xlsx',bad);accepted:=true;exception when others then null;end;
  if accepted then raise exception 'Damaged promotion accepted';end if;
 end loop;
 if (select to_jsonb(r) from public.monthly_reports r where shop_id=f.shop_a) is distinct from f.before_report then raise exception 'Finance changed';end if;
 if has_function_privilege('anon','public.get_ozon_ad_reports(uuid)','execute') or has_function_privilege('anon','public.import_ozon_promotion(uuid,text,jsonb)','execute') then raise exception 'Anonymous access exposed';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',f.owner_b,'role','authenticated')::text,true);
 if jsonb_array_length(public.get_ozon_ad_reports(f.shop_a)->'sources')<>0 then raise exception 'Cross-user read allowed';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',f.owner_a,'role','authenticated')::text,true);
 delete from public.uploads where id=(answer->>'id')::uuid and shop_id=f.shop_a;
 if exists(select 1 from public.ozon_ad_reports where shop_id=f.shop_a) then raise exception 'Cascade delete failed';end if;
 if (select to_jsonb(r) from public.monthly_reports r where shop_id=f.shop_a) is distinct from f.before_report then raise exception 'Deleting promotion changed finance';end if;
end;$$;
reset role;
rollback;
select 'PASS: promotion precision, idempotency, corruption rejection, user/shop isolation, deletion and unchanged financial source' as checks;
