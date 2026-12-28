-- Run this script once in the Supabase SQL Editor (https://supabase.com/dashboard)
-- Creates the shared table for LC Rack Layout multi-device synchronization.

create table if not exists public.warehouse_layouts (
  id text primary key,
  layout_json jsonb not null,
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  updated_by text not null default 'unknown'
);

-- Keep updated_at current on every update
create or replace function public.set_warehouse_layout_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_warehouse_layouts_updated_at on public.warehouse_layouts;
create trigger trg_warehouse_layouts_updated_at
before update on public.warehouse_layouts
for each row execute function public.set_warehouse_layout_updated_at();

-- Grant Data API table privileges (required on newer Supabase projects)
grant usage on schema public to anon, authenticated;
grant select, insert, update on table public.warehouse_layouts to anon, authenticated;

-- Enable Row Level Security
alter table public.warehouse_layouts enable row level security;

-- Note: For production multi-user environments, tighten these policies to match
-- your organization's Supabase Auth setup (e.g. `to authenticated`).
drop policy if exists "Allow read warehouse_layouts" on public.warehouse_layouts;
create policy "Allow read warehouse_layouts"
on public.warehouse_layouts
for select
using (true);

drop policy if exists "Allow insert warehouse_layouts" on public.warehouse_layouts;
create policy "Allow insert warehouse_layouts"
on public.warehouse_layouts
for insert
with check (true);

drop policy if exists "Allow update warehouse_layouts" on public.warehouse_layouts;
create policy "Allow update warehouse_layouts"
on public.warehouse_layouts
for update
using (true)
with check (true);

-- Enable Realtime broadcasts for automatic multi-device sync
do $$
begin
  alter publication supabase_realtime add table public.warehouse_layouts;
exception
  when duplicate_object then null;
end;
$$;
