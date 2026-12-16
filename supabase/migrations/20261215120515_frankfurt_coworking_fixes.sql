-- Frankfurt coworkings from OpenStreetMap that are closed or are not coworkings (checked 15 Dec 2026):
-- everyworks: Deutsche Bahn closed every location on 31 Dec 2024. rent24 and WorkRepublic: operators
-- insolvent, their Frankfurt pages are gone. Neue Teefabrik: artists' studio building with no bookable
-- desks. "aus der Technik": a software studio, no coworking. Status is locked so the crawler keeps them
-- archived; places with reviews or speed tests are left alone.
update public.places
   set status = 'archived',
       locked_fields = (select coalesce(array_agg(distinct f), '{}') from unnest(locked_fields || array['status']) f)
 where slug in (
         'everyworks-inside-intercityhotel-frankfurt-am-main',
         'rent24-frankfurt-am-main',
         'workrepublic-frankfurt-am-main',
         'neue-teefabrik-frankfurt-am-main',
         'aus-der-technik-simon-simon-gbr-frankfurt-am-main'
       )
   and category = 'coworking' and review_count = 0 and speed_test_count = 0;

-- Tribes' first Frankfurt site; the other two (Garden Tower, Baseler) come from coworkings-frankfurt.json.
update public.places
   set name = 'Tribes Frankfurt Marienforum',
       address = 'Mainzer Landstraße 1, 60329 Frankfurt am Main',
       website = 'https://tribes.world/',
       last_verified_at = '2026-12-15',
       locked_fields = (select coalesce(array_agg(distinct f), '{}')
                          from unnest(locked_fields || array['name', 'address', 'website']) f)
 where slug = 'tribes-frankfurt-am-main';

select public.refresh_city_stats(id) from public.cities where slug = 'frankfurt-am-main';
