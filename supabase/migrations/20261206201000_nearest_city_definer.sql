-- approx_distance_km is not executable for anon/authenticated, so the lookup runs as its owner.
-- It only returns public city fields.

create or replace function public.nearest_city_for_point(p_lat double precision, p_lng double precision)
returns table (id uuid, slug text, name text, country_name text, distance_km double precision)
language sql
stable
security definer
set search_path = public
as $$
  select c.id, c.slug, c.name, c.country_name, public.approx_distance_km(c.lat, c.lng, p_lat, p_lng)
    from public.cities c
   where c.status = 'active'
     and c.lat between p_lat - 1 and p_lat + 1
     and public.approx_distance_km(c.lat, c.lng, p_lat, p_lng) <= 60
   order by public.approx_distance_km(c.lat, c.lng, p_lat, p_lng)
   limit 1;
$$;

revoke all on function public.nearest_city_for_point(double precision, double precision) from public;
grant execute on function public.nearest_city_for_point(double precision, double precision) to anon, authenticated;
