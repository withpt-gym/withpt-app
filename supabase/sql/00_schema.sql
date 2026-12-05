-- 위드PT: 앱 상태 저장 테이블 (초기 세팅용 · 멱등)
-- 이미 운영 중인 프로젝트에 실행해도 안전합니다(있으면 그대로 둠).
-- 적용 후 반드시 01_lock_store.sql 도 실행하세요.

create table if not exists public.withpt_store (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text
);

-- 수정 시각 자동 갱신
create or replace function public.withpt_touch()
returns trigger
language plpgsql
as $function$
begin
  new.updated_at := now();
  return new;
end
$function$;

drop trigger if exists withpt_store_touch_trg on public.withpt_store;
create trigger withpt_store_touch_trg
  before insert or update on public.withpt_store
  for each row execute function public.withpt_touch();

-- 값은 항상 JSON 객체/배열/원시값이므로 jsonb 로 저장한다.
-- updated_by 예: "api:admin", "api:member:<memberId>", 기기 ID
