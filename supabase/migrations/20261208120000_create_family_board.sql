-- Personal /f family planner. Row 'items' = library, row 'week' = current week.
-- Accessed only via the service role from /api/f (RLS on, no policies).
create table if not exists public.family_board (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.family_board enable row level security;
