-- Area pages: resolve an area without calling area_has_city() once per city, and index cities by
-- country and region (area lookups and country pages filter on both).

create index if not exists cities_active_country_region_idx on public.cities (country_code, region) where status = 'active';

drop function if exists public.resolve_area(text);

-- The area behind a slug: a curated area first, else a province / state ("southern-province-sri-lanka").
-- Provinces are looked up only in countries whose slug ends the given slug, so this stays fast.
create or replace function public.resolve_area(p_slug text)
returns table(slug text, kind text, name text, country_code text, area_id uuid, region text,
              south double precision, north double precision, west double precision, east double precision)
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v text := lower(trim(coalesce(p_slug, '')));
begin
  return query
    select a.slug, a.kind, a.name, a.country_code, a.id, a.region, a.south, a.north, a.west, a.east
      from public.areas a
     where a.slug = v;
  if found then
    return;
  end if;
  return query
    -- Materialized, so the slug is computed once per country and not once per city.
    with names as materialized (
      select distinct c.country_code, c.country_name from public.cities c where c.status = 'active'
    ),
    countries as (
      select k.country_code, k.country_name from names k where v like '%-' || public.country_slug(k.country_name)
    )
    select public.region_slug(c.region, k.country_name), 'region'::text, c.region, c.country_code, null::uuid, c.region,
           null::double precision, null::double precision, null::double precision, null::double precision
      from countries k
      join public.cities c on c.country_code = k.country_code and c.status = 'active' and c.region is not null
     group by c.country_code, c.region, k.country_name
    having public.region_slug(c.region, k.country_name) = v
     order by count(*) desc
     limit 1;
end;
$$;

-- Active cities of an area: the rule of public.area_has_city, written out so it needs no call per city.
create or replace function public.area_city_ids(p_slug text)
returns setof uuid
language sql
stable
security definer
set search_path to 'public'
as $$
  select c.id
    from public.resolve_area(p_slug) r
    join public.cities c
      on c.status = 'active'
     and c.country_code = r.country_code
     and (
       (r.area_id is null and c.region = r.region)
       or (r.area_id is not null and (
             (r.region is not null and c.region = r.region)
             or (c.lat between r.south and r.north and c.lng between r.west and r.east and (r.region is null or c.region is null))
           ))
     );
$$;

revoke all on function public.resolve_area(text) from public;
grant execute on function public.resolve_area(text) to anon, authenticated;

-- Same rule written out here too: the sitemap lists the areas of every country at once.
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
      join live c
        on c.country_code = a.country_code
       and (
         (a.region is not null and c.region = a.region)
         or (c.lat between a.south and a.north and c.lng between a.west and a.east and (a.region is null or c.region is null))
       )
     where p_country is null or a.country_code = upper(p_country)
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

-- The area search wrote out area_has_city() too: it took seconds per keystroke.
create or replace function public.search_areas(p_q text, p_limit integer default 3)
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
      join live c
        on c.country_code = a.country_code
       and (
         (a.region is not null and c.region = a.region)
         or (c.lat between a.south and a.north and c.lng between a.west and a.east and (a.region is null or c.region is null))
       )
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
