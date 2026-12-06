-- Berlin and Hamburg were crawled for cafés that tag Wi-Fi only: about 340 of the 2,550 named
-- cafés in Berlin's crawl radius and about 100 of the 960 in Hamburg's. Like Paris, both now import
-- every named café (source osm, © OpenStreetMap contributors, ODbL). The crawl radius stays as it
-- is: nearly every place in a wider ring is closer to a neighbouring town (Potsdam, Reinbek,
-- Norderstedt, …) than to the city centre.

update public.cities set crawl_all_cafes = true where slug in ('berlin', 'hamburg');

insert into public.crawl_jobs (city_id, priority)
select c.id, 1000
  from public.cities c
 where c.slug in ('berlin', 'hamburg')
   and not exists (select 1 from public.crawl_jobs j where j.city_id = c.id and j.status in ('queued', 'running'))
on conflict do nothing;
