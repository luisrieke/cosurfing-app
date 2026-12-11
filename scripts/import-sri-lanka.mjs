#!/usr/bin/env node
/**
 * Sri Lanka, in depth: every town in GeoNames cities500 plus the nomad and travel hotspots GeoNames
 * misses (Ahangama, Bandarawela, Tissamaharama, Habarana, Nilaveli, Pasikudah, Kalpitiya, Kitulgala),
 * and the workspaces in scripts/data/sri-lanka.json. Prints idempotent SQL in two steps (run each in
 * the Supabase SQL editor or through the Supabase MCP):
 *
 *   node scripts/import-cities.mjs --dry-run --country LK --min-population 1 --dedupe-km 1.5 --keep-suburbs --keep-namesakes
 *   node scripts/import-sri-lanka.mjs towns  > /tmp/lk-towns.sql
 *   node scripts/import-sri-lanka.mjs places > /tmp/lk-places.sql
 *
 * towns: imports scripts/data/cities.lk.generated.json (written by the dry run above) with
 * import_cities. Towns that are on the site already keep their cover photo (an admin may have picked
 * it). Every Sri Lankan city imports every named café (crawl_all_cafes): few cafés there tag Wi-Fi in
 * OpenStreetMap, so the Wi-Fi-only crawl left Colombo with 19 cafés. Every town is queued for a crawl
 * (bigger towns first) and for hotel, active-space and campus discovery over its crawl area.
 *
 * places: coworking spaces and laptop-friendly cafés researched by hand (`sources` lists the pages
 * checked). A place that is on the map already (same slug, same OSM object, or the same name within
 * 150 m) is updated in place; the rest is added with source "admin" in the nearest city. Every field
 * set here is locked so the crawler no longer overwrites it. Prices are in LKR or USD, so they go into
 * access_note and not into day_pass_price_cents, which the app shows in EUR.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const step = process.argv[2];

const lit = (value) => `'${JSON.stringify(value).replace(/'/g, "''")}'::jsonb`;

// On the site before this import; their covers stay as they are.
const EXISTING = new Set([
  'colombo', 'kandy', 'galle', 'hikkaduwa', 'weligama', 'mirissa', 'ahangama', 'ella', 'unawatuna', 'arugam-bay', 'hiriketiya',
]);
// Covers the Wikidata lookup picked from the wrong place (Bandarawela's shows Adisham Bungalow in Haputale).
const NO_COVER = new Set(['bandarawela']);

function townsSql() {
  const file = path.join(root, 'scripts/data/cities.lk.generated.json');
  if (!existsSync(file)) throw new Error('Run the import-cities dry run for LK first (see the header of this file).');
  const towns = JSON.parse(readFileSync(file, 'utf8')).map((t) => {
    if (!EXISTING.has(t.slug) && !NO_COVER.has(t.slug)) return { ...t, timezone: t.timezone ?? 'Asia/Colombo' };
    const { cover_url: _u, cover_thumb_url: _t, cover_attribution: _a, cover_source_url: _s, ...rest } = t;
    return { ...rest, timezone: t.timezone ?? 'Asia/Colombo' };
  });
  if (towns.some((t) => t.country_code !== 'LK')) throw new Error('cities.lk.generated.json holds towns outside Sri Lanka');

  return `select public.import_cities(${lit(towns)}) as towns;

update public.cities set crawl_all_cafes = true where country_code = 'LK' and not crawl_all_cafes;

-- Bigger towns first; a finished crawl is redone with every named café.
update public.crawl_jobs j
   set priority = 150 + least(coalesce(c.population, 0) / 2000, 100)
  from public.cities c
 where c.id = j.city_id
   and c.country_code = 'LK'
   and j.status = 'queued';

insert into public.crawl_jobs (city_id, priority)
select c.id, 150 + least(coalesce(c.population, 0) / 2000, 100)
  from public.cities c
 where c.country_code = 'LK'
   and c.status = 'active'
   and not exists (select 1 from public.crawl_jobs j where j.city_id = c.id and j.status in ('queued', 'running'));

insert into public.discovery_tiles (category, south, west, north, east, city_id, priority)
select k.category,
       c.lat - c.crawl_radius_km / 111.0,
       c.lng - c.crawl_radius_km / (111.0 * greatest(cos(radians(c.lat)), 0.05)),
       c.lat + c.crawl_radius_km / 111.0,
       c.lng + c.crawl_radius_km / (111.0 * greatest(cos(radians(c.lat)), 0.05)),
       c.id,
       20 + case when c.is_hotspot then 20 else 0 end
  from public.cities c
 cross join (values ('hotel'), ('active'), ('campus')) as k(category)
 where c.country_code = 'LK'
   and c.status = 'active'
on conflict (category, south, west, north, east) do update
  set status = 'queued', run_after = now(), attempts = 0
  where discovery_tiles.status in ('done', 'failed');

select count(*) as towns, count(*) filter (where crawl_all_cafes) as all_cafes
  from public.cities
 where country_code = 'LK' and status = 'active';
`;
}

const CATEGORIES = new Set(['cafe', 'library', 'coworking', 'active']);
const ACCESS = new Set(['open', 'registration', 'on_request', 'application', 'members']);
const WIFI = new Set(['yes', 'no', 'unknown']);

function placesSql() {
  const data = JSON.parse(readFileSync(path.join(root, 'scripts/data/sri-lanka.json'), 'utf8'));
  const seen = new Set();
  const items = data.places.map((p) => {
    const slug = p.slug;
    if (!slug) throw new Error(`${p.name}: no slug`);
    if (seen.has(slug)) throw new Error(`Duplicate slug ${slug}`);
    seen.add(slug);
    if (!CATEGORIES.has(p.category)) throw new Error(`${p.name}: unknown category ${p.category}`);
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) throw new Error(`${p.name}: no coordinates`);
    if (p.lat < 5.8 || p.lat > 9.9 || p.lng < 79.5 || p.lng > 82) throw new Error(`${p.name}: coordinates outside Sri Lanka`);
    if (!p.description) throw new Error(`${p.name}: no description`);
    if (!p.sources?.length) throw new Error(`${p.name}: no sources`);
    if (p.access && !ACCESS.has(p.access)) throw new Error(`${p.name}: unknown access ${p.access}`);
    if (p.wifi && !WIFI.has(p.wifi)) throw new Error(`${p.name}: unknown wifi ${p.wifi}`);
    if (p.access_note && p.access_note.length > 200) throw new Error(`${p.name}: access_note over 200 characters`);
    const locked = ['name', 'category', 'status', 'description', 'address', 'lat', 'lng'];
    for (const f of ['website', 'phone', 'opening_hours', 'access', 'access_note']) if (p[f]) locked.push(f);
    if (p.wifi && p.wifi !== 'unknown') locked.push('wifi');
    return {
      slug,
      name: p.name,
      category: p.category,
      description: p.description,
      address: p.address ?? null,
      lat: p.lat,
      lng: p.lng,
      website: p.website ?? null,
      phone: p.phone ?? null,
      opening_hours: p.opening_hours ?? null,
      wifi: p.wifi ?? 'unknown',
      access: p.access ?? 'unknown',
      access_note: p.access_note ?? null,
      locked,
    };
  });
  const checkedOn = data.checked_on;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(checkedOn ?? '')) throw new Error('sri-lanka.json: checked_on must be YYYY-MM-DD');

  return `with items as (
  select * from jsonb_to_recordset(${lit(items)}) as x(
    slug text, name text, category text, description text, address text, lat double precision, lng double precision,
    website text, phone text, opening_hours text, wifi text, access text, access_note text, locked text[]
  )
),
norm as (
  select i.*, regexp_replace(lower(extensions.unaccent(i.name)), '[^a-z0-9]+', '', 'g') as key from items i
),
candidates as (
  select i.slug, p.id, 0 as rank, 0::double precision as km
    from norm i join public.places p on p.slug = i.slug
  union all
  select i.slug, p.id, 2, public.approx_distance_km(p.lat, p.lng, i.lat, i.lng)
    from norm i
    join public.places p
      on p.lat between i.lat - 0.0015 and i.lat + 0.0015
     and p.lng between i.lng - 0.0025 and i.lng + 0.0025
   where p.status <> 'archived'
     and p.category <> 'coliving'
     and public.approx_distance_km(p.lat, p.lng, i.lat, i.lng) < 0.15
     and (
       strpos(regexp_replace(lower(extensions.unaccent(p.name)), '[^a-z0-9]+', '', 'g'), i.key) > 0
       or strpos(i.key, regexp_replace(lower(extensions.unaccent(p.name)), '[^a-z0-9]+', '', 'g')) > 0
     )
),
matched as (
  select distinct on (slug) slug, id from candidates order by slug, rank, km
),
updated as (
  update public.places p
     set name = i.name,
         category = i.category,
         status = 'published',
         description = i.description,
         address = coalesce(i.address, p.address),
         lat = i.lat,
         lng = i.lng,
         website = coalesce(i.website, p.website),
         phone = coalesce(i.phone, p.phone),
         opening_hours = coalesce(i.opening_hours, p.opening_hours),
         wifi = case when i.wifi = 'unknown' then p.wifi else i.wifi end,
         access = case when i.access = 'unknown' then p.access else i.access end,
         access_note = coalesce(i.access_note, p.access_note),
         last_verified_at = date '${checkedOn}',
         locked_fields = array(select distinct unnest(p.locked_fields || i.locked) order by 1)
    from items i
    join matched m on m.slug = i.slug
   where p.id = m.id
  returning p.slug
),
inserted as (
  insert into public.places (
    city_id, slug, name, category, status, source, description, address, lat, lng, website, phone, opening_hours,
    wifi, access, access_note, last_verified_at, locked_fields
  )
  select c.id,
         case when exists (select 1 from public.places s where s.slug = i.slug) then i.slug || '-' || c.slug else i.slug end,
         i.name, i.category, 'published', 'admin', i.description, i.address, i.lat, i.lng, i.website, i.phone,
         i.opening_hours, i.wifi, i.access, i.access_note, date '${checkedOn}', i.locked
    from items i
    cross join lateral (
      select c.id, c.slug from public.cities c
       where c.status = 'active' and c.country_code = 'LK'
       order by public.approx_distance_km(i.lat, i.lng, c.lat, c.lng)
       limit 1
    ) c
   where not exists (select 1 from matched m where m.slug = i.slug)
  on conflict (slug) do nothing
  returning slug
)
select (select coalesce(json_agg(u.slug order by u.slug), '[]'::json) from updated u) as updated,
       (select coalesce(json_agg(n.slug order by n.slug), '[]'::json) from inserted n) as inserted;
`;
}

if (step === 'towns') process.stdout.write(townsSql());
else if (step === 'places') process.stdout.write(placesSql());
else {
  console.error('Usage: node scripts/import-sri-lanka.mjs towns|places');
  process.exit(1);
}
