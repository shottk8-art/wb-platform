-- Shipment work outlives monitoring changes and source disappearance.
alter table public.wb_stock_work add column identity jsonb not null default '{}';
create or replace function public.wb_stock_take_work(p_shop_id uuid,p_warehouse text,p_nm text,p_user uuid,p_quantity integer,p_release boolean default false) returns boolean
language plpgsql security definer set search_path='' as $$
declare changed integer; meta jsonb;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Forbidden'; end if;
 if p_release then
  delete from public.wb_stock_work where shop_id=p_shop_id and warehouse_id=p_warehouse and nm_id=p_nm and user_id=p_user;
 else
  select jsonb_strip_nulls(jsonb_build_object('name',p->>'name','article',p->>'article','warehouse',w->>'warehouse','kind',w->>'kind')) into meta
  from public.wb_stock_snapshots s
  left join lateral (select item as p from jsonb_array_elements(s.snapshot->'catalogue') item where item->>'nm_id'=p_nm limit 1) product on true
  left join lateral (select item as w from jsonb_array_elements(s.snapshot->'rows') item where item->>'warehouse_id'=p_warehouse limit 1) location on true
  where s.shop_id=p_shop_id;
  insert into public.wb_stock_work(shop_id,warehouse_id,nm_id,user_id,quantity,identity) values(p_shop_id,p_warehouse,p_nm,p_user,p_quantity,coalesce(meta,'{}'))
  on conflict(shop_id,warehouse_id,nm_id) do update set quantity=excluded.quantity,identity=wb_stock_work.identity||excluded.identity,updated_at=now() where wb_stock_work.user_id=p_user;
 end if;
 get diagnostics changed=row_count;
 return changed>0;
end; $$;
