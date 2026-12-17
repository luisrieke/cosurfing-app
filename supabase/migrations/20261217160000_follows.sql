-- Following friends: members follow each other (one tap, no approval, like Instagram's public
-- accounts) and see the places their friends discover in their own timeline.
--
-- * public.follows: who follows whom. Members only read their own rows directly; counts and
--   lists come from the security definer functions below. Writes go through set_follow
--   (rate limited).
-- * get_follow_info: follower / following counts of a profile and whether the viewer follows it.
-- * get_follows: the followers or followed members of a profile (signed-in visitors only).
-- * get_follow_suggestions: members to follow: people who follow you, friends of friends,
--   then active contributors.
-- * get_feed gets p_scope ('all' | 'following') and author_followed. 'following' is the viewer's
--   timeline: posts of everyone they follow plus their own. The old two-argument function is
--   dropped so PostgREST does not see two overloads.

create table if not exists public.follows (
  follower_id uuid not null references auth.users (id) on delete cascade,
  followee_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, followee_id),
  constraint follows_not_self check (follower_id <> followee_id)
);

create index if not exists follows_followee_idx on public.follows (followee_id, created_at desc);

alter table public.follows enable row level security;

drop policy if exists "read own follows" on public.follows;
create policy "read own follows" on public.follows
  for select to authenticated
  using (follower_id = (select auth.uid()) or followee_id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists "remove own follows" on public.follows;
create policy "remove own follows" on public.follows
  for delete to authenticated using (follower_id = (select auth.uid()));

grant select, delete on public.follows to authenticated;

-- Follow or unfollow a member. Returns the new state and the member's follower count.
create or replace function public.set_follow(p_user uuid, p_follow boolean)
returns table (following boolean, follower_count integer)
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
  if not exists (select 1 from public.profiles pr where pr.id = p_user) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if p_follow then
    if not public.consume_rate_limit('follow:' || v_uid::text, 200, 3600) then
      raise exception 'rate_limited' using errcode = 'P0001';
    end if;
    if (select count(*) from public.follows f where f.follower_id = v_uid) >= 5000 then
      raise exception 'too_many_follows' using errcode = 'P0001';
    end if;
    insert into public.follows (follower_id, followee_id) values (v_uid, p_user) on conflict do nothing;
  else
    delete from public.follows f where f.follower_id = v_uid and f.followee_id = p_user;
  end if;
  return query
    select exists (select 1 from public.follows f where f.follower_id = v_uid and f.followee_id = p_user),
           (select count(*)::integer from public.follows f where f.followee_id = p_user);
end;
$$;

revoke all on function public.set_follow(uuid, boolean) from public, anon;
grant execute on function public.set_follow(uuid, boolean) to authenticated;

create or replace function public.get_follow_info(p_user uuid)
returns table (follower_count integer, following_count integer, is_following boolean, follows_you boolean)
language sql
stable
security definer
set search_path = public
as $$
  select (select count(*)::integer from public.follows f where f.followee_id = p_user),
         (select count(*)::integer from public.follows f where f.follower_id = p_user),
         auth.uid() is not null and exists (
           select 1 from public.follows f where f.follower_id = auth.uid() and f.followee_id = p_user),
         auth.uid() is not null and exists (
           select 1 from public.follows f where f.follower_id = p_user and f.followee_id = auth.uid());
$$;

revoke all on function public.get_follow_info(uuid) from public;
grant execute on function public.get_follow_info(uuid) to anon, authenticated;

-- Followers ('followers') or followed members ('following') of a profile, newest first.
-- Like travels, only signed-in visitors see who is connected to whom.
create or replace function public.get_follows(p_user uuid, p_kind text default 'followers')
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
    from public.follows f
    join public.profiles pr
      on pr.id = case when p_kind = 'following' then f.followee_id else f.follower_id end
   where auth.uid() is not null
     and (case when p_kind = 'following' then f.follower_id else f.followee_id end) = p_user
   order by f.created_at desc
   limit 500;
$$;

revoke all on function public.get_follows(uuid, text) from public, anon;
grant execute on function public.get_follows(uuid, text) to authenticated;

-- Members the viewer might want to follow: people who follow them, then people their friends
-- follow, then members who posted recently. reason: 'follows_you' | 'friends' | 'active'.
create or replace function public.get_follow_suggestions(p_limit integer default 12)
returns table (
  id uuid,
  display_name text,
  avatar_path text,
  points integer,
  points_pending integer,
  is_guide boolean,
  reason text,
  mutual_count integer
)
language sql
stable
security definer
set search_path = public
as $$
  with me as (
    select auth.uid() as uid
  ),
  mine as (
    select f.followee_id as user_id from public.follows f, me where f.follower_id = me.uid
  ),
  candidates as (
    -- follow back
    select f.follower_id as user_id, 3 as rank, 0 as mutual, now() as recent
      from public.follows f, me
     where f.followee_id = me.uid
    union all
    -- friends of friends
    select f2.followee_id, 2, count(*)::integer, max(f2.created_at)
      from mine m
      join public.follows f2 on f2.follower_id = m.user_id
     group by f2.followee_id
    union all
    -- active members: approved photos or visible reviews in the last 60 days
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
$$;

revoke all on function public.get_follow_suggestions(integer) from public, anon;
grant execute on function public.get_follow_suggestions(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Feed with a "following" timeline
-- ---------------------------------------------------------------------------

drop function if exists public.get_feed(integer, integer);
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
  author_followed boolean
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
