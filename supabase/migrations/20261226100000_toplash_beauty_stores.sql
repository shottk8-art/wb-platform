-- No prices or catalogue data in the client. Keep prior checks and access policies.
set local lock_timeout = '4s';
alter table public.toplash_offers
  add column tracked_from date,
  drop constraint toplash_offers_market_check,
  drop constraint toplash_offers_check,
  add constraint toplash_offers_sources check (market in ('wb','ozon','market','goldapple','letu')),
  add constraint toplash_offers_url check ((market in ('market','goldapple','letu'))=(slug is not null)),
  add constraint toplash_beauty_start check (market not in ('goldapple','letu') or tracked_from is not null);

-- Preserve the owner confirmation and the protection of successful readings on retries.
CREATE OR REPLACE FUNCTION public.capture_toplash_prices(p_market text, p_city text, p_at timestamp with time zone, p_cards jsonb)
 RETURNS integer
 LANGUAGE plpgsql SECURITY INVOKER
 SET search_path TO ''
AS $function$
declare
  shop constant uuid := '853b81a0-e0e2-4195-bc80-1cdc362af946';
  d date := (p_at at time zone 'Europe/Moscow')::date;
  source_label text := case p_market when 'wb' then 'WB Кошелёк' when 'ozon' then 'Ozon Банк' when 'market' then 'Яндекс Пэй'
    when 'goldapple' then 'При авторизации' when 'letu' then 'Цена ЛЭТУАЛЬ' end;
  n integer;
begin
  if source_label is null or p_at is null or d<>(now() at time zone 'Europe/Moscow')::date
    or p_at>now()+interval '1 minute' or jsonb_typeof(p_cards) is distinct from 'object'
    or not exists(select 1 from public.toplash_offers where shop_id=shop and market=p_market)
    or exists(select from jsonb_object_keys(p_cards) k where not exists(
      select from public.toplash_offers where shop_id=shop and market=p_market and listing=k))
  then raise exception 'Unexpected marketplace, date or card'; end if;

  if p_market='market' and exists (
    select from jsonb_each(p_cards) c
    where (c.value ? 'price' or c.value->>'status'='unavailable')
      and (c.value->'accountConfirmed') is distinct from 'true'::jsonb
  ) then raise exception 'Yandex account confirmation required'; end if;

  with raw as (
    select listing,p_cards->listing card,
      translate(p_cards->listing->>'price', ' '||chr(160)||chr(8201)||chr(8198)||chr(8239),'') amount
    from public.toplash_offers where shop_id=shop and market=p_market
  ), parsed as (
    select listing,
      case when p_city is distinct from 'Москва' then case when p_city is null then 'error' else 'region' end
           when card->>'status'='unavailable' then 'unavailable'
           when card->>'label'=source_label and amount ~ '^[1-9][0-9]{0,4}([.,][0-9]{1,2})?₽$' then 'ok'
           when card is null or card->>'status'='error' then 'error' else 'unverified' end result,
      amount from raw
  )
  insert into public.toplash_quotes as old(shop_id,day,market,listing,checked_at,status,rub)
    select shop,d,p_market,listing,p_at,result,
      case when result='ok' then replace(rtrim(amount,'₽'),',','.')::numeric end from parsed
    on conflict(shop_id,day,market,listing) do update set
      checked_at=excluded.checked_at,status=excluded.status,rub=excluded.rub
    where excluded.checked_at>old.checked_at
      and (old.status not in ('ok','unavailable') or excluded.status in ('ok','unavailable'));
  get diagnostics n = row_count;
  return n;
end $function$;
revoke all on function public.capture_toplash_prices(text,text,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.capture_toplash_prices(text,text,timestamptz,jsonb) to service_role;

CREATE OR REPLACE FUNCTION public.toplash_price_monitor(p_shop uuid)
 RETURNS jsonb
 LANGUAGE sql SECURITY INVOKER
 STABLE
 SET search_path TO ''
AS $function$
  with clock as (select (now() at time zone 'Europe/Moscow')::date today)
  select jsonb_build_object('today',today,'offers',(
    select jsonb_agg(jsonb_build_object('market',o.market,'listing',o.listing,'title',o.title,
      'article',o.article,'slug',o.slug,'item',o.item,'trackedFrom',o.tracked_from) order by o.item,o.market,o.listing)
    from public.toplash_offers o where shop_id=p_shop
  ),'quotes',(
    select jsonb_agg(jsonb_build_object('market',q.market,'listing',q.listing,'day',q.day,'rub',q.rub,
      'status',q.status,'checked',to_char(q.checked_at at time zone 'Europe/Moscow','HH24:MI')) order by q.day desc)
    from public.toplash_quotes q where shop_id=p_shop and q.day between today-30 and today
  )) from clock where exists (select from public.toplash_offers where shop_id=p_shop)
$function$;
revoke all on function public.toplash_price_monitor(uuid) from public,anon;
grant execute on function public.toplash_price_monitor(uuid) to authenticated,service_role;
