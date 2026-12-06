-- WASGAU Bäckerei in the WASGAU Frischemarkt Kirkel-Neuhäusel, listed under Homburg (Kirkel borders it).
-- Coordinates: Google Maps listing (49.28251, 7.23488).
-- Sources (checked 2026-12-06):
--   https://www.wasgau.de/maerkte/wasgau-frischemarkt-kirkel-neuhaeusel/ (address, bakery hours, phone)
--   https://saargastronomie.de/kirkel/baeckerei-konditorei/wasgau-baeckerei-kirkel-neuhaeusel (bistro area, counter service)
--
-- Idempotent; never touches places that are not ours.

insert into public.places (
  city_id, slug, name, category, status, source, description, address, lat, lng, website, phone,
  opening_hours, hours_source, price_level, wheelchair, outdoor_seating, access, access_note, last_verified_at
)
select c.id,
       'wasgau-backerei-kirkel-neuhaeusel',
       'WASGAU Bäckerei Kirkel-Neuhäusel',
       'cafe', 'published', 'admin',
       'Bakery counter at the front of the WASGAU supermarket in Kirkel-Neuhäusel, with a small bistro area of tables next to it. Coffee, cake and filled rolls from the chain''s own bakery. Counter service, no table service: good for a short session with a coffee before or after shopping, not for a full working day. Opens early (6:30) and stays open until 20:00 from Monday to Saturday.',
       'Goethestraße 66c, 66459 Kirkel',
       49.28251, 7.23488,
       'https://www.wasgau.de/maerkte/wasgau-frischemarkt-kirkel-neuhaeusel/',
       '+49 6849 99296914',
       'Mo-Sa 06:30-20:00; Su 07:30-11:00',
       'website',
       1, 'unknown', 'unknown', 'open',
       'Inside the WASGAU Frischemarkt in Kirkel-Neuhäusel. On Sunday only the bakery is open, until 11:00.',
       date '2026-12-06'
  from public.cities c
 where c.slug = 'homburg'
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
  access = excluded.access,
  access_note = excluded.access_note,
  last_verified_at = excluded.last_verified_at
 where places.category = 'cafe' and places.source = 'admin';
