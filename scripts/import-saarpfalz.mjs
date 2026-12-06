#!/usr/bin/env node
/**
 * Saarpfalz-Kreis (Homburg, Bexbach, Kirkel, Blieskastel, Mandelbachtal, Gersheim, St. Ingbert) from
 * scripts/data/saarpfalz.json. Prints idempotent SQL in two steps (run each in the Supabase SQL editor
 * or through the Supabase MCP):
 *
 *   node scripts/import-saarpfalz.mjs towns  > /tmp/saarpfalz-towns.sql
 *   # wait until the queued crawl jobs of these cities are done
 *   node scripts/import-saarpfalz.mjs places > /tmp/saarpfalz-places.sql
 *
 * towns: adds the towns that had no city yet (import_cities), widens the crawl radius of every
 * Saarpfalz city so it covers the districts and not only the town centre, switches them to
 * crawl_all_cafes (small towns' cafés rarely tag Wi-Fi), links hand-added places to their
 * OpenStreetMap object so the crawl does not add a second pin, and queues a crawl of each city.
 *
 * places: venues the crawler does not fetch (bakery cafés and ice cream cafés with seats, which are
 * shop=bakery / amenity=ice_cream in OSM) or that are not in OSM at all, researched by hand from the
 * venue's own pages and listings (`sources`). A place that is on the map already (same slug, same OSM
 * object, or the same name within 150 m) is updated in place; the rest is added with source "admin"
 * in the nearest city. Every field set here is locked so the crawler no longer overwrites it.
 * Crawled places in `archive` (closed, or no longer a café) are archived with their status locked,
 * because the crawler would otherwise publish them again while they are still in OSM.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = JSON.parse(readFileSync(path.join(root, 'scripts/data/saarpfalz.json'), 'utf8'));
const step = process.argv[2];

const lit = (value) => `'${JSON.stringify(value).replace(/'/g, "''")}'::jsonb`;

function zoomFor(radiusKm) {
  if (radiusKm <= 4) return 14;
  if (radiusKm <= 8) return 13;
  return 12;
}

function slugify(value) {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ß/g, 'ss')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
}

function townsSql() {
  const radius = new Map(data.crawl.map((c) => [c.slug, c.radius_km]));
  const towns = data.towns.map((t) => ({
    ...t,
    country_code: 'DE',
    country_name: 'Germany',
    continent: 'EU',
    region: 'Saarland',
    timezone: 'Europe/Berlin',
    crawl_radius_km: radius.get(t.slug),
    zoom: zoomFor(radius.get(t.slug)),
  }));
  const crawl = data.crawl.map(({ slug, radius_km }) => ({ slug, radius_km, zoom: zoomFor(radius_km) }));
  const links = data.osm_links ?? [];
  return `select public.import_cities(${lit(towns)}) as towns;

update public.cities c
   set crawl_radius_km = x.radius_km,
       zoom = x.zoom,
       crawl_all_cafes = true
  from jsonb_to_recordset(${lit(crawl)}) as x(slug text, radius_km numeric, zoom int)
 where c.slug = x.slug;

update public.places p
   set osm_type = x.osm_type,
       osm_id = x.osm_id,
       osm_seen_at = now(),
       locked_fields = array(select distinct unnest(p.locked_fields || array[
         'name', 'category', 'description', 'address', 'lat', 'lng', 'website', 'phone', 'opening_hours', 'access', 'access_note'
       ]) order by 1)
  from jsonb_to_recordset(${lit(links)}) as x(slug text, osm_type text, osm_id bigint)
 where p.slug = x.slug
   and p.osm_id is null
   and not exists (select 1 from public.places o where o.osm_type = x.osm_type and o.osm_id = x.osm_id);

insert into public.crawl_jobs (city_id, priority)
select c.id, 2000
  from public.cities c
 where c.slug in (${crawl.map((c) => `'${c.slug}'`).join(', ')})
   and not exists (select 1 from public.crawl_jobs j where j.city_id = c.id and j.status in ('queued', 'running'));

select slug, crawl_radius_km, crawl_all_cafes, crawl_status
  from public.cities
 where slug in (${crawl.map((c) => `'${c.slug}'`).join(', ')})
 order by slug;
`;
}

const CATEGORIES = new Set(['cafe', 'library', 'coworking', 'active']);
const ACCESS = new Set(['open', 'registration', 'on_request', 'application', 'members']);
const SEASON = new Set(['year_round', 'seasonal']);
const WIFI = new Set(['yes', 'no', 'unknown']);

function placesSql() {
  const seen = new Set();
  const items = data.places.map((p) => {
    const slug = p.slug ?? slugify(`${p.name} ${p.district ?? p.town}`);
    if (seen.has(slug)) throw new Error(`Duplicate slug ${slug}`);
    seen.add(slug);
    if (!CATEGORIES.has(p.category)) throw new Error(`${p.name}: unknown category ${p.category}`);
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) throw new Error(`${p.name}: no coordinates`);
    if (!p.description) throw new Error(`${p.name}: no description`);
    if (!p.sources?.length) throw new Error(`${p.name}: no sources`);
    if (p.access && !ACCESS.has(p.access)) throw new Error(`${p.name}: unknown access ${p.access}`);
    if (p.wifi && !WIFI.has(p.wifi)) throw new Error(`${p.name}: unknown wifi ${p.wifi}`);
    if (p.access_note && p.access_note.length > 200) throw new Error(`${p.name}: access_note over 200 characters`);
    if (p.season && !SEASON.has(p.season)) throw new Error(`${p.name}: unknown season ${p.season}`);
    if (p.season_note && p.season_note.length > 200) throw new Error(`${p.name}: season_note over 200 characters`);
    const locked = ['name', 'category', 'status', 'description', 'address', 'lat', 'lng'];
    for (const f of ['website', 'phone', 'opening_hours', 'access', 'access_note', 'outdoor_seating', 'season', 'season_note']) if (p[f]) locked.push(f);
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
      outdoor_seating: p.outdoor_seating ?? 'unknown',
      access: p.access ?? 'unknown',
      access_note: p.access_note ?? null,
      season: p.season ?? 'unknown',
      season_note: p.season_note ?? null,
      day_pass_price_cents: p.day_pass_eur != null ? Math.round(p.day_pass_eur * 100) : null,
      osm_type: p.osm_id ? p.osm_type : null,
      osm_id: p.osm_id ?? null,
      locked,
    };
  });
  const checkedOn = new Date().toISOString().slice(0, 10);

  return `with items as (
  select * from jsonb_to_recordset(${lit(items)}) as x(
    slug text, name text, category text, description text, address text, lat double precision, lng double precision,
    website text, phone text, opening_hours text, wifi text, outdoor_seating text, access text, access_note text,
    season text, season_note text, day_pass_price_cents integer, osm_type text, osm_id bigint, locked text[]
  )
),
norm as (
  select i.*, regexp_replace(lower(extensions.unaccent(i.name)), '[^a-z0-9]+', '', 'g') as key from items i
),
candidates as (
  select i.slug, p.id, 0 as rank, 0::double precision as km
    from norm i join public.places p on p.slug = i.slug
  union all
  select i.slug, p.id, 1, 0
    from norm i join public.places p on p.osm_type = i.osm_type and p.osm_id = i.osm_id
   where i.osm_id is not null
  union all
  select i.slug, p.id, 2, public.approx_distance_km(p.lat, p.lng, i.lat, i.lng)
    from norm i
    join public.places p
      on p.lat between i.lat - 0.0015 and i.lat + 0.0015
     and p.lng between i.lng - 0.0025 and i.lng + 0.0025
   where p.status <> 'archived'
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
         outdoor_seating = case when i.outdoor_seating = 'unknown' then p.outdoor_seating else i.outdoor_seating end,
         access = case when i.access = 'unknown' then p.access else i.access end,
         access_note = coalesce(i.access_note, p.access_note),
         season = case when i.season = 'unknown' then p.season else i.season end,
         season_note = coalesce(i.season_note, p.season_note),
         day_pass_price_cents = coalesce(i.day_pass_price_cents, p.day_pass_price_cents),
         osm_type = coalesce(p.osm_type, i.osm_type),
         osm_id = coalesce(p.osm_id, i.osm_id),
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
    wifi, outdoor_seating, access, access_note, season, season_note, day_pass_price_cents, osm_type, osm_id, last_verified_at, locked_fields
  )
  select c.id,
         case when exists (select 1 from public.places s where s.slug = i.slug) then i.slug || '-' || c.slug else i.slug end,
         i.name, i.category, 'published', 'admin', i.description, i.address, i.lat, i.lng, i.website, i.phone,
         i.opening_hours, i.wifi, i.outdoor_seating, i.access, i.access_note, i.season, i.season_note, i.day_pass_price_cents,
         i.osm_type, i.osm_id, date '${checkedOn}', i.locked
    from items i
    cross join lateral (
      select c.id, c.slug from public.cities c
       where c.status = 'active'
       order by public.approx_distance_km(i.lat, i.lng, c.lat, c.lng)
       limit 1
    ) c
   where not exists (select 1 from matched m where m.slug = i.slug)
  on conflict (slug) do nothing
  returning slug
)
select (select coalesce(json_agg(u.slug order by u.slug), '[]'::json) from updated u) as updated,
       (select coalesce(json_agg(n.slug order by n.slug), '[]'::json) from inserted n) as inserted;

update public.places p
   set status = 'archived',
       locked_fields = array(select distinct unnest(p.locked_fields || array['status']) order by 1)
  from jsonb_to_recordset(${lit(data.archive ?? [])}) as x(slug text)
 where p.slug = x.slug
   and p.status <> 'archived'
   and p.review_count = 0;
`;
}

if (step === 'towns') process.stdout.write(townsSql());
else if (step === 'places') process.stdout.write(placesSql());
else {
  console.error('Usage: node scripts/import-saarpfalz.mjs towns|places');
  process.exit(1);
}
