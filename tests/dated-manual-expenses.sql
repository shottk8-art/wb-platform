-- Transaction-only fixtures; no WB requests or lasting data/grants.
begin;
set local statement_timeout='15s';
do $$ declare u uuid:=gen_random_uuid(); v uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); begin
 perform set_config('expense.test_owner',u::text,true);perform set_config('expense.test_member',v::text,true);perform set_config('expense.test_outsider',outsider::text,true);perform set_config('expense.test_shop',s::text,true);
 insert into auth.users(id,aud,role,email,raw_user_meta_data) values(u,'authenticated','authenticated',u||'@example.invalid','{}'),(v,'authenticated','authenticated',v||'@example.invalid','{}'),(outsider,'authenticated','authenticated',outsider||'@example.invalid','{}');
 insert into public.shops(id,owner_id,name,slug) values(s,u,'__expense_dates_test__',s::text);
 insert into public.shop_members(shop_id,user_id,telegram_username) values(s,v,'expense_fixture_member');
 insert into public.user_section_access(user_id,section,allowed,updated_by) values(u,'reports',false,u),(v,'overview',false,u);
 insert into public.monthly_reports(shop_id,marketplace,year,month,sales_amount,operational_expenses) values(s,'ozon',2026,11,1000,50);
 insert into public.wb_api_month_settings(shop_id,month,operational_expenses,external_promotion_expenses,dated_expenses) values(s,'2026-11-01',100.25,0,'[{"id":"expense-00001","date":"2026-11-06","kind":"operating","amount":"100.25","note":"Test"}]');
 assert not has_function_privilege('anon','public.validate_manual_expense_dates()','EXECUTE');
 assert not has_function_privilege('authenticated','public.validate_manual_expense_dates()','EXECUTE');
end $$;
-- Overview-only retains its existing legacy-field write. Revision advances atomically.
select set_config('request.jwt.claim.sub',current_setting('expense.test_owner'),true),set_config('request.jwt.claim.role','authenticated',true);
set local role authenticated;
do $$ declare revision integer; begin
 assert public.app_section_allowed('overview') and not public.app_section_allowed('reports');
 update public.monthly_reports set operational_expenses=55 where shop_id=current_setting('expense.test_shop')::uuid;
 select expenses_revision into revision from public.monthly_reports where shop_id=current_setting('expense.test_shop')::uuid;
 assert revision=1;
 assert (select sales_amount from public.monthly_reports where shop_id=current_setting('expense.test_shop')::uuid)=1000;
end $$;
reset role;
-- A Reports-only member may not change dates or monthly manual totals.
select set_config('request.jwt.claim.sub',current_setting('expense.test_member'),true);
set local role authenticated;
do $$ declare denied boolean:=false; begin
 assert not public.app_section_allowed('overview');
 begin update public.monthly_reports set dated_expenses='[{"id":"expense-00002","date":"2026-11-06","kind":"operating","amount":"10.00","note":"Test"}]' where shop_id=current_setting('expense.test_shop')::uuid;exception when insufficient_privilege then denied:=true;end;
 assert denied;
end $$;
reset role;
select set_config('request.jwt.claim.sub',current_setting('expense.test_outsider'),true);
set local role authenticated;
do $$ declare affected integer; begin
 assert (select count(*) from public.monthly_reports where shop_id=current_setting('expense.test_shop')::uuid)=0;
 update public.monthly_reports set operational_expenses=0 where shop_id=current_setting('expense.test_shop')::uuid;get diagnostics affected=row_count;assert affected=0;
end $$;
reset role;
select set_config('request.jwt.claim.role','service_role',true);
do $$ declare denied boolean; expected integer; affected integer; begin
 select expenses_revision into expected from public.wb_api_month_settings where shop_id=current_setting('expense.test_shop')::uuid;
 update public.wb_api_month_settings set operational_expenses=110 where shop_id=current_setting('expense.test_shop')::uuid and expenses_revision=expected;
 update public.wb_api_month_settings set operational_expenses=999 where shop_id=current_setting('expense.test_shop')::uuid and expenses_revision=expected;get diagnostics affected=row_count;assert affected=0;
 denied:=false;begin update public.wb_api_month_settings set operational_expenses=1 where shop_id=current_setting('expense.test_shop')::uuid;exception when raise_exception then denied:=true;end;assert denied,'monthly total may not erase dated costs';
 denied:=false;begin update public.wb_api_month_settings set dated_expenses='[{"id":"expense-00001","date":"2026-10-06","kind":"operating","amount":"10.00","note":"Test"}]' where shop_id=current_setting('expense.test_shop')::uuid;exception when raise_exception then denied:=true;end;assert denied,'foreign month rejected';
 denied:=false;begin update public.wb_api_month_settings set dated_expenses='[{"id":"expense-00001","date":"2026-11-06","kind":"operating","amount":"10.00","note":"Test"},{"id":"expense-00001","date":"2026-11-07","kind":"operating","amount":"10.00","note":"Test"}]' where shop_id=current_setting('expense.test_shop')::uuid;exception when raise_exception then denied:=true;end;assert denied,'duplicate identities rejected';
 assert (select operational_expenses from public.wb_api_month_settings where shop_id=current_setting('expense.test_shop')::uuid)=110;
end $$;
rollback;
select 'PASS: dated costs, atomic revision, tenant/section isolation; all fixtures rolled back' as result;
