-- Transaction-only access/settings/work fixtures. No WB calls, mail, queues or lasting grants.
begin;
set local statement_timeout='15s';
do $$ declare owner_id uuid:=gen_random_uuid(); viewer uuid:=gen_random_uuid(); stranger uuid:=gen_random_uuid(); shop uuid:=gen_random_uuid(); begin
 perform set_config('stock.test_owner',owner_id::text,true);perform set_config('stock.test_viewer',viewer::text,true);perform set_config('stock.test_stranger',stranger::text,true);perform set_config('stock.test_shop',shop::text,true);
 insert into auth.users(id,aud,role,email,raw_user_meta_data) values(owner_id,'authenticated','authenticated',owner_id||'@example.invalid','{}'),(viewer,'authenticated','authenticated',viewer||'@example.invalid','{}'),(stranger,'authenticated','authenticated',stranger||'@example.invalid','{}');
 insert into public.shops(id,owner_id,name,slug) values(shop,owner_id,'__logistics_test__',shop::text);
 insert into public.monthly_reports(shop_id,marketplace,year,month,sales_amount) values(shop,'wildberries',2026,11,123);
 insert into public.sku_costs(shop_id,article,name,cost_price) values(shop,'TEST','Test',5);
 insert into public.wb_stock_viewers(shop_id,telegram_username,user_id) values(shop,'logistics_fixture',viewer);
 assert not exists(select 1 from public.shop_members where shop_id=shop and user_id=viewer),'stock access never creates ordinary membership';
 assert (select relrowsecurity from pg_class where oid='public.wb_stock_work'::regclass);
 assert not has_table_privilege('authenticated','public.wb_stock_work','SELECT');
 assert not has_table_privilege('anon','public.wb_stock_viewers','SELECT');
 assert not has_function_privilege('authenticated','public.wb_stock_take_work(uuid,text,text,uuid,integer,boolean)','EXECUTE');
end $$;
select set_config('request.jwt.claim.sub',current_setting('stock.test_viewer'),true),set_config('request.jwt.claim.role','authenticated',true);
set local role authenticated;
do $$ declare s jsonb; denied boolean:=false; begin
 assert public.app_section_allowed('stocks');s:=public.my_stock_shops();assert jsonb_array_length(s)=1;assert (s->0->>'stock_only')::boolean;
 assert not (s->0 ? 'tax_rate') and not (s->0 ? 'share_token'),'stock metadata exposes no financial settings';
 assert (select count(*) from public.monthly_reports where shop_id=current_setting('stock.test_shop')::uuid)=0;
 assert (select count(*) from public.sku_costs where shop_id=current_setting('stock.test_shop')::uuid)=0;
 assert (select count(*) from public.shops where id=current_setting('stock.test_shop')::uuid)=0,'minimal RPC does not widen shops RLS';
 begin perform public.wb_stock_take_work(current_setting('stock.test_shop')::uuid,'wb:1','1',auth.uid(),10,false);exception when insufficient_privilege then denied:=true;end;assert denied;
end $$;
reset role;
select set_config('request.jwt.claim.sub',current_setting('stock.test_stranger'),true);
set local role authenticated;
do $$ begin assert not public.app_section_allowed('stocks');assert public.my_stock_shops()='[]'::jsonb;end $$;
reset role;
do $$ declare shop uuid:=current_setting('stock.test_shop')::uuid; viewer uuid:=current_setting('stock.test_viewer')::uuid; other uuid:=current_setting('stock.test_stranger')::uuid; begin
 perform set_config('request.jwt.claim.role','service_role',true);
 assert public.wb_stock_take_work(shop,'wb:1','1',viewer,20,false);
 assert not public.wb_stock_take_work(shop,'wb:1','1',other,99,false),'another worker cannot steal an active item';
 assert (select quantity from public.wb_stock_work where shop_id=shop)=20;
 assert not public.wb_stock_take_work(shop,'wb:1','1',other,0,true),'another worker cannot release an active item';
 assert public.wb_stock_take_work(shop,'wb:1','1',viewer,25,false);
 assert public.wb_stock_take_work(shop,'wb:2','1',other,10,false),'same SKU on another warehouse is independent';
 assert public.wb_stock_take_work(shop,'wb:1','1',viewer,0,true);
 assert (select count(*) from public.wb_stock_work where shop_id=shop)=1;
 delete from public.wb_stock_viewers where shop_id=shop;
 assert not public.app_section_allowed('stocks',viewer),'revocation is immediate on the next request';
end $$;
rollback;
-- Separate transaction for existing snapshot identity and settings conflict; no lasting changes.
begin;
set local statement_timeout='15s';
do $$ declare sid uuid:='853b81a0-e0e2-4195-bc80-1cdc362af946'; owner_id uuid:='bbb002c4-cd7a-490d-b9c0-72aed5424261'; loc jsonb; meta jsonb; r integer; rules jsonb; a integer; t integer; conflicted boolean:=false; begin
 perform set_config('request.jwt.claim.role','service_role',true);
 select snapshot->'rows'->0,alert_days,target_days into loc,a,t from public.wb_stock_snapshots where shop_id=sid;
 insert into public.wb_stock_tracking(shop_id) values(sid) on conflict do nothing;
 select revision,warehouse_rules into r,rules from public.wb_stock_tracking where shop_id=sid;
 perform public.wb_stock_save_rules(sid,r,a,t,rules);
 begin perform public.wb_stock_save_rules(sid,r,a,t,rules);exception when serialization_failure then conflicted:=true;end;
 assert conflicted,'a stale draft revision cannot overwrite another manager';
 assert public.wb_stock_take_work(sid,loc->>'warehouse_id',loc->>'nm_id',owner_id,10,false);
 select identity into meta from public.wb_stock_work where shop_id=sid and warehouse_id=loc->>'warehouse_id' and nm_id=loc->>'nm_id';
 assert meta ? 'warehouse','work captures warehouse identity';
 update public.wb_stock_snapshots set snapshot=jsonb_set(jsonb_set(snapshot,'{rows}','[]'),'{catalogue}','[]') where shop_id=sid;
 assert public.wb_stock_take_work(sid,loc->>'warehouse_id',loc->>'nm_id',owner_id,20,false);
 assert (select identity=meta from public.wb_stock_work where shop_id=sid and warehouse_id=loc->>'warehouse_id' and nm_id=loc->>'nm_id'),'missing sources do not erase saved task identity';
 assert public.wb_stock_take_work(sid,loc->>'warehouse_id',loc->>'nm_id',owner_id,0,true),'missing-source work can still be released';
end $$;
rollback;
