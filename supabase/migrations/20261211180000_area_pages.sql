-- Area pages (/area/bali, /area/sri-lanka-south-coast, /area/southern-province-sri-lanka): the best
-- places of an island or region, like the country pages. An area is either a curated row of
-- public.areas (islands, travel regions) or a province / state from cities.region, whose slug is
-- "<region>-<country>". The area search now returns that slug so the app can link to the page.

-- "Southern Province", "Sri Lanka" -> "southern-province-sri-lanka". Matches areaSlug() in the app.
create or replace function public.region_slug(p_region text, p_country text)
returns text
language sql
stable
set search_path to ''
as $$
  select public.country_slug(coalesce(p_region, '') || ' ' || coalesce(p_country, ''));
$$;

grant execute on function public.region_slug(text, text) to anon, authenticated;

-- The area behind a slug: a curated area first, else a province / state. Empty for unknown slugs.
create or replace function public.resolve_area(p_slug text)
returns table(slug text, kind text, name text, country_code text, area_id uuid, region text)
language sql
stable
security definer
set search_path to 'public'
as $$
  with s as (select lower(trim(coalesce(p_slug, ''))) as v),
  curated as (
    select a.slug, a.kind, a.name, a.country_code, a.id as area_id, null::text as region
      from public.areas a, s
     where a.slug = s.v
  ),
  province as (
    select public.region_slug(c.region, max(c.country_name)) as slug, 'region'::text as kind, c.region as name,
           c.country_code, null::uuid as area_id, c.region
      from public.cities c, s
     where c.status = 'active' and c.region is not null
       and not exists (select 1 from curated)
     group by c.country_code, c.region, s.v
    having public.region_slug(c.region, max(c.country_name)) = s.v
     order by count(*) desc
     limit 1
  )
  select * from curated
  union all
  select * from province;
$$;

revoke all on function public.resolve_area(text) from public;
grant execute on function public.resolve_area(text) to anon, authenticated;

-- Active cities of an area.
create or replace function public.area_city_ids(p_slug text)
returns setof uuid
language sql
stable
security definer
set search_path to 'public'
as $$
  select c.id
    from public.resolve_area(p_slug) r
    left join public.areas a on a.id = r.area_id
    join public.cities c
      on c.status = 'active'
     and c.country_code = r.country_code
     and case when a.id is not null then public.area_has_city(a, c) else c.region = r.region end;
$$;

revoke all on function public.area_city_ids(text) from public;
grant execute on function public.area_city_ids(text) to anon, authenticated;

-- One area by slug, in the shape of get_country plus kind, country name and country slug. Null for
-- unknown slugs and for areas without any active city.
create or replace function public.get_area(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
  with area as (
    select * from public.resolve_area(p_slug) limit 1
  ),
  live as (
    select c.* from public.cities c where c.id in (select public.area_city_ids(p_slug))
  ),
  cover as (
    select l.cover_url, l.cover_thumb_url, l.cover_attribution
      from live l
     where l.cover_url is not null
     order by l.place_count + l.coliving_count > 0 desc, l.is_hotspot desc, l.population desc nulls last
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
  select case when not exists (select 1 from area) or not exists (select 1 from live) then null else jsonb_build_object(
    'slug', (select slug from area),
    'kind', (select kind from area),
    'name', (select name from area),
    'country_code', (select country_code from area),
    'country_name', (select max(country_name) from live),
    'country_slug', (select public.country_slug(max(country_name)) from live),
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
    'south', coalesce((select south from box), (select a.south from public.areas a join area on a.id = area.area_id)),
    'north', coalesce((select north from box), (select a.north from public.areas a join area on a.id = area.area_id)),
    'west', coalesce((select west from box), (select a.west from public.areas a join area on a.id = area.area_id)),
    'east', coalesce((select east from box), (select a.east from public.areas a join area on a.id = area.area_id))
  ) end;
$$;

revoke all on function public.get_area(text) from public;
grant execute on function public.get_area(text) to anon, authenticated;

-- Towns of an area, biggest first (same columns as the country page's town list).
create or replace function public.get_area_cities(p_slug text)
returns table(
  id uuid, slug text, name text, region text, population integer, is_hotspot boolean, place_count integer,
  coworking_count integer, cafe_count integer, review_count integer, city_score numeric, cover_url text, cover_thumb_url text
)
language sql
stable
security definer
set search_path to 'public'
as $$
  select c.id, c.slug, c.name, c.region, c.population, c.is_hotspot, c.place_count, c.coworking_count, c.cafe_count,
         c.review_count, c.city_score, c.cover_url, c.cover_thumb_url
    from public.cities c
   where c.id in (select public.area_city_ids(p_slug))
   order by c.place_count desc, c.population desc nulls last
   limit 1000;
$$;

revoke all on function public.get_area_cities(text) from public;
grant execute on function public.get_area_cities(text) to anon, authenticated;

-- The best places of one area: same rules and row shape as get_country_ranking.
create or replace function public.get_area_ranking(
  p_area text,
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
  with area_cities as (
    select public.area_city_ids(p_area) as id
  ),
  base as (
    select p.*, c.name as c_name, c.slug as c_slug, c.country_name as c_country, c.timezone as c_timezone,
           c.is_hotspot as c_hotspot, c.review_count as c_reviews, c.population as c_population
      from public.places p
      join public.cities c on c.id = p.city_id
      join area_cities ac on ac.id = c.id
     where p.status = 'published'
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

revoke all on function public.get_area_ranking(text, text, text, integer, integer) from public;
grant execute on function public.get_area_ranking(text, text, text, integer, integer) to anon, authenticated;

-- Curated areas of a country and provinces with at least two live towns, for the sitemap and the
-- "Regions" links on country pages.
create or replace function public.list_areas(p_country text default null)
returns table(slug text, kind text, name text, country_code text, country_name text, city_count integer, place_count integer)
language sql
stable
security definer
set search_path to 'public'
as $$
  with live as (
    select c.* from public.cities c
     where c.status = 'active' and c.place_count + c.coliving_count > 0
       and (p_country is null or c.country_code = upper(p_country))
  ),
  curated as (
    select a.slug, a.kind, a.name, a.country_code, max(c.country_name) as country_name,
           count(*)::int as city_count, sum(c.place_count + c.coliving_count)::int as place_count
      from public.areas a
      join live c on public.area_has_city(a, c)
     group by a.id
  ),
  provinces as (
    select public.region_slug(c.region, max(c.country_name)) as slug, 'region'::text as kind, c.region as name,
           c.country_code, max(c.country_name) as country_name,
           count(*)::int as city_count, sum(c.place_count + c.coliving_count)::int as place_count
      from live c
     where c.region is not null
     group by c.country_code, c.region
    having count(*) >= 2
  )
  select * from curated
  union all
  select p.* from provinces p where not exists (select 1 from public.areas a where a.slug = p.slug)
  order by place_count desc, name;
$$;

revoke all on function public.list_areas(text) from public;
grant execute on function public.list_areas(text) to anon, authenticated;

-- The area search returns each hit's page slug.
drop function if exists public.search_areas(text, integer);
create function public.search_areas(p_q text, p_limit integer default 3)
returns table(
  key text, slug text, kind text, name text, country_code text, country_name text, city_count integer, place_count integer,
  south double precision, north double precision, west double precision, east double precision
)
language sql
stable
security definer
set search_path to 'public', 'extensions'
as $$
  with q as (
    select lower(extensions.unaccent(trim(coalesce(p_q, '')))) as term
  ),
  p as (
    select term, replace(replace(replace(term, '\', '\\'), '%', '\%'), '_', '\_') || '%' as pat
      from q
     where char_length(term) >= 2
  ),
  live as (
    select c.* from public.cities c where c.status = 'active' and c.place_count > 0
  ),
  curated as (
    select 'area:' || a.slug as key, a.slug, a.kind, a.name, a.country_code, max(c.country_name) as country_name,
           count(*)::int as city_count, sum(c.place_count)::int as place_count,
           a.south, a.north, a.west, a.east,
           exists (select 1 from unnest(a.name || a.aliases) n where lower(extensions.unaccent(n)) = p.term) as exact
      from public.areas a
      cross join p
      join public.cities c on c.status = 'active' and c.place_count > 0 and public.area_has_city(a, c)
     where exists (select 1 from unnest(a.name || a.aliases) n where lower(extensions.unaccent(n)) like p.pat)
     group by a.id, p.term
  ),
  regions as (
    select 'region:' || c.country_code || ':' || c.region as key, public.region_slug(c.region, max(c.country_name)) as slug,
           'region'::text as kind, c.region as name, c.country_code,
           max(c.country_name) as country_name, count(*)::int as city_count, sum(c.place_count)::int as place_count,
           min(c.lat) as south, max(c.lat) as north, min(c.lng) as west, max(c.lng) as east,
           lower(extensions.unaccent(c.region)) = p.term as exact
      from live c
      cross join p
     where c.region is not null
       and lower(extensions.unaccent(c.region)) like p.pat
     group by c.country_code, c.region, p.term
    having count(*) >= 2
  ),
  distinct_regions as (
    select r.*
      from regions r
     where not exists (
             select 1 from public.cities x
              where x.status = 'active' and x.country_code = r.country_code
                and lower(extensions.unaccent(x.name)) = lower(extensions.unaccent(r.name))
           )
       and not exists (
             select 1 from public.areas a
              where a.country_code = r.country_code
                and (a.region = r.name
                     or exists (select 1 from unnest(a.name || a.aliases) n
                                 where lower(extensions.unaccent(n)) = lower(extensions.unaccent(r.name))))
           )
  ),
  countries as (
    select 'country:' || c.country_code as key, public.country_slug(max(c.country_name)) as slug,
           'country'::text as kind, max(c.country_name) as name, c.country_code,
           max(c.country_name) as country_name, count(*)::int as city_count, sum(c.place_count)::int as place_count,
           min(c.lat) as south, max(c.lat) as north, min(c.lng) as west, max(c.lng) as east,
           bool_or(lower(extensions.unaccent(c.country_name)) = p.term) as exact
      from live c
      cross join p
     where lower(extensions.unaccent(c.country_name)) like p.pat
     group by c.country_code, p.term
    having count(*) >= 2
  ),
  hits as (
    select * from curated
    union all select * from distinct_regions
    union all select * from countries
  )
  select h.key, h.slug, h.kind, h.name, h.country_code, h.country_name, h.city_count, h.place_count, h.south, h.north, h.west, h.east
    from hits h
   order by h.exact desc, h.place_count desc, h.name
   limit least(greatest(coalesce(p_limit, 3), 1), 10);
$$;

revoke all on function public.search_areas(text, integer) from public;
grant execute on function public.search_areas(text, integer) to anon, authenticated;

-- More places people search for by name that are neither a city nor a province. Box only.
insert into public.areas (slug, name, kind, country_code, region, aliases, south, north, west, east) values
  ('amalfi-coast', 'Amalfi Coast', 'region', 'IT', null, '{"Costiera Amalfitana","Amalfiküste","Amalfikueste"}', 40.58, 40.70, 14.45, 14.76),
  ('lake-como', 'Lake Como', 'region', 'IT', null, '{"Lago di Como","Comer See","Comersee"}', 45.80, 46.18, 9.05, 9.45),
  ('cinque-terre', 'Cinque Terre', 'region', 'IT', null, '{}', 44.08, 44.16, 9.62, 9.75),
  ('cote-d-azur', 'Côte d''Azur', 'region', 'FR', null, '{"French Riviera","Riviera","Cote d''Azur","Französische Riviera"}', 43.20, 43.80, 6.55, 7.55),
  ('costa-del-sol', 'Costa del Sol', 'region', 'ES', null, '{}', 36.40, 36.80, -5.40, -3.80),
  ('riviera-maya', 'Riviera Maya', 'region', 'MX', null, '{"Mayan Riviera","Yucatan Coast"}', 20.10, 21.30, -87.55, -86.70)
on conflict (slug) do nothing;
