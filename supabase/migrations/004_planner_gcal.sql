-- 나이테와 구글 캘린더 양방향 동기화(이미 적용됨). 모두 서버 키로만 읽고 쓴다.
create table public.planner_gcal (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text, calendar_id text not null default 'primary',
  refresh_token text not null, access_token text, access_exp timestamptz,
  channel_id text, channel_resource text, channel_token text, channel_exp timestamptz,
  pushed_cursor timestamptz, pulled_at timestamptz, lock_until timestamptz, last_error text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.planner_gcal enable row level security;
revoke all on public.planner_gcal from anon, authenticated;

create table public.planner_gcal_map (
  user_id uuid not null references auth.users(id) on delete cascade,
  naite_id text not null, gcal_id text not null,
  origin text not null check (origin in ('app', 'google')),
  hash text, gupdated text,
  primary key (user_id, naite_id), unique (user_id, gcal_id)
);
alter table public.planner_gcal_map enable row level security;
revoke all on public.planner_gcal_map from anon, authenticated;

create table public.planner_gcal_oauth (
  nonce text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.planner_gcal_oauth enable row level security;
revoke all on public.planner_gcal_oauth from anon, authenticated;

-- pg_cron: planner-gcal-every-10-min(*/10), planner-gcal-oauth-cleanup(매일)
-- 함수 비밀값: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET (Supabase 함수 비밀값에 둔다)
