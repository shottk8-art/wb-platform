-- No prices, personal data or shop credentials in the client or seed.
-- An item can have multiple independent offers, including two WB sizes/cards.
create table public.toplash_offers (
  shop_id uuid not null references public.shops(id) on delete cascade
    check (shop_id='853b81a0-e0e2-4195-bc80-1cdc362af946'),
  market text not null check (market in ('wb','ozon','market')),
  listing text not null check (listing ~ '^[0-9]{5,15}$'),
  item text not null check (length(item) between 1 and 100),
  article text not null check (length(article) between 1 and 100),
  title text not null check (length(title) between 1 and 150),
  slug text check (slug ~ '^[a-z0-9-]{1,250}$'),
  primary key (shop_id,market,listing),
  check ((market='market')=(slug is not null))
);
create table public.toplash_quotes (
  shop_id uuid not null,
  day date not null,
  market text not null,
  listing text not null,
  checked_at timestamptz not null,
  status text not null check (status in ('ok','unavailable','region','unverified','error')),
  rub numeric(10,2),
  primary key(shop_id,day,market,listing),
  foreign key(shop_id,market,listing) references public.toplash_offers on delete cascade,
  check (day=(checked_at at time zone 'Europe/Moscow')::date),
  check (case when status='ok' then rub is not null and rub>0 and rub<100000 else rub is null end)
);
alter table public.toplash_offers enable row level security;
alter table public.toplash_quotes enable row level security;
revoke all on public.toplash_offers,public.toplash_quotes from public,anon,authenticated;
grant select on public.toplash_offers,public.toplash_quotes to authenticated;
grant select,insert,update on public.toplash_offers,public.toplash_quotes to service_role;
create policy shop_overview on public.toplash_offers for select to authenticated using (
  (select public.app_section_allowed('overview'))
  and (public.user_is_shop_owner(shop_id,(select auth.uid())) or public.user_is_shop_member(shop_id,(select auth.uid())))
);
create policy shop_overview on public.toplash_quotes for select to authenticated using (
  (select public.app_section_allowed('overview'))
  and (public.user_is_shop_owner(shop_id,(select auth.uid())) or public.user_is_shop_member(shop_id,(select auth.uid())))
);

-- Only the scheduled collector can submit a reading. Parsing is strict:
-- the caller supplies the visible price and the verified payment label separately.
create function public.capture_toplash_prices(p_market text, p_city text, p_at timestamptz, p_cards jsonb)
returns int language plpgsql security invoker set search_path='' as $$
declare
  shop constant uuid := '853b81a0-e0e2-4195-bc80-1cdc362af946';
  d date := (p_at at time zone 'Europe/Moscow')::date;
  source_label text := case p_market when 'wb' then 'WB Кошелёк' when 'ozon' then 'Ozon Банк' when 'market' then 'Яндекс Пэй' end;
  n integer;
begin
  if source_label is null or p_at is null or d<>(now() at time zone 'Europe/Moscow')::date
    or p_at>now()+interval '1 minute' or jsonb_typeof(p_cards) is distinct from 'object'
    or not exists(select 1 from public.toplash_offers where shop_id=shop and market=p_market)
    or exists(select from jsonb_object_keys(p_cards) k where not exists(
      select from public.toplash_offers where shop_id=shop and market=p_market and listing=k))
  then raise exception 'Unexpected marketplace, date or card'; end if;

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
end $$;
revoke all on function public.capture_toplash_prices(text,text,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.capture_toplash_prices(text,text,timestamptz,jsonb) to service_role;

create function public.toplash_price_monitor(p_shop uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
  with clock as (select (now() at time zone 'Europe/Moscow')::date today)
  select jsonb_build_object('today',today,'offers',(
    select jsonb_agg(jsonb_build_object('market',o.market,'listing',o.listing,'title',o.title,
      'article',o.article,'slug',o.slug,'item',o.item) order by o.item,o.market,o.listing)
    from public.toplash_offers o where shop_id=p_shop
  ),'quotes',(
    select jsonb_agg(jsonb_build_object('market',q.market,'listing',q.listing,'day',q.day,'rub',q.rub,
      'status',q.status,'checked',to_char(q.checked_at at time zone 'Europe/Moscow','HH24:MI')) order by q.day desc)
    from public.toplash_quotes q where shop_id=p_shop and q.day between today-30 and today
  )) from clock where exists (select from public.toplash_offers where shop_id=p_shop)
$$;
revoke all on function public.toplash_price_monitor(uuid) from public,anon;
grant execute on function public.toplash_price_monitor(uuid) to authenticated,service_role;
