-- Climbing gym list (90 gyms, Google Maps export). 88 were already on the map (matched by
-- position within ~100 m and name); the two below were missing:
--   Boulder Lab Brunswick, 260-266 Barkly St, Brunswick VIC 3056 (the existing "Boulder Lab"
--     in Melbourne is the Ferntree Gully Road site, ~33 km away).
--   Camp5 Climbing Gym KL East, KL East Mall, Kuala Lumpur (Jumpa and KL Eco City are separate).
-- web_crawl_status stays 'pending' so the crawler fills hours and facts from the websites.
-- Idempotent; never touches places that are not ours.

insert into public.places (city_id, slug, name, category, status, source, address, lat, lng, website, phone)
select c.id, v.slug, v.name, 'active', 'published', 'admin', v.address, v.lat, v.lng, v.website, v.phone
  from (values
    ('melbourne', 'boulder-lab-brunswick-melbourne', 'Boulder Lab Brunswick',
     '260-266 Barkly St, Brunswick VIC 3056', -37.776401, 144.961946,
     'http://www.boulderlab.com.au/', '+61 3 9304 4540'),
    ('kuala-lumpur', 'camp5-climbing-gym-kl-east-kuala-lumpur', 'Camp5 Climbing Gym KL East',
     'G3-22 & G3-23 KL East Mall, Jalan Lingkaran Tengah 2, 53100 Kuala Lumpur', 3.2247781, 101.7304658,
     'http://www.camp5.com/', '+60 12-338 6557')
  ) as v(city_slug, slug, name, address, lat, lng, website, phone)
  join public.cities c on c.slug = v.city_slug
on conflict (slug) do nothing;
