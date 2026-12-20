-- Reposts and shareable single posts in the community feed, like Instagram.
-- Builds on 20261218090639_post_likes_activity (post_likes, feed_post_exists, set_post_like).
--
-- * public.post_reposts: who reposted which feed post (same post_key as post_likes:
--   '<author>:<place or retreat>:<YYYY-MM-DD>'). Members only read their own rows directly;
--   counts come from get_feed. Writes go through set_post_repost (rate limited, only for posts
--   the feed shows). Members cannot repost their own posts.
-- * A repost shows the post in the "following" timeline of the reposter's followers (and the
--   reposter's own) at the time of the repost, with "<name> reposted" above it.
-- * get_feed returns repost_count, reposted and who reposted the post into the viewer's timeline;
--   get_feed_post returns one post by key, for the shareable /post/<key> page. Both read the
--   internal feed_posts.
-- Sending a post to someone happens outside the app (system share sheet, WhatsApp, ...) with a
-- link to /post/<key>; there are no direct messages to moderate.

create table if not exists public.post_reposts (
  post_key text not null,
  author_id uuid not null references auth.users (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  place_id uuid references public.places (id) on delete cascade,
  retreat_id uuid references public.retreats (id) on delete cascade,
  posted_on date not null,
  created_at timestamptz not null default now(),
  primary key (post_key, user_id),
  constraint post_reposts_one_target check ((place_id is null) <> (retreat_id is null)),
  constraint post_reposts_not_own check (user_id <> author_id)
);

create index if not exists post_reposts_user_idx on public.post_reposts (user_id, created_at desc);
create index if not exists post_reposts_author_idx on public.post_reposts (author_id, created_at desc);
create index if not exists post_reposts_place_idx on public.post_reposts (place_id) where place_id is not null;
create index if not exists post_reposts_retreat_idx on public.post_reposts (retreat_id) where retreat_id is not null;

alter table public.post_reposts enable row level security;

drop policy if exists "read own post reposts" on public.post_reposts;
create policy "read own post reposts" on public.post_reposts
  for select to authenticated
  using (user_id = (select auth.uid()) or author_id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists "remove own post reposts" on public.post_reposts;
create policy "remove own post reposts" on public.post_reposts
  for delete to authenticated using (user_id = (select auth.uid()));

grant select, delete on public.post_reposts to authenticated;

-- Reposts or un-reposts a feed post and returns the new state.
create or replace function public.set_post_repost(p_post text, p_reposted boolean)
returns table (reposted boolean, repost_count integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_parts text[];
  v_author uuid;
  v_target uuid;
  v_day date;
  v_place uuid;
  v_retreat uuid;
begin
  if v_uid is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;
  v_parts := regexp_match(coalesce(p_post, ''),
    '^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):(\d{4}-\d{2}-\d{2})$');
  if v_parts is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if p_reposted then
    v_author := v_parts[1]::uuid;
    v_target := v_parts[2]::uuid;
    if v_author = v_uid then
      raise exception 'own_post' using errcode = 'P0001';
    end if;
    begin
      v_day := v_parts[3]::date;
    exception when others then
      raise exception 'not_found' using errcode = 'P0001';
    end;
    if exists (select 1 from public.places p where p.id = v_target) then
      v_place := v_target;
    else
      v_retreat := v_target;
    end if;
    if not public.feed_post_exists(v_author, v_place, v_retreat, v_day) then
      raise exception 'not_found' using errcode = 'P0001';
    end if;
    if not public.consume_rate_limit('post_repost:' || v_uid::text, 100, 3600) then
      raise exception 'rate_limited' using errcode = 'P0001';
    end if;
    insert into public.post_reposts (post_key, author_id, user_id, place_id, retreat_id, posted_on)
    values (p_post, v_author, v_uid, v_place, v_retreat, v_day)
    on conflict do nothing;
  else
    delete from public.post_reposts r where r.post_key = p_post and r.user_id = v_uid;
  end if;
  return query
    select exists (select 1 from public.post_reposts r where r.post_key = p_post and r.user_id = v_uid),
           (select count(*)::integer from public.post_reposts r where r.post_key = p_post);
end;
$$;

revoke all on function public.set_post_repost(text, boolean) from public, anon;
grant execute on function public.set_post_repost(text, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Feed with likes, reposts and single posts
-- ---------------------------------------------------------------------------

-- The feed query lives in feed_posts, which get_feed (the paged feed) and get_feed_post (one post)
-- call, so get_feed keeps its three-argument signature.

create or replace function public.feed_posts(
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
  reposted_at timestamptz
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
  page as (
    select sc.*, count(*) over () as total_count
      from scoped sc
     order by sc.sort_at desc, sc.post_key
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
         pg.repost_at
    from page pg
    cross join viewer v
    left join public.profiles pr on pr.id = pg.user_id
    left join public.profiles rp on rp.id = pg.reposter_id
    left join public.places p on p.id = pg.place_id
    left join public.cities c on c.id = p.city_id
    left join public.retreats t on t.id = pg.retreat_id
   order by pg.sort_at desc, pg.post_key;
$$;

revoke all on function public.feed_posts(integer, integer, text, text) from public, anon, authenticated;

drop function if exists public.get_feed(integer, integer, text);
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
  reposted_at timestamptz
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
create or replace function public.get_feed_post(p_post text)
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
  reposted_at timestamptz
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
