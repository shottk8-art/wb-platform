-- Operational stock workspace. Never ordinary shop membership or financial access.
create table public.wb_stock_viewers (
 shop_id uuid not null references public.shops(id) on delete cascade,
 telegram_username text not null check(telegram_username ~ '^[a-z0-9_]{5,32}$'),
 user_id uuid references auth.users(id) on delete cascade,
 created_at timestamptz not null default now(),
 primary key(shop_id,telegram_username)
);
create index wb_stock_viewers_user on public.wb_stock_viewers(user_id,shop_id) where user_id is not null;
alter table public.wb_stock_viewers enable row level security;
revoke all on public.wb_stock_viewers from public,anon,authenticated;
grant all on public.wb_stock_viewers to service_role;
alter table public.wb_stock_tracking add column warehouse_rules jsonb not null default '{}', add column revision integer not null default 0;
create table public.wb_stock_work (
 shop_id uuid not null references public.shops(id) on delete cascade,
 warehouse_id text not null check(warehouse_id ~ '^(wb|seller):-?[0-9]{1,20}$'),
 nm_id text not null check(nm_id ~ '^[1-9][0-9]{0,19}$'),
 quantity integer not null check(quantity between 0 and 1000000),
 user_id uuid not null references auth.users(id) on delete cascade,
 updated_at timestamptz not null default now(),
 primary key(shop_id,warehouse_id,nm_id)
);
alter table public.wb_stock_work enable row level security;
revoke all on public.wb_stock_work from public,anon,authenticated;
grant all on public.wb_stock_work to service_role;
-- Location-demand collection uses a bounded daily continuation; financial jobs are unchanged.
alter table public.wb_stock_snapshots drop constraint wb_stock_snapshots_stage_check;
alter table public.wb_stock_snapshots add constraint wb_stock_snapshots_stage_check check(stage in ('idle','wb','seller','demand','orders_wb','orders_fbs','orders_status'));

create function public.my_stock_shops() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'owner_id',s.owner_id,'marketplace','wildberries','stock_only',true) order by s.created_at),'[]')
 from public.shops s where auth.uid() is not null and exists(select 1 from public.wb_stock_viewers v where v.shop_id=s.id and v.user_id=auth.uid());
$$;
revoke all on function public.my_stock_shops() from public,anon;
grant execute on function public.my_stock_shops() to authenticated;

create function public.wb_stock_save_rules(p_shop_id uuid,p_revision integer,p_alert integer,p_target integer,p_rules jsonb) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Forbidden'; end if;
 if p_alert is null or p_target is null or p_alert not between 1 and 180 or p_target not between p_alert and 365 or jsonb_typeof(p_rules) is distinct from 'object' or octet_length(p_rules::text)>12000 then raise exception 'Invalid settings'; end if;
 insert into public.wb_stock_tracking(shop_id) values(p_shop_id) on conflict do nothing;
 perform 1 from public.wb_stock_tracking where shop_id=p_shop_id and revision=p_revision for update;
 if not found then raise exception 'Rules changed' using errcode='40001'; end if;
 update public.wb_stock_snapshots set alert_days=p_alert,target_days=p_target where shop_id=p_shop_id;
 update public.wb_stock_tracking set warehouse_rules=p_rules,revision=revision+1,updated_at=now() where shop_id=p_shop_id;
end; $$;
create function public.wb_stock_take_work(p_shop_id uuid,p_warehouse text,p_nm text,p_user uuid,p_quantity integer,p_release boolean default false) returns boolean
language plpgsql security definer set search_path='' as $$
declare changed integer;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Forbidden'; end if;
 if p_release then
  delete from public.wb_stock_work where shop_id=p_shop_id and warehouse_id=p_warehouse and nm_id=p_nm and user_id=p_user;
 else
  insert into public.wb_stock_work(shop_id,warehouse_id,nm_id,user_id,quantity) values(p_shop_id,p_warehouse,p_nm,p_user,p_quantity)
  on conflict(shop_id,warehouse_id,nm_id) do update set quantity=excluded.quantity,updated_at=now() where wb_stock_work.user_id=p_user;
 end if;
 get diagnostics changed=row_count;
 return changed>0;
end; $$;
revoke all on function public.wb_stock_save_rules(uuid,integer,integer,integer,jsonb),public.wb_stock_take_work(uuid,text,text,uuid,integer,boolean) from public,anon,authenticated;
grant execute on function public.wb_stock_save_rules(uuid,integer,integer,integer,jsonb),public.wb_stock_take_work(uuid,text,text,uuid,integer,boolean) to service_role;

create or replace function public.app_section_allowed(p_section text,p_user_id uuid default auth.uid())
returns boolean language plpgsql stable security definer set search_path='' as $$
declare choice boolean;
begin
 if p_user_id is null then return false; end if;
 if auth.role()='authenticated' and p_user_id is distinct from auth.uid() and not public.is_admin() then
  raise exception 'Forbidden' using errcode='42501';
 end if;
 if p_section not in ('overview','daily','stocks','reports','costs','team','settings','account','ai','promocodes') then return false; end if;
 if public.is_admin(p_user_id) then return true; end if;
 select a.allowed into choice from public.user_section_access a where a.user_id=p_user_id and a.section=p_section;
 if found then return choice; end if;
 if p_section='stocks' then return exists(select 1 from public.wb_stock_viewers v where v.user_id=p_user_id); end if;
 if p_section='promocodes' then
  return exists(select 1 from public.wb_promo_viewers v where v.user_id=p_user_id
   or (v.user_id is null and exists(select 1 from public.shop_members m where m.shop_id=v.shop_id
    and m.user_id=p_user_id and m.telegram_username=v.telegram_username)));
 end if;
 return p_section in ('overview','reports','costs','team','settings','account');
end; $$;
