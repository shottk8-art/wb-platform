alter table public.gf_promo_guard_jobs drop constraint gf_promo_guard_jobs_mode_check;
alter table public.gf_promo_guard_jobs add constraint gf_promo_guard_jobs_mode_check check(mode in('inspect','apply','focus'));
create unique index gf_promo_daily_focus_once on public.gf_promo_guard_jobs(shop_id,msk_day) where mode='focus';
