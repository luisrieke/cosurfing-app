-- Personal keys for the Cosurfing MCP server (supabase/functions/mcp). A member creates a key under
-- Account → AI assistants and pastes it into their AI app; it gives that app access to their saved
-- places and trips. Only a SHA-256 hash is stored, the key itself is returned once on creation.

create table public.mcp_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  key_hash text not null unique,
  -- Last four characters, so members can tell their keys apart.
  hint text not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

create index mcp_keys_user_id_idx on public.mcp_keys (user_id);

alter table public.mcp_keys enable row level security;

-- Members list and revoke their own keys; the hash is not readable and keys are only made by the RPC.
revoke all on public.mcp_keys from anon, authenticated;
grant select (id, user_id, name, hint, created_at, last_used_at) on public.mcp_keys to authenticated;
grant delete on public.mcp_keys to authenticated;

create policy "read own mcp keys" on public.mcp_keys
  for select to authenticated using (user_id = (select auth.uid()));
create policy "revoke own mcp keys" on public.mcp_keys
  for delete to authenticated using (user_id = (select auth.uid()));

create or replace function public.create_mcp_key(p_name text)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  me uuid := auth.uid();
  new_key text := 'cosurfing_' || encode(extensions.gen_random_bytes(32), 'hex');
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  -- One creation at a time per member, so the limit below holds.
  perform pg_advisory_xact_lock(hashtextextended('mcp_keys:' || me::text, 0));
  if (select count(*) from public.mcp_keys k where k.user_id = me) >= 10 then
    raise exception 'too_many_keys' using errcode = 'P0001';
  end if;
  insert into public.mcp_keys (user_id, name, key_hash, hint)
  values (me,
          coalesce(nullif(left(btrim(p_name), 40), ''), 'AI assistant'),
          encode(sha256(convert_to(new_key, 'UTF8')), 'hex'),
          right(new_key, 4));
  return new_key;
end;
$$;

revoke all on function public.create_mcp_key(text) from public, anon;
grant execute on function public.create_mcp_key(text) to authenticated;
