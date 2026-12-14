-- One search_areas for both branches of 11 December: the multilingual, typo-tolerant matching of
-- 20261211120000_multilingual_fuzzy_search plus the page slug of 20261211180000_area_pages (which had
-- replaced it with the older matching) and the written-out area rule of 20261211190000_area_pages_fast.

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
  with p as (
    select t, char_length(t) as len, replace(replace(replace(t, '\', '\\'), '%', '\%'), '_', '\_') as pat
      from (select public.search_key(trim(coalesce(p_q, ''))) as t) x
     where char_length(t) >= 2
  ),
  live as (
    select c.* from public.cities c where c.status = 'active' and c.place_count > 0
  ),
  area_match as materialized (
    select a.id, bool_or(public.search_key(n) = p.t) as exact
      from public.areas a
      cross join p
      cross join lateral unnest(a.name || a.aliases) n
     where public.search_key(n) like p.pat || '%'
        or (p.len >= 4 and public.search_key(n) like '%' || p.pat || '%')
        or (p.len >= 5 and public.prefix_typo(public.search_key(n), p.t, case when p.len >= 8 then 2 else 1 end))
     group by a.id
  ),
  curated as (
    select 'area:' || a.slug as key, a.slug, a.kind, a.name, a.country_code, max(c.country_name) as country_name,
           count(*)::int as city_count, sum(c.place_count)::int as place_count,
           a.south, a.north, a.west, a.east, m.exact
      from area_match m
      join public.areas a on a.id = m.id
      join live c
        on c.country_code = a.country_code
       and (
         (a.region is not null and c.region = a.region)
         or (c.lat between a.south and a.north and c.lng between a.west and a.east and (a.region is null or c.region is null))
       )
     group by a.id, m.exact
  ),
  region_names as (
    select distinct n.city_id, n.key = p.t as exact
      from public.city_names n, p
     where n.source = 'region' and char_length(p.t) >= 3 and n.key like p.pat || '%'
  ),
  regions as (
    select 'region:' || c.country_code || ':' || c.region as key, public.region_slug(c.region, max(c.country_name)) as slug,
           'region'::text as kind, c.region as name, c.country_code,
           max(c.country_name) as country_name, count(*)::int as city_count, sum(c.place_count)::int as place_count,
           min(c.lat) as south, max(c.lat) as north, min(c.lng) as west, max(c.lng) as east,
           bool_or(r.exact) as exact
      from region_names r
      join live c on c.id = r.city_id
     where c.region is not null
     group by c.country_code, c.region
    having count(*) >= 2
  ),
  distinct_regions as (
    select r.*
      from regions r
     where not exists (
             select 1 from public.cities x
              where x.status = 'active' and x.country_code = r.country_code
                and public.search_key(x.name) = public.search_key(r.name)
           )
       and not exists (
             select 1 from public.areas a
              where a.country_code = r.country_code
                and (a.region = r.name
                     or exists (select 1 from unnest(a.name || a.aliases) n
                                 where public.search_key(n) = public.search_key(r.name)))
           )
  ),
  countries as (
    select 'country:' || c.country_code as key, public.country_slug(max(c.country_name)) as slug,
           'country'::text as kind, max(c.country_name) as name, c.country_code,
           max(c.country_name) as country_name, count(*)::int as city_count, sum(c.place_count)::int as place_count,
           min(c.lat) as south, max(c.lat) as north, min(c.lng) as west, max(c.lng) as east,
           bool_or(m.exact) as exact
      from public.match_countries(p_q) m
      join live c on c.country_code = m.country_code
     group by c.country_code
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
