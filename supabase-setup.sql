-- Run this script once in the Supabase SQL Editor (https://supabase.com/dashboard)
-- Creates the shared table, backend edit password authentication, and expiring
-- edit sessions for LC Rack Layout multi-device synchronization.
--
-- layout_json stores racks, floors, assigned yarn codes (same code allowed on
-- multiple racks independently), optional per-floor label positions, and
-- independent draggable label instances:
--   layout_json.labels = [
--     { "id": "lbl-...", "code": "Y0120020", "note": "",
--       "rackId": "rack-01" | null, "floorId": "fl-..." | null,
--       "zone": "rack" | "floor", "x": number | null, "y": number | null }
--   ]
-- Existing rows without labels/codePositions remain fully backward compatible.

create extension if not exists pgcrypto;

create table if not exists public.warehouse_layouts (
  id text primary key,
  layout_json jsonb not null,
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  updated_by text not null default 'unknown'
);

-- Private table storing salted bcrypt password hashes for Edit Layout access.
-- RLS is enabled with no anon/authenticated policies so hashes are never readable from clients.
create table if not exists public.layout_edit_auth (
  layout_id text primary key,
  password_hash text not null,
  updated_at timestamptz not null default now()
);

alter table public.layout_edit_auth enable row level security;
revoke all on table public.layout_edit_auth from anon, authenticated;

-- Private table storing SHA-256 hashes of short-lived edit session tokens.
create table if not exists public.layout_edit_sessions (
  token_hash text primary key,
  layout_id text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

alter table public.layout_edit_sessions enable row level security;
revoke all on table public.layout_edit_sessions from anon, authenticated;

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

-- Grant read privilege on warehouse_layouts for View Mode.
-- Direct anon/authenticated INSERT/UPDATE is replaced by save_layout_with_session RPC below
-- so writes require a valid, non-expired backend edit session token.
grant usage on schema public to anon, authenticated;
grant select on table public.warehouse_layouts to anon, authenticated;
revoke insert, update, delete on table public.warehouse_layouts from anon, authenticated;

-- Enable Row Level Security
alter table public.warehouse_layouts enable row level security;

drop policy if exists "Allow read warehouse_layouts" on public.warehouse_layouts;
create policy "Allow read warehouse_layouts"
on public.warehouse_layouts
for select
using (true);

drop policy if exists "Allow insert warehouse_layouts" on public.warehouse_layouts;
drop policy if exists "Allow update warehouse_layouts" on public.warehouse_layouts;

-- Backend password verification RPC (uses bcrypt via pgcrypto).
-- Returns a short-lived session token (30 minutes) without exposing the password hash.
create or replace function public.verify_layout_edit_password(
  p_layout_id text,
  p_password text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_hash text;
  v_token text;
  v_expires timestamptz;
begin
  delete from public.layout_edit_sessions where expires_at <= now();

  if p_layout_id is null or length(trim(p_layout_id)) = 0 then
    return jsonb_build_object('ok', false, 'error', 'Invalid layout ID.');
  end if;

  if p_password is null or length(p_password) = 0 then
    return jsonb_build_object('ok', false, 'error', 'Please enter a password.');
  end if;

  select password_hash into v_hash
  from public.layout_edit_auth
  where layout_id = trim(p_layout_id);

  if v_hash is null then
    return jsonb_build_object(
      'ok', false,
      'error', 'No edit password is configured on the server for this layout yet.'
    );
  end if;

  if crypt(p_password, v_hash) <> v_hash then
    return jsonb_build_object('ok', false, 'error', 'Incorrect password.');
  end if;

  v_token := encode(gen_random_bytes(32), 'hex');
  v_expires := now() + interval '30 minutes';

  insert into public.layout_edit_sessions (token_hash, layout_id, expires_at)
  values (encode(digest(v_token, 'sha256'), 'hex'), trim(p_layout_id), v_expires);

  return jsonb_build_object(
    'ok', true,
    'token', v_token,
    'expires_at', v_expires
  );
end;
$$;

-- Optional helper for clients to verify whether a session token is still valid.
create or replace function public.check_layout_edit_session(
  p_layout_id text,
  p_token text
)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_valid boolean;
begin
  if p_layout_id is null or p_token is null or length(p_token) = 0 then
    return false;
  end if;

  select exists (
    select 1
    from public.layout_edit_sessions
    where layout_id = trim(p_layout_id)
      and token_hash = encode(digest(p_token, 'sha256'), 'hex')
      and expires_at > now()
  ) into v_valid;

  return coalesce(v_valid, false);
end;
$$;

-- Authenticated layout save RPC with optimistic concurrency control.
-- Rejects writes unless a valid, non-expired edit session token is provided.
create or replace function public.save_layout_with_session(
  p_layout_id text,
  p_token text,
  p_layout_json jsonb,
  p_expected_version integer,
  p_updated_by text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_authorized boolean;
  v_existing public.warehouse_layouts%rowtype;
  v_saved public.warehouse_layouts%rowtype;
begin
  select public.check_layout_edit_session(p_layout_id, p_token) into v_authorized;
  if not v_authorized then
    return jsonb_build_object(
      'status', 'unauthorized',
      'error', 'Edit session expired or invalid. Please re-enter the Edit Layout password.'
    );
  end if;

  if p_expected_version is null or p_expected_version < 1 then
    select * into v_existing
    from public.warehouse_layouts
    where id = trim(p_layout_id);

    if found then
      return jsonb_build_object(
        'status', 'conflict',
        'serverRow', to_jsonb(v_existing)
      );
    end if;

    insert into public.warehouse_layouts (id, layout_json, version, updated_by)
    values (trim(p_layout_id), p_layout_json, 1, coalesce(nullif(trim(p_updated_by), ''), 'unknown'))
    returning * into v_saved;

    return jsonb_build_object('status', 'saved', 'row', to_jsonb(v_saved));
  end if;

  update public.warehouse_layouts
  set layout_json = p_layout_json,
      version = p_expected_version + 1,
      updated_by = coalesce(nullif(trim(p_updated_by), ''), 'unknown')
  where id = trim(p_layout_id)
    and version = p_expected_version
  returning * into v_saved;

  if not found then
    select * into v_existing
    from public.warehouse_layouts
    where id = trim(p_layout_id);

    return jsonb_build_object(
      'status', 'conflict',
      'serverRow', case when v_existing.id is not null then to_jsonb(v_existing) else null end
    );
  end if;

  return jsonb_build_object('status', 'saved', 'row', to_jsonb(v_saved));
end;
$$;

revoke all on function public.verify_layout_edit_password(text, text) from public;
revoke all on function public.check_layout_edit_session(text, text) from public;
revoke all on function public.save_layout_with_session(text, text, jsonb, integer, text) from public;

grant execute on function public.verify_layout_edit_password(text, text) to anon, authenticated;
grant execute on function public.check_layout_edit_session(text, text) to anon, authenticated;
grant execute on function public.save_layout_with_session(text, text, jsonb, integer, text) to anon, authenticated;

-- Enable Realtime broadcasts for automatic multi-device sync
do $$
begin
  alter publication supabase_realtime add table public.warehouse_layouts;
exception
  when duplicate_object then null;
end;
$$;

-- ADMIN SETUP (run manually in Supabase SQL Editor with your chosen strong password):
-- Do NOT store plaintext passwords in application code or commit them to git.
--
-- insert into public.layout_edit_auth (layout_id, password_hash)
-- values ('lc-warehouse', crypt('REPLACE_WITH_STRONG_PASSWORD', gen_salt('bf', 10)))
-- on conflict (layout_id) do update
--   set password_hash = excluded.password_hash, updated_at = now();
