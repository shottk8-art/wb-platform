-- Dates decompose existing monthly totals; they never add a second expense.
alter table public.monthly_reports add column dated_expenses jsonb not null default '[]'::jsonb,
  add column expenses_revision integer not null default 0;
alter table public.wb_api_month_settings add column dated_expenses jsonb not null default '[]'::jsonb,
  add column expenses_revision integer not null default 0;

create function public.validate_manual_expense_dates() returns trigger
language plpgsql set search_path = '' as $$
declare item jsonb; first_day date; entry_day date; op numeric:=0; ext numeric:=0;
begin
  if jsonb_typeof(new.dated_expenses)<>'array' or jsonb_array_length(new.dated_expenses)>100 then
    raise exception 'Допустимо до 100 расходов за месяц';
  end if;
  if tg_table_name='monthly_reports' then first_day:=make_date(new.year,new.month,1);
  else first_day:=new.month; end if;
  if auth.role()='authenticated' and not public.app_section_allowed('overview') and
    ((tg_op='INSERT' and new.dated_expenses<>'[]'::jsonb) or
     (tg_op='UPDATE' and new.dated_expenses is distinct from old.dated_expenses)) then
    raise exception 'Ручные расходы доступны в Обзоре' using errcode='42501';
  end if;
  for item in select value from jsonb_array_elements(new.dated_expenses) loop
    if jsonb_typeof(item)<>'object' or item->>'kind' not in ('operating','external')
      or item->>'kind' is null or coalesce(item->>'id','') !~ '^[a-zA-Z0-9-]{8,64}$'
      or coalesce(item->>'date','') !~ '^\d{4}-\d{2}-\d{2}$'
      or coalesce(item->>'amount','') !~ '^\d{1,10}(\.\d{1,2})?$'
      or length(coalesce(item->>'note',''))>120 then raise exception 'Некорректный расход'; end if;
    entry_day:=(item->>'date')::date;
    if date_trunc('month',entry_day)::date<>first_day or entry_day>(now() at time zone 'Europe/Moscow')::date
      or (item->>'amount')::numeric<=0 or (item->>'amount')::numeric>1000000000 then
      raise exception 'Проверьте дату и сумму расхода';
    end if;
    if item->>'kind'='operating' then op:=op+(item->>'amount')::numeric;
    else ext:=ext+(item->>'amount')::numeric; end if;
  end loop;
  if (select count(distinct value->>'id') from jsonb_array_elements(new.dated_expenses))<>jsonb_array_length(new.dated_expenses)
    or op>new.operational_expenses or ext>new.external_promotion_expenses then
    raise exception 'Итог месяца не может быть меньше расходов с датой';
  end if;
  if tg_op='UPDATE' then
    new.expenses_revision:=old.expenses_revision+case when new.dated_expenses is distinct from old.dated_expenses
      or new.operational_expenses is distinct from old.operational_expenses
      or new.external_promotion_expenses is distinct from old.external_promotion_expenses then 1 else 0 end;
  else new.expenses_revision:=0; end if;
  return new;
end $$;
revoke all on function public.validate_manual_expense_dates() from public,anon,authenticated;
create trigger zz_manual_expense_dates before insert or update on public.monthly_reports
  for each row execute function public.validate_manual_expense_dates();
create trigger zz_manual_expense_dates before insert or update on public.wb_api_month_settings
  for each row execute function public.validate_manual_expense_dates();
