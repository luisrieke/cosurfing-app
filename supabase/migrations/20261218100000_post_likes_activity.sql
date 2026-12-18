-- Likes on feed posts and an activity inbox, like Instagram's heart.
--
-- * public.post_likes: who liked which feed post. A feed post is one member's photos, review and
--   speed tests about one place (or retreat) on one day, keyed "author:place-or-retreat:YYYY-MM-DD"
--   (get_feed's post_key). Writes go through set_post_like (rate limited, the post must exist).
-- * get_feed returns like_count and liked; get_post_likers lists who liked a post.
-- * get_activity: the viewer's inbox: likes on their posts and photos, and new followers.
--   get_activity_counts: what is new since mark_activity_seen, for the badge on the heart.
-- * get_public_profile's like_count also counts post likes.

create table if not exists public.post_likes (
  post_key text not null,
  author_id uuid not null references auth.users (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  place_id uuid references public.places (id) on delete cascade,
  retreat_id uuid references public.retreats (id) on delete cascade,
  posted_on date not null,
  created_at timestamptz not null default now(),
  primary key (post_key, user_id),
  constraint post_likes_one_target check ((place_id is null) <> (retreat_id is null))
);

create index if not exists post_likes_author_idx on public.post_likes (author_id, created_at desc);
create index if not exists post_likes_user_idx on public.post_likes (user_id, created_at desc);
create index if not exists post_likes_place_idx on public.post_likes (place_id) where place_id is not null;
create index if not exists post_likes_retreat_idx on public.post_likes (retreat_id) where retreat_id is not null;

alter table public.post_likes enable row level security;

drop policy if exists "read own post likes" on public.post_likes;
create policy "read own post likes" on public.post_likes
  for select to authenticated
  using (user_id = (select auth.uid()) or author_id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists "remove own post likes" on public.post_likes;
create policy "remove own post likes" on public.post_likes
  for delete to authenticated using (user_id = (select auth.uid()));

grant select, delete on public.post_likes to authenticated;

-- Whether the feed shows a post for this author, place (or retreat) and UTC day.
create or replace function public.feed_post_exists(p_author uuid, p_place uuid, p_retreat uuid, p_day date)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_place is not null then
      exists (select 1 from public.places p where p.id = p_place and p.status = 'published')
      and (
        exists (select 1 from public.place_photos ph
                 where ph.uploaded_by = p_author and ph.place_id = p_place and ph.status = 'approved'
                   and (ph.created_at at time zone 'UTC')::date = p_day)
        or exists (select 1 from public.reviews r
                    where r.user_id = p_author and r.place_id = p_place and r.status = 'visible'
                      and (r.created_at at time zone 'UTC')::date = p_day)
        or exists (select 1 from public.speed_tests s
                    where s.user_id = p_author and s.place_id = p_place and s.status = 'visible'
                      and (s.created_at at time zone 'UTC')::date = p_day)
      )
    when p_retreat is not null then
      exists (select 1 from public.retreat_reviews rr
                join public.retreats t on t.id = rr.retreat_id and t.published
               where rr.user_id = p_author and rr.retreat_id = p_retreat and rr.status = 'visible'
                 and (rr.created_at at time zone 'UTC')::date = p_day)
    else false
  end;
$$;

revoke all on function public.feed_post_exists(uuid, uuid, uuid, date) from public, anon, authenticated;

-- Likes or unlikes a feed post and returns the new state.
create or replace function public.set_post_like(p_post text, p_liked boolean)
returns table (liked boolean, like_count integer)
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
  if p_liked then
    v_author := v_parts[1]::uuid;
    v_target := v_parts[2]::uuid;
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
    if not public.consume_rate_limit('post_like:' || v_uid::text, 300, 3600) then
      raise exception 'rate_limited' using errcode = 'P0001';
    end if;
    insert into public.post_likes (post_key, author_id, user_id, place_id, retreat_id, posted_on)
    values (p_post, v_author, v_uid, v_place, v_retreat, v_day)
    on conflict do nothing;
  else
    delete from public.post_likes l where l.post_key = p_post and l.user_id = v_uid;
  end if;
  return query
    select exists (select 1 from public.post_likes l where l.post_key = p_post and l.user_id = v_uid),
           (select count(*)::integer from public.post_likes l where l.post_key = p_post);
end;
$$;

revoke all on function public.set_post_like(text, boolean) from public, anon;
grant execute on function public.set_post_like(text, boolean) to authenticated;

-- Who liked a post, newest first. Like follower lists, signed-in visitors only.
create or replace function public.get_post_likers(p_post text)
returns table (
  id uuid,
  display_name text,
  avatar_path text,
  points integer,
  points_pending integer,
  is_guide boolean,
  is_following boolean
)
language sql
stable
security definer
set search_path = public
as $$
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
   order by l.created_at desc
   limit 500;
$$;

revoke all on function public.get_post_likers(text) from public, anon;
grant execute on function public.get_post_likers(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Feed with likes
-- ---------------------------------------------------------------------------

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
  liked boolean
)
language sql
stable
security definer
set search_path to 'public'
as $$
  with viewer as (
    select auth.uid() as uid, auth.uid() is not null as signed_in
  ),
  -- "following": the members the viewer follows, plus the viewer's own posts.
  scope_users as (
    select f.followee_id as user_id from public.follows f where f.follower_id = auth.uid()
    union
    select auth.uid() where auth.uid() is not null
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
     where coalesce(p_scope, 'all') <> 'following'
        or ae.user_id in (select su.user_id from scope_users su)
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
  page as (
    select po.*, count(*) over () as total_count
      from posts po
     order by po.posted_at desc, po.post_key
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
         v.signed_in and exists (
           select 1 from public.post_likes l where l.post_key = pg.post_key and l.user_id = v.uid
         )
    from page pg
    cross join viewer v
    left join public.profiles pr on pr.id = pg.user_id
    left join public.places p on p.id = pg.place_id
    left join public.cities c on c.id = p.city_id
    left join public.retreats t on t.id = pg.retreat_id
   order by pg.posted_at desc, pg.post_key;
$$;

revoke all on function public.get_feed(integer, integer, text) from public;
grant execute on function public.get_feed(integer, integer, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Activity inbox
-- ---------------------------------------------------------------------------

-- When each member last opened their activity. Only read and written by the functions below.
create table if not exists public.activity_seen (
  user_id uuid primary key references auth.users (id) on delete cascade,
  seen_at timestamptz not null default now()
);

alter table public.activity_seen enable row level security;
revoke all on public.activity_seen from anon, authenticated;

create or replace function public.mark_activity_seen()
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.activity_seen (user_id, seen_at)
  select auth.uid(), now() where auth.uid() is not null
  on conflict (user_id) do update set seen_at = excluded.seen_at;
$$;

revoke all on function public.mark_activity_seen() from public, anon;
grant execute on function public.mark_activity_seen() to authenticated;

-- What happened since the viewer last opened their activity: likes (posts and photos) and new followers.
create or replace function public.get_activity_counts()
returns table (likes integer, follows integer)
language sql
stable
security definer
set search_path = public
as $$
  with me as (
    select auth.uid() as uid,
           coalesce((select s.seen_at from public.activity_seen s where s.user_id = auth.uid()), '-infinity'::timestamptz) as seen_at
  )
  select (
           (select count(*) from public.post_likes l, me
             where l.author_id = me.uid and l.user_id <> me.uid and l.created_at > me.seen_at)
           + (select count(*) from public.photo_likes pl
                join public.place_photos ph on ph.id = pl.photo_id and ph.status = 'approved', me
               where ph.uploaded_by = me.uid and pl.user_id <> me.uid and pl.created_at > me.seen_at)
         )::integer,
         (select count(*) from public.follows f, me
           where f.followee_id = me.uid and f.created_at > me.seen_at)::integer
    from me
   where me.uid is not null;
$$;

revoke all on function public.get_activity_counts() from public, anon;
grant execute on function public.get_activity_counts() to authenticated;

-- The viewer's activity of the last 180 days, newest first. kind: 'post_like' | 'photo_like' | 'follow'.
-- target_key groups likes on the same post ('post:<post_key>') or photo ('photo:<id>').
create or replace function public.get_activity(p_limit integer default 150)
returns table (
  kind text,
  created_at timestamptz,
  is_new boolean,
  actor_id uuid,
  actor_name text,
  actor_avatar_path text,
  actor_followed boolean,
  target_key text,
  place_slug text,
  place_name text,
  retreat_slug text,
  retreat_name text,
  thumb_path text
)
language sql
stable
security definer
set search_path = public
as $$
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
           l.author_id, l.posted_on
      from public.post_likes l, me
     where l.author_id = me.uid and l.user_id <> me.uid
       and l.created_at > now() - interval '180 days'
    union all
    select 'photo_like', pl.created_at, pl.user_id, 'photo:' || ph.id::text,
           ph.place_id, null::uuid, ph.preview_path, null::uuid, null::date
      from public.photo_likes pl
      join public.place_photos ph on ph.id = pl.photo_id and ph.status = 'approved'
      join public.places p on p.id = ph.place_id and p.status = 'published', me
     where ph.uploaded_by = me.uid and pl.user_id <> me.uid
       and pl.created_at > now() - interval '180 days'
    union all
    select 'follow', f.created_at, f.follower_id, null::text, null::uuid, null::uuid, null::text, null::uuid, null::date
      from public.follows f, me
     where f.followee_id = me.uid
       and f.created_at > now() - interval '180 days'
  ),
  recent as (
    select e.* from events e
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
         r.thumb_path
    from recent r
    cross join me
    join public.profiles pr on pr.id = r.actor_id
    left join public.places p on p.id = r.place_id
    left join public.retreats t on t.id = r.retreat_id
   where me.uid is not null
     and (r.kind <> 'post_like' or public.feed_post_exists(r.author_id, r.place_id, r.retreat_id, r.posted_on))
   order by r.created_at desc;
$$;

revoke all on function public.get_activity(integer) from public, anon;
grant execute on function public.get_activity(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Profile like count: photo likes plus post likes
-- ---------------------------------------------------------------------------

create or replace function public.get_public_profile(p_user uuid)
returns table (
  id uuid,
  display_name text,
  avatar_path text,
  points integer,
  points_pending integer,
  is_guide boolean,
  review_count integer,
  photo_count integer,
  guide_revoked boolean,
  first_review_count integer,
  bio text,
  relationship_status text,
  links jsonb,
  home_city_name text,
  home_city_slug text,
  joined_at timestamptz,
  like_count integer,
  trip_count integer,
  country_count integer,
  collection_count integer
)
language sql
stable
security definer
set search_path = public
as $$
  select pr.id,
         coalesce(pr.display_name, 'Cosurfer'),
         pr.avatar_path,
         pr.points,
         pr.points_pending,
         pr.is_guide,
         pr.review_count,
         (select count(*)::integer from public.place_photos ph where ph.uploaded_by = pr.id and ph.status = 'approved'),
         public.is_admin() and exists (select 1 from public.guide_revokes g where g.user_id = pr.id),
         (select count(*)::integer from public.reviews r where r.user_id = pr.id and r.status = 'visible' and r.first_on_place),
         pr.bio,
         pr.relationship_status,
         pr.links,
         hc.name,
         hc.slug,
         pr.created_at,
         (select coalesce(sum(ph.like_count), 0)::integer from public.place_photos ph where ph.uploaded_by = pr.id and ph.status = 'approved')
           + (select count(*)::integer from public.post_likes l where l.author_id = pr.id and l.user_id <> pr.id),
         (select count(*)::integer from public.trips t where t.user_id = pr.id),
         (select count(distinct t.country_code)::integer from public.trips t where t.user_id = pr.id and t.starts_on <= current_date),
         (select count(*)::integer from public.collections c
           where c.user_id = pr.id and (not c.hidden or c.user_id = auth.uid() or public.is_admin()))
    from public.profiles pr
    left join public.cities hc on hc.id = pr.home_city_id
   where pr.id = p_user;
$$;
