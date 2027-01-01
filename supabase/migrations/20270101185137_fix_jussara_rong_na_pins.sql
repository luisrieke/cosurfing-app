-- The last two places pinned to the city centre. Positions from the Google Maps links the site owner sent
-- (2027-01-01). Rong na Cafe' & Restaurant is on Ko Yao Noi, not Ko Yao Yai, so it also changes city; its slug
-- stays so that existing links keep working. Idempotent.

update public.places set lat = -26.1952169, lng = -48.9364415
 where slug = 'jussara-cultural-joinville-coliving' and lat = -26.30444 and lng = -48.84556;

update public.places p set lat = 8.1239389, lng = 98.5960891, city_id = c.id
  from public.cities c
 where c.slug = 'ko-yao-noi'
   and p.slug = 'rong-na-cafe-restaurant-ko-yao-yai' and p.lat = 7.98 and p.lng = 98.58;
