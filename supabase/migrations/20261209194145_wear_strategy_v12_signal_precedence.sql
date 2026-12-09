create or replace function wear_pilot.strategy_v12(p jsonb)
returns text language plpgsql immutable set search_path='' as $fn$
declare role_name text:=p->>'role'; model text:=p->>'model'; st int:=(p->>'status')::int;
 t numeric:=least((p->>'target')::numeric,10); ratio7 numeric:=(p->>'drr7')::numeric;
begin
 if role_name is null or role_name not in ('queue','monitor') or model is null or model not in ('CPC','CPM','unified') then return 'verify'; end if;
 if p->'pending'='true'::jsonb then return 'reconcile'; end if;
 if not (p @> '{"controls_checked":true,"paused":false,"excluded":false,"enrolled":true,"pending":false}') then return 'observe'; end if;
 if p->'stock'='0'::jsonb then
   if st=9 and role_name='monitor' and p->'safe_scope'='true'::jsonb then return 'pause_stock'; end if;
   return 'hold_stock';
 end if;
 if jsonb_typeof(p->'stock') is distinct from 'number' or (p->>'stock')::numeric<=0 then return 'verify_stock'; end if;
 if p->'safe_scope' is distinct from 'true'::jsonb then return 'verify_scope'; end if;
 if p->'manual_hold' is distinct from 'false'::jsonb then return 'manual'; end if;
 if role_name='queue' then
   if st=9 or p->'sku_active' is distinct from 'false'::jsonb then return 'no_duplicate'; end if;
   if not (p @> '{"history_clear":true,"leader_checked":true}') then return 'verify_history'; end if;
   if p->'existing'='false'::jsonb then return case when p->'creation_allowed'='true'::jsonb and model<>'unified' then 'prepare' else 'hold' end;end if;
   if st is null or st not in (4,11) or p->'existing' is distinct from 'true'::jsonb or p->'bid_checked' is distinct from 'true'::jsonb then return 'verify'; end if;
   if jsonb_typeof(p->'budget') is distinct from 'number' then return 'verify_budget'; end if;
   if (p->>'budget')::numeric=0 then return case when p->'funding_refused'='true'::jsonb then 'hold' when p->'funding_valid'='true'::jsonb then 'fund_once' else 'wait_funding' end;end if;
   return case when (p->>'budget')::numeric>0 then 'start' else 'verify_budget' end;
 end if;
 if st is distinct from 9 then return 'review_pause'; end if;
 if p->'conflict' is distinct from 'false'::jsonb then return 'review_formats'; end if;
 if p->'protected' is distinct from 'false'::jsonb then return 'preserve'; end if;
 if p->'open_test'='true'::jsonb then return 'review_exit'; end if;
 if not(p @> '{"open_test":false,"history_clear":true,"monitor_fresh":true,"comparable":true}') or p->'today_hold' is distinct from 'false'::jsonb then return 'wait_data'; end if;
 if p->>'target' is null or t<=0 or p->>'goal' is null or p->>'goal' not in ('orders','efficiency') then return 'verify'; end if;
 if model='unified' then return 'review_unified'; end if;
 if p->'loss_limit_reached'='true'::jsonb then return 'review_exit'; end if;
 if p->'mature_over'='true'::jsonb then
   if p->'zone_verified' is distinct from 'true'::jsonb then return 'verify_scope'; end if;
   return case when p->'at_min'='true'::jsonb and p->'pause_justified'='true'::jsonb then 'pause_drr' when p->'at_min'='false'::jsonb then 'lower_10' else 'review_floor' end;
 end if;
 if model='CPM' or p->>'goal'='efficiency' then return 'hold'; end if;
 if not(p @> '{"growth_ready":true,"loss_limit_reached":false,"zone_verified":true,"mature_over":false}') then return 'verify_growth'; end if;
 if ratio7>=0 and ratio7<=0.7*t and (p->>'orders7')::int>=3 and (p->>'order_dates7')::int>=2 then return case when p->'stress_ok'='true'::jsonb then 'raise_10' else 'hold' end; end if;
 if ratio7 is not null and (ratio7<0 or ratio7>0.7*t) then return 'hold'; end if;
 if (p->>'stable_days')::int>=2 and (p->>'clicks2')::int between 0 and 4 and (p->>'views2')::int between 0 and 99 and (p->>'views2')::int >= (p->>'clicks2')::int and p->'demand_budget_ok'='true'::jsonb then return 'raise_15'; end if;
 return 'hold';
exception when invalid_text_representation or numeric_value_out_of_range then return 'verify';
end $fn$;
revoke all on function wear_pilot.strategy_v12(jsonb) from public,anon,authenticated;
