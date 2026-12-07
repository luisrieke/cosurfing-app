-- The US and Canada now have every town and village from GeoNames cities500 (scripts/import-cities.mjs
-- --country US / --country CA). North American cafés rarely tag Wi-Fi in OpenStreetMap: the Wi-Fi-only
-- crawl kept 227 of Toronto's 2,047 named cafés, 123 of Denver's 501 and 58 of Austin's 254. Every
-- city in both countries imports every named café (source osm, © OpenStreetMap contributors, ODbL).
-- Run after the city import, so the new towns get the flag too.

update public.cities set crawl_all_cafes = true where country_code in ('US', 'CA');

-- Cities that were crawled before are crawled again, biggest first; new towns are already queued
-- by import_cities() (priority 100+).
insert into public.crawl_jobs (city_id, priority)
select c.id, 150 + least(coalesce(c.population, 0) / 20000, 100)
  from public.cities c
 where c.country_code in ('US', 'CA')
   and c.status = 'active'
   and not exists (select 1 from public.crawl_jobs j where j.city_id = c.id and j.status in ('queued', 'running'))
on conflict do nothing;
