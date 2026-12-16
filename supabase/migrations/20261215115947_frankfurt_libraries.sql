-- Frankfurt's public library branches, checked against the city's opening-hours page
-- (frankfurt.de, Stadtbücherei "Aktuelles", 15 Dec 2026). Four branches were missing: Seckbach and
-- Nieder-Eschbach have no library node in OpenStreetMap, Sindlingen lies outside the 11 km crawl
-- radius, and Bergen-Enkheim only had its mobile-library stop. Names, hours and websites are locked so
-- the crawler keeps them.

with fix(slug, name, opening_hours, website) as (
  values
    ('stadtteilbibliothek-niederrad-frankfurt-am-main', 'Stadtteilbibliothek Niederrad',
     'Mo-We 14:00-18:00', 'https://frankfurt.de/service-und-rathaus/verwaltung/aemter-und-institutionen/stadtbuecherei/stadtteilbibliothek-niederrad'),
    ('stadtteilbibliothek-gallus-frankfurt-am-main', 'Stadtteilbibliothek Gallus',
     'Mo 13:00-17:00; Tu 13:00-19:00; We 11:00-17:00; Th 14:00-18:00', 'https://frankfurt.de/service-und-rathaus/verwaltung/aemter-und-institutionen/stadtbuecherei/stadtteilbibliothek-gallus'),
    ('stadtbibliothek-frankfurt-am-main', 'Stadtteilbibliothek Rödelheim',
     'Tu 13:00-19:00; We,Th 13:00-18:00; Fr 11:00-18:00; Sa 11:00-14:00', 'https://frankfurt.de/service-und-rathaus/verwaltung/aemter-und-institutionen/stadtbuecherei/stadtteilbibliothek-roedelheim'),
    ('stadtteilbibliothek-dornbusch-frankfurt-am-main', 'Stadtteilbibliothek Dornbusch',
     'Tu,Th 13:00-19:00; We 13:00-17:00; Fr 11:00-17:00; Sa 10:00-14:00', 'https://frankfurt.de/service-und-rathaus/verwaltung/aemter-und-institutionen/stadtbuecherei/stadtteilbibliothek-dornbusch'),
    ('stadtteilbibliothek-griesheim-frankfurt-am-main', 'Stadtteilbibliothek Griesheim',
     'Tu 13:00-19:00; We,Th 13:00-18:00; Fr 11:00-17:00', 'https://frankfurt.de/service-und-rathaus/verwaltung/aemter-und-institutionen/stadtbuecherei/stadtteilbibliothek-griesheim'),
    ('stadtteilbibliothek-schwanheim-frankfurt-am-main', 'Stadtteilbibliothek Schwanheim',
     'Tu,Th,Fr 13:00-18:00; We 13:00-17:00', 'https://frankfurt.de/service-und-rathaus/verwaltung/aemter-und-institutionen/stadtbuecherei/stadtteilbibliothek-schwanheim'),
    ('stadtteilbucherei-bornheim-kinder-und-jugendbiblio-frankfurt-am-main', 'Stadtteilbibliothek Bornheim & Zentrale Kinder- und Jugendbibliothek',
     'Tu-Fr 13:00-19:00; Sa 10:00-14:00', 'https://frankfurt.de/service-und-rathaus/verwaltung/aemter-und-institutionen/stadtbuecherei/stadtteilbibliothek-bornheim'),
    ('stadtbibliothek-nordwest-frankfurt-am-main', 'Bibliothekszentrum Nordweststadt',
     'Mo,We,Fr 11:00-17:00; Tu,Th 13:00-19:00; Sa 10:00-14:00', 'https://frankfurt.de/service-und-rathaus/verwaltung/aemter-und-institutionen/stadtbuecherei/bibliothekszentrum-nordweststadt'),
    ('bibliothekszentrum-sachsenhausen-frankfurt-am-main', 'Bibliothekszentrum Sachsenhausen',
     'Mo 13:00-17:00; Tu,Th 13:00-19:00; We,Fr 11:00-17:00; Sa 11:00-14:00', 'https://frankfurt.de/service-und-rathaus/verwaltung/aemter-und-institutionen/stadtbuecherei/bibliothekszentrum-sachsenhausen'),
    ('bockenheim-bibliothek-frankfurt-am-main', 'BockenheimBibliothek',
     'Tu 13:00-19:00; We,Fr 14:00-18:00', 'https://frankfurt.de/service-und-rathaus/verwaltung/aemter-und-institutionen/stadtbuecherei/bockenheimbibliothek'),
    ('bibliothekszentrum-hochst-frankfurt-am-main', 'Bibliothekszentrum Höchst',
     'Mo,Fr 13:00-17:00; Tu-Th 13:00-19:00; Sa 11:00-15:00', 'https://frankfurt.de/service-und-rathaus/verwaltung/aemter-und-institutionen/stadtbuecherei/bibliothekszentrum-hoechst'),
    ('stadtteilbiliothek-sossenheim-frankfurt-am-main', 'Stadtteilbibliothek Sossenheim',
     'Mo-Th 13:00-18:00', 'https://frankfurt.de/service-und-rathaus/verwaltung/aemter-und-institutionen/stadtbuecherei/stadtteilbibliothek-sossenheim')
)
update public.places p
   set name = fix.name,
       opening_hours = fix.opening_hours,
       hours_source = 'website',
       website = fix.website,
       last_verified_at = '2026-12-15',
       locked_fields = (select coalesce(array_agg(distinct f), '{}')
                          from unnest(p.locked_fields || array['name', 'opening_hours', 'website']) f)
  from fix
 where p.slug = fix.slug and p.category = 'library';

insert into public.places (
  city_id, slug, name, category, status, source, description, address, lat, lng, website,
  opening_hours, hours_source, wifi, power_outlets, last_verified_at, locked_fields
)
select c.id, v.slug, v.name, 'library', 'published', 'admin', v.description, v.address, v.lat, v.lng,
       v.website, v.opening_hours, 'website', 'unknown', 'unknown', '2026-12-15',
       array['name', 'address', 'opening_hours', 'website']
  from public.cities c
  cross join (values
    ('stadtteilbibliothek-seckbach-frankfurt-am-main', 'Stadtteilbibliothek Seckbach',
     'Small branch of the Stadtbücherei Frankfurt in the IGS Friedrich Ebert school building. Open to the public on Thursday afternoons only.',
     'Arolser Straße 11, 60389 Frankfurt am Main', 50.1412257, 8.7162032,
     'https://frankfurt.de/adressen/stadtbuecherei/dezentrale-bibliotheken/verbund-ost/stadtteilbibliothek-seckbach',
     'Th 13:00-18:00'),
    ('stadtteilbibliothek-nieder-eschbach-frankfurt-am-main', 'Stadtteilbibliothek Nieder-Eschbach',
     'Branch of the Stadtbücherei Frankfurt inside the Otto-Hahn-Schule; follow the signs from the school entrance. Five minutes from U2/U9 Nieder-Eschbach.',
     'Urseler Weg 27, 60437 Frankfurt am Main', 50.2026482, 8.6675935,
     'https://frankfurt.de/service-und-rathaus/verwaltung/aemter-und-institutionen/stadtbuecherei/stadtteilbibliothek-nieder-eschbach',
     'Mo,We 13:00-18:00; Tu 13:00-17:00'),
    ('stadtteilbibliothek-sindlingen-frankfurt-am-main', 'Stadtteilbibliothek Sindlingen',
     'Branch of the Stadtbücherei Frankfurt in the Bürgerhaus Sindlingen, next to S-Bahn Frankfurt-Sindlingen (S1).',
     'Sindlinger Bahnstraße 124, 65931 Frankfurt am Main', 50.0881895, 8.5125377,
     'https://frankfurt.de/service-und-rathaus/verwaltung/aemter-und-institutionen/stadtbuecherei/stadtteilbibliothek-sindlingen',
     'Tu,We,Fr 13:00-18:00'),
    ('bibliothekszentrum-bergen-enkheim-frankfurt-am-main', 'Bibliothekszentrum Bergen-Enkheim',
     'Library centre of the Stadtbücherei Frankfurt on the grounds of the Schule am Ried. Entrance via Bornweidstraße, follow the "Stadtbücherei" signs.',
     'Barbarossastraße 65, 60388 Frankfurt am Main', 50.1483355, 8.7626054,
     'https://frankfurt.de/service-und-rathaus/verwaltung/aemter-und-institutionen/stadtbuecherei/bibliothekszentrum-bergen-enkheim',
     'Tu-Fr 13:00-18:00')
  ) as v(slug, name, description, address, lat, lng, website, opening_hours)
 where c.slug = 'frankfurt-am-main'
on conflict (slug) do nothing;

update public.places
   set address = 'Kurfürstenstraße 18, 60486 Frankfurt am Main',
       locked_fields = (select coalesce(array_agg(distinct f), '{}') from unnest(locked_fields || array['address']) f)
 where slug = 'bockenheim-bibliothek-frankfurt-am-main';

-- A stop of the mobile library, like the Bücherbus stops archived in frankfurt_cleanup.
update public.places
   set status = 'archived',
       locked_fields = (select coalesce(array_agg(distinct f), '{}') from unnest(locked_fields || array['status']) f)
 where slug = 'fahrbibliothek-bergen-enkheim-frankfurt-am-main'
   and review_count = 0 and speed_test_count = 0;

select public.refresh_city_stats(id) from public.cities where slug in ('frankfurt-am-main', 'bad-vilbel');
