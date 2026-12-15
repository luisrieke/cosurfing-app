-- Clean-up after Frankfurt's first all-café crawl, checked by hand on 2026-12-15.
--
-- Archived with their status locked (not deleted), so the next OSM crawl neither re-inserts nor
-- republishes them:
-- - Bibliothekszentrum Geisteswissenschaften is in OSM twice, once per entrance (Querbau 1 and
--   Querbau 6 of the IG-Farben campus). The Querbau 6 entry with the newer check date stays.
-- - Offenbach's Bücherbus stops: a mobile library that parks for under an hour a week, no seats.
-- - Places tagged amenity=cafe in OSM that are not cafés anyone can work in: shisha and smokers'
--   lounges, a sports bar, a sports-club pub, a standing bar, a pizzeria, a grill, an Asian
--   take-away, a supermarket counter, a caterer's canteen and an estate agent's office.
-- - Two "colivings" from a findyourcoliving.com listing that are long-term housing: THE FIZZ is a
--   student residence (the-fizz.com sells it to students only), and i Live Main Atrium in Offenbach
--   lets micro-apartments on fixed two-year leases with no work space.
--
-- i Live Campus Living (Adickesallee) stays: it rents to young professionals as well and has a
-- learning lounge for remote work. Its link pointed at the listing site; it now points at the
-- operator. Idempotent.

update public.places p
   set status = 'archived',
       locked_fields = array(select distinct unnest(p.locked_fields || array['status']))
  from public.cities c
 where c.id = p.city_id
   and c.slug = 'frankfurt-am-main'
   and p.review_count = 0
   and p.speed_test_count = 0
   and p.slug in (
     'bibliothekszentrum-geisteswissenschaften-bzg-frankfurt-am-main-2349334436',
     'bucherbus-burgel-frankfurt-am-main',
     'bucherbus-heinrich-heine-strasse-frankfurt-am-main',
     'bucherbus-ostendplatz-frankfurt-am-main',
     'bucherbus-tempelsee-frankfurt-am-main',
     'belle-vie-shisha-bar-frankfurt-am-main',
     'shisha-lounge-sixty-three-63-frankfurt-am-main',
     'smokers-lounge-frankfurt-am-main',
     'bistro-leipziger-raucherlounge-frankfurt-am-main',
     'rich-sportsbar-frankfurt-am-main',
     'vereinsgaststatte-sg-08-praunheim-frankfurt-am-main',
     'fx-stehausschank-frankfurt-am-main',
     'pizzeria-la-rusticana-frankfurt-am-main',
     'chouf-chouf-lavagrill-frankfurt-am-main',
     'asia-gourmet-frankfurt-am-main',
     'scheck-in-center-frankfurt-am-main',
     'apetito-catering-frankfurt-am-main',
     'immocafe-mobius-partner-immobilien-frankfurt-am-main',
     'student-accommodation-the-fizz-frankfurt-frankfurt-am-main-coliving',
     'i-live-main-atrium-frankfurt-am-main-coliving'
   );

update public.places
   set name = 'i Live Campus Living Frankfurt',
       website = 'https://my-ilive-home.com/en/location/frankfurt-adickesallee/',
       description = 'Large micro-living campus beside Frankfurt School with about 1,000 furnished studios for students, interns and young professionals. Shared spaces include a learning lounge for study or remote work, a roof terrace, an outdoor kitchen and a bar, with community managers on site.',
       lat = 50.1331475,
       lng = 8.6783292,
       non_guest_work = 'no',
       last_verified_at = '2026-12-15',
       locked_fields = array(select distinct unnest(locked_fields || array['name', 'website', 'description']))
 where slug = 'i-live-campus-living-frankfurt-frankfurt-am-main-coliving';

select public.refresh_city_stats(id) from public.cities where slug = 'frankfurt-am-main';
