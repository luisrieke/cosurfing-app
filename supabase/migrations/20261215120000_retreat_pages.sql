-- Retreats get their own page (/retreat/<slug>) where members rate them and add details, like
-- places. Reviews can be about this edition (once it has started) or an earlier one, since most
-- retreats on the map are still to come. Reviews follow the place review rules: trusted authors
-- go live at once, everyone else waits for an admin. Details are structured community facts
-- (one value per member and key), summarised in the app. Keep keys in sync with src/lib/retreats.ts.

-- ---------------------------------------------------------------------------------------------
-- Slugs

alter table public.retreats
  add column slug text check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 100);

create or replace function public.retreat_slug_base(p_name text)
returns text
language sql
immutable
set search_path = public
as $$
  select left(trim(both '-' from regexp_replace(lower(extensions.unaccent(coalesce(p_name, ''))), '[^a-z0-9]+', '-', 'g')), 80);
$$;

-- New retreats get a slug from their name; the year and then a counter are added on a clash.
-- Renaming keeps the slug so shared links stay valid.
create or replace function public.retreats_set_slug()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_base text := coalesce(nullif(trim(both '-' from public.retreat_slug_base(new.name)), ''), 'retreat');
  v_year text := extract(year from new.starts_on)::int::text;
  v_slug text := v_base;
  v_n int := 2;
begin
  if new.slug is not null then
    return new;
  end if;
  if exists (select 1 from public.retreats where slug = v_slug and id <> new.id) and v_base !~ ('-' || v_year || '$') then
    v_base := v_base || '-' || v_year;
    v_slug := v_base;
  end if;
  while exists (select 1 from public.retreats where slug = v_slug and id <> new.id) loop
    v_slug := v_base || '-' || v_n;
    v_n := v_n + 1;
  end loop;
  new.slug := v_slug;
  return new;
end;
$$;

create trigger retreats_set_slug
  before insert or update on public.retreats
  for each row execute function public.retreats_set_slug();

-- Backfill in start order so the earliest edition keeps the plain name.
do $$
declare
  r record;
begin
  for r in select id from public.retreats where slug is null order by starts_on, created_at loop
    update public.retreats set slug = null where id = r.id;
  end loop;
end;
$$;

alter table public.retreats alter column slug set not null;
create unique index retreats_slug_idx on public.retreats (slug);

-- A retreat page stays readable after the retreat ends: that is when people review it. The map
-- still only loads retreats that have not ended (getCurrentRetreats filters on ends_on).
drop policy "anyone reads current retreats" on public.retreats;
create policy "anyone reads published retreats" on public.retreats
  for select to anon, authenticated
  using (published);

-- ---------------------------------------------------------------------------------------------
-- Reviews

create table public.retreat_reviews (
  id uuid primary key default gen_random_uuid(),
  retreat_id uuid not null references public.retreats (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- 'this': went to this edition; 'earlier': went to an earlier edition by the same organizer.
  attended text not null check (attended in ('this', 'earlier')),
  rating int not null check (rating between 1 and 5),
  body text check (body is null or char_length(body) between 1 and 2000),
  community_rating int check (community_rating between 1 and 5),
  organization_rating int check (organization_rating between 1 and 5),
  workspace_rating int check (workspace_rating between 1 and 5),
  accommodation_rating int check (accommodation_rating between 1 and 5),
  value_rating int check (value_rating between 1 and 5),
  status text not null default 'pending' check (status in ('visible', 'pending', 'hidden', 'rejected')),
  rights_accepted_at timestamptz,
  terms_version text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (retreat_id, user_id)
);

create index retreat_reviews_user_idx on public.retreat_reviews (user_id);
create index retreat_reviews_pending_idx on public.retreat_reviews (created_at) where status = 'pending';

create trigger retreat_reviews_updated_at
  before update on public.retreat_reviews
  for each row execute function public.set_updated_at();

-- Status is never taken from the client. Edits by members who are not trusted go back to the
-- queue, so a changed text is checked before it is shown again.
create or replace function public.retreat_reviews_moderate()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_starts date;
begin
  if tg_op = 'UPDATE' and public.is_admin() then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if old.status = 'hidden' then
      raise exception 'review_hidden' using errcode = 'P0001';
    end if;
    new.retreat_id := old.retreat_id;
    new.user_id := old.user_id;
  end if;

  if new.attended = 'this' then
    select starts_on into v_starts from public.retreats where id = new.retreat_id;
    -- One day of slack for time zones west of UTC.
    if v_starts is null or v_starts > current_date + 1 then
      raise exception 'retreat_not_started' using errcode = 'P0001';
    end if;
  end if;

  if public.is_trusted_author(new.user_id) then
    new.status := 'visible';
  elsif tg_op = 'INSERT' then
    new.status := 'pending';
  elsif new.rating is distinct from old.rating
     or new.body is distinct from old.body
     or new.attended is distinct from old.attended
     or new.community_rating is distinct from old.community_rating
     or new.organization_rating is distinct from old.organization_rating
     or new.workspace_rating is distinct from old.workspace_rating
     or new.accommodation_rating is distinct from old.accommodation_rating
     or new.value_rating is distinct from old.value_rating
  then
    new.status := 'pending';
  else
    new.status := old.status;
  end if;
  return new;
end;
$$;

create trigger retreat_reviews_moderate
  before insert or update on public.retreat_reviews
  for each row execute function public.retreat_reviews_moderate();

create trigger retreat_reviews_moderation_notice
  after update or delete on public.retreat_reviews
  for each row execute function public.moderation_notice_trigger('retreat_review');

alter table public.retreat_reviews enable row level security;

-- Members read their own rows directly; everyone else reads through get_retreat_reviews.
create policy "read own retreat reviews" on public.retreat_reviews
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

create policy "write own retreat review" on public.retreat_reviews
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.retreats r where r.id = retreat_id and r.published)
  );

create policy "update own retreat review" on public.retreat_reviews
  for update to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()))
  with check (user_id = (select auth.uid()) or (select public.is_admin()));

create policy "delete own retreat review" on public.retreat_reviews
  for delete to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

grant select, insert, update, delete on public.retreat_reviews to authenticated;

-- Visible reviews plus the caller's own. Like place reviews, visitors without an account see
-- the stars and the date only; texts, detail ratings and names are for members.
create or replace function public.get_retreat_reviews(p_retreat_id uuid)
returns table (
  id uuid,
  rating int,
  attended text,
  body text,
  has_body boolean,
  community_rating int,
  organization_rating int,
  workspace_rating int,
  accommodation_rating int,
  value_rating int,
  author_id uuid,
  author_name text,
  author_avatar_path text,
  author_points int,
  author_points_pending int,
  author_is_guide boolean,
  is_locked boolean,
  is_own boolean,
  status text,
  created_at timestamptz,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select r.id,
         r.rating,
         r.attended,
         case when auth.uid() is not null then r.body end,
         r.body is not null,
         case when auth.uid() is not null then r.community_rating end,
         case when auth.uid() is not null then r.organization_rating end,
         case when auth.uid() is not null then r.workspace_rating end,
         case when auth.uid() is not null then r.accommodation_rating end,
         case when auth.uid() is not null then r.value_rating end,
         case when auth.uid() is not null then r.user_id end,
         case when auth.uid() is not null then coalesce(pr.display_name, 'Cosurfer') end,
         case when auth.uid() is not null then pr.avatar_path end,
         case when auth.uid() is not null then pr.points end,
         case when auth.uid() is not null then pr.points_pending end,
         coalesce(pr.is_guide, false),
         auth.uid() is null,
         coalesce(r.user_id = auth.uid(), false),
         r.status,
         r.created_at,
         r.updated_at
    from public.retreat_reviews r
    join public.retreats t on t.id = r.retreat_id and (t.published or public.is_admin())
    left join public.profiles pr on pr.id = r.user_id
   where r.retreat_id = p_retreat_id
     and (r.status = 'visible' or r.user_id = auth.uid() or public.is_admin())
   order by (r.body is not null) desc, r.created_at desc;
$$;

revoke all on function public.get_retreat_reviews(uuid) from public;
grant execute on function public.get_retreat_reviews(uuid) to anon, authenticated;

-- Admin queue: pending first, then the newest.
create or replace function public.admin_get_retreat_reviews()
returns table (
  id uuid,
  retreat_id uuid,
  retreat_name text,
  retreat_slug text,
  user_id uuid,
  author_name text,
  rating int,
  attended text,
  body text,
  status text,
  created_at timestamptz,
  updated_at timestamptz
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
    select r.id, r.retreat_id, t.name, t.slug, r.user_id, coalesce(pr.display_name, 'Cosurfer'),
           r.rating, r.attended, r.body, r.status, r.created_at, r.updated_at
      from public.retreat_reviews r
      join public.retreats t on t.id = r.retreat_id
      left join public.profiles pr on pr.id = r.user_id
     order by (r.status = 'pending') desc, r.updated_at desc
     limit 300;
end;
$$;

revoke all on function public.admin_get_retreat_reviews() from public, anon;
grant execute on function public.admin_get_retreat_reviews() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Details

create table public.retreat_details (
  retreat_id uuid not null references public.retreats (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  key text not null,
  value jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (retreat_id, user_id, key),
  constraint retreat_details_value_check check (
    case key
      when 'accommodation' then value in ('"private_room"'::jsonb, '"shared_room"'::jsonb, '"not_included"'::jsonb)
      when 'workspace' then value in ('"dedicated"'::jsonb, '"shared"'::jsonb, '"none"'::jsonb)
      when 'wifi' then value in ('"fast"'::jsonb, '"ok"'::jsonb, '"slow"'::jsonb)
      when 'meals' then value in ('"all"'::jsonb, '"some"'::jsonb, '"none"'::jsonb)
      when 'group_size' then
        case when jsonb_typeof(value) = 'number' then (value #>> '{}')::numeric between 2 and 2000
                                                     and (value #>> '{}')::numeric = trunc((value #>> '{}')::numeric)
             else false end
      when 'price' then
        case when jsonb_typeof(value) = 'object' and jsonb_typeof(value -> 'amount') = 'number'
               then (value ->> 'amount')::numeric between 0 and 100000 and coalesce(value ->> 'currency', '') ~ '^[A-Z]{3}$'
             else false end
      else false
    end
  )
);

create index retreat_details_user_idx on public.retreat_details (user_id);

create trigger retreat_details_updated_at
  before update on public.retreat_details
  for each row execute function public.set_updated_at();

alter table public.retreat_details enable row level security;

create policy "read own retreat details" on public.retreat_details
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));
create policy "admins delete retreat details" on public.retreat_details
  for delete to authenticated
  using ((select public.is_admin()));

grant select, delete on public.retreat_details to authenticated;

create or replace function public.get_retreat_details(p_retreat_id uuid)
returns table (
  key text,
  value jsonb,
  author_name text,
  is_own boolean,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select d.key,
         d.value,
         case when auth.uid() is not null then coalesce(pr.display_name, 'Cosurfer') end,
         coalesce(d.user_id = auth.uid(), false),
         d.updated_at
    from public.retreat_details d
    join public.retreats t on t.id = d.retreat_id and (t.published or public.is_admin())
    left join public.profiles pr on pr.id = d.user_id
   where d.retreat_id = p_retreat_id
   order by d.updated_at desc;
$$;

-- Replaces the caller's details for a retreat: keys missing from p_details (or null) are removed.
create or replace function public.save_retreat_details(p_retreat_id uuid, p_details jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not signed in';
  end if;
  if jsonb_typeof(p_details) is distinct from 'object' then
    raise exception 'invalid details';
  end if;
  if not exists (select 1 from public.retreats where id = p_retreat_id and published) then
    raise exception 'retreat not found';
  end if;

  delete from public.retreat_details d
   where d.retreat_id = p_retreat_id
     and d.user_id = v_uid
     and coalesce(jsonb_typeof(p_details -> d.key), 'null') = 'null';

  insert into public.retreat_details (retreat_id, user_id, key, value)
  select p_retreat_id, v_uid, e.key, e.value
    from jsonb_each(p_details) e
   where jsonb_typeof(e.value) <> 'null'
  on conflict (retreat_id, user_id, key) do update
    set value = excluded.value
    where retreat_details.value is distinct from excluded.value;
end;
$$;

revoke all on function public.get_retreat_details(uuid) from public;
grant execute on function public.get_retreat_details(uuid) to anon, authenticated;
revoke all on function public.save_retreat_details(uuid, jsonb) from public, anon;
grant execute on function public.save_retreat_details(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Reports (Art. 16 DSA): retreat reviews can be reported like place reviews.

alter table public.content_reports drop constraint content_reports_target_type_check;
alter table public.content_reports add constraint content_reports_target_type_check
  check (target_type in ('review', 'photo', 'menu', 'offer', 'wifi_note', 'profile', 'retreat_review'));

create or replace function public.submit_content_report(p_target_type text, p_target_id uuid, p_reason text, p_body text, p_email text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := nullif(lower(trim(coalesce(p_email, ''))), '');
  v_place uuid;
  v_exists boolean;
  v_id uuid;
begin
  if v_uid is null and v_email is null then
    raise exception 'email_required' using errcode = 'P0001';
  end if;
  if not public.consume_rate_limit('content_report:' || coalesce(v_uid::text, v_email), 10, 3600) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;

  case p_target_type
    when 'review' then select true, place_id into v_exists, v_place from public.reviews where id = p_target_id;
    when 'photo' then select true, place_id into v_exists, v_place from public.place_photos where id = p_target_id;
    when 'menu' then select true, place_id into v_exists, v_place from public.place_menus where id = p_target_id;
    when 'offer' then select true, place_id into v_exists, v_place from public.place_offers where id = p_target_id;
    when 'wifi_note' then select true, place_id into v_exists, v_place from public.place_wifi_notes where id = p_target_id;
    when 'profile' then select true into v_exists from public.profiles where id = p_target_id;
    when 'retreat_review' then select true into v_exists from public.retreat_reviews where id = p_target_id;
    else raise exception 'invalid_target' using errcode = 'P0001';
  end case;
  if not coalesce(v_exists, false) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  insert into public.content_reports (target_type, target_id, place_id, reporter_id, reporter_email, reason, body)
  values (p_target_type, p_target_id, v_place, v_uid, case when v_uid is null then v_email end, p_reason, trim(p_body))
  returning id into v_id;

  insert into public.moderation_notices (kind, user_id, email, target_type, place_id, report_id)
  values ('report_received', v_uid, case when v_uid is null then v_email end, p_target_type, v_place, v_id);

  return v_id;
end;
$$;

create or replace function public.admin_get_content_reports()
returns table (
  id uuid, target_type text, target_id uuid, reason text, body text, status text, decision_reason text,
  decision_note text, decided_at timestamptz, created_at timestamptz, reporter_is_user boolean,
  place_name text, place_slug text, author_id uuid, author_name text, content_text text, content_image text,
  content_exists boolean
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
  select r.id, r.target_type, r.target_id, r.reason, r.body, r.status, r.decision_reason, r.decision_note,
         r.decided_at, r.created_at, r.reporter_id is not null,
         coalesce(p.name, t.retreat_name), p.slug,
         t.author_id, pr.display_name, t.content_text, t.content_image, t.author_id is not null
    from public.content_reports r
    left join public.places p on p.id = r.place_id
    left join lateral (
      select rv.user_id as author_id, rv.body as content_text, null::text as content_image, null::text as retreat_name
        from public.reviews rv where r.target_type = 'review' and rv.id = r.target_id
      union all
      select ph.uploaded_by, null, ph.preview_path, null
        from public.place_photos ph where r.target_type = 'photo' and ph.id = r.target_id
      union all
      select m.user_id, null, m.path, null
        from public.place_menus m where r.target_type = 'menu' and m.id = r.target_id
      union all
      select o.user_id, concat_ws(' · ', o.title, o.details, o.url, o.code), null, null
        from public.place_offers o where r.target_type = 'offer' and o.id = r.target_id
      union all
      select w.user_id, w.body, null, null
        from public.place_wifi_notes w where r.target_type = 'wifi_note' and w.id = r.target_id
      union all
      select pf.id, pf.display_name, pf.avatar_path, null
        from public.profiles pf where r.target_type = 'profile' and pf.id = r.target_id
      union all
      select rr.user_id, rr.body, null, rt.name
        from public.retreat_reviews rr
        join public.retreats rt on rt.id = rr.retreat_id
       where r.target_type = 'retreat_review' and rr.id = r.target_id
      limit 1
    ) t on true
    left join public.profiles pr on pr.id = t.author_id
   order by (r.status = 'open') desc, r.created_at desc
   limit 300;
end;
$$;

create or replace function public.admin_decide_content_report(p_report_id uuid, p_decision text, p_reason text default 'rules', p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.content_reports;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if not public.is_admin() then
    raise exception 'not allowed';
  end if;
  if p_decision not in ('remove', 'keep') or not public.moderation_reason_valid(p_reason) then
    raise exception 'invalid input';
  end if;
  select * into r from public.content_reports where id = p_report_id for update;
  if r.id is null then
    raise exception 'not found';
  end if;

  perform set_config('cosurfing.moderation_reason', p_reason, true);

  if p_decision = 'remove' then
    case r.target_type
      when 'review' then update public.reviews set status = 'hidden' where id = r.target_id;
      when 'photo' then update public.place_photos set status = 'rejected', rejected_reason = p_reason where id = r.target_id;
      when 'menu' then update public.place_menus set status = 'rejected' where id = r.target_id;
      when 'offer' then update public.place_offers set status = 'rejected' where id = r.target_id;
      when 'wifi_note' then delete from public.place_wifi_notes where id = r.target_id;
      when 'retreat_review' then update public.retreat_reviews set status = 'hidden' where id = r.target_id;
      when 'profile' then
        update public.profiles set display_name = null, avatar_path = null where id = r.target_id;
        insert into public.moderation_notices (kind, user_id, target_type, summary, action, reason, note, report_id)
        values ('decision', r.target_id, 'profile', null, 'profile_reset', p_reason, v_note, r.id);
    end case;
    -- Attach the admin's note to the statement of reasons the triggers just queued.
    update public.moderation_notices
       set note = coalesce(note, v_note), report_id = coalesce(report_id, r.id)
     where kind = 'decision' and sent_at is null and created_at = now();
  end if;

  update public.content_reports
     set status = case when p_decision = 'remove' then 'removed' else 'kept' end,
         decision_reason = p_reason,
         decision_note = v_note,
         decided_at = now()
   where id = r.id;

  if r.reporter_id is not null or r.reporter_email is not null then
    insert into public.moderation_notices (kind, user_id, email, target_type, place_id, action, reason, note, report_id)
    values ('report_result', r.reporter_id, r.reporter_email, r.target_type, r.place_id,
            case when p_decision = 'remove' then 'removed' else 'kept' end, p_reason, v_note, r.id);
  end if;
end;
$$;
