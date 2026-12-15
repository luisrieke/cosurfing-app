-- Frankfurt am Main was crawled for cafés that tag Wi-Fi only: 50 of the 578 named cafés within
-- its 8.6 km crawl radius. Like Berlin and Hamburg it now imports every named café (source osm,
-- © OpenStreetMap contributors, ODbL).
--
-- The radius grows to 11 km. At 8.6 km the crawl stopped short of Höchst, Unterliederbach,
-- Sossenheim, Nieder-Eschbach and the airport, which no neighbouring town's crawl reaches either
-- (Bad Soden's centre is closer to Höchst, but its 4.1 km radius ends before it). Places a
-- neighbouring town already holds stay there: the upsert only moves a place to the city whose
-- centre is closer.

update public.cities
   set crawl_all_cafes = true,
       crawl_radius_km = 11
 where slug = 'frankfurt-am-main';

insert into public.crawl_jobs (city_id, priority)
select c.id, 1000
  from public.cities c
 where c.slug = 'frankfurt-am-main'
   and not exists (select 1 from public.crawl_jobs j where j.city_id = c.id and j.status in ('queued', 'running'))
on conflict do nothing;
