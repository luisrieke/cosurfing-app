-- Trip joins in the "following" timeline: when someone accepts an invite onto a trip, "<name>
-- joined <owner>'s trip to <place>" shows in the timelines of the joiner, the trip's owner and
-- everyone who follows either of them. Builds on 20261219150621_trip_members.
--
-- * feed_posts gets kind ('post' | 'trip_join') and trip columns; trip joins are only in the
--   "following" scope (signed in), keyed 'trip_join:<trip>:<member>'. They have no likes, reposts
--   or comments, and get_feed_post never returns them. Leaving the trip or deleting it removes them.
-- * get_feed and get_feed_post are recreated for the new columns.

drop function if exists public.get_feed_post(text);
drop function if exists public.get_feed(integer, integer, text);
drop function if exists public.feed_posts(integer, integer, text, text);

create function public.feed_posts(
  p_offset integer,
  p_limit integer,
  p_scope text,
  p_post text
)
returns table (
  post_key text,
  posted_at timestamptz,
  total_count bigint,
  is_locked boolean,
  author_id uuid,
  author_name text,
  author_avatar_path text,
  author_points integer,
  author_points_pending integer,
  author_is_guide boolean,
  place_slug text,
  place_name text,
  place_category text,
  city_name text,
  country_name text,
  retreat_slug text,
  retreat_name text,
  retreat_location text,
  photos jsonb,
  review jsonb,
  speed_tests jsonb,
  author_followed boolean,
  like_count integer,
  liked boolean,
  repost_count integer,
  reposted boolean,
  reposted_by_id uuid,
  reposted_by_name text,
  reposted_at timestamptz,
  kind text,
  trip_id uuid,
  trip_name text,
  trip_country_code text,
  trip_country_name text,
  trip_starts_on date,
  trip_ends_on date,
  trip_owner_id uuid,
  trip_owner_name text,
  trip_owner_avatar_path text
)
language sql
stable
security definer
set search_path to 'public'
as $$
  with viewer as (
    select auth.uid() as uid, auth.uid() is not null as signed_in
  ),
  following_scope as (
    select p_post is null and coalesce(p_scope, 'all') = 'following' as active
  ),
  -- One post (p_post): only its author's events about its place or retreat.
  target as (
    select split_part(p_post, ':', 1) as author_id, split_part(p_post, ':', 2) as subject_id
     where p_post is not null
  ),
  -- "following": the members the viewer follows, plus the viewer's own posts.
  scope_users as (
    select f.followee_id as user_id from public.follows f where f.follower_id = auth.uid()
    union
    select auth.uid() where auth.uid() is not null
  ),
  -- The latest repost of each post by someone in the viewer's scope.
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
     where p_post is null
        or exists (
             select 1 from target t
              where t.author_id = ae.user_id::text and t.subject_id = coalesce(ae.place_id, ae.retreat_id)::text)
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
       and (not fs.active
            or po.user_id in (select su.user_id from scope_users su)
            or sr.user_id is not null)
  ),
  -- "following": members who joined a trip, when the joiner or the trip's owner is in the scope.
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
$$;

revoke all on function public.feed_posts(integer, integer, text, text) from public, anon, authenticated;

create function public.get_feed(p_offset integer default 0, p_limit integer default 12, p_scope text default 'all')
returns table (
  post_key text,
  posted_at timestamptz,
  total_count bigint,
  is_locked boolean,
  author_id uuid,
  author_name text,
  author_avatar_path text,
  author_points integer,
  author_points_pending integer,
  author_is_guide boolean,
  place_slug text,
  place_name text,
  place_category text,
  city_name text,
  country_name text,
  retreat_slug text,
  retreat_name text,
  retreat_location text,
  photos jsonb,
  review jsonb,
  speed_tests jsonb,
  author_followed boolean,
  like_count integer,
  liked boolean,
  repost_count integer,
  reposted boolean,
  reposted_by_id uuid,
  reposted_by_name text,
  reposted_at timestamptz,
  kind text,
  trip_id uuid,
  trip_name text,
  trip_country_code text,
  trip_country_name text,
  trip_starts_on date,
  trip_ends_on date,
  trip_owner_id uuid,
  trip_owner_name text,
  trip_owner_avatar_path text
)
language sql
stable
security definer
set search_path to 'public'
as $$
  select * from public.feed_posts(p_offset, p_limit, p_scope, null);
$$;

revoke all on function public.get_feed(integer, integer, text) from public;
grant execute on function public.get_feed(integer, integer, text) to anon, authenticated;

-- One feed post by key, for its shareable page and link previews; no row when it is gone or hidden.
create function public.get_feed_post(p_post text)
returns table (
  post_key text,
  posted_at timestamptz,
  total_count bigint,
  is_locked boolean,
  author_id uuid,
  author_name text,
  author_avatar_path text,
  author_points integer,
  author_points_pending integer,
  author_is_guide boolean,
  place_slug text,
  place_name text,
  place_category text,
  city_name text,
  country_name text,
  retreat_slug text,
  retreat_name text,
  retreat_location text,
  photos jsonb,
  review jsonb,
  speed_tests jsonb,
  author_followed boolean,
  like_count integer,
  liked boolean,
  repost_count integer,
  reposted boolean,
  reposted_by_id uuid,
  reposted_by_name text,
  reposted_at timestamptz,
  kind text,
  trip_id uuid,
  trip_name text,
  trip_country_code text,
  trip_country_name text,
  trip_starts_on date,
  trip_ends_on date,
  trip_owner_id uuid,
  trip_owner_name text,
  trip_owner_avatar_path text
)
language sql
stable
security definer
set search_path to 'public'
as $$
  select * from public.feed_posts(0, 1, 'all', p_post) where p_post is not null;
$$;

revoke all on function public.get_feed_post(text) from public;
grant execute on function public.get_feed_post(text) to anon, authenticated;
