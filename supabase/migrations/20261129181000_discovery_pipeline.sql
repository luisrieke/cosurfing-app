-- Discovery pipeline for places that are not built for work but where people work anyway: active
-- spaces (climbing and bouldering gyms) and hotel lobbies. It runs in three incremental steps:
--
--   1. discover-places (edge function) claims a map tile, reads OpenStreetMap (QLever, Overpass as
--      fallback) and upserts candidates. Tiles cover the world (active) or the cities (hotel); a tile
--      with too many results is split into four.
--   2. verify-places (edge function) reads each candidate's own website and stores evidence: the
--      signal (coworking space, Wi-Fi, outlets, phone booth, day pass, work without membership …),
--      the page URL and the sentence it came from.
--   3. discovery_apply() scores the evidence with the weights in discovery_signals and publishes,
--      queues for review or holds the candidate. Only candidates with a work signal from the venue
--      itself (website, editor research) can reach the publish threshold.
--
-- Costs: only free sources (OSM, the venues' sites); every candidate is read once and re-read after
-- reverify_days, unchanged pages (same content hash) are not re-assessed, and hotels are only
-- discovered around Cosurfing cities, where they can be published.

-- ---------------------------------------------------------------------------
-- Settings and signal weights
-- ---------------------------------------------------------------------------

create table public.discovery_settings (
  id boolean primary key default true check (id),
  -- Publish high-confidence candidates without an admin decision. Curated imports always publish.
  auto_publish boolean not null default false,
  publish_threshold numeric not null default 0.9,
  review_threshold numeric not null default 0.6,
  max_city_km numeric not null default 40,
  reverify_days integer not null default 120,
  -- A tile with more OSM results than this is split into four smaller tiles.
  tile_split_at integer not null default 1500,
  updated_at timestamptz not null default now()
);
insert into public.discovery_settings default values;

create table public.discovery_signals (
  signal text primary key check (signal ~ '^[a-z_]+$'),
  -- work: evidence that people work there; amenity: makes it a good place to work;
  -- access: who can work there; penalty lowers the score; blocker rejects the candidate.
  kind text not null check (kind in ('work', 'amenity', 'access', 'penalty', 'blocker')),
  weight numeric not null,
  label text not null
);

insert into public.discovery_signals (signal, kind, weight, label) values
  ('coworking_space', 'work', 0.5, 'Coworking space or workspace on site'),
  ('laptop_friendly', 'work', 0.4, 'Laptops and remote workers welcome'),
  ('work_without_membership', 'access', 0.15, 'You can work there without a climbing ticket, membership or room booking'),
  ('wifi', 'amenity', 0.15, 'Wi-Fi'),
  ('power_outlets', 'amenity', 0.15, 'Power outlets'),
  ('phone_booth', 'amenity', 0.1, 'Phone booths for calls'),
  ('day_pass', 'amenity', 0.1, 'Day pass for the workspace'),
  ('seating', 'amenity', 0.05, 'Tables or desks to work at'),
  ('members_only', 'penalty', -0.2, 'Only for members or guests'),
  ('no_laptops', 'blocker', 0, 'The venue says laptops are not allowed');

-- ---------------------------------------------------------------------------
-- Tiles, candidates, evidence
-- ---------------------------------------------------------------------------

create table public.discovery_tiles (
  id bigint generated always as identity primary key,
  category text not null check (category in ('active', 'hotel')),
  south double precision not null,
  west double precision not null,
  north double precision not null,
  east double precision not null,
  city_id uuid references public.cities (id) on delete cascade,
  depth smallint not null default 0,
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed', 'split')),
  priority integer not null default 0,
  attempts smallint not null default 0,
  run_after timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  stats jsonb,
  error text,
  created_at timestamptz not null default now(),
  check (south < north and west < east),
  unique (category, south, west, north, east)
);
create index discovery_tiles_queue_idx on public.discovery_tiles (priority desc, created_at) where status = 'queued';

create table public.discovery_candidates (
  id uuid primary key default gen_random_uuid(),
  category text not null check (category in ('active', 'hotel')),
  -- climbing_gym, bouldering_gym, sports_centre, hotel, hostel …
  kind text,
  name text not null check (char_length(name) between 1 and 120),
  name_norm text not null,
  lat double precision not null,
  lng double precision not null,
  address text,
  country_code text,
  city_id uuid references public.cities (id) on delete set null,
  website text,
  phone text,
  opening_hours text,
  osm_type text check (osm_type is null or osm_type in ('node', 'way', 'relation')),
  osm_id bigint,
  osm_tags jsonb,
  source text not null default 'osm' check (source in ('osm', 'curated', 'suggestion')),
  -- Facts read from the website; manual_facts (editor research) win over them.
  facts jsonb not null default '{}'::jsonb,
  manual_facts jsonb not null default '{}'::jsonb,
  evidence_score numeric not null default 0,
  confidence text not null default 'none' check (confidence in ('none', 'low', 'medium', 'high')),
  status text not null default 'new' check (status in (
    'new',           -- waiting for its website to be read
    'needs_review',  -- enough evidence to consider, an admin decides
    'published',     -- live as a place (place_id)
    'insufficient',  -- not enough evidence of laptop friendliness; re-read later
    'rejected',      -- the venue says no laptops, or an admin rejected it
    'duplicate',     -- already listed as another place (place_id)
    'no_city',       -- good enough, but no Cosurfing city within max_city_km yet
    'unverifiable'   -- no working website to read
  )),
  status_reason text,
  place_id uuid references public.places (id) on delete set null,
  content_hash text,
  verify_attempts smallint not null default 0,
  verifying_until timestamptz,
  verified_at timestamptz,
  next_verify_at timestamptz not null default now(),
  last_error text,
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index discovery_candidates_osm_idx on public.discovery_candidates (osm_type, osm_id) where osm_id is not null;
create index discovery_candidates_verify_idx on public.discovery_candidates (next_verify_at)
  where website is not null and status in ('new', 'insufficient', 'needs_review', 'published', 'no_city');
create index discovery_candidates_status_idx on public.discovery_candidates (status, category, evidence_score desc);
create index discovery_candidates_lat_lng_idx on public.discovery_candidates (lat, lng);
create index discovery_candidates_place_idx on public.discovery_candidates (place_id) where place_id is not null;

create trigger discovery_candidates_updated_at before update on public.discovery_candidates
  for each row execute function public.set_updated_at();

create table public.discovery_evidence (
  id bigint generated always as identity primary key,
  candidate_id uuid not null references public.discovery_candidates (id) on delete cascade,
  source_kind text not null check (source_kind in ('osm', 'website', 'review', 'manual')),
  url text not null check (url ~* '^https?://'),
  signal text not null references public.discovery_signals (signal),
  snippet text check (snippet is null or char_length(snippet) <= 300),
  language text check (language is null or char_length(language) <= 8),
  retrieved_at timestamptz not null default now(),
  unique (candidate_id, source_kind, url, signal)
);
create index discovery_evidence_candidate_idx on public.discovery_evidence (candidate_id);

alter table public.discovery_settings enable row level security;
alter table public.discovery_signals enable row level security;
alter table public.discovery_tiles enable row level security;
alter table public.discovery_candidates enable row level security;
alter table public.discovery_evidence enable row level security;

create policy "admins read discovery settings" on public.discovery_settings
  for select to authenticated using ((select public.is_admin()));
create policy "admins update discovery settings" on public.discovery_settings
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "signals are readable" on public.discovery_signals for select using (true);
create policy "admins read discovery tiles" on public.discovery_tiles
  for select to authenticated using ((select public.is_admin()));
create policy "admins read discovery candidates" on public.discovery_candidates
  for select to authenticated using ((select public.is_admin()));
create policy "admins read discovery evidence" on public.discovery_evidence
  for select to authenticated using ((select public.is_admin()));

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- "Climbing District – Pont de Neuilly" and "climbing district pont-de-neuilly" compare equal.
create or replace function public.discovery_norm_name(p_name text)
returns text
language sql
stable
set search_path = public, extensions
as $$
  select trim(regexp_replace(lower(extensions.unaccent(coalesce(p_name, ''))), '[^a-z0-9]+', ' ', 'g'));
$$;

create or replace function public.discovery_nearest_city(p_lat double precision, p_lng double precision)
returns uuid
language sql
stable
set search_path = public
as $$
  select c.id
    from public.cities c
   where c.status = 'active'
     and c.lat between p_lat - 1 and p_lat + 1
     and public.approx_distance_km(c.lat, c.lng, p_lat, p_lng)
         <= (select max_city_km from public.discovery_settings)
   order by public.approx_distance_km(c.lat, c.lng, p_lat, p_lng)
   limit 1;
$$;

-- ---------------------------------------------------------------------------
-- Step 1: tiles and OSM candidates
-- ---------------------------------------------------------------------------

-- 'world' covers the inhabited latitudes with p_step° tiles (busy tiles split themselves);
-- 'cities' adds one tile per active city with its crawl radius, biggest cities first.
create or replace function public.seed_discovery_tiles(p_category text, p_mode text default 'world', p_step numeric default 10)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer := 0;
begin
  if p_category not in ('active', 'hotel') then
    raise exception 'unknown category %', p_category;
  end if;
  if p_mode = 'world' then
    insert into public.discovery_tiles (category, south, west, north, east)
    select p_category, s, w, least(s + p_step, 80), least(w + p_step, 180)
      from generate_series(-60::numeric, 80 - p_step, p_step) s
     cross join generate_series(-180::numeric, 180 - p_step, p_step) w
    on conflict (category, south, west, north, east) do update
      set status = 'queued', run_after = now(), attempts = 0
      where discovery_tiles.status in ('done', 'failed');
    get diagnostics v_count = row_count;
  elsif p_mode = 'cities' then
    insert into public.discovery_tiles (category, south, west, north, east, city_id, priority)
    select p_category,
           c.lat - c.crawl_radius_km / 111.0,
           c.lng - c.crawl_radius_km / (111.0 * greatest(cos(radians(c.lat)), 0.05)),
           c.lat + c.crawl_radius_km / 111.0,
           c.lng + c.crawl_radius_km / (111.0 * greatest(cos(radians(c.lat)), 0.05)),
           c.id,
           least(coalesce(c.population, 0) / 100000, 100)::int + case when c.is_hotspot then 20 else 0 end
      from public.cities c
     where c.status = 'active'
    on conflict (category, south, west, north, east) do update
      set status = 'queued', run_after = now(), attempts = 0
      where discovery_tiles.status in ('done', 'failed');
    get diagnostics v_count = row_count;
  else
    raise exception 'unknown mode %', p_mode;
  end if;
  return v_count;
end;
$$;

create or replace function public.claim_discovery_tile()
returns table (tile_id bigint, category text, south double precision, west double precision,
               north double precision, east double precision, depth smallint)
language plpgsql
security definer
set search_path = public
as $$
declare
  t public.discovery_tiles;
begin
  update public.discovery_tiles d
     set status = 'queued', run_after = now() + interval '5 minutes'
   where d.status = 'running' and d.started_at < now() - interval '10 minutes' and d.attempts < 3;
  update public.discovery_tiles d
     set status = 'failed', finished_at = now(), error = coalesce(d.error, 'timed out')
   where d.status = 'running' and d.started_at < now() - interval '10 minutes' and d.attempts >= 3;

  select * into t from public.discovery_tiles d
   where d.status = 'queued' and d.run_after <= now()
   order by d.priority desc, d.depth desc, d.created_at asc
   limit 1
   for update skip locked;
  if t.id is null then
    return;
  end if;
  update public.discovery_tiles d set status = 'running', started_at = now(), attempts = d.attempts + 1 where d.id = t.id;
  return query select t.id, t.category, t.south, t.west, t.north, t.east, t.depth;
end;
$$;

create or replace function public.finish_discovery_tile(p_tile_id bigint, p_ok boolean, p_error text, p_stats jsonb, p_split boolean default false)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  t public.discovery_tiles;
  mid_lat double precision;
  mid_lng double precision;
begin
  select * into t from public.discovery_tiles where id = p_tile_id;
  if t.id is null then
    return;
  end if;
  if p_split and t.depth < 8 then
    mid_lat := (t.south + t.north) / 2;
    mid_lng := (t.west + t.east) / 2;
    insert into public.discovery_tiles (category, south, west, north, east, city_id, depth, priority)
    values (t.category, t.south, t.west, mid_lat, mid_lng, t.city_id, t.depth + 1, t.priority),
           (t.category, t.south, mid_lng, mid_lat, t.east, t.city_id, t.depth + 1, t.priority),
           (t.category, mid_lat, t.west, t.north, mid_lng, t.city_id, t.depth + 1, t.priority),
           (t.category, mid_lat, mid_lng, t.north, t.east, t.city_id, t.depth + 1, t.priority)
    on conflict (category, south, west, north, east) do update
      set status = 'queued', run_after = now(), attempts = 0
      where discovery_tiles.status in ('done', 'failed');
    update public.discovery_tiles set status = 'split', finished_at = now(), stats = p_stats, error = null where id = t.id;
  elsif p_ok then
    update public.discovery_tiles set status = 'done', finished_at = now(), stats = p_stats, error = null where id = t.id;
  else
    update public.discovery_tiles
       set status = case when attempts >= 3 then 'failed' else 'queued' end,
           run_after = now() + (attempts * interval '15 minutes'),
           finished_at = now(),
           error = left(p_error, 500)
     where id = t.id;
  end if;
end;
$$;

-- Items: { osm_type, osm_id, name, kind, lat, lng, address, website, phone, opening_hours, country_code, tags }.
-- Matches by OSM id, then by a near place with a similar name (a curated entry gets its OSM id).
create or replace function public.upsert_discovery_candidates(p_category text, p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  item jsonb;
  v_id uuid;
  v_existing public.discovery_candidates;
  v_name text;
  v_norm text;
  v_lat double precision;
  v_lng double precision;
  v_website text;
  v_inserted integer := 0;
  v_updated integer := 0;
  v_merged integer := 0;
  v_osm_url text;
  v_ia text;
begin
  if p_category not in ('active', 'hotel') then
    raise exception 'unknown category %', p_category;
  end if;
  for item in select * from jsonb_array_elements(p_items) loop
    v_name := left(nullif(trim(item ->> 'name'), ''), 120);
    v_lat := (item ->> 'lat')::double precision;
    v_lng := (item ->> 'lng')::double precision;
    continue when v_name is null or v_lat is null or v_lng is null;
    v_norm := public.discovery_norm_name(v_name);
    v_website := nullif(trim(item ->> 'website'), '');
    if v_website is not null and v_website !~* '^https?://[^\s/]+\.[^\s]+$' then
      v_website := null;
    end if;

    select * into v_existing from public.discovery_candidates
     where osm_type = item ->> 'osm_type' and osm_id = (item ->> 'osm_id')::bigint;
    if v_existing.id is null then
      select * into v_existing from public.discovery_candidates c
       where c.category = p_category
         and c.osm_id is null
         and c.lat between v_lat - 0.002 and v_lat + 0.002
         and c.lng between v_lng - 0.003 and v_lng + 0.003
         and public.approx_distance_km(c.lat, c.lng, v_lat, v_lng) < 0.15
         and extensions.similarity(c.name_norm, v_norm) >= 0.5
       order by public.approx_distance_km(c.lat, c.lng, v_lat, v_lng)
       limit 1;
      if v_existing.id is not null then
        v_merged := v_merged + 1;
      end if;
    end if;

    if v_existing.id is null then
      insert into public.discovery_candidates (
        category, kind, name, name_norm, lat, lng, address, country_code, city_id, website, phone,
        opening_hours, osm_type, osm_id, osm_tags, source, status, status_reason
      ) values (
        p_category, item ->> 'kind', v_name, v_norm, v_lat, v_lng, item ->> 'address', item ->> 'country_code',
        public.discovery_nearest_city(v_lat, v_lng), v_website, item ->> 'phone', item ->> 'opening_hours',
        item ->> 'osm_type', (item ->> 'osm_id')::bigint, item -> 'tags', 'osm',
        case when v_website is null then 'unverifiable' else 'new' end,
        case when v_website is null then 'no_website' end
      )
      returning id into v_id;
      v_inserted := v_inserted + 1;
    else
      v_id := v_existing.id;
      update public.discovery_candidates c set
        osm_type = coalesce(c.osm_type, item ->> 'osm_type'),
        osm_id = coalesce(c.osm_id, (item ->> 'osm_id')::bigint),
        osm_tags = item -> 'tags',
        kind = coalesce(item ->> 'kind', c.kind),
        name = case when c.source = 'curated' then c.name else v_name end,
        name_norm = case when c.source = 'curated' then c.name_norm else v_norm end,
        address = case when c.source = 'curated' then coalesce(c.address, item ->> 'address') else coalesce(item ->> 'address', c.address) end,
        country_code = coalesce(item ->> 'country_code', c.country_code),
        city_id = coalesce(c.city_id, public.discovery_nearest_city(c.lat, c.lng)),
        website = case when c.source = 'curated' then coalesce(c.website, v_website) else coalesce(v_website, c.website) end,
        phone = coalesce(c.phone, item ->> 'phone'),
        opening_hours = coalesce(item ->> 'opening_hours', c.opening_hours),
        last_seen_at = now(),
        -- A new website is worth reading right away.
        next_verify_at = case
          when v_website is not null and c.website is null then now()
          when v_website is not null and v_website is distinct from c.website and c.source <> 'curated' then now()
          else c.next_verify_at end,
        status = case when c.status = 'unverifiable' and v_website is not null and c.website is null then 'new' else c.status end
      where c.id = v_id;
      v_updated := v_updated + 1;
    end if;

    v_ia := item -> 'tags' ->> 'internet_access';
    if v_ia in ('wlan', 'yes', 'wifi', 'public', 'customers') and item ->> 'osm_id' is not null then
      v_osm_url := 'https://www.openstreetmap.org/' || (item ->> 'osm_type') || '/' || (item ->> 'osm_id');
      insert into public.discovery_evidence (candidate_id, source_kind, url, signal, snippet)
      values (v_id, 'osm', v_osm_url, 'wifi', 'internet_access=' || v_ia)
      on conflict (candidate_id, source_kind, url, signal) do update set retrieved_at = now();
    end if;
  end loop;
  return jsonb_build_object('inserted', v_inserted, 'updated', v_updated, 'merged', v_merged);
end;
$$;

-- ---------------------------------------------------------------------------
-- Step 2 and 3: website evidence, scoring, publishing
-- ---------------------------------------------------------------------------

create or replace function public.claim_discovery_candidates(p_limit integer default 10)
returns table (id uuid, category text, name text, website text, content_hash text, country_code text)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
    with picked as (
      select c.id from public.discovery_candidates c
       where c.website is not null
         and c.next_verify_at <= now()
         and (c.verifying_until is null or c.verifying_until < now())
         and c.status in ('new', 'insufficient', 'needs_review', 'published', 'no_city')
       -- New candidates near a Cosurfing city first: those can be published.
       order by (c.status = 'new') desc, (c.city_id is not null) desc, c.next_verify_at asc
       limit least(greatest(p_limit, 1), 50)
       for update skip locked
    )
    update public.discovery_candidates c
       set verifying_until = now() + interval '10 minutes'
      from picked
     where c.id = picked.id
    returning c.id, c.category, c.name, c.website, c.content_hash, c.country_code;
end;
$$;

-- Score, confidence and verdict from the stored evidence (one weight per signal).
create or replace function public.discovery_assess(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with s as (select * from public.discovery_settings),
  ev as (
    select distinct on (e.signal) e.signal, g.kind, g.weight, e.source_kind
      from public.discovery_evidence e
      join public.discovery_signals g on g.signal = e.signal
     where e.candidate_id = p_id
     order by e.signal, (e.source_kind in ('manual', 'website')) desc
  ),
  agg as (
    select greatest(coalesce(sum(ev.weight) filter (where ev.kind <> 'blocker'), 0), 0) as score,
           coalesce(bool_or(ev.kind = 'blocker'), false) as blocked,
           coalesce(bool_or(ev.kind = 'work' and ev.source_kind in ('website', 'manual', 'review')), false) as work,
           coalesce(bool_or(ev.source_kind in ('website', 'manual')), false) as official
      from ev
  )
  select jsonb_build_object(
    'score', round(agg.score, 2),
    'work', agg.work,
    'confidence', case
      when agg.blocked then 'none'
      when agg.work and agg.official and agg.score >= s.publish_threshold then 'high'
      when agg.work and agg.score >= s.review_threshold then 'medium'
      when agg.score > 0 then 'low'
      else 'none' end,
    'verdict', case
      when agg.blocked then 'rejected'
      when agg.work and agg.official and agg.score >= s.publish_threshold then 'publish'
      when agg.work and agg.score >= s.review_threshold then 'needs_review'
      else 'insufficient' end
  )
  from agg, s;
$$;

-- Place columns from the candidate's facts and evidence. Editor facts win over website facts,
-- facts win over what a signal implies.
create or replace function public.discovery_place_fields(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with c as (
    select d.*, d.facts || d.manual_facts as f from public.discovery_candidates d where d.id = p_id
  ),
  sig as (
    select coalesce(array_agg(distinct e.signal), '{}') as s from public.discovery_evidence e where e.candidate_id = p_id
  )
  select jsonb_strip_nulls(jsonb_build_object(
    'wifi', coalesce(c.f ->> 'wifi', case when 'wifi' = any(sig.s) then 'yes' end),
    'power_outlets', coalesce(c.f ->> 'power_outlets', case when 'power_outlets' = any(sig.s) then 'some' end),
    'calls', coalesce(c.f ->> 'calls', case when 'phone_booth' = any(sig.s) then 'yes' end),
    'non_guest_work', coalesce(
      c.f ->> 'non_guest_work',
      case when 'work_without_membership' = any(sig.s) then 'yes' when 'members_only' = any(sig.s) then 'no' end
    ),
    'non_guest_note', c.f ->> 'non_guest_note',
    'access', c.f ->> 'access',
    'access_note', c.f ->> 'access_note',
    'opening_hours', coalesce(c.f ->> 'opening_hours', c.opening_hours),
    'description', c.f ->> 'description',
    'laptops', case
      when 'no_laptops' = any(sig.s) then 'not_allowed'
      when 'coworking_space' = any(sig.s) or 'laptop_friendly' = any(sig.s) then 'welcome' end,
    'day_pass_cents', case
      when c.f -> 'day_pass' ->> 'currency' = 'EUR' then round((c.f -> 'day_pass' ->> 'amount')::numeric * 100)::int end
  ))
  from c, sig;
$$;

create or replace function public.discovery_publish(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  c public.discovery_candidates;
  v_city public.cities;
  v_place public.places;
  f jsonb;
  v_laptop jsonb;
  v_hours_note text;
begin
  select * into c from public.discovery_candidates where id = p_id for update;
  if c.id is null then
    raise exception 'candidate not found';
  end if;

  select * into v_city from public.cities where id = public.discovery_nearest_city(c.lat, c.lng);
  if v_city.id is null then
    update public.discovery_candidates set status = 'no_city', status_reason = 'no_city_within_range' where id = p_id;
    return jsonb_build_object('status', 'no_city');
  end if;

  if c.place_id is not null then
    select * into v_place from public.places where id = c.place_id;
  end if;
  if v_place.id is null and c.osm_id is not null then
    select * into v_place from public.places where osm_type = c.osm_type and osm_id = c.osm_id;
  end if;
  if v_place.id is null then
    select p.* into v_place from public.places p
     where p.status <> 'archived'
       and p.lat between c.lat - 0.002 and c.lat + 0.002
       and p.lng between c.lng - 0.003 and c.lng + 0.003
       and public.approx_distance_km(p.lat, p.lng, c.lat, c.lng) < 0.15
       and extensions.similarity(public.discovery_norm_name(p.name), c.name_norm) >= 0.5
     order by public.approx_distance_km(p.lat, p.lng, c.lat, c.lng)
     limit 1;
  end if;

  -- Already listed by the crawler, a member or an editor as another kind of place: keep that
  -- listing as it is and link the candidate to it.
  if v_place.id is not null and v_place.source <> 'discovery' and v_place.category not in ('active', 'hotel') then
    update public.discovery_candidates
       set status = 'duplicate', status_reason = 'listed_as_' || v_place.category, place_id = v_place.id, city_id = v_city.id
     where id = p_id;
    return jsonb_build_object('status', 'duplicate', 'place_id', v_place.id);
  end if;

  f := public.discovery_place_fields(p_id);
  v_laptop := case f ->> 'laptops'
    when 'welcome' then '{"mo":{"mode":"all"},"tu":{"mode":"all"},"we":{"mode":"all"},"th":{"mode":"all"},"fr":{"mode":"all"},"sa":{"mode":"all"},"su":{"mode":"all"}}'::jsonb
    when 'not_allowed' then '{"mo":{"mode":"none"},"tu":{"mode":"none"},"we":{"mode":"none"},"th":{"mode":"none"},"fr":{"mode":"none"},"sa":{"mode":"none"},"su":{"mode":"none"}}'::jsonb
  end;

  if v_place.id is null then
    insert into public.places (
      city_id, slug, name, category, status, source, description, address, lat, lng, website, phone,
      opening_hours, wifi, power_outlets, calls, access, access_note, non_guest_work, non_guest_note,
      laptop_hours, laptop_source, day_pass_price_cents, osm_type, osm_id, osm_tags, last_verified_at, locked_fields
    ) values (
      v_city.id,
      public.place_slug(c.name, v_city.slug, coalesce(c.osm_id, abs(hashtext(c.id::text))::bigint)),
      c.name, c.category, 'published', 'discovery', f ->> 'description', c.address, c.lat, c.lng, c.website, c.phone,
      f ->> 'opening_hours',
      coalesce(f ->> 'wifi', 'unknown'), coalesce(f ->> 'power_outlets', 'unknown'), coalesce(f ->> 'calls', 'unknown'),
      coalesce(f ->> 'access', 'unknown'), left(f ->> 'access_note', 200),
      coalesce(f ->> 'non_guest_work', 'unknown'), left(f ->> 'non_guest_note', 200),
      v_laptop, case when v_laptop is not null then 'venue' end,
      (f ->> 'day_pass_cents')::int,
      c.osm_type, c.osm_id, c.osm_tags, coalesce(c.verified_at, now())::date,
      array['category']
    )
    returning * into v_place;
  else
    -- Fields an admin or owner edited are in locked_fields and stay as they are.
    update public.places p set
      city_id = case when 'city_id' = any(p.locked_fields) then p.city_id else v_city.id end,
      name = case when 'name' = any(p.locked_fields) then p.name else c.name end,
      category = case when 'category' = any(p.locked_fields) then p.category else c.category end,
      status = case when p.status = 'archived' or 'status' = any(p.locked_fields) then p.status else 'published' end,
      description = case when 'description' = any(p.locked_fields) then p.description else coalesce(f ->> 'description', p.description) end,
      address = case when 'address' = any(p.locked_fields) then p.address else coalesce(c.address, p.address) end,
      lat = case when 'lat' = any(p.locked_fields) then p.lat else c.lat end,
      lng = case when 'lng' = any(p.locked_fields) then p.lng else c.lng end,
      website = case when 'website' = any(p.locked_fields) then p.website else coalesce(c.website, p.website) end,
      phone = case when 'phone' = any(p.locked_fields) then p.phone else coalesce(c.phone, p.phone) end,
      opening_hours = case when 'opening_hours' = any(p.locked_fields) then p.opening_hours else coalesce(f ->> 'opening_hours', p.opening_hours) end,
      wifi = case when 'wifi' = any(p.locked_fields) then p.wifi else coalesce(f ->> 'wifi', p.wifi) end,
      power_outlets = case when 'power_outlets' = any(p.locked_fields) then p.power_outlets else coalesce(f ->> 'power_outlets', p.power_outlets) end,
      calls = case when 'calls' = any(p.locked_fields) then p.calls else coalesce(f ->> 'calls', p.calls) end,
      access = case when 'access' = any(p.locked_fields) then p.access else coalesce(f ->> 'access', p.access) end,
      access_note = case when 'access_note' = any(p.locked_fields) then p.access_note else coalesce(left(f ->> 'access_note', 200), p.access_note) end,
      non_guest_work = case when 'non_guest_work' = any(p.locked_fields) then p.non_guest_work else coalesce(f ->> 'non_guest_work', p.non_guest_work) end,
      non_guest_note = case when 'non_guest_note' = any(p.locked_fields) then p.non_guest_note else coalesce(left(f ->> 'non_guest_note', 200), p.non_guest_note) end,
      laptop_hours = case when 'laptop_hours' = any(p.locked_fields) or p.laptop_source in ('team', 'community') then p.laptop_hours else coalesce(v_laptop, p.laptop_hours) end,
      laptop_source = case when 'laptop_hours' = any(p.locked_fields) or p.laptop_source in ('team', 'community') then p.laptop_source
                           when v_laptop is not null then 'venue' else p.laptop_source end,
      day_pass_price_cents = case when 'day_pass_price_cents' = any(p.locked_fields) then p.day_pass_price_cents
                                  else coalesce((f ->> 'day_pass_cents')::int, p.day_pass_price_cents) end,
      osm_type = coalesce(p.osm_type, c.osm_type),
      osm_id = coalesce(p.osm_id, c.osm_id),
      osm_tags = coalesce(c.osm_tags, p.osm_tags),
      last_verified_at = coalesce(c.verified_at, now())::date
    where p.id = v_place.id
    returning * into v_place;
  end if;

  update public.discovery_candidates
     set status = 'published', status_reason = null, place_id = v_place.id, city_id = v_city.id
   where id = p_id;
  return jsonb_build_object('status', 'published', 'place_id', v_place.id, 'slug', v_place.slug);
end;
$$;

-- Applies the verdict. Admin decisions (reviewed_at) stick until new evidence finds a blocker.
create or replace function public.discovery_apply(p_id uuid, p_publish boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.discovery_candidates;
  a jsonb;
  v_publish boolean;
  v_result jsonb;
begin
  select * into c from public.discovery_candidates where id = p_id;
  a := public.discovery_assess(p_id);
  update public.discovery_candidates
     set evidence_score = (a ->> 'score')::numeric, confidence = a ->> 'confidence'
   where id = p_id;

  if c.reviewed_at is not null and c.status in ('rejected', 'published', 'duplicate') and a ->> 'verdict' <> 'rejected' then
    if c.status = 'published' then
      v_result := public.discovery_publish(p_id);
    end if;
    return a || jsonb_build_object('status', c.status, 'sticky', true);
  end if;

  v_publish := p_publish or (select auto_publish from public.discovery_settings);
  if a ->> 'verdict' = 'publish' and (v_publish or c.status = 'published') then
    v_result := public.discovery_publish(p_id);
    return a || v_result;
  elsif a ->> 'verdict' = 'rejected' and c.status = 'published' then
    -- Live place, but the venue now says no laptops: an admin decides.
    update public.discovery_candidates set status = 'needs_review', status_reason = 'blocker_on_live_place' where id = p_id;
    return a || jsonb_build_object('status', 'needs_review');
  elsif c.status = 'published' then
    -- Weaker evidence than before: keep the live place, refresh its facts, flag it for a look.
    v_result := public.discovery_publish(p_id);
    update public.discovery_candidates set status_reason = 'evidence_weakened' where id = p_id and a ->> 'verdict' <> 'publish';
    return a || v_result;
  else
    update public.discovery_candidates
       set status = case a ->> 'verdict'
                      when 'publish' then 'needs_review'
                      when 'needs_review' then 'needs_review'
                      when 'rejected' then 'rejected'
                      else 'insufficient' end,
           status_reason = case a ->> 'verdict'
                      when 'publish' then 'high_confidence'
                      when 'rejected' then 'venue_says_no_laptops'
                      when 'insufficient' then case when (a ->> 'work')::boolean then 'weak_evidence' else 'no_work_signal' end
                      else null end
     where id = p_id;
    return a || jsonb_build_object('status', (select status from public.discovery_candidates where id = p_id));
  end if;
end;
$$;

-- Evidence: [{ source_kind, url, signal, snippet, language }]; facts: { wifi, power_outlets, calls,
-- day_pass: { amount, currency }, opening_hours, description, non_guest_work … }.
create or replace function public.save_discovery_result(
  p_id uuid,
  p_status text,
  p_evidence jsonb default '[]'::jsonb,
  p_facts jsonb default '{}'::jsonb,
  p_content_hash text default null,
  p_website text default null,
  p_error text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.discovery_candidates;
  s public.discovery_settings;
  e jsonb;
begin
  select * into c from public.discovery_candidates where id = p_id for update;
  if c.id is null then
    raise exception 'candidate not found';
  end if;
  select * into s from public.discovery_settings;

  if p_status <> 'done' then
    update public.discovery_candidates
       set verifying_until = null,
           verify_attempts = verify_attempts + 1,
           last_error = left(coalesce(p_error, p_status), 300),
           next_verify_at = now() + least(power(2, verify_attempts), 30) * interval '1 day',
           status = case when p_status in ('dead', 'skipped', 'blocked') and verify_attempts + 1 >= 3 and status in ('new', 'insufficient')
                         then 'unverifiable' else status end,
           status_reason = case when p_status in ('dead', 'skipped', 'blocked') and verify_attempts + 1 >= 3 and status in ('new', 'insufficient')
                         then 'website_' || p_status else status_reason end
     where id = p_id;
    return jsonb_build_object('status', p_status);
  end if;

  if p_content_hash is not null and p_content_hash = c.content_hash and c.status <> 'new' then
    update public.discovery_candidates
       set verifying_until = null, verified_at = now(), verify_attempts = 0, last_error = null,
           next_verify_at = now() + s.reverify_days * interval '1 day'
     where id = p_id;
    return jsonb_build_object('status', c.status, 'unchanged', true);
  end if;

  delete from public.discovery_evidence where candidate_id = p_id and source_kind = 'website';
  for e in select * from jsonb_array_elements(coalesce(p_evidence, '[]'::jsonb)) loop
    continue when coalesce(e ->> 'url', '') !~* '^https?://'
      or not exists (select 1 from public.discovery_signals g where g.signal = e ->> 'signal');
    insert into public.discovery_evidence (candidate_id, source_kind, url, signal, snippet, language)
    values (p_id, 'website', left(e ->> 'url', 1000), e ->> 'signal', left(e ->> 'snippet', 300), left(e ->> 'language', 8))
    on conflict (candidate_id, source_kind, url, signal) do nothing;
  end loop;

  update public.discovery_candidates
     set facts = coalesce(p_facts, '{}'::jsonb),
         website = case when p_website ~* '^https?://[^\s/]+\.[^\s]+$' and source <> 'curated' then p_website else website end,
         content_hash = p_content_hash,
         verifying_until = null,
         verified_at = now(),
         verify_attempts = 0,
         last_error = null,
         next_verify_at = now() + s.reverify_days * interval '1 day'
   where id = p_id;

  return public.discovery_apply(p_id, false);
end;
$$;

-- Editor research (scripts/data/discovery/*.json via scripts/import-discoveries.mjs). Each item:
-- { category, name, kind, address, lat, lng, country_code, website, phone, osm_type, osm_id,
--   facts: { … , unverified: [text] }, evidence: [{ url, signal, snippet, language }] }.
-- Re-running replaces the item's manual evidence; candidates are matched by OSM id, then by name and position.
create or replace function public.discovery_import_curated(p_items jsonb, p_publish boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  item jsonb;
  e jsonb;
  v_id uuid;
  v_norm text;
  v_lat double precision;
  v_lng double precision;
  v_results jsonb := '[]'::jsonb;
  v_result jsonb;
begin
  for item in select * from jsonb_array_elements(p_items) loop
    if item ->> 'category' not in ('active', 'hotel') then
      raise exception 'unknown category for %', item ->> 'name';
    end if;
    v_lat := (item ->> 'lat')::double precision;
    v_lng := (item ->> 'lng')::double precision;
    v_norm := public.discovery_norm_name(item ->> 'name');
    v_id := null;
    if item ->> 'osm_id' is not null then
      select id into v_id from public.discovery_candidates
       where osm_type = item ->> 'osm_type' and osm_id = (item ->> 'osm_id')::bigint;
    end if;
    if v_id is null then
      select id into v_id from public.discovery_candidates c
       where c.category = item ->> 'category'
         and public.approx_distance_km(c.lat, c.lng, v_lat, v_lng) < 0.15
         and extensions.similarity(c.name_norm, v_norm) >= 0.5
       order by public.approx_distance_km(c.lat, c.lng, v_lat, v_lng)
       limit 1;
    end if;

    if v_id is null then
      insert into public.discovery_candidates (
        category, kind, name, name_norm, lat, lng, address, country_code, city_id, website, phone,
        osm_type, osm_id, source, manual_facts, status, verified_at, next_verify_at
      ) values (
        item ->> 'category', item ->> 'kind', item ->> 'name', v_norm, v_lat, v_lng, item ->> 'address',
        item ->> 'country_code', public.discovery_nearest_city(v_lat, v_lng), item ->> 'website', item ->> 'phone',
        item ->> 'osm_type', (item ->> 'osm_id')::bigint, 'curated', coalesce(item -> 'facts', '{}'::jsonb), 'new',
        coalesce((item ->> 'checked_on')::timestamptz, now()),
        -- The pipeline re-reads the website later to catch changes; the editor's facts stay on top.
        now() + (select reverify_days from public.discovery_settings) * interval '1 day'
      )
      returning id into v_id;
    else
      update public.discovery_candidates set
        category = item ->> 'category',
        kind = coalesce(item ->> 'kind', kind),
        name = item ->> 'name',
        name_norm = v_norm,
        lat = v_lat,
        lng = v_lng,
        address = coalesce(item ->> 'address', address),
        country_code = coalesce(item ->> 'country_code', country_code),
        city_id = public.discovery_nearest_city(v_lat, v_lng),
        website = coalesce(item ->> 'website', website),
        phone = coalesce(item ->> 'phone', phone),
        osm_type = coalesce(item ->> 'osm_type', osm_type),
        osm_id = coalesce((item ->> 'osm_id')::bigint, osm_id),
        source = 'curated',
        manual_facts = coalesce(item -> 'facts', '{}'::jsonb),
        verified_at = coalesce((item ->> 'checked_on')::timestamptz, now())
      where id = v_id;
    end if;

    delete from public.discovery_evidence where candidate_id = v_id and source_kind = 'manual';
    for e in select * from jsonb_array_elements(coalesce(item -> 'evidence', '[]'::jsonb)) loop
      insert into public.discovery_evidence (candidate_id, source_kind, url, signal, snippet, language, retrieved_at)
      values (v_id, 'manual', e ->> 'url', e ->> 'signal', left(e ->> 'snippet', 300), e ->> 'language',
              coalesce((item ->> 'checked_on')::timestamptz, now()))
      on conflict (candidate_id, source_kind, url, signal) do update set snippet = excluded.snippet, retrieved_at = excluded.retrieved_at;
    end loop;

    v_result := public.discovery_apply(v_id, p_publish);
    v_results := v_results || jsonb_build_array(jsonb_build_object('name', item ->> 'name', 'candidate_id', v_id) || v_result);
  end loop;
  return v_results;
end;
$$;

-- Daily: re-scan tiles after 60 days, retry candidates that had no city, unstick claims.
create or replace function public.enqueue_due_discovery()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tiles integer;
  v_cities integer := 0;
  r record;
begin
  update public.discovery_tiles
     set status = 'queued', run_after = now(), attempts = 0
   where status = 'done' and finished_at < now() - interval '60 days';
  get diagnostics v_tiles = row_count;

  update public.discovery_candidates set verifying_until = null where verifying_until < now();

  for r in
    select c.id from public.discovery_candidates c
     where c.status = 'no_city' and public.discovery_nearest_city(c.lat, c.lng) is not null
     limit 500
  loop
    perform public.discovery_apply(r.id, false);
    v_cities := v_cities + 1;
  end loop;
  return jsonb_build_object('tiles_requeued', v_tiles, 'no_city_retried', v_cities);
end;
$$;

revoke all on function public.seed_discovery_tiles(text, text, numeric) from public, anon, authenticated;
revoke all on function public.claim_discovery_tile() from public, anon, authenticated;
revoke all on function public.finish_discovery_tile(bigint, boolean, text, jsonb, boolean) from public, anon, authenticated;
revoke all on function public.upsert_discovery_candidates(text, jsonb) from public, anon, authenticated;
revoke all on function public.claim_discovery_candidates(integer) from public, anon, authenticated;
revoke all on function public.discovery_assess(uuid) from public, anon, authenticated;
revoke all on function public.discovery_place_fields(uuid) from public, anon, authenticated;
revoke all on function public.discovery_publish(uuid) from public, anon, authenticated;
revoke all on function public.discovery_apply(uuid, boolean) from public, anon, authenticated;
revoke all on function public.save_discovery_result(uuid, text, jsonb, jsonb, text, text, text) from public, anon, authenticated;
revoke all on function public.discovery_import_curated(jsonb, boolean) from public, anon, authenticated;
revoke all on function public.enqueue_due_discovery() from public, anon, authenticated;
revoke all on function public.discovery_nearest_city(double precision, double precision) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Public: why a place is listed
-- ---------------------------------------------------------------------------

-- Sources, confidence and open questions for a published place found by the pipeline.
create or replace function public.get_place_evidence(p_place_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'confidence', c.confidence,
    'score', c.evidence_score,
    'verified_at', c.verified_at,
    'source', c.source,
    'unverified', coalesce((c.facts || c.manual_facts) -> 'unverified', '[]'::jsonb),
    'evidence', coalesce((
      select jsonb_agg(jsonb_build_object(
               'signal', e.signal, 'label', g.label, 'kind', g.kind, 'source_kind', e.source_kind,
               'url', e.url, 'snippet', e.snippet
             ) order by g.weight desc, e.signal, e.source_kind)
        from public.discovery_evidence e
        join public.discovery_signals g on g.signal = e.signal
       where e.candidate_id = c.id
    ), '[]'::jsonb)
  )
    from public.discovery_candidates c
    join public.places p on p.id = c.place_id
   where c.place_id = p_place_id
     and c.status = 'published'
     and p.status = 'published'
   order by c.verified_at desc nulls last
   limit 1;
$$;

revoke all on function public.get_place_evidence(uuid) from public;
grant execute on function public.get_place_evidence(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Admin: review queue and controls (Admin → Discovery)
-- ---------------------------------------------------------------------------

create or replace function public.admin_discovery_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'not allowed';
  end if;
  return jsonb_build_object(
    'settings', (select to_jsonb(s) from public.discovery_settings s),
    'candidates', coalesce((
      select jsonb_object_agg(x.category, x.counts) from (
        select category, jsonb_object_agg(status, n) as counts
          from (select category, status, count(*) as n from public.discovery_candidates group by 1, 2) y
         group by category
      ) x
    ), '{}'::jsonb),
    'tiles', coalesce((
      select jsonb_object_agg(x.category, x.counts) from (
        select category, jsonb_object_agg(status, n) as counts
          from (select category, status, count(*) as n from public.discovery_tiles group by 1, 2) y
         group by category
      ) x
    ), '{}'::jsonb)
  );
end;
$$;

create or replace function public.admin_list_discovery(
  p_status text default 'needs_review',
  p_category text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'not allowed';
  end if;
  return coalesce((
    select jsonb_agg(row_to_json(r)::jsonb order by r.evidence_score desc, r.name)
      from (
        select c.id, c.category, c.kind, c.name, c.address, c.website, c.status, c.status_reason, c.confidence,
               c.evidence_score, c.source, c.verified_at, c.last_error, c.place_id, c.facts || c.manual_facts as facts,
               ci.name as city_name, p.slug as place_slug,
               coalesce((
                 select jsonb_agg(jsonb_build_object('signal', e.signal, 'source_kind', e.source_kind, 'url', e.url, 'snippet', e.snippet)
                                  order by e.signal)
                   from public.discovery_evidence e where e.candidate_id = c.id
               ), '[]'::jsonb) as evidence
          from public.discovery_candidates c
          left join public.cities ci on ci.id = c.city_id
          left join public.places p on p.id = c.place_id
         where (p_status is null or c.status = p_status)
           and (p_category is null or c.category = p_category)
         order by c.evidence_score desc, c.name
         limit least(greatest(p_limit, 1), 200)
        offset greatest(p_offset, 0)
      ) r
  ), '[]'::jsonb);
end;
$$;

-- approve: publish now; reject: hide (and archive the place if it is live); requeue: read the website again.
create or replace function public.admin_discovery_decide(p_id uuid, p_action text, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.discovery_candidates;
  v_result jsonb;
begin
  if not public.is_admin() then
    raise exception 'not allowed';
  end if;
  select * into c from public.discovery_candidates where id = p_id for update;
  if c.id is null then
    raise exception 'candidate not found';
  end if;
  if p_action = 'approve' then
    v_result := public.discovery_publish(p_id);
  elsif p_action = 'reject' then
    update public.discovery_candidates
       set status = 'rejected', status_reason = coalesce(left(p_note, 200), 'admin')
     where id = p_id;
    if c.place_id is not null then
      update public.places set status = 'archived' where id = c.place_id and source = 'discovery';
    end if;
    v_result := jsonb_build_object('status', 'rejected');
  elsif p_action = 'requeue' then
    update public.discovery_candidates
       set next_verify_at = now(), content_hash = null, verifying_until = null,
           status = case when status in ('unverifiable', 'rejected') then 'new' else status end
     where id = p_id;
    v_result := jsonb_build_object('status', 'requeued');
  else
    raise exception 'unknown action %', p_action;
  end if;
  update public.discovery_candidates set reviewed_by = auth.uid(), reviewed_at = now() where id = p_id and p_action <> 'requeue';
  return v_result;
end;
$$;

create or replace function public.admin_seed_discovery(p_category text, p_mode text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'not allowed';
  end if;
  return public.seed_discovery_tiles(p_category, p_mode);
end;
$$;

create or replace function public.admin_set_discovery_auto_publish(p_on boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'not allowed';
  end if;
  update public.discovery_settings set auto_publish = p_on, updated_at = now();
end;
$$;

revoke all on function public.admin_discovery_overview() from public, anon;
revoke all on function public.admin_list_discovery(text, text, integer, integer) from public, anon;
revoke all on function public.admin_discovery_decide(uuid, text, text) from public, anon;
revoke all on function public.admin_seed_discovery(text, text) from public, anon;
revoke all on function public.admin_set_discovery_auto_publish(boolean) from public, anon;
grant execute on function public.admin_discovery_overview() to authenticated;
grant execute on function public.admin_list_discovery(text, text, integer, integer) to authenticated;
grant execute on function public.admin_discovery_decide(uuid, text, text) to authenticated;
grant execute on function public.admin_seed_discovery(text, text) to authenticated;
grant execute on function public.admin_set_discovery_auto_publish(boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Schedule. The functions only run when there is work, so nothing happens until tiles are seeded.
-- ---------------------------------------------------------------------------

select cron.unschedule(jobname)
  from cron.job
 where jobname in ('cosurfing-discover-places', 'cosurfing-verify-places', 'cosurfing-discovery-due');

select cron.schedule(
  'cosurfing-discover-places',
  '*/3 * * * *',
  $$select public.invoke_crawler('discover-places')
     where exists (select 1 from public.discovery_tiles where status = 'queued' and run_after <= now())$$
);
select cron.schedule(
  'cosurfing-verify-places',
  '1-59/2 * * * *',
  $$select public.invoke_crawler('verify-places')
     where exists (
       select 1 from public.discovery_candidates
        where website is not null and next_verify_at <= now()
          and status in ('new', 'insufficient', 'needs_review', 'published', 'no_city')
     )$$
);
select cron.schedule('cosurfing-discovery-due', '29 3 * * *', $$select public.enqueue_due_discovery()$$);
