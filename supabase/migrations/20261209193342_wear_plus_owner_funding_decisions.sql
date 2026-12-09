create or replace function wear_pilot.latest_funding_requests()
returns table(queue_event text, queue_at timestamptz, sku text, campaign text)
language sql stable set search_path='' as $$
 with last_queue as (
   select event_id,occurred_at,after_value from wear_pilot.journal
   where actor='Автопилот · очередь' and action='Очередь задач' and result='info'
   order by occurred_at desc,event_id desc limit 1
 )
 select distinct q.event_id,q.occurred_at,t->>'sku',t->>'campaign' from last_queue q
 cross join lateral jsonb_array_elements(q.after_value::jsonb) t
 where t->>'sku' ~ '^[0-9]+$' and t->>'campaign' ~ '^[0-9]+$'
 and (t->>'task' = 'Получить отдельное разрешение на первичные 1000 ₽. Проверить остаток и бюджет перед запуском.'
 or (t->>'kind'='primary_funding' and t->>'model'='CPC' and t->>'amount'='1000' and t->>'source'='1'))
 and t->'budget_rub'='0'::jsonb and jsonb_typeof(t->'stock_wb')='number' and t->'stock_wb'>'0'::jsonb
 and exists (select 1 from jsonb_array_elements(t->'comparison_28d') c where c->>'campaign'=t->>'campaign' and c->>'model'='cpc' and c->>'status' in ('4','11'))
$$;
revoke all on function wear_pilot.latest_funding_requests() from public,anon,authenticated;
create or replace function public.wear_plus_funding_inbox() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not coalesce(public.is_admin(auth.uid()),false) then raise insufficient_privilege; end if;
 return jsonb_build_object('requests',coalesce((select jsonb_agg(to_jsonb(f)) from wear_pilot.latest_funding_requests() f),'[]'::jsonb),
 'decisions',coalesce((select jsonb_agg(jsonb_build_object('sku',j.sku,'campaign',j.campaign,'at',j.occurred_at,'choice',j.after_value::jsonb->>'choice','expires',j.after_value::jsonb->>'expires_at','received',r.occurred_at,'outcome',x.result,'reason',x.reason) order by j.occurred_at desc)
 from wear_pilot.journal j left join wear_pilot.journal r on r.event_id=j.event_id||'-received' and r.actor='Автопилот · очередь'
 left join lateral(select e.result,e.reason from wear_pilot.journal e where e.event_id like j.event_id||'-outcome-%' and e.actor='Автопилот · очередь' order by e.occurred_at desc limit 1)x on true
 where j.event_id='wear-funding-owner-v1-'||j.campaign||'-'||j.sku and j.action='Решение по первичному финансированию'),'[]'::jsonb));
end $$;
revoke all on function public.wear_plus_funding_inbox() from public,anon;
grant execute on function public.wear_plus_funding_inbox() to authenticated;
create or replace function public.wear_plus_decide_funding(p_queue text,p_sku text,p_campaign text,p_choice text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare k text; payload jsonb; ts timestamptz; prior text;
begin
 if auth.uid() is null or not coalesce(public.is_admin(auth.uid()),false) then raise insufficient_privilege; end if;
 if p_choice is null or p_choice not in ('approve','reject') or coalesce(p_sku,'') !~ '^[0-9]{1,20}$' or coalesce(p_campaign,'') !~ '^[0-9]{1,20}$' then raise exception 'Некорректная заявка'; end if;
 k:='wear-funding-owner-v1-'||p_campaign||'-'||p_sku;
 perform pg_advisory_xact_lock(hashtextextended(k,0));
 select after_value into prior from wear_pilot.journal where event_id=k;
 if found then
   if prior::jsonb->>'choice' is distinct from p_choice then raise exception 'По заявке уже сохранено другое решение. Обновите пульт.'; end if;
   return prior::jsonb;
 end if;
 select f.queue_at into ts from wear_pilot.latest_funding_requests() f where f.queue_event=p_queue and f.sku=p_sku and f.campaign=p_campaign;
 if not found then raise exception 'Очередь изменилась. Обновите заявку.'; end if;
 if p_choice='approve' then
   if ts<now()-interval '2 hours' then raise exception 'Сверка очереди устарела. Дождитесь свежего цикла.'; end if;
   if not exists(select 1 from wear_pilot.control where id and not paused)
    or not exists(select 1 from wear_pilot.article_control where model='CPC' and sku=p_sku and enrolled and in_stock and qty>0)
    or exists(select 1 from wear_pilot.excluded_campaigns where campaign_id=p_campaign)
    or exists(select 1 from wear_pilot.control c cross join lateral jsonb_array_elements(c.inventory) i where c.id and i->>'sku'=p_sku)
   then raise exception 'Изменилось наличие, допуск или состояние рекламы. Нужна сверка очереди.'; end if;
   if exists(select 1 from wear_pilot.api_jobs where op='deposit' and args->>'campaign'=p_campaign and state in ('queued','running','accepted','uncertain','verified','done'))
   then raise exception 'По кампании уже зафиксирован перевод или запрос на перевод. Нужна сверка.'; end if;
 end if;
 payload:=jsonb_build_object('choice',p_choice,'queue_event',p_queue,'model','CPC','campaign',p_campaign,'sku',p_sku,'amount',1000,'source',1,'expires_at',case when p_choice='approve' then now()+interval '24 hours' end,'operation_key','wear-funding-initial-v1-'||p_campaign||'-'||p_sku,'recipient','Автопилот · очередь','decided_by',auth.uid());
 insert into wear_pilot.journal(event_id,occurred_at,actor,action,result,campaign,sku,after_value,reason)
 values(k,now(),'Оператор · пульт','Решение по первичному финансированию','confirmed',p_campaign,p_sku,payload::text,
 case when p_choice='approve' then 'Одобрено одно первичное пополнение CPC на 1 000 ₽ с баланса взаиморасчётов, срок 24 часа. Очередь проверяет условия перед переводом.' else 'Первичное пополнение отклонено. Очереди снять запрос по этой кампании и артикулу.' end);
 return payload;
end $$;
revoke all on function public.wear_plus_decide_funding(text,text,text,text) from public,anon;
grant execute on function public.wear_plus_decide_funding(text,text,text,text) to authenticated;
