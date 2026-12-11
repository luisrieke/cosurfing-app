-- Country pages (/country/sri-lanka): the best places across a whole country, its regions and towns,
-- with a URL to share. The search dropdown already offers countries (search_areas); it now links to
-- these pages. Also adds Sri Lanka's travel regions to the area search ("South Coast", "Hill Country").

-- "Sri Lanka" -> "sri-lanka", "Côte d'Ivoire" -> "cote-d-ivoire". Matches slugify() in the app.
create or replace function public.country_slug(p_name text)
returns text
language sql
stable
set search_path to ''
as $$
  select trim(both '-' from regexp_replace(lower(extensions.unaccent(coalesce(p_name, ''))), '[^a-z0-9]+', '-', 'g'));
$$;

grant execute on function public.country_slug(text) to anon, authenticated;

-- Countries with at least one live city that has places, for the sitemap and the country index.
create or replace function public.list_countries()
returns table(
  slug text, country_code text, name text, continent text, city_count integer, place_count integer, review_count integer
)
language sql
stable
security definer
set search_path to 'public'
as $$
  select public.country_slug(max(c.country_name)), c.country_code, max(c.country_name), max(c.continent),
         count(*)::int, sum(c.place_count + c.coliving_count)::int, sum(c.review_count)::int
    from public.cities c
   where c.status = 'active' and c.place_count + c.coliving_count > 0
   group by c.country_code
   order by sum(c.place_count + c.coliving_count) desc;
$$;

revoke all on function public.list_countries() from public;
grant execute on function public.list_countries() to anon, authenticated;

-- One country by slug ("sri-lanka") or ISO code ("lk"): totals per category, Wi-Fi, reviews, the
-- regions, the map box and the cover of its biggest town that has one. Null for unknown countries.
create or replace function public.get_country(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
  with code as (
    select c.country_code
      from public.cities c
     where c.status = 'active'
       and (public.country_slug(c.country_name) = lower(trim(p_slug)) or lower(c.country_code) = lower(trim(p_slug)))
     group by c.country_code
     order by count(*) desc
     limit 1
  ),
  live as (
    select c.* from public.cities c join code on code.country_code = c.country_code where c.status = 'active'
  ),
  cover as (
    select l.cover_url, l.cover_thumb_url, l.cover_attribution
      from live l
     where l.cover_url is not null
     order by l.place_count + l.coliving_count > 0 desc, l.population desc nulls last
     limit 1
  ),
  wifi as (
    select percentile_cont(0.5) within group (order by p.download_median_mbps) as mbps
      from public.places p
      join live l on l.id = p.city_id
     where p.status = 'published' and p.download_median_mbps is not null
  ),
  regions as (
    select coalesce(jsonb_agg(jsonb_build_object('name', r.region, 'city_count', r.city_count, 'place_count', r.place_count)
                              order by r.place_count desc, r.region), '[]'::jsonb) as list
      from (
        select l.region, count(*)::int as city_count, sum(l.place_count + l.coliving_count)::int as place_count
          from live l
         where l.region is not null
         group by l.region
      ) r
  ),
  box as (
    select min(l.lat) as south, max(l.lat) as north, min(l.lng) as west, max(l.lng) as east
      from live l
     where l.place_count + l.coliving_count > 0
  )
  select case when not exists (select 1 from live) then null else jsonb_build_object(
    'country_code', (select country_code from code),
    'name', (select max(country_name) from live),
    'slug', (select public.country_slug(max(country_name)) from live),
    'continent', (select max(continent) from live),
    'city_count', (select count(*) from live),
    'live_city_count', (select count(*) from live where place_count + coliving_count > 0),
    'population', (select sum(population) from live),
    'place_count', (select coalesce(sum(place_count + coliving_count), 0) from live),
    'coworking_count', (select coalesce(sum(coworking_count), 0) from live),
    'cafe_count', (select coalesce(sum(cafe_count), 0) from live),
    'library_count', (select coalesce(sum(library_count), 0) from live),
    'coliving_count', (select coalesce(sum(coliving_count), 0) from live),
    'active_count', (select coalesce(sum(active_count), 0) from live),
    'hotel_count', (select coalesce(sum(hotel_count), 0) from live),
    'review_count', (select coalesce(sum(review_count), 0) from live),
    'speed_test_count', (select coalesce(sum(speed_test_count), 0) from live),
    'median_download_mbps', (select round(mbps::numeric, 1) from wifi),
    'crawling_count', (select count(*) from live where crawl_status in ('queued', 'running')),
    'cover_url', (select cover_url from cover),
    'cover_thumb_url', (select cover_thumb_url from cover),
    'cover_attribution', (select cover_attribution from cover),
    'regions', (select list from regions),
    'south', (select south from box),
    'north', (select north from box),
    'west', (select west from box),
    'east', (select east from box)
  ) end;
$$;

revoke all on function public.get_country(text) from public;
grant execute on function public.get_country(text) to anon, authenticated;

create index if not exists places_city_status_score_idx
  on public.places (city_id, work_score desc, review_count desc)
  where status = 'published';

-- The best places in one country, optionally of one category and one region. Same row shape as
-- get_global_ranking. Equal scores (most unreviewed places) take turns between towns: every town's
-- best place comes before any town's second best, so one big city does not fill the first page.
-- The list stops at the top 500.
create or replace function public.get_country_ranking(
  p_country text,
  p_category text default null,
  p_region text default null,
  p_limit integer default 30,
  p_offset integer default 0
)
returns table (
  id uuid, slug text, name text, name_local text, category text, address text, lat double precision,
  lng double precision, website text, opening_hours text, price_level integer, day_pass_price_cents integer,
  wifi text, power_outlets text, calls text, focus text, internet_fee text, outdoor_seating text,
  web_day_pass jsonb, download_median_mbps numeric, upload_median_mbps numeric, speed_test_count integer,
  rating_avg numeric, review_count integer, text_review_count integer, work_score numeric, score_rank bigint,
  cover_preview_path text, cover_full_path text, total_count bigint,
  hours jsonb, hours_status text, laptop_hours jsonb, laptop_source text,
  city_name text, city_slug text, country_name text, city_timezone text
)
language sql
stable
security definer
set search_path = public, extensions
as $$
  with base as (
    -- Big countries (the US has hundreds of thousands of places) are cut to their best 5,000 first.
    select p.*, c.name as c_name, c.slug as c_slug, c.country_name as c_country, c.timezone as c_timezone,
           c.is_hotspot as c_hotspot, c.review_count as c_reviews, c.population as c_population
      from public.places p
      join public.cities c on c.id = p.city_id
     where p.status = 'published'
       and c.status = 'active'
       and c.country_code = upper(p_country)
       and (p_category is null or p.category = p_category)
       and (nullif(trim(p_region), '') is null or c.region = p_region)
     order by p.work_score desc, p.review_count desc, c.is_hotspot desc, c.review_count desc, c.population desc nulls last
     limit 5000
  ),
  candidates as (
    select b.*,
           row_number() over (
             partition by b.city_id
             order by b.work_score desc, b.review_count desc, b.name asc
           ) as city_pos
      from base b
  ),
  ranked as (
    select x.*,
           row_number() over (
             order by x.work_score desc, x.review_count desc, x.city_pos asc, x.c_hotspot desc,
                      x.c_reviews desc, x.c_population desc nulls last, x.name asc
           ) as score_rank
      from candidates x
  ),
  top as (
    select r.*, count(*) over () as total_count from ranked r where r.score_rank <= 500
  ),
  page as (
    select * from top t
     order by t.score_rank
     limit least(greatest(p_limit, 1), 100)
    offset greatest(p_offset, 0)
  )
  select f.id, f.slug, f.name, f.name_local, f.category, f.address, f.lat, f.lng, f.website, f.opening_hours,
         f.price_level, f.day_pass_price_cents, f.wifi, f.power_outlets, f.calls, f.focus, f.internet_fee,
         f.outdoor_seating, f.web_facts -> 'day_pass' as web_day_pass,
         f.download_median_mbps, f.upload_median_mbps, f.speed_test_count,
         f.rating_avg, f.review_count, f.text_review_count, f.work_score, f.score_rank,
         ph.preview_path as cover_preview_path,
         case when f.category <> 'cafe' or public.is_plus() or public.is_admin() then ph.full_path end as cover_full_path,
         f.total_count,
         f.hours, f.hours_status, f.laptop_hours, f.laptop_source,
         f.c_name, f.c_slug, f.c_country, f.c_timezone
    from page f
    left join lateral (
      select x.preview_path, x.full_path from public.place_photos x
       where x.place_id = f.id and x.status = 'approved'
       order by x.stars desc, x.sort_order asc, x.created_at asc limit 1
    ) ph on true
   order by f.score_rank;
$$;

revoke all on function public.get_country_ranking(text, text, text, integer, integer) from public;
grant execute on function public.get_country_ranking(text, text, text, integer, integer) to anon, authenticated;

-- Sri Lanka's travel regions. Provinces ("Southern Province") are found through cities.region already;
-- these are the names travellers search for. Box only, so every Sri Lankan town inside counts.
insert into public.areas (slug, name, kind, country_code, region, aliases, south, north, west, east) values
  ('sri-lanka-south-coast', 'South Coast', 'region', 'LK', null,
   '{"Sri Lanka South Coast","Südküste","Suedkueste","Southern Coast"}', 5.90, 6.45, 79.95, 81.15),
  ('sri-lanka-hill-country', 'Hill Country', 'region', 'LK', null,
   '{"Sri Lanka Hill Country","Hochland","Tea Country","Central Highlands"}', 6.60, 7.35, 80.40, 81.10),
  ('sri-lanka-cultural-triangle', 'Cultural Triangle', 'region', 'LK', null,
   '{"Kulturdreieck","Sri Lanka Cultural Triangle"}', 7.40, 8.40, 80.35, 81.10),
  ('sri-lanka-east-coast', 'East Coast', 'region', 'LK', null,
   '{"Sri Lanka East Coast","Ostküste","Ostkueste"}', 6.70, 8.80, 81.10, 81.95)
on conflict (slug) do nothing;
