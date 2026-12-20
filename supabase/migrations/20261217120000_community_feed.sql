-- Community feed (/feed): what members post across the platform, newest first, like an Instagram feed.
-- One post = everything one member shared about one place (or retreat) on one day: their photos,
-- their review and their speed tests. Visibility follows the existing per-place rules:
--   * approved photos of published places are public (as on profiles and place pages);
--   * visible reviews show their stars to everyone, but the text and the author only to signed-in
--     members (get_place_reviews, retreat_review_rows);
--   * speed tests are only shown to signed-in members (get_place_speed_tests).
-- Signed-out visitors therefore see anonymous posts and a sign-up prompt in place of the text.

create index if not exists place_photos_feed_idx on public.place_photos (created_at desc) where status = 'approved';
create index if not exists reviews_feed_idx on public.reviews (created_at desc) where status = 'visible';
create index if not exists speed_tests_feed_idx on public.speed_tests (created_at desc) where status = 'visible';
create index if not exists retreat_reviews_feed_idx on public.retreat_reviews (created_at desc) where status = 'visible';

create or replace function public.get_feed(p_offset integer default 0, p_limit integer default 12)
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
  speed_tests jsonb
)
language sql
stable
security definer
set search_path to 'public'
as $$
  with viewer as (
    select auth.uid() as uid, auth.uid() is not null as signed_in
  ),
  events as (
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
         pg.speed_tests
    from page pg
    cross join viewer v
    left join public.profiles pr on pr.id = pg.user_id
    left join public.places p on p.id = pg.place_id
    left join public.cities c on c.id = p.city_id
    left join public.retreats t on t.id = pg.retreat_id
   order by pg.posted_at desc, pg.post_key;
$$;

revoke all on function public.get_feed(integer, integer) from public;
grant execute on function public.get_feed(integer, integer) to anon, authenticated;
