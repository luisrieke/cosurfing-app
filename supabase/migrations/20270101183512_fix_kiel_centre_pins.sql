-- Tjorvi's and Bakeliet Kaffee in Kiel were pinned to the city centre. Pins from OpenStreetMap (ODbL, checked
-- 2027-01-01): node 3325730797 "Tjorvi's" and node 3720416976 "Bakeliet", Möllingstraße 11. Idempotent.

update public.places set lat = 54.3206563, lng = 10.1381377
 where slug = 'tjorvi-s' and lat = 54.32133 and lng = 10.13489;

update public.places set lat = 54.3226631, lng = 10.1251015
 where slug = 'bakeliet-kaffee' and lat = 54.32133 and lng = 10.13489;
