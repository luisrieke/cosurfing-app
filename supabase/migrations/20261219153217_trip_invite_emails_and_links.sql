-- Trip invites by email and invite links.
--
-- * Members invited onto a trip (invite_to_trip) get an email with a button to the trip page, where
--   they join or decline. Email type 'trip_invite', which they can turn off like the others.
-- * public.trip_email_invites: invites sent to an email address, e.g. a friend without an account.
--   The email carries a personal join link (/trip/join/<token>); whoever opens it, signs in and taps
--   "Join trip" is on the trip. Pending ones are listed to the trip owner and whoever sent them.
-- * public.trip_invite_links: one shareable link per trip (/trip/join/<token>). Everyone on the trip
--   can share it; the owner can replace it, which turns the old link off.
-- * public.trip_invite_emails: the send queue for both kinds of invite emails. The contributor-emails
--   function claims rows with claim_trip_invite_emails (so overlapping runs never send twice). A
--   trigger starts a run right away, the 10-minute cron picks up whatever is left.
-- * get_trip_invite(token): the trip behind a join link, for the join page and its link preview.
--   join_trip(token): joins (or accepts a pending invite). Joining through a link is the member's
--   own consent, so they are on the trip right away.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.trip_email_invites (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and char_length(email) between 3 and 254),
  token uuid not null unique default gen_random_uuid(),
  invited_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  accepted_by uuid references auth.users (id) on delete set null,
  accepted_at timestamptz
);

create unique index if not exists trip_email_invites_trip_email_idx on public.trip_email_invites (trip_id, email);
create index if not exists trip_email_invites_email_idx on public.trip_email_invites (email, created_at);

alter table public.trip_email_invites enable row level security;

create table if not exists public.trip_invite_links (
  trip_id uuid primary key references public.trips (id) on delete cascade,
  token uuid not null unique default gen_random_uuid(),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.trip_invite_links enable row level security;

-- One row per invite email. user_id is set for invites of members, email_invite_id for invites
-- sent to an address.
create table if not exists public.trip_invite_emails (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid references auth.users (id) on delete cascade,
  email_invite_id uuid references public.trip_email_invites (id) on delete cascade,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  sent_at timestamptz,
  skipped text,
  attempts integer not null default 0,
  last_error text,
  check ((user_id is null) <> (email_invite_id is null))
);

create unique index if not exists trip_invite_emails_member_once_idx
  on public.trip_invite_emails (trip_id, user_id) where user_id is not null;
create unique index if not exists trip_invite_emails_email_once_idx
  on public.trip_invite_emails (email_invite_id) where email_invite_id is not null;
create index if not exists trip_invite_emails_pending_idx
  on public.trip_invite_emails (created_at) where sent_at is null and skipped is null;

alter table public.trip_invite_emails enable row level security;

-- ---------------------------------------------------------------------------
-- Email type 'trip_invite' in the email settings
-- ---------------------------------------------------------------------------

alter table public.email_optouts drop constraint if exists email_optouts_kind_check;
alter table public.email_optouts
  add constraint email_optouts_kind_check
  check (kind in ('all', 'new_follower', 'trip_invite', 'review_live', 'visit_prompt', 'impact_digest'));

create or replace function public.apply_email_preference(p_user uuid, p_kind text, p_enabled boolean, p_source text default 'settings')
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_nudge_kinds constant text[] := array['visit_prompt', 'impact_digest'];
  v_nudges boolean;
begin
  if p_kind not in ('all', 'new_follower', 'trip_invite', 'review_live', 'visit_prompt', 'impact_digest') then
    raise exception 'invalid_kind' using errcode = 'P0001';
  end if;
  select pr.email_nudges into v_nudges from public.profiles pr where pr.id = p_user;
  if not found then
    return;
  end if;

  if p_kind = any (v_nudge_kinds) then
    if p_enabled then
      if not v_nudges then
        insert into public.email_optouts (user_id, kind, source)
        select p_user, k, 'settings' from unnest(v_nudge_kinds) k where k <> p_kind
        on conflict (user_id, kind) do nothing;
        update public.profiles set email_nudges = true where id = p_user;
      end if;
      delete from public.email_optouts where user_id = p_user and kind = p_kind;
    elsif v_nudges then
      insert into public.email_optouts (user_id, kind, source) values (p_user, p_kind, p_source)
      on conflict (user_id, kind) do nothing;
      if (select count(*) from public.email_optouts o where o.user_id = p_user and o.kind = any (v_nudge_kinds)) = array_length(v_nudge_kinds, 1) then
        update public.profiles set email_nudges = false where id = p_user;
        delete from public.email_optouts where user_id = p_user and kind = any (v_nudge_kinds);
      end if;
    end if;
    return;
  end if;

  if p_enabled then
    delete from public.email_optouts where user_id = p_user and kind = p_kind;
  else
    insert into public.email_optouts (user_id, kind, source) values (p_user, p_kind, p_source)
    on conflict (user_id, kind) do nothing;
  end if;
end;
$$;

revoke all on function public.apply_email_preference(uuid, text, boolean, text) from public, anon, authenticated;

create or replace function public.get_email_preferences()
returns table (kind text, enabled boolean)
language sql
stable
security definer
set search_path = public
as $$
  select k.kind,
         case when k.kind in ('visit_prompt', 'impact_digest') then coalesce(pr.email_nudges, false) else true end
           and not exists (select 1 from public.email_optouts o where o.user_id = pr.id and o.kind = k.kind)
    from public.profiles pr
   cross join unnest(array['all', 'new_follower', 'trip_invite', 'review_live', 'visit_prompt', 'impact_digest']) with ordinality as k(kind, ord)
   where pr.id = auth.uid()
   order by k.ord;
$$;

revoke all on function public.get_email_preferences() from public, anon;
grant execute on function public.get_email_preferences() to authenticated;

-- ---------------------------------------------------------------------------
-- Queue and send right away
-- ---------------------------------------------------------------------------

create or replace function public.queue_trip_member_invite_email()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'invited' and new.invited_by is not null then
    insert into public.trip_invite_emails (trip_id, user_id) values (new.trip_id, new.user_id)
    on conflict do nothing;
  end if;
  return null;
end;
$$;

revoke all on function public.queue_trip_member_invite_email() from public, anon, authenticated;

drop trigger if exists trip_members_invite_email on public.trip_members;
create trigger trip_members_invite_email
  after insert on public.trip_members
  for each row execute function public.queue_trip_member_invite_email();

create or replace function public.queue_trip_email_invite_email()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.trip_invite_emails (trip_id, email_invite_id) values (new.trip_id, new.id)
  on conflict do nothing;
  return null;
end;
$$;

revoke all on function public.queue_trip_email_invite_email() from public, anon, authenticated;

drop trigger if exists trip_email_invites_email on public.trip_email_invites;
create trigger trip_email_invites_email
  after insert on public.trip_email_invites
  for each row execute function public.queue_trip_email_invite_email();

-- Starts a send run once per statement. pg_net sends the request after the transaction commits.
-- A missing vault secret must never block an invite; the cron sends it later then.
create or replace function public.kick_trip_invite_emails()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  begin
    perform public.invoke_crawler('contributor-emails?only=trip_invite');
  exception when others then
    null;
  end;
  return null;
end;
$$;

revoke all on function public.kick_trip_invite_emails() from public, anon, authenticated;

drop trigger if exists trip_invite_emails_kick on public.trip_invite_emails;
create trigger trip_invite_emails_kick
  after insert on public.trip_invite_emails
  for each statement execute function public.kick_trip_invite_emails();

-- For the contributor-emails function: skips invites that are gone, answered or turned off, then
-- claims up to p_limit emails for 10 minutes. A failed send releases its claim (release_trip_invite_email).
create or replace function public.claim_trip_invite_emails(p_limit integer default 50)
returns table (
  id uuid,
  kind text,
  attempts integer,
  trip_id uuid,
  trip_name text,
  trip_region text,
  trip_country_name text,
  starts_on date,
  ends_on date,
  note text,
  inviter_name text,
  inviter_avatar_path text,
  user_id uuid,
  display_name text,
  email_token uuid,
  email text,
  join_token uuid
)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  update public.trip_invite_emails q set skipped = 'invite_gone'
   where q.sent_at is null and q.skipped is null and q.user_id is not null
     and not exists (select 1 from public.trip_members m
                      where m.trip_id = q.trip_id and m.user_id = q.user_id and m.status = 'invited');

  update public.trip_invite_emails q set skipped = 'invite_gone'
   where q.sent_at is null and q.skipped is null and q.email_invite_id is not null
     and exists (select 1 from public.trip_email_invites i where i.id = q.email_invite_id and i.accepted_by is not null);

  update public.trip_invite_emails q set skipped = 'unsubscribed'
   where q.sent_at is null and q.skipped is null and q.user_id is not null
     and exists (select 1 from public.email_optouts o
                  where o.user_id = q.user_id and o.kind in ('trip_invite', 'all'));

  update public.trip_invite_emails q set skipped = 'stale'
   where q.sent_at is null and q.skipped is null and q.created_at < now() - interval '7 days';

  return query
    with picked as (
      select q.id
        from public.trip_invite_emails q
       where q.sent_at is null and q.skipped is null and q.attempts < 5
         and (q.claimed_at is null or q.claimed_at < now() - interval '10 minutes')
       order by q.created_at
       limit least(greatest(coalesce(p_limit, 50), 1), 200)
       for update skip locked
    ),
    claimed as (
      update public.trip_invite_emails q
         set claimed_at = now(), attempts = q.attempts + 1
        from picked
       where q.id = picked.id
      returning q.*
    )
    select c.id,
           case when c.user_id is not null then 'member' else 'email' end,
           c.attempts,
           t.id, t.name, t.region, t.country_name, t.starts_on, t.ends_on, t.note,
           coalesce(ip.display_name, 'A Cosurfer'), ip.avatar_path,
           c.user_id, coalesce(rp.display_name, ''), rp.email_token,
           i.email, i.token
      from claimed c
      join public.trips t on t.id = c.trip_id
      left join public.trip_members m on m.trip_id = c.trip_id and m.user_id = c.user_id
      left join public.trip_email_invites i on i.id = c.email_invite_id
      left join public.profiles ip on ip.id = coalesce(m.invited_by, i.invited_by, t.user_id)
      left join public.profiles rp on rp.id = c.user_id;
end;
$$;

revoke all on function public.claim_trip_invite_emails(integer) from public, anon, authenticated;
grant execute on function public.claim_trip_invite_emails(integer) to service_role;

-- ---------------------------------------------------------------------------
-- Invite by email
-- ---------------------------------------------------------------------------

create or replace function public.invite_to_trip_by_email(p_trip uuid, p_email text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if v_uid is null or not public.is_trip_member(p_trip, v_uid) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if char_length(v_email) > 254 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'invalid_email' using errcode = 'P0001';
  end if;
  if exists (select 1 from auth.users u where u.id = v_uid and lower(u.email) = v_email) then
    raise exception 'own_email' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.trip_email_invites i where i.trip_id = p_trip and i.email = v_email) then
    return;
  end if;
  if (select count(*) from public.trip_members m where m.trip_id = p_trip)
     + (select count(*) from public.trip_email_invites i where i.trip_id = p_trip and i.accepted_by is null) >= 30 then
    raise exception 'too_many_trip_members' using errcode = 'P0001';
  end if;
  -- Emails go to addresses that may not belong to anyone on Cosurfing, so both senders and
  -- recipients are capped.
  if (select count(*) from public.trip_email_invites i where i.email = v_email and i.created_at > now() - interval '1 day') >= 3
     or not public.consume_rate_limit('trip_email_invite:' || v_uid::text, 20, 3600) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  insert into public.trip_email_invites (trip_id, email, invited_by) values (p_trip, v_email, v_uid)
  on conflict do nothing;
end;
$$;

revoke all on function public.invite_to_trip_by_email(uuid, text) from public, anon;
grant execute on function public.invite_to_trip_by_email(uuid, text) to authenticated;

-- Pending email invites of a trip, for its owner and whoever sent them.
create or replace function public.get_trip_email_invites(p_trip uuid)
returns table (id uuid, email text, invited_by uuid, created_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select i.id, i.email, i.invited_by, i.created_at
    from public.trip_email_invites i
    join public.trips t on t.id = i.trip_id
   where i.trip_id = p_trip
     and i.accepted_by is null
     and auth.uid() is not null
     and (t.user_id = auth.uid() or i.invited_by = auth.uid() or public.is_admin())
   order by i.created_at;
$$;

revoke all on function public.get_trip_email_invites(uuid) from public, anon;
grant execute on function public.get_trip_email_invites(uuid) to authenticated;

create or replace function public.cancel_trip_email_invite(p_invite uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.trip_email_invites i
   using public.trips t
   where i.id = p_invite and t.id = i.trip_id and i.accepted_by is null
     and auth.uid() is not null
     and (t.user_id = auth.uid() or i.invited_by = auth.uid() or public.is_admin());
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
end;
$$;

revoke all on function public.cancel_trip_email_invite(uuid) from public, anon;
grant execute on function public.cancel_trip_email_invite(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Invite link
-- ---------------------------------------------------------------------------

-- The trip's join link token, created the first time someone on the trip asks for it.
-- p_reset (owner only) replaces it, so the old link stops working.
create or replace function public.get_trip_invite_link(p_trip uuid, p_reset boolean default false)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_token uuid;
begin
  if v_uid is null or not public.is_trip_member(p_trip, v_uid) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if p_reset then
    if not exists (select 1 from public.trips t where t.id = p_trip and t.user_id = v_uid) then
      raise exception 'not_found' using errcode = 'P0001';
    end if;
    insert into public.trip_invite_links (trip_id, created_by) values (p_trip, v_uid)
    on conflict (trip_id) do update set token = gen_random_uuid(), created_by = v_uid, created_at = now()
    returning token into v_token;
    return v_token;
  end if;
  select l.token into v_token from public.trip_invite_links l where l.trip_id = p_trip;
  if v_token is null then
    insert into public.trip_invite_links (trip_id, created_by) values (p_trip, v_uid)
    on conflict (trip_id) do nothing;
    select l.token into v_token from public.trip_invite_links l where l.trip_id = p_trip;
  end if;
  return v_token;
end;
$$;

revoke all on function public.get_trip_invite_link(uuid, boolean) from public, anon;
grant execute on function public.get_trip_invite_link(uuid, boolean) to authenticated;

-- The trip behind a join link (the trip's link or a personal email invite), for the join page and
-- link previews. Anyone with the link sees where and when the trip is and who is going.
-- viewer_status: 'owner' | 'accepted' | 'invited' | null. used: an email invite someone else
-- already joined with.
create or replace function public.get_trip_invite(p_token uuid)
returns table (
  trip_id uuid,
  name text,
  region text,
  country_code text,
  country_name text,
  starts_on date,
  ends_on date,
  note text,
  owner_id uuid,
  owner_name text,
  owner_avatar_path text,
  inviter_name text,
  inviter_avatar_path text,
  member_count integer,
  via text,
  viewer_status text,
  used boolean
)
language sql
stable
security definer
set search_path = public
as $$
  with hit as (
    select l.trip_id, 'link'::text as via, null::uuid as invited_by, null::uuid as accepted_by
      from public.trip_invite_links l
     where l.token = p_token
    union all
    select i.trip_id, 'email', i.invited_by, i.accepted_by
      from public.trip_email_invites i
     where i.token = p_token
  )
  select t.id, t.name, t.region, t.country_code, t.country_name, t.starts_on, t.ends_on, t.note,
         t.user_id, coalesce(op.display_name, 'Cosurfer'), op.avatar_path,
         coalesce(ip.display_name, op.display_name, 'Cosurfer'), coalesce(ip.avatar_path, op.avatar_path),
         1 + (select count(*)::integer from public.trip_members m where m.trip_id = t.id and m.status = 'accepted'),
         h.via,
         case when auth.uid() is null then null
              when t.user_id = auth.uid() then 'owner'
              else (select m.status from public.trip_members m where m.trip_id = t.id and m.user_id = auth.uid()) end,
         h.accepted_by is not null and h.accepted_by is distinct from auth.uid()
    from hit h
    join public.trips t on t.id = h.trip_id
    left join public.profiles op on op.id = t.user_id
    left join public.profiles ip on ip.id = h.invited_by
   limit 1;
$$;

revoke all on function public.get_trip_invite(uuid) from public;
grant execute on function public.get_trip_invite(uuid) to anon, authenticated;

-- Joins the trip behind a join link and returns its id. A pending invite of the member is accepted.
create or replace function public.join_trip(p_token uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_trip uuid;
  v_owner uuid;
  v_invite public.trip_email_invites%rowtype;
  v_invited_by uuid;
  v_status text;
begin
  if v_uid is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;
  select l.trip_id, l.created_by into v_trip, v_invited_by from public.trip_invite_links l where l.token = p_token;
  if v_trip is null then
    select * into v_invite from public.trip_email_invites i where i.token = p_token for update;
    if v_invite.id is null then
      raise exception 'not_found' using errcode = 'P0001';
    end if;
    v_trip := v_invite.trip_id;
    v_invited_by := v_invite.invited_by;
    if v_invite.accepted_by is not null and v_invite.accepted_by <> v_uid and not public.is_trip_member(v_trip, v_uid) then
      raise exception 'invite_used' using errcode = 'P0001';
    end if;
  end if;

  select t.user_id into v_owner from public.trips t where t.id = v_trip;
  if v_owner is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_owner = v_uid then
    return v_trip;
  end if;

  select m.status into v_status from public.trip_members m where m.trip_id = v_trip and m.user_id = v_uid;
  if v_status = 'invited' then
    update public.trip_members m set status = 'accepted', accepted_at = now()
     where m.trip_id = v_trip and m.user_id = v_uid;
  elsif v_status is null then
    if (select count(*) from public.trip_members m where m.trip_id = v_trip) >= 30 then
      raise exception 'too_many_trip_members' using errcode = 'P0001';
    end if;
    if not public.consume_rate_limit('trip_join:' || v_uid::text, 30, 3600) then
      raise exception 'rate_limited' using errcode = 'P0001';
    end if;
    insert into public.trip_members (trip_id, user_id, invited_by, status, accepted_at)
    values (v_trip, v_uid, case when v_invited_by = v_uid then null else v_invited_by end, 'accepted', now())
    on conflict (trip_id, user_id) do update set status = 'accepted', accepted_at = coalesce(trip_members.accepted_at, now());
  end if;

  if v_invite.id is not null and v_invite.accepted_by is null then
    update public.trip_email_invites i set accepted_by = v_uid, accepted_at = now() where i.id = v_invite.id;
  end if;
  return v_trip;
end;
$$;

revoke all on function public.join_trip(uuid) from public, anon;
grant execute on function public.join_trip(uuid) to authenticated;

notify pgrst, 'reload schema';
