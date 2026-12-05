-- 위드PT: withpt_store 테이블을 anon/authenticated 로부터 완전히 잠근다.
-- 데이터 접근은 Edge Function(withpt-api) + service_role 만.
begin;

alter table public.withpt_store enable row level security;

revoke all on table public.withpt_store from anon;
revoke all on table public.withpt_store from authenticated;
revoke all on table public.withpt_store from public;

drop policy if exists withpt_store_select on public.withpt_store;
drop policy if exists withpt_store_insert on public.withpt_store;
drop policy if exists withpt_store_update on public.withpt_store;
drop policy if exists withpt_store_delete on public.withpt_store;

grant select, insert, update, delete on table public.withpt_store to service_role;

alter publication supabase_realtime drop table public.withpt_store;

commit;
