-- Trips can name where someone stays and who runs it: "Tursi (city) at the Tursi Digital Nomads
-- coliving (place) with Tursi Digital Nomads (organizer)". Both are optional, several of each.
--
-- * public.trip_places / public.trip_organizers link a trip to Cosurfing places and organizers.
--   Like trips, only the owner (and admins) read the rows; profiles get them via get_profile_trips.
-- * set_trip_links replaces both lists of one of your own trips in one call.
-- * get_profile_trips returns the places and organizers of each trip, so it is dropped and recreated.

create table if not exists public.trip_places (
  trip_id uuid not null references public.trips (id) on delete cascade,
  place_id uuid not null references public.places (id) on delete cascade,
  position smallint not null default 0,
  primary key (trip_id, place_id)
);

create index if not exists trip_places_place_idx on public.trip_places (place_id);

create table if not exists public.trip_organizers (
  trip_id uuid not null references public.trips (id) on delete cascade,
  organizer_id uuid not null references public.retreat_organizers (id) on delete cascade,
  position smallint not null default 0,
  primary key (trip_id, organizer_id)
);

create index if not exists trip_organizers_organizer_idx on public.trip_organizers (organizer_id);

alter table public.trip_places enable row level security;
alter table public.trip_organizers enable row level security;

drop policy if exists "read own trip places" on public.trip_places;
create policy "read own trip places" on public.trip_places
  for select to authenticated using (
    (select public.is_admin())
    or exists (select 1 from public.trips t where t.id = trip_id and t.user_id = (select auth.uid()))
  );

drop policy if exists "read own trip organizers" on public.trip_organizers;
create policy "read own trip organizers" on public.trip_organizers
  for select to authenticated using (
    (select public.is_admin())
    or exists (select 1 from public.trips t where t.id = trip_id and t.user_id = (select auth.uid()))
  );

grant select on public.trip_places, public.trip_organizers to authenticated;

-- Writes only go through set_trip_links, which checks ownership, limits and published places.
create or replace function public.set_trip_links(p_trip uuid, p_places uuid[], p_organizers uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_places uuid[] := coalesce(p_places, '{}');
  v_organizers uuid[] := coalesce(p_organizers, '{}');
begin
  if auth.uid() is null
     or not exists (select 1 from public.trips t where t.id = p_trip and t.user_id = auth.uid()) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if cardinality(v_places) > 10 or cardinality(v_organizers) > 10 then
    raise exception 'too_many_trip_links' using errcode = 'P0001';
  end if;

  delete from public.trip_places where trip_id = p_trip;
  insert into public.trip_places (trip_id, place_id, position)
  select p_trip, p.id, min(u.ord) - 1
    from unnest(v_places) with ordinality u(id, ord)
    join public.places p on p.id = u.id and p.status = 'published'
   group by p.id;

  delete from public.trip_organizers where trip_id = p_trip;
  insert into public.trip_organizers (trip_id, organizer_id, position)
  select p_trip, o.id, min(u.ord) - 1
    from unnest(v_organizers) with ordinality u(id, ord)
    join public.retreat_organizers o on o.id = u.id
   group by o.id;
end;
$$;

revoke all on function public.set_trip_links(uuid, uuid[], uuid[]) from public, anon;
grant execute on function public.set_trip_links(uuid, uuid[], uuid[]) to authenticated;

-- Trips of a profile with their photos, places and organizers; only signed-in visitors see them.
drop function if exists public.get_profile_trips(uuid);
create function public.get_profile_trips(p_user uuid)
returns table (
  id uuid,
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
  select t.id, t.name, t.region, t.country_code, t.country_name, t.lat, t.lng, c.slug,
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
   where auth.uid() is not null
     and t.user_id = p_user
   order by t.starts_on desc
   limit 500;
$$;

revoke all on function public.get_profile_trips(uuid) from public;
grant execute on function public.get_profile_trips(uuid) to anon, authenticated;
