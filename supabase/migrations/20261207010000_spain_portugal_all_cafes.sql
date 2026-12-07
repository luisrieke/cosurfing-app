-- Spain and Portugal now have every town and village from GeoNames cities500, including the Canary
-- and Balearic Islands, Ceuta, Melilla, Madeira and the Azores (scripts/import-cities.mjs --country ES|PT).
-- Spanish and Portuguese cafés rarely tag Wi-Fi in OpenStreetMap: the Wi-Fi-only crawl left Madrid
-- with 64 cafés and Valencia with 32. Every city in both countries imports every named café
-- (source osm, © OpenStreetMap contributors, ODbL). Bigger towns are crawled first.

update public.cities set crawl_all_cafes = true where country_code in ('ES', 'PT');

update public.crawl_jobs j
   set priority = 150 + least(coalesce(c.population, 0) / 2000, 100)
  from public.cities c
 where c.id = j.city_id
   and c.country_code in ('ES', 'PT')
   and j.status = 'queued';

insert into public.crawl_jobs (city_id, priority)
select c.id, 150 + least(coalesce(c.population, 0) / 2000, 100)
  from public.cities c
 where c.country_code in ('ES', 'PT')
   and c.status = 'active'
   and not exists (select 1 from public.crawl_jobs j where j.city_id = c.id and j.status in ('queued', 'running'))
on conflict do nothing;
