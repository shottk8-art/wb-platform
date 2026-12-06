create table public.gf_promo_management (
 shop_id uuid primary key references public.shops(id) on delete cascade,
 owner_id uuid not null,
 key_id uuid not null unique references vault.secrets(id),
 daily_ceiling_kopecks integer not null default 500000 check(daily_ceiling_kopecks=500000),
 expires_at timestamptz not null,
 connected_at timestamptz not null default now()
);
alter table public.gf_promo_management enable row level security;
revoke all on public.gf_promo_management from public,anon,authenticated,service_role;
grant select(shop_id,owner_id,daily_ceiling_kopecks,expires_at,connected_at) on public.gf_promo_management to service_role;

create function public.gf_promo_save_key(p_shop_id uuid,p_owner_id uuid,p_key text,p_seller_id text,p_exp timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare previous uuid; current_secret uuid;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Forbidden'; end if;
 if p_key is null or length(p_key) not between 70 and 10000 or p_exp is null or p_exp<=now() then raise exception 'Invalid key'; end if;
 if not exists(select 1 from public.shops s
  join public.wb_operator_access a on a.shop_id=s.id and a.user_id=s.owner_id
  join public.wb_api_connections c on c.shop_id=s.id
  where s.id=p_shop_id and s.owner_id=p_owner_id and s.name='GREEN FLOW' and c.seller_id::text=p_seller_id) then
  raise exception 'Forbidden';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('gf-promo-key:'||p_shop_id::text,0));
 select key_id into previous from public.gf_promo_management where shop_id=p_shop_id;
 if previous is null then
  current_secret:=vault.create_secret(p_key,'gf-promo-'||p_shop_id::text,'GREEN FLOW promotion credentials, owner only');
 else
  perform vault.update_secret(previous,p_key);
  current_secret:=previous;
 end if;
 insert into public.gf_promo_management(shop_id,owner_id,key_id,expires_at)
  values(p_shop_id,p_owner_id,current_secret,p_exp)
 on conflict(shop_id) do update set owner_id=excluded.owner_id,key_id=excluded.key_id,expires_at=excluded.expires_at,connected_at=now();
end;$$;

create function public.gf_promo_remove_key(p_shop_id uuid,p_owner_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare sk uuid;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Forbidden'; end if;
 if not exists(select 1 from public.shops s
  join public.wb_operator_access a on a.shop_id=s.id and a.user_id=s.owner_id
  where s.id=p_shop_id and s.owner_id=p_owner_id and s.name='GREEN FLOW') then raise exception 'Forbidden';end if;
 perform pg_advisory_xact_lock(hashtextextended('gf-promo-key:'||p_shop_id::text,0));
 delete from public.gf_promo_management where shop_id=p_shop_id and owner_id=p_owner_id returning key_id into sk;
 if sk is not null then delete from vault.secrets where id=sk;end if;
end;$$;
revoke all on function public.gf_promo_save_key(uuid,uuid,text,text,timestamptz),public.gf_promo_remove_key(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.gf_promo_save_key(uuid,uuid,text,text,timestamptz),public.gf_promo_remove_key(uuid,uuid) to service_role;
