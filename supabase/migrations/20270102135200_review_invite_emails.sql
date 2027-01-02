-- Ask members on Cosurfing to review a place, by email.
--
-- Next to the invite link (/place/<slug>/invite/<user id>), a member who reviewed a place can pick
-- other members (the people they follow or who follow them first, anyone by name) and invite them
-- to review it too. Each invitee gets one email with a button straight to the review form.
--
-- * public.review_invites: one row per place, sender and invitee. It records the invite and is the
--   send queue (claimed by the contributor-emails function with claim_review_invite_emails, so
--   overlapping runs never send twice). A trigger starts a run right away; the 10-minute
--   cosurfing-contributor-emails cron picks up whatever is left.
-- * Email type 'review_invite' in the email settings, with its own unsubscribe link. Invitees who
--   turned it (or all emails) off are still recorded, the email is skipped.
-- * search_review_invitees(place, q): the sender's connections (or members by name) with whether
--   they already reviewed the place or were already invited by the sender.
-- * invite_to_review(place, users[]): only signed-in members with a live or pending review of the
--   published place. Never the sender, members who already reviewed the place or were already
--   invited by the sender for it. At most 20 invitees per place and sender, 50 per sender a day,
--   and 3 review invites per invitee a day from everyone together.
-- * Members who blocked each other (public.user_blocks) never see or invite each other; the reply
--   does not tell the sender about the block, and queued emails between them are skipped.

-- ---------------------------------------------------------------------------
-- Table
-- ---------------------------------------------------------------------------

create table if not exists public.review_invites (
  id uuid primary key default gen_random_uuid(),
  place_id uuid not null references public.places (id) on delete cascade,
  inviter_id uuid not null references auth.users (id) on delete cascade,
  invitee_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  sent_at timestamptz,
  skipped text,
  attempts integer not null default 0,
  last_error text,
  unique (place_id, inviter_id, invitee_id),
  check (inviter_id <> invitee_id)
);

create index if not exists review_invites_inviter_idx on public.review_invites (inviter_id, created_at);
create index if not exists review_invites_invitee_idx on public.review_invites (invitee_id, created_at);
create index if not exists review_invites_pending_idx
  on public.review_invites (created_at) where sent_at is null and skipped is null;

-- Only through the functions below.
alter table public.review_invites enable row level security;

-- ---------------------------------------------------------------------------
-- Email type 'review_invite' in the email settings
-- ---------------------------------------------------------------------------

alter table public.email_optouts drop constraint if exists email_optouts_kind_check;
alter table public.email_optouts
  add constraint email_optouts_kind_check
  check (kind in ('all', 'new_follower', 'trip_invite', 'review_invite', 'review_live', 'visit_prompt', 'impact_digest'));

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
  if p_kind not in ('all', 'new_follower', 'trip_invite', 'review_invite', 'review_live', 'visit_prompt', 'impact_digest') then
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
   cross join unnest(array['all', 'new_follower', 'trip_invite', 'review_invite', 'review_live', 'visit_prompt', 'impact_digest']) with ordinality as k(kind, ord)
   where pr.id = auth.uid()
   order by k.ord;
$$;

revoke all on function public.get_email_preferences() from public, anon;
grant execute on function public.get_email_preferences() to authenticated;

-- ---------------------------------------------------------------------------
-- Who may invite
-- ---------------------------------------------------------------------------

-- A live or pending review of a published place; hidden and rejected reviews do not count.
create or replace function public.can_invite_to_review(p_place uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_user is not null and exists (
    select 1
      from public.reviews r
      join public.places p on p.id = r.place_id
     where r.place_id = p_place and r.user_id = p_user
       and r.status in ('visible', 'pending')
       and p.status = 'published'
  );
$$;

revoke all on function public.can_invite_to_review(uuid, uuid) from public, anon, authenticated;

-- Whether either member blocked the other. Works before the user_blocks migration is in the
-- repository too: the call below is only parsed once the function exists.
create or replace function public.review_invite_blocked(p_a uuid, p_b uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if to_regprocedure('public.users_blocked(uuid, uuid)') is null then
    return false;
  end if;
  return public.users_blocked(p_a, p_b);
end;
$$;

revoke all on function public.review_invite_blocked(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Pick people
-- ---------------------------------------------------------------------------

-- Without a search term: the people the caller follows or who follow them. With two or more
-- characters: members by name, connections first. status: 'reviewed' (they reviewed the place),
-- 'invited' (the caller already invited them for it) or null.
create or replace function public.search_review_invitees(p_place uuid, p_q text default '', p_limit integer default 30)
returns table (id uuid, display_name text, avatar_path text, connected boolean, status text)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_term text := btrim(coalesce(p_q, ''));
begin
  if not public.can_invite_to_review(p_place, v_uid) then
    raise exception 'not_reviewed' using errcode = 'P0001';
  end if;
  return query
    with connections as (
      select f.followee_id as uid from public.follows f where f.follower_id = v_uid
      union
      select f.follower_id from public.follows f where f.followee_id = v_uid
    ),
    candidates as (
      select pr.id, coalesce(nullif(btrim(pr.display_name), ''), 'Cosurfer') as display_name, pr.avatar_path,
             pr.id in (select c.uid from connections c) as connected
        from public.profiles pr
       where pr.id <> v_uid
         and not public.review_invite_blocked(v_uid, pr.id)
         and (
           (v_term = '' and pr.id in (select c.uid from connections c))
           or (char_length(v_term) >= 2
               and pr.display_name ilike '%' || replace(replace(replace(v_term, '\', '\\'), '%', '\%'), '_', '\_') || '%')
         )
    )
    select c.id, c.display_name, c.avatar_path, c.connected,
           case
             when exists (select 1 from public.reviews r where r.place_id = p_place and r.user_id = c.id) then 'reviewed'
             when exists (select 1 from public.review_invites i
                           where i.place_id = p_place and i.inviter_id = v_uid and i.invitee_id = c.id) then 'invited'
           end
      from candidates c
     order by c.connected desc,
              (lower(c.display_name) like lower(v_term) || '%') desc,
              c.display_name, c.id
     limit least(greatest(coalesce(p_limit, 30), 1), 50);
end;
$$;

revoke all on function public.search_review_invitees(uuid, text, integer) from public, anon;
grant execute on function public.search_review_invitees(uuid, text, integer) to authenticated;

-- Invites members to review a place. Returns one row per requested member:
-- 'invited', 'already_invited', 'already_reviewed', 'invalid_user' (also for a block either way, so
-- the sender cannot tell), 'place_limit' (20 per place
-- reached), 'rate_limited' (50 a day reached) or 'recipient_limit' (they got 3 today already).
create or replace function public.invite_to_review(p_place uuid, p_users uuid[])
returns table (user_id uuid, result text)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_user uuid;
  v_result text;
  v_count integer;
begin
  if v_uid is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;
  if not public.can_invite_to_review(p_place, v_uid) then
    raise exception 'not_reviewed' using errcode = 'P0001';
  end if;
  if p_users is null or cardinality(p_users) = 0 then
    return;
  end if;
  if cardinality(p_users) > 20 then
    raise exception 'too_many_invitees' using errcode = 'P0001';
  end if;

  -- Concurrent calls of the same sender wait here, so the caps below cannot be raced.
  perform pg_advisory_xact_lock(hashtextextended('review_invite:' || v_uid::text, 0));

  select count(*) into v_count from public.review_invites i where i.place_id = p_place and i.inviter_id = v_uid;

  for v_user in select distinct u from unnest(p_users) u where u is not null loop
    if v_user = v_uid or not exists (select 1 from public.profiles pr where pr.id = v_user)
       or public.review_invite_blocked(v_uid, v_user) then
      v_result := 'invalid_user';
    elsif exists (select 1 from public.reviews r where r.place_id = p_place and r.user_id = v_user) then
      v_result := 'already_reviewed';
    elsif exists (select 1 from public.review_invites i
                   where i.place_id = p_place and i.inviter_id = v_uid and i.invitee_id = v_user) then
      v_result := 'already_invited';
    elsif v_count >= 20 then
      v_result := 'place_limit';
    elsif (select count(*) from public.review_invites i
            where i.invitee_id = v_user and i.created_at > now() - interval '1 day') >= 3 then
      v_result := 'recipient_limit';
    elsif not public.consume_rate_limit('review_invite:' || v_uid::text, 50, 86400) then
      v_result := 'rate_limited';
    else
      insert into public.review_invites (place_id, inviter_id, invitee_id) values (p_place, v_uid, v_user)
      on conflict do nothing;
      v_count := v_count + 1;
      v_result := 'invited';
    end if;
    user_id := v_user;
    result := v_result;
    return next;
  end loop;
end;
$$;

revoke all on function public.invite_to_review(uuid, uuid[]) from public, anon;
grant execute on function public.invite_to_review(uuid, uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- Send right away
-- ---------------------------------------------------------------------------

-- Starts a send run once per statement. pg_net sends the request after the transaction commits.
-- A missing vault secret must never block an invite; the cron sends it later then.
create or replace function public.kick_review_invite_emails()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  begin
    perform public.invoke_crawler('contributor-emails?only=review_invite');
  exception when others then
    null;
  end;
  return null;
end;
$$;

revoke all on function public.kick_review_invite_emails() from public, anon, authenticated;

drop trigger if exists review_invites_kick on public.review_invites;
create trigger review_invites_kick
  after insert on public.review_invites
  for each statement execute function public.kick_review_invite_emails();

-- For the contributor-emails function: skips invites that are no longer needed or turned off,
-- then claims up to p_limit emails for 10 minutes. A failed send releases its claim.
create or replace function public.claim_review_invite_emails(p_limit integer default 50)
returns table (
  id uuid,
  attempts integer,
  place_name text,
  place_slug text,
  city_name text,
  inviter_name text,
  inviter_avatar_path text,
  inviter_rating integer,
  user_id uuid,
  display_name text,
  email_token uuid
)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  update public.review_invites q set skipped = 'already_reviewed'
   where q.sent_at is null and q.skipped is null
     and exists (select 1 from public.reviews r where r.place_id = q.place_id and r.user_id = q.invitee_id);

  update public.review_invites q set skipped = 'place_gone'
   where q.sent_at is null and q.skipped is null
     and not exists (select 1 from public.places p where p.id = q.place_id and p.status = 'published');

  update public.review_invites q set skipped = 'inviter_review_gone'
   where q.sent_at is null and q.skipped is null
     and not public.can_invite_to_review(q.place_id, q.inviter_id);

  update public.review_invites q set skipped = 'blocked'
   where q.sent_at is null and q.skipped is null
     and public.review_invite_blocked(q.inviter_id, q.invitee_id);

  update public.review_invites q set skipped = 'unsubscribed'
   where q.sent_at is null and q.skipped is null
     and exists (select 1 from public.email_optouts o
                  where o.user_id = q.invitee_id and o.kind in ('review_invite', 'all'));

  update public.review_invites q set skipped = 'stale'
   where q.sent_at is null and q.skipped is null and q.created_at < now() - interval '7 days';

  return query
    with picked as (
      select q.id
        from public.review_invites q
       where q.sent_at is null and q.skipped is null and q.attempts < 5
         and (q.claimed_at is null or q.claimed_at < now() - interval '10 minutes')
       order by q.created_at
       limit least(greatest(coalesce(p_limit, 50), 1), 200)
       for update skip locked
    ),
    claimed as (
      update public.review_invites q
         set claimed_at = now(), attempts = q.attempts + 1
        from picked
       where q.id = picked.id
      returning q.*
    )
    select c.id, c.attempts,
           p.name, p.slug, ci.name,
           coalesce(nullif(btrim(ip.display_name), ''), 'A Cosurfer'), ip.avatar_path,
           (select r.rating from public.reviews r where r.place_id = c.place_id and r.user_id = c.inviter_id and r.status = 'visible'),
           c.invitee_id, coalesce(rp.display_name, ''), rp.email_token
      from claimed c
      join public.places p on p.id = c.place_id
      left join public.cities ci on ci.id = p.city_id
      left join public.profiles ip on ip.id = c.inviter_id
      left join public.profiles rp on rp.id = c.invitee_id;
end;
$$;

revoke all on function public.claim_review_invite_emails(integer) from public, anon, authenticated;
grant execute on function public.claim_review_invite_emails(integer) to service_role;

notify pgrst, 'reload schema';
