-- get_trip also returns the trip's places and organizers (trip_places / trip_organizers), like
-- get_profile_trips. The return type changes, so it is dropped and recreated.

drop function if exists public.get_trip(uuid);
create function public.get_trip(p_trip uuid)
returns table (
  id uuid,
  user_id uuid,
  owner_name text,
  owner_avatar_path text,
  name text,
  region text,
  country_code text,
  country_name text,
  lat double precision,
  lng double precision,
  city_slug text,
  starts_on date,
  ends_on date,
  note text,
  photos jsonb,
  places jsonb,
  organizers jsonb
)
language sql
stable
security definer
set search_path = public
as $$
  select t.id, t.user_id, coalesce(pr.display_name, 'Cosurfer'), pr.avatar_path,
         t.name, t.region, t.country_code, t.country_name, t.lat, t.lng, c.slug,
         t.starts_on, t.ends_on, t.note,
         coalesce((
           select jsonb_agg(jsonb_build_object('id', p.id, 'path', p.path, 'thumb_path', p.thumb_path)
                            order by p.created_at, p.id)
             from public.trip_photos p
            where p.trip_id = t.id
         ), '[]'::jsonb),
         coalesce((
           select jsonb_agg(jsonb_build_object('id', pl.id, 'slug', pl.slug, 'name', pl.name, 'category', pl.category)
                            order by tp.position, pl.name)
             from public.trip_places tp
             join public.places pl on pl.id = tp.place_id and pl.status = 'published'
            where tp.trip_id = t.id
         ), '[]'::jsonb),
         coalesce((
           select jsonb_agg(jsonb_build_object('id', o.id, 'slug', o.slug, 'name', o.name, 'logo_url', o.logo_url)
                            order by tor.position, o.name)
             from public.trip_organizers tor
             join public.retreat_organizers o on o.id = tor.organizer_id
            where tor.trip_id = t.id
         ), '[]'::jsonb)
    from public.trips t
    left join public.cities c on c.id = t.city_id
    left join public.profiles pr on pr.id = t.user_id
   where auth.uid() is not null
     and t.id = p_trip;
$$;

revoke all on function public.get_trip(uuid) from public;
grant execute on function public.get_trip(uuid) to anon, authenticated;
