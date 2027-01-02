-- Members can block each other (App Store guideline 1.2, Google Play user-generated content policy).
--
-- What a block does:
--   * The blocker no longer sees the blocked member's posts, comments, reviews, photos, tips and check-ins.
--   * Neither of them follows the other any more, and open trip invites between them are dropped.
--   * Neither of them can follow, like, repost, comment on or invite the other (trigger below).
-- The blocked member is not told. Admins see who gets blocked and reported in /admin/safety.

create table public.user_blocks (
  blocker_id uuid not null references auth.users (id) on delete cascade,
  blocked_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index user_blocks_blocked_idx on public.user_blocks (blocked_id);

alter table public.user_blocks enable row level security;
-- Written only through set_user_block(). A blocked member must not be able to see who blocked them.
revoke all on public.user_blocks from anon, authenticated;
grant select on public.user_blocks to authenticated;
create policy "read own blocks" on public.user_blocks
  for select to authenticated
  using (blocker_id = (select auth.uid()) or (select public.is_admin()));

-- True when either of the two blocked the other. Internal: it would tell people who blocked them.
create function public.users_blocked(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.user_blocks b
     where (b.blocker_id = p_a and b.blocked_id = p_b)
        or (b.blocker_id = p_b and b.blocked_id = p_a)
  );
$$;
revoke all on function public.users_blocked(uuid, uuid) from public, anon, authenticated;

create function public.set_user_block(p_user uuid, p_blocked boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;
  if p_user is null or p_user = v_uid then
    raise exception 'invalid_user' using errcode = 'P0001';
  end if;
  if not coalesce(p_blocked, false) then
    delete from public.user_blocks b where b.blocker_id = v_uid and b.blocked_id = p_user;
    return false;
  end if;
  if not exists (select 1 from public.profiles pr where pr.id = p_user) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if not public.consume_rate_limit('user_block:' || v_uid::text, 100, 3600) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  insert into public.user_blocks (blocker_id, blocked_id) values (v_uid, p_user) on conflict do nothing;
  delete from public.follows f
   where (f.follower_id = v_uid and f.followee_id = p_user)
      or (f.follower_id = p_user and f.followee_id = v_uid);
  delete from public.trip_members m
   where m.status = 'invited'
     and ((m.invited_by = v_uid and m.user_id = p_user) or (m.invited_by = p_user and m.user_id = v_uid));
  return true;
end;
$$;
revoke all on function public.set_user_block(uuid, boolean) from public, anon;
grant execute on function public.set_user_block(uuid, boolean) to authenticated;

create function public.get_my_blocks()
returns table (id uuid, display_name text, avatar_path text, blocked_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select b.blocked_id, coalesce(pr.display_name, 'Cosurfer'), pr.avatar_path, b.created_at
    from public.user_blocks b
    left join public.profiles pr on pr.id = b.blocked_id
   where b.blocker_id = auth.uid()
   order by b.created_at desc;
$$;
revoke all on function public.get_my_blocks() from public, anon;
grant execute on function public.get_my_blocks() to authenticated;

-- One guard for every way two members interact, whichever function writes the row.
create function public.prevent_blocked_interaction()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid;
  v_other uuid;
begin
  case tg_table_name
    when 'follows' then
      v_actor := new.follower_id;
      v_other := new.followee_id;
    when 'trip_members' then
      v_actor := new.invited_by;
      v_other := new.user_id;
    when 'photo_likes' then
      v_actor := new.user_id;
      select ph.uploaded_by into v_other from public.place_photos ph where ph.id = new.photo_id;
    else -- post_likes, post_reposts, post_comments
      v_actor := new.user_id;
      v_other := new.author_id;
  end case;
  if v_actor is not null and v_other is not null and public.users_blocked(v_actor, v_other) then
    raise exception 'blocked' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.prevent_blocked_interaction() from public, anon, authenticated;

create trigger follows_not_blocked before insert on public.follows
  for each row execute function public.prevent_blocked_interaction();
create trigger post_likes_not_blocked before insert on public.post_likes
  for each row execute function public.prevent_blocked_interaction();
create trigger post_reposts_not_blocked before insert on public.post_reposts
  for each row execute function public.prevent_blocked_interaction();
create trigger photo_likes_not_blocked before insert on public.photo_likes
  for each row execute function public.prevent_blocked_interaction();
create trigger post_comments_not_blocked before insert on public.post_comments
  for each row execute function public.prevent_blocked_interaction();
create trigger trip_members_not_blocked before insert on public.trip_members
  for each row execute function public.prevent_blocked_interaction();

-- Reports remember whose content was reported: the content itself may be gone after the decision.
alter table public.content_reports add column author_id uuid references auth.users (id) on delete set null;
create index content_reports_author_idx on public.content_reports (author_id);

create function public.content_report_set_author()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.author_id := case new.target_type
    when 'review' then (select x.user_id from public.reviews x where x.id = new.target_id)
    when 'photo' then (select x.uploaded_by from public.place_photos x where x.id = new.target_id)
    when 'menu' then (select x.user_id from public.place_menus x where x.id = new.target_id)
    when 'offer' then (select x.user_id from public.place_offers x where x.id = new.target_id)
    when 'wifi_note' then (select x.user_id from public.place_wifi_notes x where x.id = new.target_id)
    when 'profile' then new.target_id
    when 'retreat_review' then (select x.user_id from public.retreat_reviews x where x.id = new.target_id)
    when 'collection' then (select x.user_id from public.collections x where x.id = new.target_id)
    when 'comment' then (select x.user_id from public.post_comments x where x.id = new.target_id)
  end;
  return new;
end;
$$;
revoke all on function public.content_report_set_author() from public, anon, authenticated;
create trigger content_reports_set_author before insert on public.content_reports
  for each row execute function public.content_report_set_author();

-- Admin → Blocks and reports. p_days null means all time. Lifted blocks are deleted, so they do not count.
create function public.admin_get_safety_stats(p_days integer default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_since timestamptz := case when p_days is null then '-infinity'::timestamptz else now() - make_interval(days => p_days) end;
begin
  if not public.is_admin() then
    raise exception 'not allowed';
  end if;
  return (
    with b as (
      select * from public.user_blocks where created_at >= v_since
    ),
    r as (
      select * from public.content_reports where created_at >= v_since
    ),
    tally as (
      select blocked_id as user_id, 1 as blocks_received, 0 as reports_received, 0 as reports_upheld,
             0 as blocks_made, 0 as reports_made, 0 as reports_made_upheld from b
      union all
      select blocker_id, 0, 0, 0, 1, 0, 0 from b
      union all
      select author_id, 0, 1, (status = 'removed')::integer, 0, 0, 0 from r where author_id is not null
      union all
      select reporter_id, 0, 0, 0, 0, 1, (status = 'removed')::integer from r where reporter_id is not null
    ),
    members as (
      select t.user_id,
             coalesce(pr.display_name, 'Cosurfer') as display_name,
             pr.avatar_path,
             u.email::text as email,
             sum(t.blocks_received)::integer as blocks_received,
             sum(t.reports_received)::integer as reports_received,
             sum(t.reports_upheld)::integer as reports_upheld,
             sum(t.blocks_made)::integer as blocks_made,
             sum(t.reports_made)::integer as reports_made,
             sum(t.reports_made_upheld)::integer as reports_made_upheld
        from tally t
        join auth.users u on u.id = t.user_id
        left join public.profiles pr on pr.id = t.user_id
       group by t.user_id, pr.display_name, pr.avatar_path, u.email
    ),
    events as (
      select 'block' as kind, b.created_at, b.blocker_id as actor_id, b.blocked_id as target_id,
             null::text as target_type, null::text as reason, null::text as status
        from b
      union all
      select 'report', r.created_at, r.reporter_id, r.author_id, r.target_type, r.reason, r.status
        from r
       order by 2 desc
       limit 100
    )
    select jsonb_build_object(
      'blocks', (select count(*) from b),
      'reports', (select count(*) from r),
      'reports_open', (select count(*) from r where status = 'open'),
      'reports_removed', (select count(*) from r where status = 'removed'),
      'reports_kept', (select count(*) from r where status = 'kept'),
      'reports_by_guests', (select count(*) from r where reporter_id is null),
      'members', coalesce((select jsonb_agg(to_jsonb(m)) from members m), '[]'::jsonb),
      'events', coalesce((
        select jsonb_agg(to_jsonb(e) || jsonb_build_object(
                 'actor_name', case when e.actor_id is not null then coalesce(pa.display_name, 'Cosurfer') end,
                 'target_name', case when e.target_id is not null then coalesce(pt.display_name, 'Cosurfer') end
               ) order by e.created_at desc)
          from events e
          left join public.profiles pa on pa.id = e.actor_id
          left join public.profiles pt on pt.id = e.target_id
      ), '[]'::jsonb)
    )
  );
end;
$$;
revoke all on function public.admin_get_safety_stats(integer) from public, anon;
grant execute on function public.admin_get_safety_stats(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Reading: the same functions as before, each with one more condition that
-- leaves out members the caller blocked. Signatures and grants stay the same.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.feed_posts(p_offset integer, p_limit integer, p_scope text, p_post text)
 RETURNS TABLE(post_key text, posted_at timestamp with time zone, total_count bigint, is_locked boolean, author_id uuid, author_name text, author_avatar_path text, author_points integer, author_points_pending integer, author_is_guide boolean, place_slug text, place_name text, place_category text, city_name text, country_name text, retreat_slug text, retreat_name text, retreat_location text, photos jsonb, review jsonb, speed_tests jsonb, author_followed boolean, like_count integer, liked boolean, repost_count integer, reposted boolean, reposted_by_id uuid, reposted_by_name text, reposted_at timestamp with time zone, kind text, trip_id uuid, trip_name text, trip_country_code text, trip_country_name text, trip_starts_on date, trip_ends_on date, trip_owner_id uuid, trip_owner_name text, trip_owner_avatar_path text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with viewer as (
    select auth.uid() as uid, auth.uid() is not null as signed_in
  ),
  following_scope as (
    select p_post is null and coalesce(p_scope, 'all') = 'following' as active
  ),
  target as (
    select split_part(p_post, ':', 1) as author_id, split_part(p_post, ':', 2) as subject_id
     where p_post is not null
  ),
  scope_users as (
    select f.followee_id as user_id from public.follows f where f.follower_id = auth.uid()
    union
    select auth.uid() where auth.uid() is not null
  ),
  scope_reposts as (
    select distinct on (r.post_key) r.post_key, r.user_id, r.created_at
      from public.post_reposts r, following_scope fs
     where fs.active
       and r.user_id in (select su.user_id from scope_users su)
     order by r.post_key, r.created_at desc
  ),
  all_events as (
    select ph.uploaded_by as user_id,
           ph.place_id,
           null::uuid as retreat_id,
           ph.created_at,
           'photo'::text as kind,
           jsonb_build_object(
             'id', ph.id,
             'preview_path', ph.preview_path,
             'full_path', ph.full_path,
             'width', ph.width,
             'height', ph.height
           ) as payload
      from public.place_photos ph
      join public.places p on p.id = ph.place_id and p.status = 'published'
     where ph.status = 'approved'
       and ph.uploaded_by is not null
    union all
    select r.user_id,
           r.place_id,
           null::uuid,
           r.created_at,
           'review',
           jsonb_build_object(
             'id', r.id,
             'rating', r.rating,
             'body', case when v.signed_in then r.body end,
             'has_body', r.body is not null,
             'is_first', r.first_on_place
           )
      from public.reviews r
      join public.places p on p.id = r.place_id and p.status = 'published'
      cross join viewer v
     where r.status = 'visible'
    union all
    select s.user_id,
           s.place_id,
           null::uuid,
           s.created_at,
           'speed_test',
           jsonb_build_object(
             'id', s.id,
             'download_mbps', s.download_mbps,
             'upload_mbps', s.upload_mbps,
             'ping_ms', s.ping_ms,
             'kind', s.kind,
             'on_site', s.on_site
           )
      from public.speed_tests s
      join public.places p on p.id = s.place_id and p.status = 'published'
      cross join viewer v
     where s.status = 'visible'
       and v.signed_in
       and s.user_id is not null
    union all
    select rr.user_id,
           null::uuid,
           rr.retreat_id,
           rr.created_at,
           'review',
           jsonb_build_object(
             'id', rr.id,
             'rating', rr.rating,
             'body', case when v.signed_in then rr.body end,
             'has_body', rr.body is not null,
             'is_first', rr.first_on_retreat
           )
      from public.retreat_reviews rr
      join public.retreats t on t.id = rr.retreat_id and t.published
      cross join viewer v
     where rr.status = 'visible'
  ),
  events as (
    select ae.*
      from all_events ae
     where (p_post is null
        or exists (
             select 1 from target t
              where t.author_id = ae.user_id::text and t.subject_id = coalesce(ae.place_id, ae.retreat_id)::text))
       and not exists (select 1 from public.user_blocks ub where ub.blocker_id = auth.uid() and ub.blocked_id = ae.user_id)
  ),
  posts as (
    select e.user_id,
           e.place_id,
           e.retreat_id,
           max(e.created_at) as posted_at,
           coalesce(jsonb_agg(e.payload order by e.created_at) filter (where e.kind = 'photo'), '[]'::jsonb) as photos,
           (array_agg(e.payload order by e.created_at desc) filter (where e.kind = 'review'))[1] as review,
           coalesce(jsonb_agg(e.payload order by e.created_at desc) filter (where e.kind = 'speed_test'), '[]'::jsonb) as speed_tests,
           e.user_id::text || ':' || coalesce(e.place_id, e.retreat_id)::text || ':'
             || to_char((e.created_at at time zone 'UTC')::date, 'YYYY-MM-DD') as post_key
      from events e
     group by e.user_id, e.place_id, e.retreat_id, (e.created_at at time zone 'UTC')::date
  ),
  scoped as (
    select po.*,
           sr.user_id as reposter_id,
           sr.created_at as repost_at,
           greatest(po.posted_at, sr.created_at) as sort_at
      from posts po
      cross join following_scope fs
      left join scope_reposts sr on sr.post_key = po.post_key
     where (p_post is null or po.post_key = p_post)
       and (p_post is not null or jsonb_array_length(po.photos) > 0)
       and (not fs.active
            or po.user_id in (select su.user_id from scope_users su)
            or sr.user_id is not null)
  ),
  trip_joins as (
    select 'trip_join:' || m.trip_id::text || ':' || m.user_id::text as post_key,
           m.user_id,
           m.trip_id,
           m.accepted_at
      from public.trip_members m
      join public.trips t on t.id = m.trip_id
      cross join following_scope fs
     where fs.active
       and m.status = 'accepted'
       and m.accepted_at is not null
       and (m.user_id in (select su.user_id from scope_users su)
            or t.user_id in (select su.user_id from scope_users su))
       and not exists (select 1 from public.user_blocks ub where ub.blocker_id = auth.uid() and ub.blocked_id = m.user_id)
       and not exists (select 1 from public.user_blocks ub where ub.blocker_id = auth.uid() and ub.blocked_id = t.user_id)
  ),
  items as (
    select sc.post_key, 'post'::text as kind, sc.user_id, sc.place_id, sc.retreat_id, sc.posted_at,
           sc.photos, sc.review, sc.speed_tests, sc.reposter_id, sc.repost_at, sc.sort_at, null::uuid as trip_id
      from scoped sc
    union all
    select tj.post_key, 'trip_join', tj.user_id, null::uuid, null::uuid, tj.accepted_at,
           '[]'::jsonb, null::jsonb, '[]'::jsonb, null::uuid, null::timestamptz, tj.accepted_at, tj.trip_id
      from trip_joins tj
  ),
  page as (
    select it.*, count(*) over () as total_count
      from items it
     order by it.sort_at desc, it.post_key
     offset greatest(coalesce(p_offset, 0), 0)
     limit least(greatest(coalesce(p_limit, 12), 1), 50)
  )
  select pg.post_key,
         pg.posted_at,
         pg.total_count,
         not v.signed_in,
         case when v.signed_in then pg.user_id end,
         case when v.signed_in then coalesce(pr.display_name, 'Cosurfer') end,
         case when v.signed_in then pr.avatar_path end,
         case when v.signed_in then pr.points end,
         case when v.signed_in then pr.points_pending end,
         coalesce(pr.is_guide, false),
         p.slug,
         p.name,
         p.category,
         c.name,
         c.country_name,
         t.slug,
         t.name,
         t.location_name,
         pg.photos,
         pg.review,
         pg.speed_tests,
         v.signed_in and exists (
           select 1 from public.follows f where f.follower_id = v.uid and f.followee_id = pg.user_id
         ),
         (select count(*)::integer from public.post_likes l where l.post_key = pg.post_key),
         v.signed_in and exists (select 1 from public.post_likes l where l.post_key = pg.post_key and l.user_id = v.uid),
         (select count(*)::integer from public.post_reposts r where r.post_key = pg.post_key),
         v.signed_in and exists (select 1 from public.post_reposts r where r.post_key = pg.post_key and r.user_id = v.uid),
         pg.reposter_id,
         case when pg.reposter_id is not null then coalesce(rp.display_name, 'Cosurfer') end,
         pg.repost_at,
         pg.kind,
         tr.id,
         tr.name,
         tr.country_code,
         tr.country_name,
         tr.starts_on,
         tr.ends_on,
         tr.user_id,
         case when tr.id is not null then coalesce(op.display_name, 'Cosurfer') end,
         op.avatar_path
    from page pg
    cross join viewer v
    left join public.profiles pr on pr.id = pg.user_id
    left join public.profiles rp on rp.id = pg.reposter_id
    left join public.places p on p.id = pg.place_id
    left join public.cities c on c.id = p.city_id
    left join public.retreats t on t.id = pg.retreat_id
    left join public.trips tr on tr.id = pg.trip_id
    left join public.profiles op on op.id = tr.user_id
   order by pg.sort_at desc, pg.post_key;
$function$;

CREATE OR REPLACE FUNCTION public.get_place_reviews(p_place_id uuid)
 RETURNS TABLE(id uuid, place_id uuid, user_id uuid, rating integer, body text, author_name text, author_points integer, wifi_rating integer, power_rating integer, quiet_rating integer, comfort_rating integer, value_rating integer, staff_rating integer, welcome_rating integer, calls_ok boolean, visited_at date, has_body boolean, created_at timestamp with time zone, updated_at timestamp with time zone, is_locked boolean, body_locked boolean, is_own boolean, status text, author_id uuid, author_avatar_path text, author_points_pending integer, author_is_guide boolean, edit_status text, coffee_program boolean, is_first boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_status text;
  v_uid uuid := auth.uid();
  v_signed_in boolean := auth.uid() is not null;
  v_all_bodies boolean := public.is_plus() or public.is_admin();
begin
  select places.status into v_status from public.places where places.id = p_place_id;
  if v_status is null then
    return;
  end if;
  if v_status <> 'published' and not public.is_admin() then
    return;
  end if;
  return query
    select r.id,
           r.place_id,
           case when r.user_id = v_uid or public.is_admin() then r.user_id end,
           r.rating,
           case when x.body_visible then r.body end,
           case when v_signed_in then coalesce(pr.display_name, 'Cosurfer') end,
           case when v_signed_in then pr.points end,
           case when v_signed_in then r.wifi_rating end,
           case when v_signed_in then r.power_rating end,
           case when v_signed_in then r.quiet_rating end,
           case when v_signed_in then r.comfort_rating end,
           case when v_signed_in then r.value_rating end,
           case when v_signed_in then r.staff_rating end,
           case when v_signed_in then r.welcome_rating end,
           case when v_signed_in then r.calls_ok end,
           case when v_signed_in then r.visited_at end,
           r.body is not null,
           r.created_at,
           r.updated_at,
           not v_signed_in,
           r.body is not null and not x.body_visible,
           coalesce(r.user_id = v_uid, false),
           r.status,
           case when v_signed_in then r.user_id end,
           case when v_signed_in then pr.avatar_path end,
           case when v_signed_in then pr.points_pending end,
           coalesce(pr.is_guide, false),
           case when r.user_id = v_uid or public.is_admin() then r.edit_status end,
           coalesce((to_jsonb(r) ->> 'coffee_program')::boolean, false),
           r.first_on_place
      from public.reviews r
      left join public.profiles pr on pr.id = r.user_id
      cross join lateral (
        select v_all_bodies
            or coalesce(r.user_id = v_uid, false)
            or (v_signed_in and exists (
                  select 1 from public.review_unlocks u where u.user_id = v_uid and u.review_id = r.id
                )) as body_visible
      ) x
     where r.place_id = p_place_id
       and not exists (select 1 from public.user_blocks ub where ub.blocker_id = auth.uid() and ub.blocked_id = r.user_id)
       and (r.status = 'visible' or r.user_id = v_uid or public.is_admin())
     order by (r.body is not null) desc, r.created_at desc;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_post_comments(p_post text)
 RETURNS TABLE(id uuid, user_id uuid, display_name text, avatar_path text, points integer, points_pending integer, is_guide boolean, body text, status text, created_at timestamp with time zone, can_delete boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select c.id,
         c.user_id,
         coalesce(pr.display_name, 'Cosurfer'),
         pr.avatar_path,
         pr.points,
         pr.points_pending,
         coalesce(pr.is_guide, false),
         c.body,
         c.status,
         c.created_at,
         c.user_id = auth.uid() or c.author_id = auth.uid()
    from public.post_comments c
    left join public.profiles pr on pr.id = c.user_id
   where auth.uid() is not null
     and c.post_key = p_post
     and not exists (select 1 from public.user_blocks ub where ub.blocker_id = auth.uid() and ub.blocked_id = c.user_id)
     and (c.status = 'visible' or (c.status = 'pending' and c.user_id = auth.uid()))
   order by c.created_at
   limit 300;
$function$;

CREATE OR REPLACE FUNCTION public.get_post_comment_counts(p_posts text[])
 RETURNS TABLE(post_key text, comment_count integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select c.post_key, count(*)::integer
    from public.post_comments c
   where c.post_key = any (p_posts[1:50])
     and c.status = 'visible'
     and not exists (select 1 from public.user_blocks ub where ub.blocker_id = auth.uid() and ub.blocked_id = c.user_id)
   group by c.post_key;
$function$;

CREATE OR REPLACE FUNCTION public.get_post_likers(p_post text)
 RETURNS TABLE(id uuid, display_name text, avatar_path text, points integer, points_pending integer, is_guide boolean, is_following boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select pr.id,
         coalesce(pr.display_name, 'Cosurfer'),
         pr.avatar_path,
         pr.points,
         pr.points_pending,
         coalesce(pr.is_guide, false),
         exists (select 1 from public.follows m where m.follower_id = auth.uid() and m.followee_id = pr.id)
    from public.post_likes l
    join public.profiles pr on pr.id = l.user_id
   where auth.uid() is not null
     and l.post_key = p_post
     and not exists (select 1 from public.user_blocks ub where ub.blocker_id = auth.uid() and ub.blocked_id = l.user_id)
   order by l.created_at desc
   limit 500;
$function$;

CREATE OR REPLACE FUNCTION public.get_follows(p_user uuid, p_kind text DEFAULT 'followers'::text)
 RETURNS TABLE(id uuid, display_name text, avatar_path text, points integer, points_pending integer, is_guide boolean, is_following boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select pr.id,
         coalesce(pr.display_name, 'Cosurfer'),
         pr.avatar_path,
         pr.points,
         pr.points_pending,
         coalesce(pr.is_guide, false),
         exists (select 1 from public.follows m where m.follower_id = auth.uid() and m.followee_id = pr.id)
    from public.follows f
    join public.profiles pr
      on pr.id = case when p_kind = 'following' then f.followee_id else f.follower_id end
   where auth.uid() is not null
     and (case when p_kind = 'following' then f.follower_id else f.followee_id end) = p_user
     and not exists (select 1 from public.user_blocks ub where ub.blocker_id = auth.uid() and ub.blocked_id = pr.id)
   order by f.created_at desc
   limit 500;
$function$;

CREATE OR REPLACE FUNCTION public.get_follow_suggestions(p_limit integer DEFAULT 12)
 RETURNS TABLE(id uuid, display_name text, avatar_path text, points integer, points_pending integer, is_guide boolean, reason text, mutual_count integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with me as (
    select auth.uid() as uid
  ),
  mine as (
    select f.followee_id as user_id from public.follows f, me where f.follower_id = me.uid
  ),
  candidates as (
    select f.follower_id as user_id, 3 as rank, 0 as mutual, now() as recent
      from public.follows f, me
     where f.followee_id = me.uid
    union all
    select f2.followee_id, 2, count(*)::integer, max(f2.created_at)
      from mine m
      join public.follows f2 on f2.follower_id = m.user_id
     group by f2.followee_id
    union all
    select a.user_id, 1, 0, max(a.created_at)
      from (
        select ph.uploaded_by as user_id, ph.created_at from public.place_photos ph
         where ph.status = 'approved' and ph.uploaded_by is not null and ph.created_at > now() - interval '60 days'
        union all
        select r.user_id, r.created_at from public.reviews r
         where r.status = 'visible' and r.created_at > now() - interval '60 days'
      ) a
     group by a.user_id
  ),
  ranked as (
    select c.user_id,
           max(c.rank) as rank,
           max(c.mutual) as mutual,
           max(c.recent) as recent
      from candidates c, me
     where c.user_id is not null
       and c.user_id <> me.uid
       and not public.users_blocked(me.uid, c.user_id)
       and c.user_id not in (select m.user_id from mine m)
     group by c.user_id
  )
  select pr.id,
         coalesce(pr.display_name, 'Cosurfer'),
         pr.avatar_path,
         pr.points,
         pr.points_pending,
         coalesce(pr.is_guide, false),
         case r.rank when 3 then 'follows_you' when 2 then 'friends' else 'active' end,
         r.mutual
    from ranked r
    join public.profiles pr on pr.id = r.user_id
   where pr.display_name is not null
   order by r.rank desc, r.mutual desc, pr.avatar_path is not null desc, r.recent desc
   limit least(greatest(coalesce(p_limit, 12), 1), 30);
$function$;

CREATE OR REPLACE FUNCTION public.get_activity(p_limit integer DEFAULT 150)
 RETURNS TABLE(kind text, created_at timestamp with time zone, is_new boolean, actor_id uuid, actor_name text, actor_avatar_path text, actor_followed boolean, target_key text, place_slug text, place_name text, retreat_slug text, retreat_name text, thumb_path text, trip_id uuid, trip_name text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with me as (
    select auth.uid() as uid,
           coalesce((select s.seen_at from public.activity_seen s where s.user_id = auth.uid()), '-infinity'::timestamptz) as seen_at
  ),
  events as (
    select 'post_like'::text as kind, l.created_at, l.user_id as actor_id, 'post:' || l.post_key as target_key,
           l.place_id, l.retreat_id,
           (select ph.preview_path from public.place_photos ph
             where ph.uploaded_by = l.author_id and ph.place_id = l.place_id and ph.status = 'approved'
               and (ph.created_at at time zone 'UTC')::date = l.posted_on
             order by ph.created_at
             limit 1) as thumb_path,
           l.author_id, l.posted_on, null::uuid as trip_id
      from public.post_likes l, me
     where l.author_id = me.uid and l.user_id <> me.uid
       and l.created_at > now() - interval '180 days'
    union all
    select 'photo_like', pl.created_at, pl.user_id, 'photo:' || ph.id::text,
           ph.place_id, null::uuid, ph.preview_path, null::uuid, null::date, null::uuid
      from public.photo_likes pl
      join public.place_photos ph on ph.id = pl.photo_id and ph.status = 'approved'
      join public.places p on p.id = ph.place_id and p.status = 'published', me
     where ph.uploaded_by = me.uid and pl.user_id <> me.uid
       and pl.created_at > now() - interval '180 days'
    union all
    select 'follow', f.created_at, f.follower_id, null::text, null::uuid, null::uuid, null::text, null::uuid, null::date, null::uuid
      from public.follows f, me
     where f.followee_id = me.uid
       and f.created_at > now() - interval '180 days'
    union all
    select 'trip_invite', m.created_at, m.invited_by, 'trip:' || m.trip_id::text, null::uuid, null::uuid, null::text,
           null::uuid, null::date, m.trip_id
      from public.trip_members m, me
     where m.user_id = me.uid and m.status = 'invited' and m.invited_by is not null
       and m.created_at > now() - interval '180 days'
    union all
    select 'trip_joined', m.accepted_at, m.user_id, 'trip:' || m.trip_id::text, null::uuid, null::uuid, null::text,
           null::uuid, null::date, m.trip_id
      from public.trip_members m
      join public.trips t on t.id = m.trip_id, me
     where t.user_id = me.uid and m.status = 'accepted'
       and m.accepted_at > now() - interval '180 days'
  ),
  recent as (
    select e.* from events e
     where not exists (select 1 from public.user_blocks ub where ub.blocker_id = auth.uid() and ub.blocked_id = e.actor_id)
     order by e.created_at desc
     limit least(greatest(coalesce(p_limit, 150), 1), 300)
  )
  select r.kind,
         r.created_at,
         r.created_at > me.seen_at,
         r.actor_id,
         coalesce(pr.display_name, 'Cosurfer'),
         pr.avatar_path,
         exists (select 1 from public.follows f where f.follower_id = me.uid and f.followee_id = r.actor_id),
         r.target_key,
         p.slug,
         p.name,
         t.slug,
         t.name,
         r.thumb_path,
         r.trip_id,
         case when tr.id is null then null
              when tr.country_name is null or tr.country_name = tr.name then tr.name
              else tr.name || ', ' || tr.country_name end
    from recent r
    cross join me
    join public.profiles pr on pr.id = r.actor_id
    left join public.places p on p.id = r.place_id
    left join public.retreats t on t.id = r.retreat_id
    left join public.trips tr on tr.id = r.trip_id
   where me.uid is not null
     and (r.kind <> 'post_like' or public.feed_post_exists(r.author_id, r.place_id, r.retreat_id, r.posted_on))
   order by r.created_at desc;
$function$;

CREATE OR REPLACE FUNCTION public.get_activity_counts()
 RETURNS TABLE(likes integer, follows integer, trips integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with me as (
    select auth.uid() as uid,
           coalesce((select s.seen_at from public.activity_seen s where s.user_id = auth.uid()), '-infinity'::timestamptz) as seen_at
  )
  select (
           (select count(*) from public.post_likes l, me
             where l.author_id = me.uid and l.user_id <> me.uid and l.created_at > me.seen_at
               and not exists (select 1 from public.user_blocks ub where ub.blocker_id = auth.uid() and ub.blocked_id = l.user_id))
           + (select count(*) from public.photo_likes pl
                join public.place_photos ph on ph.id = pl.photo_id and ph.status = 'approved', me
               where ph.uploaded_by = me.uid and pl.user_id <> me.uid and pl.created_at > me.seen_at
                 and not exists (select 1 from public.user_blocks ub where ub.blocker_id = auth.uid() and ub.blocked_id = pl.user_id))
         )::integer,
         (select count(*) from public.follows f, me
           where f.followee_id = me.uid and f.created_at > me.seen_at)::integer,
         (
           (select count(*) from public.trip_members m, me
             where m.user_id = me.uid and m.status = 'invited' and m.invited_by is not null and m.created_at > me.seen_at
               and not exists (select 1 from public.user_blocks ub where ub.blocker_id = auth.uid() and ub.blocked_id = m.invited_by))
           + (select count(*) from public.trip_members m
                join public.trips t on t.id = m.trip_id, me
               where t.user_id = me.uid and m.status = 'accepted' and m.accepted_at > me.seen_at
                 and not exists (select 1 from public.user_blocks ub where ub.blocker_id = auth.uid() and ub.blocked_id = m.user_id))
         )::integer
    from me
   where me.uid is not null;
$function$;

CREATE OR REPLACE FUNCTION public.get_place_photos(p_place_id uuid)
 RETURNS TABLE(id uuid, sort_order integer, preview_path text, full_path text, stars integer, video_path text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_status text;
begin
  select status into v_status from public.places where places.id = p_place_id;
  if v_status is null then
    return;
  end if;
  if v_status <> 'published' and not public.is_admin() then
    return;
  end if;
  return query
    select ph.id, ph.sort_order, ph.preview_path, ph.full_path,
           case when public.is_admin() then ph.stars end,
           ph.video_path
    from public.place_photos ph
    where ph.place_id = p_place_id and ph.status = 'approved'
      and not exists (select 1 from public.user_blocks ub where ub.blocker_id = auth.uid() and ub.blocked_id = ph.uploaded_by)
    order by ph.stars desc, ph.sort_order asc, ph.created_at asc;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_place_wifi_notes(p_place_id uuid)
 RETURNS TABLE(id uuid, body text, photo_path text, has_photo boolean, is_locked boolean, author_name text, is_own boolean, created_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select n.id,
         case when auth.uid() is not null then n.body end,
         case when auth.uid() is not null then n.photo_path end,
         n.photo_path is not null,
         auth.uid() is null,
         case when auth.uid() is not null then coalesce(pr.display_name, 'Cosurfer') end,
         coalesce(n.user_id = auth.uid(), false),
         n.created_at
    from public.place_wifi_notes n
    join public.places p on p.id = n.place_id and (p.status = 'published' or public.is_admin())
    left join public.profiles pr on pr.id = n.user_id
   where n.place_id = p_place_id
     and not exists (select 1 from public.user_blocks ub where ub.blocker_id = auth.uid() and ub.blocked_id = n.user_id)
   order by n.created_at desc;
$function$;

CREATE OR REPLACE FUNCTION public.get_place_menus(p_place_id uuid)
 RETURNS TABLE(id uuid, path text, kind text, author_name text, is_own boolean, created_at timestamp with time zone, status text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select m.id,
         m.path,
         m.kind,
         case when auth.uid() is not null then coalesce(pr.display_name, 'Cosurfer') end,
         coalesce(m.user_id = auth.uid(), false),
         m.created_at,
         m.status
    from public.place_menus m
    join public.places p on p.id = m.place_id and (p.status = 'published' or public.is_admin())
    left join public.profiles pr on pr.id = m.user_id
    left join public.hours_photo_reads r on r.menu_id = m.id
   where m.place_id = p_place_id
     and not exists (select 1 from public.user_blocks ub where ub.blocker_id = auth.uid() and ub.blocked_id = m.user_id)
     and (m.status = 'approved' or m.user_id = auth.uid() or public.is_admin())
     and (
       m.kind <> 'hours'
       or r.real_photo
       or (m.user_id = auth.uid() and r.read_at is null)
     )
   order by m.created_at desc;
$function$;

CREATE OR REPLACE FUNCTION public.get_place_offers(p_place_id uuid)
 RETURNS TABLE(id uuid, kind text, title text, details text, url text, code text, is_locked boolean, expires_on date, author_name text, is_own boolean, created_at timestamp with time zone, status text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select o.id,
         o.kind,
         o.title,
         o.details,
         case when auth.uid() is not null then o.url end,
         case when auth.uid() is not null then o.code end,
         auth.uid() is null and (o.url is not null or o.code is not null),
         o.expires_on,
         case when auth.uid() is not null then coalesce(pr.display_name, 'Cosurfer') end,
         coalesce(o.user_id = auth.uid(), false),
         o.created_at,
         o.status
    from public.place_offers o
    join public.places p on p.id = o.place_id and (p.status = 'published' or public.is_admin())
    left join public.profiles pr on pr.id = o.user_id
   where o.place_id = p_place_id
     and not exists (select 1 from public.user_blocks ub where ub.blocker_id = auth.uid() and ub.blocked_id = o.user_id)
     and (o.expires_on is null or o.expires_on >= current_date)
     and (o.status = 'approved' or o.user_id = auth.uid() or public.is_admin())
   order by (o.kind = 'deal') desc, o.created_at desc;
$function$;

CREATE OR REPLACE FUNCTION public.retreat_review_rows(p_place_id uuid, p_retreat_id uuid)
 RETURNS TABLE(id uuid, retreat_id uuid, retreat_name text, retreat_slug text, retreat_starts_on date, retreat_ends_on date, rating integer, attended text, body text, has_body boolean, community_rating integer, organization_rating integer, workspace_rating integer, accommodation_rating integer, value_rating integer, author_id uuid, author_name text, author_avatar_path text, author_points integer, author_points_pending integer, author_is_guide boolean, is_locked boolean, is_own boolean, status text, created_at timestamp with time zone, updated_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select r.id,
         t.id,
         t.name,
         t.slug,
         t.starts_on,
         t.ends_on,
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
   where ((p_place_id is not null and t.place_id = p_place_id) or t.id = p_retreat_id)
     and not exists (select 1 from public.user_blocks ub where ub.blocker_id = auth.uid() and ub.blocked_id = r.user_id)
     and (r.status = 'visible' or r.user_id = auth.uid() or public.is_admin())
   order by (r.body is not null) desc, r.created_at desc;
$function$;

CREATE OR REPLACE FUNCTION public.get_check_ins(p_place_id uuid DEFAULT NULL::uuid, p_retreat_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, user_id uuid, display_name text, avatar_path text, starts_on date, ends_on date, note text, is_own boolean, created_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select c.id,
         case when auth.uid() is not null then c.user_id end,
         case when auth.uid() is not null then coalesce(pr.display_name, 'Cosurfer') end,
         case when auth.uid() is not null then pr.avatar_path end,
         c.starts_on,
         c.ends_on,
         case when auth.uid() is not null then c.note end,
         coalesce(c.user_id = auth.uid(), false),
         c.created_at
    from public.check_ins c
    left join public.profiles pr on pr.id = c.user_id
   where (p_place_id is not null or p_retreat_id is not null)
     and (p_place_id is null or c.place_id = p_place_id)
     and (p_retreat_id is null or c.retreat_id = p_retreat_id)
     and not exists (select 1 from public.user_blocks ub where ub.blocker_id = auth.uid() and ub.blocked_id = c.user_id)
   order by c.starts_on desc
   limit 500;
$function$;

CREATE OR REPLACE FUNCTION public.get_city_contributors(p_city_id uuid, p_limit integer DEFAULT 5)
 RETURNS TABLE(rank bigint, user_id uuid, display_name text, avatar_path text, points integer, points_pending integer, is_guide boolean, city_reviews bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select row_number() over (order by count(*) desc, pr.points desc, pr.id) as rank,
         pr.id,
         coalesce(pr.display_name, 'Cosurfer'),
         pr.avatar_path,
         pr.points,
         pr.points_pending,
         pr.is_guide,
         count(*) as city_reviews
    from public.reviews r
    join public.places p on p.id = r.place_id and p.city_id = p_city_id and p.status = 'published'
    join public.profiles pr on pr.id = r.user_id
   where r.status = 'visible'
     and not exists (select 1 from public.user_blocks ub where ub.blocker_id = auth.uid() and ub.blocked_id = pr.id)
   group by pr.id, pr.display_name, pr.avatar_path, pr.points, pr.points_pending, pr.is_guide
   order by rank
   limit least(greatest(p_limit, 1), 20);
$function$;

CREATE OR REPLACE FUNCTION public.search_trip_invitees(p_trip uuid, p_q text DEFAULT ''::text, p_limit integer DEFAULT 20)
 RETURNS TABLE(id uuid, display_name text, avatar_path text, connected boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with q as (
    select btrim(coalesce(p_q, '')) as term
  ),
  candidates as (
    select pr.id, coalesce(pr.display_name, 'Cosurfer') as display_name, pr.avatar_path,
           exists (select 1 from public.follows f
                    where (f.follower_id = auth.uid() and f.followee_id = pr.id)
                       or (f.followee_id = auth.uid() and f.follower_id = pr.id)) as connected
      from public.profiles pr, q
     where pr.id <> auth.uid()
       and (
         (q.term = '' and pr.id in (
            select f.followee_id from public.follows f where f.follower_id = auth.uid()
            union
            select f.follower_id from public.follows f where f.followee_id = auth.uid()))
         or (char_length(q.term) >= 2
             and pr.display_name ilike '%' || replace(replace(replace(q.term, '\', '\\'), '%', '\%'), '_', '\_') || '%')
       )
  )
  select c.id, c.display_name, c.avatar_path, c.connected
    from candidates c, q
   where auth.uid() is not null
     and public.is_trip_member(p_trip, auth.uid())
     and not public.users_blocked(auth.uid(), c.id)
     and not exists (select 1 from public.trips t where t.id = p_trip and t.user_id = c.id)
     and not exists (select 1 from public.trip_members m where m.trip_id = p_trip and m.user_id = c.id)
   order by c.connected desc,
            (lower(c.display_name) like lower(q.term) || '%') desc,
            c.display_name, c.id
   limit least(greatest(coalesce(p_limit, 20), 1), 50);
$function$;
