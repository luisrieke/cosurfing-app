-- Aarhus was crawled for cafés that tag Wi-Fi only: 12 of its roughly 200 named cafés. Like Berlin,
-- Hamburg and Frankfurt it now imports every named café (source osm, © OpenStreetMap contributors,
-- ODbL).
--
-- The radius grows from 6.7 to 15 km, the extent of Aarhus Kommune. No other town on Cosurfing covers
-- its suburbs, so the branch libraries in Tilst, Egå, Tranbjerg, Lystrup, Kolt-Hasselager, Hjortshøj,
-- Beder-Malling, Trige, Sabro, Harlev, Skødstrup and Solbjerg were missing.
--
-- Hotels: Aarhus was added after the hotel tiles were seeded, so discover-places never looked at its
-- hotels. One tile around the centre (7 km) catches up; publishing follows the usual evidence rules.

update public.cities
   set crawl_all_cafes = true,
       crawl_radius_km = 15
 where slug = 'aarhus';

insert into public.crawl_jobs (city_id, priority)
select c.id, 2000
  from public.cities c
 where c.slug = 'aarhus'
   and not exists (select 1 from public.crawl_jobs j where j.city_id = c.id and j.status in ('queued', 'running'))
on conflict do nothing;

insert into public.discovery_tiles (category, south, west, north, east, city_id, priority)
select 'hotel',
       c.lat - 7 / 111.0,
       c.lng - 7 / (111.0 * cos(radians(c.lat))),
       c.lat + 7 / 111.0,
       c.lng + 7 / (111.0 * cos(radians(c.lat))),
       c.id,
       100
  from public.cities c
 where c.slug = 'aarhus'
   and not exists (select 1 from public.discovery_tiles t where t.city_id = c.id and t.category = 'hotel')
on conflict (category, south, west, north, east) do nothing;
