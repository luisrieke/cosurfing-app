-- Admin "New members" page: newest sign-ups with what they contributed, and one tap to make
-- someone a Local Guide. Granting always queues a guide_welcome email with a personal message
-- from the admin; it is sent right away and retried by cron until it goes out.

-- ---------------------------------------------------------------------------
-- guide_welcome email kind (service email, no opt-in needed)
-- ---------------------------------------------------------------------------

alter table public.contributor_emails drop constraint contributor_emails_kind_check;
alter table public.contributor_emails
  add constraint contributor_emails_kind_check
  check (kind in ('review_live', 'visit_prompt', 'impact_digest', 'guide_welcome'));

-- NOTE: replaces contributor_email_batch from 20261117221000_contributor_emails.sql; only
-- p_kinds is new, so a sender can be limited to some kinds (guide_welcome goes out while the
-- other contributor emails are still held back).
drop function if exists public.contributor_email_batch(integer);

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

  update public.contributor_emails e set skipped = 'already_reviewed'
   where e.kind = 'visit_prompt' and e.sent_at is null and e.skipped is null
     and exists (select 1 from public.reviews r where r.user_id = e.user_id and r.place_id = e.place_id);

  update public.contributor_emails e set skipped = 'stale'
   where e.kind = 'review_live' and e.sent_at is null and e.skipped is null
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
-- Member list
-- ---------------------------------------------------------------------------

create or replace function public.admin_get_members(p_limit integer default 200)
returns table (
  user_id uuid,
  email text,
  display_name text,
  avatar_path text,
  city_name text,
  joined_at timestamptz,
  last_sign_in_at timestamptz,
  points integer,
  points_pending integer,
  reviews integer,
  photos integer,
  guide text,
  guide_since timestamptz,
  guide_revoked boolean,
  welcome_status text,
  welcome_at timestamptz,
  welcome_error text
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'not allowed';
  end if;
  return query
    select u.id,
           u.email::text,
           pr.display_name,
           pr.avatar_path,
           c.name,
           u.created_at,
           u.last_sign_in_at,
           coalesce(pr.points, 0),
           coalesce(pr.points_pending, 0),
           (select count(*)::integer from public.reviews r where r.user_id = u.id and r.status in ('visible', 'pending')),
           (select count(*)::integer from public.place_photos ph where ph.uploaded_by = u.id and ph.status in ('approved', 'pending')),
           case when g.user_id is not null then 'manual' when coalesce(pr.is_guide, false) then 'earned' end,
           g.created_at,
           exists (select 1 from public.guide_revokes gr where gr.user_id = u.id),
           case
             when w.id is null then null
             when w.sent_at is not null then 'sent'
             when w.skipped is not null or w.attempts >= 5 then 'failed'
             else 'queued'
           end,
           coalesce(w.sent_at, w.created_at),
           coalesce(w.last_error, w.skipped)
      from auth.users u
      left join public.profiles pr on pr.id = u.id
      left join public.cities c on c.id = pr.home_city_id
      left join public.local_guides g on g.user_id = u.id
      left join lateral (
        select e.* from public.contributor_emails e
         where e.user_id = u.id and e.kind = 'guide_welcome'
         order by e.created_at desc
         limit 1
      ) w on true
     where not exists (select 1 from public.admin_users a where a.user_id = u.id)
     order by u.created_at desc
     limit least(greatest(p_limit, 1), 1000);
end;
$$;

revoke all on function public.admin_get_members(integer) from public, anon;
grant execute on function public.admin_get_members(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Grant and remove
-- ---------------------------------------------------------------------------

create or replace function public.admin_set_local_guide(p_user uuid, p_message text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_message text := btrim(coalesce(p_message, ''));
begin
  if not public.is_admin() then
    raise exception 'not allowed';
  end if;
  if char_length(v_message) < 3 or char_length(v_message) > 2000 then
    raise exception 'message_required';
  end if;
  if not exists (select 1 from public.profiles where id = p_user) then
    raise exception 'user not found';
  end if;

  insert into public.local_guides (user_id) values (p_user) on conflict (user_id) do nothing;
  delete from public.guide_revokes where user_id = p_user;
  -- Publishes whatever they still had waiting for review and sets profiles.is_guide.
  perform public.refresh_profile_stats(p_user);

  insert into public.contributor_emails (user_id, kind, payload)
  values (p_user, 'guide_welcome', jsonb_build_object('message', v_message));

  -- Send now; if this fails the cosurfing-guide-welcome cron picks it up.
  begin
    perform public.invoke_crawler('contributor-emails?only=guide_welcome');
  exception when others then
    null;
  end;
end;
$$;

revoke all on function public.admin_set_local_guide(uuid, text) from public, anon;
grant execute on function public.admin_set_local_guide(uuid, text) to authenticated;

-- Also stops an earned Local Guide status (guide_revokes); content already live stays live.
create or replace function public.admin_remove_local_guide(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'not allowed';
  end if;
  delete from public.local_guides where user_id = p_user;
  insert into public.guide_revokes (user_id) values (p_user) on conflict (user_id) do nothing;
  perform public.refresh_profile_stats(p_user);
end;
$$;

revoke all on function public.admin_remove_local_guide(uuid) from public, anon;
grant execute on function public.admin_remove_local_guide(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Retry welcome emails that did not go out right away
-- ---------------------------------------------------------------------------

select cron.schedule(
  'cosurfing-guide-welcome',
  '*/10 * * * *',
  $$select public.invoke_crawler('contributor-emails?only=guide_welcome')
     where exists (
       select 1 from public.contributor_emails
        where kind = 'guide_welcome' and sent_at is null and skipped is null and attempts < 5
     )$$
);

notify pgrst, 'reload schema';
