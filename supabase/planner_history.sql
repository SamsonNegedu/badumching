-- Earlier versions of a planner, so the MCP server's undo_last survives restarts.
-- Run once in the Supabase SQL editor, after schema.sql.
create table if not exists public.planner_history (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  tool       text not null,
  summary    text not null,
  before     jsonb not null,
  after      jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists planner_history_user on public.planner_history (user_id, id desc);

alter table public.planner_history enable row level security;

-- Each user reads and writes only their own versions, as with planners.
create policy "planner_history: own rows" on public.planner_history
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
