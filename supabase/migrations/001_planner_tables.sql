-- 나이테 플래너 표(이미 dujqmycvyrcixcqzzynv 프로젝트에 적용됨). 기록용 사본이다.
-- 열쇠 값(planner_secrets, Vault)은 저장소에 두지 않는다.

create table public.planner_records (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  kind text not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  deleted boolean not null default false,
  synced_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);
create index planner_records_user_synced on public.planner_records (user_id, synced_at);

create or replace function public.planner_records_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.updated_at < old.updated_at then return null; end if;
    new.user_id := old.user_id;
  end if;
  new.synced_at := clock_timestamp();
  return new;
end $$;
create trigger planner_records_touch before insert or update on public.planner_records
  for each row execute function public.planner_records_touch();
alter table public.planner_records enable row level security;
create policy planner_records_own on public.planner_records for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create table public.planner_push_subs (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint text not null unique, p256dh text not null, auth text not null, ua text,
  created_at timestamptz not null default now()
);
alter table public.planner_push_subs enable row level security;
create policy planner_push_subs_own on public.planner_push_subs for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create table public.planner_push_queue (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  fire_at timestamptz not null,
  title text not null check (char_length(title) <= 200),
  body text check (char_length(body) <= 1000),
  url text check (char_length(url) <= 300),
  tag text check (char_length(tag) <= 100),
  source text not null default 'auto' check (source in ('auto', 'test')),
  sent_at timestamptz, error text,
  created_at timestamptz not null default now()
);
create index planner_push_queue_due on public.planner_push_queue (fire_at) where sent_at is null;
alter table public.planner_push_queue enable row level security;
create policy planner_push_queue_own on public.planner_push_queue for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create table public.planner_secrets (name text primary key, value jsonb not null);
alter table public.planner_secrets enable row level security;
revoke all on public.planner_secrets from anon, authenticated;

-- 알림 발송 예약: pg_cron이 1분마다, 보낼 알림이 있을 때만 planner-push 함수를 부른다.
-- create extension pg_cron; create extension pg_net with schema extensions;
-- Vault에 planner_project_url, planner_cron_key를 넣은 뒤 cron.schedule('planner-push-every-minute', '* * * * *', ...)
