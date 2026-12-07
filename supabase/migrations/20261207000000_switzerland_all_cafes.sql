-- Switzerland now has every town and village from GeoNames cities500 (scripts/import-cities.mjs
-- --country CH). Swiss cafés rarely tag Wi-Fi in OpenStreetMap: the Wi-Fi-only crawl left Luzern
-- with 11 places and Winterthur with 14. Every Swiss city imports every named café (source osm,
-- © OpenStreetMap contributors, ODbL).

update public.cities set crawl_all_cafes = true where country_code = 'CH';

insert into public.crawl_jobs (city_id, priority)
select c.id, 150 + least(coalesce(c.population, 0) / 2000, 100)
  from public.cities c
 where c.country_code = 'CH'
   and c.status = 'active'
   and not exists (select 1 from public.crawl_jobs j where j.city_id = c.id and j.status in ('queued', 'running'))
on conflict do nothing;
