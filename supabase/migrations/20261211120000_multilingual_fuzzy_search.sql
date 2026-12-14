-- Search that finds a place however it is written: other languages (Köln, Cologne, Colonia, Кёльн),
-- other romanisations (Ko / Koh, Khao / Kao, Phangan / Pha-ngan / Pha Ngan), German transliterations
-- (Koeln, Muenchen) and typos (Bangkko, Chiang Mia). The result always shows the city's own name;
-- list_cities returns the spelling that matched as matched_name so the list can show "Köln · Cologne".
--
-- Every city has its own name, its region and any number of other names in public.city_names. Each
-- name is stored with a search key (public.search_key) that folds case, accents and the spelling
-- differences above, so matching is an index lookup instead of folding 32,000 names per keystroke.
-- Other names come from GeoNames alternate names (scripts/import-city-aliases.mjs) and from the
-- "aliases" of hand-curated hotspots (nomad-hotspots.json). Country names in other languages live in
-- public.country_names.

create extension if not exists fuzzystrmatch with schema extensions;

-- Lower case without accents. Immutable (the dictionary is named) so it can back indexes.
create or replace function public.search_fold(p text)
returns text
language sql
immutable
parallel safe
strict
as $$
  select lower(extensions.unaccent('extensions.unaccent'::regdictionary, p));
$$;

-- Spelling-insensitive key: folded, "ae/oe/ue" as German umlauts, "kh/ph/th/ch/..." as the plain
-- consonant (Thai and Hindi romanisation), "Koh" as "Ko", no spaces or punctuation, no doubled letters.
--   Koh Phangan, Ko Pha-ngan, ko pangan  -> kopangan
--   Khao Lak, Kao Lak                    -> kaolak
--   Köln, Koeln, koln                    -> koln
create or replace function public.search_key(p text)
returns text
language sql
immutable
parallel safe
strict
as $$
  select regexp_replace(
           regexp_replace(
             regexp_replace(
               regexp_replace(
                 regexp_replace(public.search_fold(p), '\m(ko)h\M', '\1', 'g'),
                 '([bcdgkpt])h', '\1', 'g'),
               '([aou])e', '\1', 'g'),
             '[^[:alnum:]]+', '', 'g'),
           '(.)\1+', '\1', 'g');
$$;

-- True when the start of a name is at most p_d typos away from the search ("deutchland" for
-- "Deutschland", "bangkko" while typing "Bangkok"): the search is compared with the name's first
-- len - d to len + d letters, so missing and extra letters count as one typo each.
create or replace function public.prefix_typo(p_key text, p_t text, p_d integer)
returns boolean
language sql
immutable
parallel safe
strict
set search_path to ''
as $$
  select exists (
    select 1
      from generate_series(greatest(char_length(p_t) - p_d, 1), char_length(p_t) + p_d) k
     where extensions.levenshtein_less_equal(left(p_key, k), p_t, p_d) <= p_d
  );
$$;

-- ---------------------------------------------------------------------------
-- Names
-- ---------------------------------------------------------------------------

create table if not exists public.city_names (
  city_id uuid not null references public.cities(id) on delete cascade,
  name text not null,
  key text not null,
  -- name: the city's own name; region: its region; geonames: GeoNames alternate name; manual: curated.
  source text not null check (source in ('name', 'region', 'geonames', 'manual')),
  primary key (city_id, key, source)
);

create index if not exists city_names_key_pattern_idx on public.city_names (key text_pattern_ops);
create index if not exists city_names_key_trgm_idx on public.city_names using gin (key extensions.gin_trgm_ops);

-- Read only through the search functions below.
alter table public.city_names enable row level security;

create or replace function public.city_names_set_key()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  new.key := public.search_key(new.name);
  return new;
end;
$$;

drop trigger if exists city_names_set_key on public.city_names;
create trigger city_names_set_key
  before insert or update of name on public.city_names
  for each row execute function public.city_names_set_key();

-- Keeps the 'name' and 'region' rows in step with the city.
create or replace function public.cities_sync_names()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if tg_op = 'UPDATE' and new.name is not distinct from old.name and new.region is not distinct from old.region then
    return new;
  end if;
  delete from public.city_names where city_id = new.id and source in ('name', 'region');
  insert into public.city_names (city_id, name, key, source)
  select new.id, n.name, public.search_key(n.name), n.source
    from (values (new.name, 'name'), (new.region, 'region')) as n(name, source)
   where n.name is not null and public.search_key(n.name) <> ''
  on conflict do nothing;
  return new;
end;
$$;

drop trigger if exists cities_sync_names on public.cities;
create trigger cities_sync_names
  after insert or update of name, region on public.cities
  for each row execute function public.cities_sync_names();

insert into public.city_names (city_id, name, key, source)
select c.id, n.name, public.search_key(n.name), n.source
  from public.cities c
 cross join lateral (values (c.name, 'name'), (c.region, 'region')) as n(name, source)
 where n.name is not null and public.search_key(n.name) <> ''
on conflict do nothing;

create table if not exists public.country_names (
  country_code text not null,
  name text not null,
  key text not null,
  primary key (country_code, key)
);

create index if not exists country_names_key_pattern_idx on public.country_names (key text_pattern_ops);

alter table public.country_names enable row level security;

drop trigger if exists country_names_set_key on public.country_names;
create trigger country_names_set_key
  before insert or update of name on public.country_names
  for each row execute function public.city_names_set_key();

-- Every country's English name; other languages come from scripts/import-city-aliases.mjs.
insert into public.country_names (country_code, name, key)
select distinct on (c.country_code) c.country_code, c.country_name, public.search_key(c.country_name)
  from public.cities c
 where c.country_name is not null
on conflict do nothing;

-- Search places index: folded name and address, for "%word%" lookups.
create index if not exists places_published_search_trgm_idx
  on public.places using gin (public.search_fold(name || ' ' || coalesce(address, '')) extensions.gin_trgm_ops)
  where status = 'published';
create index if not exists places_published_name_key_trgm_idx
  on public.places using gin (public.search_key(name) extensions.gin_trgm_ops)
  where status = 'published';

-- ---------------------------------------------------------------------------
-- Matching
-- ---------------------------------------------------------------------------

-- Cities whose name, region or other name matches the search, best match per city.
--   tier 0: whole name, 1: name starts with it, 2: contains it (3+ letters), 3: typo or close spelling,
--   4: region. matched_name is the name that matched when it is not the city's own name.
create or replace function public.match_cities(p_q text)
returns table(city_id uuid, tier integer, sim real, matched_name text)
language sql
stable
security definer
set search_path to 'public', 'extensions'
as $$
  with q as (
    select public.search_key(coalesce(p_q, '')) as t
  ),
  t as (
    select q.t,
           char_length(q.t) as len,
           -- Allowed typos: none below 4 letters, one up to 7, two from 8.
           case when char_length(q.t) >= 8 then 2 when char_length(q.t) >= 4 then 1 else 0 end as d,
           replace(replace(replace(q.t, '\', '\\'), '%', '\%'), '_', '\_') as pat
      from q
     where char_length(q.t) >= 2
  ),
  cand as (
    select n.city_id, n.name, n.key, n.source from public.city_names n, t where n.key like t.pat || '%'
    union
    select n.city_id, n.name, n.key, n.source from public.city_names n, t where t.len >= 3 and n.key like '%' || t.pat || '%'
    union
    select n.city_id, n.name, n.key, n.source from public.city_names n, t where t.len >= 4 and n.key % t.t and extensions.similarity(n.key, t.t) >= 0.45
    union
    -- Typos after the first letter, also while still typing (compares the start of the name).
    select n.city_id, n.name, n.key, n.source
      from public.city_names n, t
     where t.d > 0
       and n.key like left(t.pat, 1) || '%'
       and char_length(n.key) >= t.len - t.d
       and public.prefix_typo(n.key, t.t, t.d)
  ),
  scored as (
    select c.city_id, c.name, c.source,
           case
             when c.source = 'region' then
               case when c.key like t.pat || '%' then 4 else 99 end
             when c.key = t.t then 0
             when c.key like t.pat || '%' then 1
             when c.key like '%' || t.pat || '%' then 2
             else 3
           end as tier,
           extensions.similarity(c.key, t.t) as sim
      from cand c, t
  )
  select distinct on (s.city_id)
         s.city_id, s.tier, s.sim,
         case when s.source in ('geonames', 'manual') then s.name end as matched_name
    from scored s
   where s.tier < 99
   order by s.city_id, s.tier, (s.source = 'name') desc, s.sim desc;
$$;

revoke all on function public.match_cities(text) from public, anon, authenticated;

-- Countries whose name in any language starts with the search (or is a typo of it, from 5 letters).
create or replace function public.match_countries(p_q text)
returns table(country_code text, exact boolean)
language sql
stable
security definer
set search_path to 'public', 'extensions'
as $$
  with t as (
    select public.search_key(coalesce(p_q, '')) as t
  ),
  p as (
    select t.t, char_length(t.t) as len,
           replace(replace(replace(t.t, '\', '\\'), '%', '\%'), '_', '\_') as pat
      from t
     where char_length(t.t) >= 2
  )
  select n.country_code, bool_or(n.key = p.t) as exact
    from public.country_names n, p
   where n.key like p.pat || '%'
      or (p.len >= 5 and n.key like left(p.pat, 1) || '%'
          and public.prefix_typo(n.key, p.t, case when p.len >= 8 then 2 else 1 end))
   group by n.country_code;
$$;

revoke all on function public.match_countries(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- list_cities: now with matched_name
-- ---------------------------------------------------------------------------

drop function if exists public.list_cities(text, text, text, integer, integer);

create function public.list_cities(p_q text default null::text, p_continent text default null::text, p_sort text default 'score'::text, p_limit integer default 48, p_offset integer default 0)
returns table(id uuid, slug text, name text, country_code text, country_name text, region text, continent text, population integer, is_hotspot boolean, cover_url text, cover_thumb_url text, cover_attribution text, crawl_status text, place_count integer, coworking_count integer, cafe_count integer, library_count integer, review_count integer, speed_test_count integer, median_download_mbps numeric, top_score numeric, city_score numeric, total_count bigint, matched_name text)
language sql
stable
security definer
set search_path to 'public', 'extensions'
as $function$
  with q as (
    select nullif(public.search_key(trim(coalesce(p_q, ''))), '') as t
  ),
  name_hits as materialized (
    select m.* from public.match_cities(p_q) m where (select t from q) is not null
  ),
  country_hits as materialized (
    select m.country_code from public.match_countries(p_q) m where (select t from q) is not null
  ),
  area_hits as materialized (
    select a
      from public.areas a
     where char_length((select t from q)) >= 3
       and exists (
             select 1 from unnest(a.name || a.aliases) n
              where public.search_key(n) like (select t from q) || '%'
                 or (char_length((select t from q)) >= 4 and public.search_key(n) like '%' || (select t from q) || '%')
           )
  ),
  filtered as (
    select c.*,
           coalesce(h.tier, 5) as tier,
           coalesce(h.sim, 0) as sim,
           h.matched_name
      from public.cities c
      left join name_hits h on h.city_id = c.id
     where c.status = 'active'
       and (p_continent is null or c.continent = p_continent)
       and (
         (select t from q) is null
         or h.city_id is not null
         or c.country_code in (select country_code from country_hits)
         or exists (select 1 from area_hits ah where public.area_has_city(ah.a, c))
       )
  )
  select f.id, f.slug, f.name, f.country_code, f.country_name, f.region, f.continent, f.population, f.is_hotspot,
         f.cover_url, f.cover_thumb_url, f.cover_attribution, f.crawl_status,
         f.place_count, f.coworking_count, f.cafe_count, f.library_count, f.review_count, f.speed_test_count,
         f.median_download_mbps, f.top_score, f.city_score,
         count(*) over () as total_count,
         f.matched_name
    from filtered f
   order by
     -- With a search: the city's own name first, then names starting with it, then the rest; region,
     -- area and country matches (tier 4-5) follow in p_sort order.
     case when (select t from q) is not null then least(f.tier, 4) end asc nulls last,
     case when (select t from q) is not null and f.tier < 4 then f.sim end desc nulls last,
     case when p_sort = 'name' then f.name end asc,
     case when p_sort = 'places' then f.place_count end desc,
     case when p_sort = 'wifi' then f.median_download_mbps end desc nulls last,
     case when p_sort = 'reviews' then f.review_count end desc,
     case when p_sort = 'population' then f.population end desc nulls last,
     case when p_sort = 'score' then f.city_score end desc nulls last,
     f.population desc nulls last,
     f.name asc
   limit least(greatest(p_limit, 1), 100)
  offset greatest(p_offset, 0);
$function$;

revoke all on function public.list_cities(text, text, text, integer, integer) from public;
grant execute on function public.list_cities(text, text, text, integer, integer) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- search_areas: same spellings for islands, regions and countries
-- ---------------------------------------------------------------------------

create or replace function public.search_areas(p_q text, p_limit integer default 3)
returns table(
  key text, kind text, name text, country_code text, country_name text, city_count integer, place_count integer,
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
    select 'area:' || a.slug as key, a.kind, a.name, a.country_code, max(c.country_name) as country_name,
           count(*)::int as city_count, sum(c.place_count)::int as place_count,
           a.south, a.north, a.west, a.east, m.exact
      from area_match m
      join public.areas a on a.id = m.id
      join live c on public.area_has_city(a, c)
     group by a.id, m.exact
  ),
  region_names as (
    select distinct n.city_id, n.key = p.t as exact
      from public.city_names n, p
     where n.source = 'region' and char_length(p.t) >= 3 and n.key like p.pat || '%'
  ),
  regions as (
    select 'region:' || c.country_code || ':' || c.region as key, 'region'::text as kind, c.region as name, c.country_code,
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
    select 'country:' || c.country_code as key, 'country'::text as kind, max(c.country_name) as name, c.country_code,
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
  select h.key, h.kind, h.name, h.country_code, h.country_name, h.city_count, h.place_count, h.south, h.north, h.west, h.east
    from hits h
   order by h.exact desc, h.place_count desc, h.name
   limit least(greatest(coalesce(p_limit, 3), 1), 10);
$$;


-- ---------------------------------------------------------------------------
-- search_places: city names in any language, and typos in place names
-- ---------------------------------------------------------------------------

-- Every word has to appear in the place name or address, or name its city (in any language or
-- spelling) or its country: "café cologne", "kaffee köln" and "coffee koeln" find the same places.
-- Places with a similar name follow when nothing matched, or a single word did not fill the list ("starbuks").
create or replace function public.search_places(p_q text, p_limit integer default 8)
returns table (
  id uuid,
  slug text,
  name text,
  category text,
  address text,
  lat double precision,
  lng double precision,
  work_score numeric,
  review_count integer,
  city_slug text,
  city_name text,
  country_name text
)
language sql
stable
security definer
set search_path = public, extensions
as $$
  with q as (
    select public.search_fold(trim(coalesce(p_q, ''))) as phrase,
           public.search_key(trim(coalesce(p_q, ''))) as key,
           least(greatest(coalesce(p_limit, 8), 1), 30) as lim
  ),
  tokens as (
    select t as token,
           '%' || replace(replace(replace(t, '\', '\\'), '%', '\%'), '_', '\_') || '%' as pat,
           row_number() over (order by char_length(t) desc, t) as rank
      from q, unnest(regexp_split_to_array(q.phrase, '\s+')) t
     where t <> '' and char_length(q.phrase) >= 2
  ),
  -- Cities a word names in another language or spelling: the whole name or its start, and from five
  -- letters also a part ("pangan" in Ko Pha-ngan) or a typo. The city's own name is part of the
  -- searched text anyway.
  token_cities as materialized (
    select k.token, m.city_id, m.tier
      from tokens k
     cross join lateral public.match_cities(k.token) m
     where char_length(public.search_key(k.token)) >= 2
       and (m.tier <= 1 or (m.tier <= 3 and char_length(public.search_key(k.token)) >= 5))
  ),
  token_countries as materialized (
    select k.token, m.country_code
      from tokens k
     cross join lateral public.match_countries(k.token) m
     where char_length(public.search_key(k.token)) >= 2
  ),
  -- The word that narrows the search most drives the candidates: one that is (the start of) the name of
  -- a few cities ("koln") before the longest word ("cafe" matches tens of thousands of places).
  driver as materialized (
    select k.token, k.pat,
           (select array_agg(tc.city_id) from token_cities tc where tc.token = k.token) as city_ids,
           (select array_agg(tk.country_code) from token_countries tk where tk.token = k.token) as country_codes
      from tokens k
     order by case when (select count(*) from token_cities tc where tc.token = k.token and tc.tier <= 1) between 1 and 50
                   then 0 else 1 end,
              char_length(k.token) desc, k.token
     limit 1
  ),
  -- Each branch uses its own index: folded name and address, places per city, cities per country.
  candidates as (
    select p.id
      from public.places p
     where p.status = 'published'
       and public.search_fold(p.name || ' ' || coalesce(p.address, '')) like (select pat from driver)
    union
    select p.id
      from public.places p
     where p.status = 'published'
       and p.city_id = any ((select city_ids from driver)::uuid[])
    union
    select p.id
      from public.cities c
      join public.places p on p.city_id = c.id
     where p.status = 'published'
       and c.country_code = any ((select country_codes from driver)::text[])
  ),
  hits as (
    select p.id, p.slug, p.name, p.category, p.address, p.lat, p.lng, p.work_score, p.review_count,
           c.slug as city_slug, c.name as city_name, c.country_name, p.city_id, c.country_code,
           public.search_fold(p.name || ' ' || coalesce(p.address, '') || ' ' || c.name || ' ' || c.country_name) as ptext,
           public.search_fold(p.name) as lname
      from candidates x
      join public.places p on p.id = x.id
      join public.cities c on c.id = p.city_id
     where c.status = 'active'
  ),
  matched as (
    select h.*
      from hits h
     where not exists (
       select 1
         from tokens k
        where h.ptext not like k.pat
          and not exists (select 1 from token_cities tc where tc.token = k.token and tc.city_id = h.city_id)
          and not exists (select 1 from token_countries tk where tk.token = k.token and tk.country_code = h.country_code)
     )
  ),
  best as materialized (
    select m.id, m.slug, m.name, m.category, m.address, m.lat, m.lng, m.work_score, m.review_count,
           m.city_slug, m.city_name, m.country_name,
           case when m.lname like (select phrase from q) || '%' then 0
                when m.lname like '% ' || (select phrase from q) || '%' then 1
                else 2
           end as tier,
           0::real as sim,
           row_number() over (order by case when m.lname like (select phrase from q) || '%' then 0
                                            when m.lname like '% ' || (select phrase from q) || '%' then 1
                                            else 2 end,
                                       m.work_score desc, m.name) as rn
      from matched m
     order by tier, m.work_score desc, m.name
     limit (select lim from q)
  ),
  -- Typo fallback: place names close to the whole search.
  close_names as (
    select p.id, p.slug, p.name, p.category, p.address, p.lat, p.lng, p.work_score, p.review_count,
           c.slug as city_slug, c.name as city_name, c.country_name,
           3 as tier,
           extensions.similarity(public.search_key(p.name), (select key from q)) as sim,
           row_number() over (order by extensions.levenshtein_less_equal(public.search_key(p.name), (select key from q), 9),
                                       extensions.similarity(public.search_key(p.name), (select key from q)) desc,
                                       p.work_score desc) as rn
      from public.places p
      join public.cities c on c.id = p.city_id
     where ((select count(*) from best) < (select lim from q) and (select count(*) from tokens) = 1
            or not exists (select 1 from best))
       and char_length((select key from q)) >= 4
       and p.status = 'published'
       and c.status = 'active'
       and public.search_key(p.name) % (select key from q)
       and extensions.similarity(public.search_key(p.name), (select key from q)) >= 0.45
       and p.id not in (select b.id from best b)
     order by rn
     limit (select lim from q)
  )
  select r.id, r.slug, r.name, r.category, r.address, r.lat, r.lng, r.work_score, r.review_count,
         r.city_slug, r.city_name, r.country_name
    from (select * from best union all select * from close_names) r
   order by r.tier, r.rn
   limit (select lim from q);
$$;

revoke all on function public.search_places(text, integer) from public;
grant execute on function public.search_places(text, integer) to anon, authenticated;
