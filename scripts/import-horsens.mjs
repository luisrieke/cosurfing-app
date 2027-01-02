#!/usr/bin/env node
/**
 * Horsens (Central Jutland, Denmark) from scripts/data/horsens.json. Prints idempotent SQL in two steps
 * (run each in the Supabase SQL editor or through the Supabase MCP):
 *
 *   node scripts/import-horsens.mjs city   > /tmp/horsens-city.sql
 *   # wait until the queued crawl job of Horsens is done
 *   node scripts/import-horsens.mjs places > /tmp/horsens-places.sql
 *
 * city: adds Horsens (61,000 inhabitants, below the 500k threshold of import-cities), switches it to
 * crawl_all_cafes (almost none of its cafés tag Wi-Fi in OpenStreetMap) and queues a crawl plus the
 * hotel and active (climbing gym) discovery tiles.
 *
 * places: coworkings, cafés, libraries and hotels that let non-guests work, researched by hand from the
 * operators' pages and local guides (`sources`, what they do not confirm in `unverified`); places the
 * crawl already brought in are updated in place. Crawled places that are no place to work (a foundation
 * without coworking, a hookah lounge) are listed in `archive`. Prices are in DKK, so they go into
 * access_note and not into day_pass_price_cents, which the app shows in EUR. See
 * scripts/lib/hand-checked-places.mjs.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handCheckedPlacesSql, lit } from './lib/hand-checked-places.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = JSON.parse(readFileSync(path.join(root, 'scripts/data/horsens.json'), 'utf8'));
const step = process.argv[2];

function citySql() {
  const { covers: _covers, ...city } = data.city;
  const row = {
    ...city,
    country_code: 'DK',
    country_name: 'Denmark',
    continent: 'EU',
    timezone: 'Europe/Copenhagen',
    is_hotspot: false,
    zoom: 13,
  };
  return `select public.import_cities(${lit([row])}) as cities;

update public.cities set crawl_all_cafes = true where slug = '${city.slug}';

insert into public.crawl_jobs (city_id, priority)
select c.id, 2000
  from public.cities c
 where c.slug = '${city.slug}'
   and not exists (select 1 from public.crawl_jobs j where j.city_id = c.id and j.status in ('queued', 'running'));

-- import_cities already queues new cities, with a lower priority.
update public.crawl_jobs j
   set priority = greatest(j.priority, 2000)
  from public.cities c
 where c.slug = '${city.slug}' and j.city_id = c.id and j.status = 'queued';

insert into public.discovery_tiles (category, south, west, north, east, city_id, priority)
select k.category,
       c.lat - c.crawl_radius_km / 111.0,
       c.lng - c.crawl_radius_km / (111.0 * cos(radians(c.lat))),
       c.lat + c.crawl_radius_km / 111.0,
       c.lng + c.crawl_radius_km / (111.0 * cos(radians(c.lat))),
       c.id,
       20
  from public.cities c
 cross join (values ('hotel'), ('active')) as k(category)
 where c.slug = '${city.slug}'
on conflict (category, south, west, north, east) do update
  set status = 'queued', run_after = now(), attempts = 0
  where discovery_tiles.status in ('done', 'failed');

select slug, crawl_radius_km, crawl_all_cafes, crawl_status from public.cities where slug = '${city.slug}';
`;
}

if (step === 'city') process.stdout.write(citySql());
else if (step === 'places') {
  process.stdout.write(handCheckedPlacesSql(data.places, data.archive));
  process.stdout.write(`
select public.refresh_city_stats(id) from public.cities where slug = '${data.city.slug}';
`);
} else {
  console.error('Usage: node scripts/import-horsens.mjs city|places');
  process.exit(1);
}
