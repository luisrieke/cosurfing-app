-- Saarbrücken had 5 cafés on the map: the crawl only takes cafés that tag Wi-Fi, and in
-- OpenStreetMap about 100 named cafés sit inside the 6 km crawl radius. Like Berlin and Hamburg,
-- the city now imports every named café; the queued job runs on the next crawler tick.
--
-- Two hand-checked places at Saarbrücken Hauptbahnhof (both are amenity=fast_food in OSM, which
-- the crawler never imports):
--   McDonald's, Reichsstraße 1 (Europa-Galerie, on the station forecourt).
--     https://www.mcdonalds-getrey.de/unsere-restaurants/saarbruecken-reichsstrasse/ (operator:
--       address, phone +49 681 35908, hours Mo-Th 06:00-02:00, Fr-Sa 06:00-03:00, Su 09:00-02:00, Wifi)
--     https://www.oeffnungszeitenbuch.de/filiale/Saarbruecken-McDonald%2527s-446834Q.html (same hours, 2026-10)
--     OpenStreetMap node 6581325221 (49.23989, 6.99044; internet_access=wlan).
--   dean&david Saarbrücken Hbf, main hall of the station. Already on the map without an address.
--     https://db.info/saarbruecken-hbf/einkaufen-und-essen/dean-david (main hall; hours
--       Mo-Fr 07:00-21:00, Sa 10:00-18:00, Su and holidays 09:00-21:00)
--     https://deananddavid.com/hauptbahnhof-saarbruecken/ (store page)
--     OpenStreetMap way 1452184424 (49.24089, 6.99107); address Am Hauptbahnhof 6-12.
--
-- Idempotent; never touches places that are not ours.

update public.cities set crawl_all_cafes = true where slug = 'saarbrucken';

insert into public.crawl_jobs (city_id, priority)
select c.id, 1000
  from public.cities c
 where c.slug = 'saarbrucken'
   and not exists (select 1 from public.crawl_jobs j where j.city_id = c.id and j.status in ('queued', 'running'))
on conflict do nothing;

insert into public.places (
  city_id, slug, name, category, status, source, description, address, lat, lng, website, phone,
  opening_hours, hours_source, price_level, wifi, wheelchair, access, access_note, last_verified_at
)
select c.id,
       'mcdonalds-saarbrucken-hbf',
       'McDonald''s Saarbrücken Hbf',
       'cafe', 'published', 'admin',
       'McDonald''s on the forecourt of Saarbrücken Hauptbahnhof, at the entrance to the Europa-Galerie. Free Wi-Fi, McCafé coffee and plenty of seating, and it opens at 6:00 and stays open until 2:00 (3:00 on Friday and Saturday), so it works for a quick session before or after a train when everything else is closed. Busy and loud at lunch and late at night; not a place for calls.',
       'Reichsstraße 1, 66111 Saarbrücken',
       49.23989, 6.99044,
       'https://www.mcdonalds-getrey.de/unsere-restaurants/saarbruecken-reichsstrasse/',
       '+49 681 35908',
       'Mo-Th 06:00-02:00; Fr,Sa 06:00-03:00; Su 09:00-02:00',
       'website',
       1, 'yes', 'unknown', 'open',
       'Walk-in, order at the kiosk or counter. Directly opposite the main entrance of the Hauptbahnhof.',
       date '2026-12-06'
  from public.cities c
 where c.slug = 'saarbrucken'
on conflict (slug) do update set
  name = excluded.name,
  description = excluded.description,
  address = excluded.address,
  lat = excluded.lat,
  lng = excluded.lng,
  website = excluded.website,
  phone = excluded.phone,
  opening_hours = excluded.opening_hours,
  hours_source = excluded.hours_source,
  price_level = excluded.price_level,
  wifi = excluded.wifi,
  access = excluded.access,
  access_note = excluded.access_note,
  last_verified_at = excluded.last_verified_at
 where places.category = 'cafe' and places.source = 'admin';

update public.places p
   set osm_type = 'node', osm_id = 6581325221, osm_seen_at = now()
 where p.slug = 'mcdonalds-saarbrucken-hbf'
   and p.source = 'admin'
   and p.osm_id is null
   and not exists (select 1 from public.places o where o.osm_type = 'node' and o.osm_id = 6581325221);

update public.places p
   set name = 'dean&david Saarbrücken Hbf',
       description = 'dean&david in the main hall of Saarbrücken Hauptbahnhof: salads, bowls, curries, wraps and coffee, with a few seats inside the hall. Opens at 7:00 on weekdays and closes at 21:00, so it suits a short session with a laptop while you wait for a train. Seating is limited and the hall is noisy; Wi-Fi is not stated.',
       address = 'Am Hauptbahnhof 6-12, 66111 Saarbrücken',
       lat = 49.24089,
       lng = 6.99107,
       website = 'https://deananddavid.com/hauptbahnhof-saarbruecken/',
       opening_hours = 'Mo-Fr 07:00-21:00; Sa 10:00-18:00; Su,PH 09:00-21:00',
       hours_source = 'website',
       price_level = 2,
       access = 'open',
       access_note = 'Walk-in, order at the counter. In the main hall of the Hauptbahnhof.',
       last_verified_at = date '2026-12-06'
 where p.slug = 'dean-david-saarbrucken-hbf-saarbrucken'
   and p.category = 'cafe'
   and p.source = 'admin';

select public.merge_place_contacts(p.id, '{}'::jsonb, 'website', p.website)
  from public.places p
 where p.slug in ('mcdonalds-saarbrucken-hbf', 'dean-david-saarbrucken-hbf-saarbrucken')
   and p.source = 'admin'
   and p.website is not null;

select public.refresh_city_stats(c.id) from public.cities c where c.slug = 'saarbrucken';
