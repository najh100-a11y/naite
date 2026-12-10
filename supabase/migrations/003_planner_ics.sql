-- 나이테 캘린더 구독(이미 적용됨). 앱이 만든 iCalendar 글을 올려 두고, planner-ics 함수가 열쇠로 찾아 내준다.
create table public.planner_ics (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  key_hash text not null unique,
  ics text not null default '',
  updated_at timestamptz not null default now()
);
alter table public.planner_ics enable row level security;
create policy planner_ics_own on public.planner_ics for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
