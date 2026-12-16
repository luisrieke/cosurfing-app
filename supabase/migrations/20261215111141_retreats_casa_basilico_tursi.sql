-- Organizer details for Tursi Digital Nomads and Casa Basilico, their year-round colivings, and the
-- Casa Basilico chapters announced on casabasilico.com/locations (checked 2026-12-15).

insert into public.retreat_organizers (slug, name, website, description)
values
  ('tursi-digital-nomads', 'Tursi Digital Nomads',
   'https://tursidigitalnomads.pro/',
   'Pop-up colivings of about three weeks in villages of southern Italy and Greece, run in person by Salvatore and Maria since 2021, plus creative camps, a sailing week and an alumni reunion. Booking starts with an introductory call.'),
  ('casa-basilico', 'Casa Basilico',
   'https://casabasilico.com/',
   'Foodie coliving pop-ups for digital nomads: one-month chapters with shared dinners, Italian cooking nights and planned weekends, hosted by Fabio and Juls. They also run Banana House in Ponta do Sol, Madeira, all year. Booking starts with a short call.')
on conflict (slug) do update
  set name = excluded.name, website = excluded.website, description = excluded.description;

insert into public.retreat_organizer_places (organizer_id, place_id)
select o.id, p.id
from public.retreat_organizers o
join public.places p on p.category = 'coliving' and (
  (o.slug = 'tursi-digital-nomads' and p.website ilike 'https://tursidigitalnomads.pro%')
  or (o.slug = 'casa-basilico' and p.website = 'https://pontadosolcoliving.com/')
)
on conflict do nothing;

update public.retreats r
set url = 'https://tursidigitalnomads.pro/digital-nomads-in-europe/',
    source_url = coalesce(r.source_url, 'https://tursidigitalnomads.pro/digital-nomads-in-europe/')
from public.retreat_organizers o
where r.organizer_id = o.id and o.slug = 'tursi-digital-nomads' and r.url is null;

-- The booking card on tursidigitalnomads.pro runs Tursi until 4 July.
update public.retreats
set ends_on = '2027-07-04'
where name = 'Back to our roots: Tursi' and ends_on = '2027-07-03';

insert into public.retreats
  (name, organizer, organizer_id, description, location_name, lat, lng, starts_on, ends_on, url, source_url, price_note)
select v.name, o.name, o.id, v.description, v.location_name, v.lat, v.lng, v.starts_on::date, v.ends_on::date, v.url, 'https://casabasilico.com/locations', v.price_note
from public.retreat_organizers o
cross join (values
  ('Casa Basilico Pipa',
   'Two months of coliving in private chalets near the beach in Pipa, with Carnival in month one. Book one month or both. Cowork in the air-conditioned common room or on the deck, shared dinners and cooking classes most nights.',
   'Pipa, Brazil', -6.2283, -35.0467, '2027-01-15', '2027-03-15',
   'https://casabasilico.com/locations/pipa-brazil', 'from €2,447 per month'),
  ('Casa Basilico Buenos Aires',
   'One month in a villa with pool, garden and asado grill in Colegiales, on the Palermo side of Buenos Aires. Eight bedrooms, two community managers in the house, shared dinners and planned weekends.',
   'Buenos Aires, Argentina', -34.5746, -58.4502, '2027-03-21', '2027-04-21',
   'https://casabasilico.com/locations/buenos-aires-argentina', 'from €1,047 (shared) · €1,997 private'),
  ('Casa Basilico Mauritius',
   'One month in garden lodges with two pools behind the Grand Baie bazaar in north Mauritius. Private rooms in two-bedroom lodges, shared dinners and weekend catamaran, snorkelling and hiking trips.',
   'Grand Baie, Mauritius', -20.0131, 57.5809, '2027-06-01', '2027-07-01',
   'https://casabasilico.com/locations/grand-baie-mauritius', 'from €2,247')
) as v(name, description, location_name, lat, lng, starts_on, ends_on, url, price_note)
where o.slug = 'casa-basilico'
  and not exists (select 1 from public.retreats r where r.name = v.name and r.starts_on = v.starts_on::date);
