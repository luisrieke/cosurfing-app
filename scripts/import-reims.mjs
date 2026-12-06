#!/usr/bin/env node
/**
 * Reims (Grand Est, France) from scripts/data/reims.json. Prints idempotent SQL in two steps (run each
 * in the Supabase SQL editor or through the Supabase MCP):
 *
 *   node scripts/import-reims.mjs city   > /tmp/reims-city.sql
 *   # wait until the queued crawl job of Reims is done
 *   node scripts/import-reims.mjs places > /tmp/reims-places.sql
 *
 * city: adds Reims as a hotspot (it is below the 500k threshold of import-cities; the same entry is in
 * nomad-hotspots.json so a re-import keeps it), switches it to crawl_all_cafes (only two of its named
 * cafés tag Wi-Fi in OpenStreetMap) and queues a crawl.
 *
 * places: coworkings, laptop-friendly cafés and libraries researched by hand from the operators' pages,
 * the university and city library sites and the tourist office (`sources`); places the crawl already
 * brought in are updated in place. See scripts/lib/hand-checked-places.mjs.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handCheckedPlacesSql, lit } from './lib/hand-checked-places.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = JSON.parse(readFileSync(path.join(root, 'scripts/data/reims.json'), 'utf8'));
const step = process.argv[2];

function citySql() {
  const { covers: _covers, ...city } = data.city;
  const row = {
    ...city,
    country_code: 'FR',
    country_name: 'France',
    continent: 'EU',
    timezone: 'Europe/Paris',
    is_hotspot: true,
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

select slug, crawl_radius_km, crawl_all_cafes, crawl_status from public.cities where slug = '${city.slug}';
`;
}

if (step === 'city') process.stdout.write(citySql());
else if (step === 'places') process.stdout.write(handCheckedPlacesSql(data.places, data.archive ?? []));
else {
  console.error('Usage: node scripts/import-reims.mjs city|places');
  process.exit(1);
}
