create table public.gf_promo_preflight(
 id uuid primary key default gen_random_uuid(),
 shop_id uuid not null references public.shops(id) on delete cascade,
 lease uuid unique,
 expires_at timestamptz not null,
 phase text not null check(phase in('queued','reading','done')),
 result jsonb,
 finished_at timestamptz,
 created_at timestamptz not null default now()
);
alter table public.gf_promo_preflight enable row level security;
revoke all on public.gf_promo_preflight from public,anon,authenticated,service_role;
grant update on public.gf_promo_preflight to service_role;
grant select (id,phase) on public.gf_promo_preflight to service_role;

create function public.gf_promo_accept_preflight(p_lease uuid)
returns table(id uuid,shop_id uuid)
language sql security definer set search_path='' as $$
 update public.gf_promo_preflight d
 set lease=null,phase='reading'
 where d.lease=p_lease and d.expires_at>now() and d.phase='queued'
 and exists(select 1 from public.shops s join public.wb_operator_access a on a.shop_id=s.id and a.user_id=s.owner_id
            where s.id=d.shop_id and upper(trim(s.name))='GREEN FLOW')
 returning d.id,d.shop_id;
$$;
revoke all on function public.gf_promo_accept_preflight(uuid) from public,anon,authenticated,service_role;
grant execute on function public.gf_promo_accept_preflight(uuid) to service_role;
