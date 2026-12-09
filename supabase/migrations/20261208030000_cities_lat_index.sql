-- discovery_nearest_city runs once per discovery candidate and filtered the 32k cities by a
-- latitude band without an index (about 20 ms a call), so dense campus tiles ran into the 8 s
-- statement timeout. With this index it takes about 8 ms. (A version with a CTE for a tighter
-- lat/lng box was much slower and is not used.)
create index if not exists cities_active_lat_lng_idx on public.cities (lat, lng) where status = 'active';
