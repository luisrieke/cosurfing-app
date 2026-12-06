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
 * venue's own pages and listings (`sources`); see scripts/lib/hand-checked-places.mjs.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handCheckedPlacesSql, lit } from './lib/hand-checked-places.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = JSON.parse(readFileSync(path.join(root, 'scripts/data/saarpfalz.json'), 'utf8'));
const step = process.argv[2];

function zoomFor(radiusKm) {
  if (radiusKm <= 4) return 14;
  if (radiusKm <= 8) return 13;
  return 12;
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

if (step === 'towns') process.stdout.write(townsSql());
else if (step === 'places') process.stdout.write(handCheckedPlacesSql(data.places, data.archive ?? []));
else {
  console.error('Usage: node scripts/import-saarpfalz.mjs towns|places');
  process.exit(1);
}
