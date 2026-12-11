-- Faster global place search.
--
-- search_places folded every candidate's text with unaccent at query time and looked each candidate up
-- in places: for "cafe" (38k places) or a two-letter query (a scan over all places) that took 3 to 16
-- seconds on our small instance, where places no longer fits in memory.
--
-- Everything the search filters and ranks on now lives in two narrow side tables, kept up to date by
-- triggers: folded texts (lowercase, no accents), city, status and score. The search finds and ranks in
-- them and reads places and cities only for the few results it returns. They are side tables rather
-- than generated columns on places, because adding a stored column rewrites places and locks it for
-- over a minute, and filling plain columns would touch every place's updated_at.
--
-- The search logic itself is unchanged: this is the live search_places (multilingual, typo tolerant).

-- One row per place.
create table if not exists public.place_search (
  place_id uuid primary key references public.places (id) on delete cascade,
  city_id uuid,
  published boolean not null default false,
  work_score numeric,
  -- Name and address, folded: what every search word has to appear in (with the city's text).
  search_text text not null,
  -- The name alone, folded: for "name starts with the query" ranking.
  name_fold text not null,
  -- The name as a spelling-insensitive key: for the "did you mean" fallback.
  name_key text not null
);

-- One row per city: name and country folded, appended to a place's text when checking search words.
create table if not exists public.city_search (
  city_id uuid primary key references public.cities (id) on delete cascade,
  country_code text,
  active boolean not null default false,
  search_text text not null
);

-- Read only through security definer functions.
alter table public.place_search enable row level security;
alter table public.city_search enable row level security;

create or replace function public.place_search_sync()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  insert into public.place_search (place_id, city_id, published, work_score, search_text, name_fold, name_key)
  values (
    new.id,
    new.city_id,
    new.status = 'published',
    new.work_score,
    public.search_fold(new.name || ' ' || coalesce(new.address, '')),
    public.search_fold(new.name),
    public.search_key(new.name)
  )
  on conflict (place_id) do update
    set city_id = excluded.city_id,
        published = excluded.published,
        work_score = excluded.work_score,
        search_text = excluded.search_text,
        name_fold = excluded.name_fold,
        name_key = excluded.name_key;
  return null;
end;
$$;

drop trigger if exists places_search_sync on public.places;
drop trigger if exists places_search_sync_insert on public.places;
drop trigger if exists places_search_sync_update on public.places;
create trigger places_search_sync_insert
  after insert on public.places
  for each row execute function public.place_search_sync();
-- Not "update of <columns>": the score is set by a trigger, so it changes without being in the update.
create trigger places_search_sync_update
  after update on public.places
  for each row
  when (old.name is distinct from new.name
        or old.address is distinct from new.address
        or old.status is distinct from new.status
        or old.city_id is distinct from new.city_id
        or old.work_score is distinct from new.work_score)
  execute function public.place_search_sync();

create or replace function public.city_search_sync()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  insert into public.city_search (city_id, country_code, active, search_text)
  values (new.id, new.country_code, new.status = 'active', public.search_fold(new.name || ' ' || coalesce(new.country_name, '')))
  on conflict (city_id) do update
    set country_code = excluded.country_code, active = excluded.active, search_text = excluded.search_text;
  return null;
end;
$$;

drop trigger if exists cities_search_sync on public.cities;
drop trigger if exists cities_search_sync_insert on public.cities;
drop trigger if exists cities_search_sync_update on public.cities;
create trigger cities_search_sync_insert
  after insert on public.cities
  for each row execute function public.city_search_sync();
create trigger cities_search_sync_update
  after update on public.cities
  for each row
  when (old.name is distinct from new.name
        or old.country_name is distinct from new.country_name
        or old.country_code is distinct from new.country_code
        or old.status is distinct from new.status)
  execute function public.city_search_sync();

-- Backfill. The triggers are in place first, so a place edited meanwhile is never left stale.
insert into public.city_search (city_id, country_code, active, search_text)
select id, country_code, status = 'active', public.search_fold(name || ' ' || coalesce(country_name, ''))
  from public.cities
on conflict (city_id) do update
  set country_code = excluded.country_code, active = excluded.active, search_text = excluded.search_text;

insert into public.place_search (place_id, city_id, published, work_score, search_text, name_fold, name_key)
select id, city_id, status = 'published', work_score,
       public.search_fold(name || ' ' || coalesce(address, '')), public.search_fold(name), public.search_key(name)
  from public.places
on conflict (place_id) do update
  set city_id = excluded.city_id, published = excluded.published, work_score = excluded.work_score;

create index if not exists place_search_published_text_trgm_idx
  on public.place_search using gin (search_text extensions.gin_trgm_ops) where published;
create index if not exists place_search_published_name_key_trgm_idx
  on public.place_search using gin (name_key extensions.gin_trgm_ops) where published;
create index if not exists place_search_published_city_idx
  on public.place_search (city_id) where published;

analyze public.place_search;
analyze public.city_search;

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
set search_path to 'public', 'extensions'
as $function$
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
  candidates as (
    select s.place_id
      from public.place_search s
     where s.published
       and s.search_text like (select pat from driver)
    union
    select s.place_id
      from public.place_search s
     where s.published
       and s.city_id = any ((select city_ids from driver)::uuid[])
    union
    select s.place_id
      from public.city_search cs
      join public.place_search s on s.city_id = cs.city_id
     where s.published
       and cs.country_code = any ((select country_codes from driver)::text[])
  ),
  hits as (
    select s.place_id, s.city_id, cs.country_code, s.work_score, s.name_fold as lname,
           s.search_text || ' ' || cs.search_text as ptext
      from candidates x
      join public.place_search s on s.place_id = x.place_id
      join public.city_search cs on cs.city_id = s.city_id
     where cs.active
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
    select m.place_id,
           case when m.lname like (select phrase from q) || '%' then 0
                when m.lname like '% ' || (select phrase from q) || '%' then 1
                else 2
           end as tier,
           row_number() over (order by case when m.lname like (select phrase from q) || '%' then 0
                                            when m.lname like '% ' || (select phrase from q) || '%' then 1
                                            else 2 end,
                                       m.work_score desc, m.lname) as rn
      from matched m
     order by rn
     limit (select lim from q)
  ),
  close_names as (
    select s.place_id,
           3 as tier,
           row_number() over (order by extensions.levenshtein_less_equal(s.name_key, (select key from q), 9),
                                       extensions.similarity(s.name_key, (select key from q)) desc,
                                       s.work_score desc) as rn
      from public.place_search s
      join public.city_search cs on cs.city_id = s.city_id
     where ((select count(*) from best) < (select lim from q) and (select count(*) from tokens) = 1
            or not exists (select 1 from best))
       and char_length((select key from q)) >= 4
       and s.published
       and cs.active
       and s.name_key % (select key from q)
       and extensions.similarity(s.name_key, (select key from q)) >= 0.45
       and s.place_id not in (select b.place_id from best b)
     order by rn
     limit (select lim from q)
  ),
  picked as (
    select * from best
    union all
    select * from close_names
  )
  -- Only the few picked places are read from places and cities.
  select p.id, p.slug, p.name, p.category, p.address, p.lat, p.lng, p.work_score, p.review_count,
         c.slug, c.name, c.country_name
    from picked r
    join public.places p on p.id = r.place_id
    join public.cities c on c.id = p.city_id
   where p.status = 'published'
     and c.status = 'active'
   order by r.tier, r.rn
   limit (select lim from q);
$function$;

revoke all on function public.search_places(text, integer) from public;
grant execute on function public.search_places(text, integer) to anon, authenticated;
