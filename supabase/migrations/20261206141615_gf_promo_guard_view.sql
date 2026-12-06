drop index public.gf_promo_daily_focus_once;
create unique index gf_promo_daily_focus_once on public.gf_promo_guard_jobs(shop_id,msk_day)
where mode='focus' and (phase<>'done' or coalesce(jsonb_array_length(result->'actions'),0)>0);

create function public.gf_promo_guard_card(p_shop_id uuid,p_owner_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare j record; spent numeric; recorded numeric; capped numeric; final_rows jsonb; known jsonb;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Forbidden';end if;
 if not exists(select 1 from public.shops s join public.wb_operator_access a on s.id=a.shop_id and s.owner_id=a.user_id
   where s.id=p_shop_id and s.owner_id=p_owner_id and s.name='GREEN FLOW') then raise exception 'Forbidden';end if;
 select * into j from public.gf_promo_guard_jobs q where q.shop_id=p_shop_id and q.phase='done'
  order by q.created_at desc limit 1;
 if not found then return null;end if;
 final_rows:=coalesce(j.result->'final',j.result->'current_limits','[]'::jsonb);
 select coalesce(sum(v::numeric),0)/100 into recorded from jsonb_each_text(coalesce(j.result#>'{charges,amounts}','{}'::jsonb)) e(k,v);
 if j.result->>'state'='verified' and j.msk_day=(now() at time zone 'Europe/Moscow')::date then
  select sum((v->>'dailyLimit')::numeric)/100 into capped from jsonb_array_elements(final_rows) v
   where v->>'valid'='true' and v->>'enabled'='true' and v->>'carryOverEnabled'='false';
  if j.result#>>'{plan,outside}' is not null and j.result#>>'{plan,anchorSpent}' is not null then
   select ((j.result#>>'{plan,outside}')::numeric+greatest((j.result#>>'{plan,anchorSpent}')::numeric,
     coalesce(max((v->>'spentToday')::numeric),0)))/100 into spent from jsonb_array_elements(final_rows) v;
  end if;
 end if;
 return jsonb_build_object('state',j.result->>'state','reason',j.result->>'reason',
   'checked_at',j.finished_at,'day',j.msk_day,'ceiling_rub',5000,'spent_rub',spent,
   'posted_rub',recorded,'campaign_limit_rub',capped,
   'headroom_rub',case when spent is not null then greatest(0,5000-spent) end,
   'limits',final_rows,'actions',coalesce(j.result->'actions','[]'::jsonb),
   'campaigns',coalesce(j.result->'campaigns','[]'::jsonb));
end;$$;
revoke all on function public.gf_promo_guard_card(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.gf_promo_guard_card(uuid,uuid) to service_role;
