create table public.gf_promo_guard_jobs(
 id uuid primary key default gen_random_uuid(),
 shop_id uuid not null references public.shops(id) on delete cascade,
 lease uuid unique,
 expires_at timestamptz not null,
 msk_day date not null,
 mode text not null check(mode in('inspect','apply')),
 expected jsonb,
 phase text not null default 'queued' check(phase in('queued','running','done')),
 result jsonb,
 created_at timestamptz not null default now(),
 finished_at timestamptz
);
create unique index gf_promo_daily_write_once on public.gf_promo_guard_jobs(shop_id,msk_day) where mode='apply';
alter table public.gf_promo_guard_jobs enable row level security;
revoke all on public.gf_promo_guard_jobs from public,anon,authenticated,service_role;
grant update(phase,result,finished_at) on public.gf_promo_guard_jobs to service_role;
grant select(id,phase) on public.gf_promo_guard_jobs to service_role;

create function public.gf_promo_accept_guard(p_lease uuid)
returns table(id uuid,mode text,msk_day date,expected jsonb,ceiling integer,wb_key text)
language plpgsql security definer set search_path='' as $$
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Forbidden';end if;
 return query
 with job as (
  update public.gf_promo_guard_jobs j
  set lease=null,phase='running'
  where j.lease=p_lease and j.expires_at>now() and j.phase='queued'
    and j.msk_day=(now() at time zone 'Europe/Moscow')::date
    and exists(select 1 from public.gf_promo_management m join public.shops s on s.id=m.shop_id and s.owner_id=m.owner_id
     join public.wb_operator_access a on a.shop_id=s.id and a.user_id=s.owner_id
     where m.shop_id=j.shop_id and s.name='GREEN FLOW' and m.expires_at>now())
  returning j.id,j.shop_id,j.mode,j.msk_day,j.expected
 )
 select j.id,j.mode,j.msk_day,j.expected,m.daily_ceiling_kopecks,k.decrypted_secret::text
 from job j join public.gf_promo_management m on j.shop_id=m.shop_id
 join vault.decrypted_secrets k on k.id=m.key_id;
end;$$;
revoke all on function public.gf_promo_accept_guard(uuid) from public,anon,authenticated,service_role;
grant execute on function public.gf_promo_accept_guard(uuid) to service_role;
