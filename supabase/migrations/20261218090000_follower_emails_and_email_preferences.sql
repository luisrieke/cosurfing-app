-- "X started following you" emails and per-type email preferences.
--
-- * contributor_emails gets the kind 'new_follower' (payload: follower_id), queued by a trigger on
--   public.follows. One email per follower and member, ever, so unfollowing and following again
--   does not send it twice. Follows made before this migration are queued once as a backfill.
-- * public.email_optouts: the email types a member turned off, from the hidden settings page
--   (/account/emails) or from the unsubscribe link of that type in an email. 'all' pauses every
--   email type listed there. visit_prompt and impact_digest stay opt-in through profiles.email_nudges.
-- * contributor_email_batch skips emails of a type the member turned off and follower emails for
--   follows that were undone before sending.
-- * email_unsubscribe(token, kind): the per-type unsubscribe link and one-click header.

-- ---------------------------------------------------------------------------
-- New kind
-- ---------------------------------------------------------------------------

alter table public.contributor_emails drop constraint if exists contributor_emails_kind_check;
alter table public.contributor_emails
  add constraint contributor_emails_kind_check
  check (kind in ('review_live', 'visit_prompt', 'impact_digest', 'guide_welcome', 'new_follower'));

create unique index if not exists contributor_emails_new_follower_once_idx
  on public.contributor_emails (user_id, (payload ->> 'follower_id'))
  where kind = 'new_follower';

-- ---------------------------------------------------------------------------
-- Opt-outs per type
-- ---------------------------------------------------------------------------

create table if not exists public.email_optouts (
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('all', 'new_follower', 'review_live', 'visit_prompt', 'impact_digest')),
  source text not null default 'settings' check (source in ('settings', 'email')),
  created_at timestamptz not null default now(),
  primary key (user_id, kind)
);

alter table public.email_optouts enable row level security;

drop policy if exists "read own email optouts" on public.email_optouts;
create policy "read own email optouts" on public.email_optouts
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

grant select on public.email_optouts to authenticated;

-- Turns one email type on or off for a member. The opt-in types (visit_prompt, impact_digest)
-- also need profiles.email_nudges: turning one on gives that consent without switching on the
-- other, turning the last one off withdraws it.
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
  if p_kind not in ('all', 'new_follower', 'review_live', 'visit_prompt', 'impact_digest') then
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

-- The signed-in member's email types and whether each is on. 'all' is on unless emails are paused.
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
   cross join unnest(array['all', 'new_follower', 'review_live', 'visit_prompt', 'impact_digest']) with ordinality as k(kind, ord)
   where pr.id = auth.uid()
   order by k.ord;
$$;

create or replace function public.set_email_preference(p_kind text, p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;
  perform public.apply_email_preference(auth.uid(), p_kind, p_enabled, 'settings');
end;
$$;

revoke all on function public.get_email_preferences() from public, anon;
revoke all on function public.set_email_preference(text, boolean) from public, anon;
grant execute on function public.get_email_preferences() to authenticated;
grant execute on function public.set_email_preference(text, boolean) to authenticated;

-- Unsubscribe link of one email type. Returns whether the token was valid.
create or replace function public.email_unsubscribe(p_token uuid, p_kind text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
begin
  select pr.id into v_user from public.profiles pr where pr.email_token = p_token;
  if v_user is null then
    return false;
  end if;
  perform public.apply_email_preference(v_user, p_kind, false, 'email');
  return true;
end;
$$;

revoke all on function public.email_unsubscribe(uuid, text) from public, anon, authenticated;
grant execute on function public.email_unsubscribe(uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- Queue follower emails
-- ---------------------------------------------------------------------------

create or replace function public.queue_new_follower_email()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- A short delay lets quick unfollows cancel the email and bundles several follows into one.
  insert into public.contributor_emails (user_id, kind, payload, send_after)
  values (new.followee_id, 'new_follower', jsonb_build_object('follower_id', new.follower_id), now() + interval '5 minutes')
  on conflict do nothing;
  return null;
end;
$$;

revoke all on function public.queue_new_follower_email() from public, anon, authenticated;

drop trigger if exists follows_new_follower_email on public.follows;
create trigger follows_new_follower_email
  after insert on public.follows
  for each row execute function public.queue_new_follower_email();

-- ---------------------------------------------------------------------------
-- Batch: respect opt-outs and undone follows
-- ---------------------------------------------------------------------------

create or replace function public.contributor_email_batch(p_limit integer default 50, p_kinds text[] default null)
returns table (
  id uuid,
  kind text,
  user_id uuid,
  place_id uuid,
  place_name text,
  place_slug text,
  city_id uuid,
  city_name text,
  city_slug text,
  display_name text,
  email_token uuid,
  payload jsonb,
  attempts integer
)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  update public.contributor_emails e set skipped = 'no_consent'
    from public.profiles pr
   where pr.id = e.user_id and e.kind in ('visit_prompt', 'impact_digest')
     and e.sent_at is null and e.skipped is null and not pr.email_nudges;

  update public.contributor_emails e set skipped = 'unsubscribed'
   where e.kind <> 'guide_welcome' and e.sent_at is null and e.skipped is null
     and exists (
       select 1 from public.email_optouts o
        where o.user_id = e.user_id and (o.kind = e.kind or o.kind = 'all')
     );

  update public.contributor_emails e set skipped = 'unfollowed'
   where e.kind = 'new_follower' and e.sent_at is null and e.skipped is null
     and not exists (
       select 1 from public.follows f
        where f.followee_id = e.user_id and f.follower_id::text = e.payload ->> 'follower_id'
     );

  update public.contributor_emails e set skipped = 'already_reviewed'
   where e.kind = 'visit_prompt' and e.sent_at is null and e.skipped is null
     and exists (select 1 from public.reviews r where r.user_id = e.user_id and r.place_id = e.place_id);

  update public.contributor_emails e set skipped = 'stale'
   where e.kind in ('review_live', 'new_follower') and e.sent_at is null and e.skipped is null
     and e.created_at < now() - interval '7 days';

  update public.contributor_emails e set skipped = 'place_gone'
   where e.place_id is not null and e.sent_at is null and e.skipped is null
     and not exists (select 1 from public.places p where p.id = e.place_id and p.status = 'published');

  -- At most one "How was X?" every 3 days per person.
  update public.contributor_emails e
     set send_after = l.last_sent + interval '3 days'
    from (
      select c.user_id, max(c.sent_at) as last_sent
        from public.contributor_emails c
       where c.kind = 'visit_prompt' and c.sent_at > now() - interval '3 days'
       group by c.user_id
    ) l
   where e.user_id = l.user_id and e.kind = 'visit_prompt'
     and e.sent_at is null and e.skipped is null and e.send_after < l.last_sent + interval '3 days';

  with ranked as (
    select c.id, row_number() over (partition by c.user_id order by c.send_after, c.created_at) as rn
      from public.contributor_emails c
     where c.kind = 'visit_prompt' and c.sent_at is null and c.skipped is null and c.send_after <= now()
  )
  update public.contributor_emails e
     set send_after = now() + interval '3 days'
    from ranked
   where e.id = ranked.id and ranked.rn > 1;

  return query
    select e.id, e.kind, e.user_id, e.place_id,
           p.name, p.slug,
           coalesce(p.city_id, pr.home_city_id),
           c.name, c.slug,
           coalesce(pr.display_name, ''),
           pr.email_token,
           e.payload,
           e.attempts
      from public.contributor_emails e
      join public.profiles pr on pr.id = e.user_id
      left join public.places p on p.id = e.place_id
      left join public.cities c on c.id = coalesce(p.city_id, pr.home_city_id)
     where e.sent_at is null and e.skipped is null and e.attempts < 5 and e.send_after <= now()
       and (p_kinds is null or e.kind = any (p_kinds))
     order by e.send_after
     limit least(greatest(p_limit, 1), 200);
end;
$$;

revoke all on function public.contributor_email_batch(integer, text[]) from public, anon, authenticated;
grant execute on function public.contributor_email_batch(integer, text[]) to service_role;

-- ---------------------------------------------------------------------------
-- Backfill: everyone who already has followers gets one email about them
-- ---------------------------------------------------------------------------

insert into public.contributor_emails (user_id, kind, payload)
select f.followee_id, 'new_follower', jsonb_build_object('follower_id', f.follower_id)
  from public.follows f
 order by f.created_at
on conflict do nothing;

notify pgrst, 'reload schema';
