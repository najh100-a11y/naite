-- 나이테 위젯(이미 적용됨). 앱이 앞으로 8일 치 요약을 올리고, 위젯은 열쇠로 그 요약만 읽는다.
create table public.planner_widget (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  key_hash text not null unique,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.planner_widget enable row level security;
create policy planner_widget_own on public.planner_widget for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create or replace function public.planner_widget_get(p_key text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('updated_at', w.updated_at, 'payload', w.payload)
  from public.planner_widget w
  where char_length(p_key) >= 32
    and w.key_hash = encode(extensions.digest(convert_to(p_key, 'UTF8'), 'sha256'), 'hex')
$$;
revoke all on function public.planner_widget_get(text) from public;
grant execute on function public.planner_widget_get(text) to anon, authenticated;
