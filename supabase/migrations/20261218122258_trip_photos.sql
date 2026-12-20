-- Trip photos: members add pictures to their own trips.
--
-- * Files live in the private 'trip-photos' bucket under {user_id}/{trip_id}/{random}.jpg, with a
--   small {random}-thumb.jpg next to each for the profile strip. Like trips themselves, only
--   signed-in members can read them (they can tell where someone is right now).
-- * public.trip_photos has one row per photo; they go live right away (own travels, no review).
-- * get_profile_trips returns the photos of each trip, so it is dropped and recreated.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('trip-photos', 'trip-photos', false, 5242880, array['image/jpeg'])
on conflict (id) do nothing;

create table if not exists public.trip_photos (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  path text not null unique,
  thumb_path text not null unique,
  rights_accepted_at timestamptz not null default now(),
  terms_version text check (terms_version is null or char_length(terms_version) <= 20),
  created_at timestamptz not null default now(),
  constraint trip_photos_path_own check (
    path like user_id::text || '/' || trip_id::text || '/%'
    and thumb_path like user_id::text || '/' || trip_id::text || '/%'
  )
);

create index if not exists trip_photos_trip_idx on public.trip_photos (trip_id, created_at);
create index if not exists trip_photos_user_idx on public.trip_photos (user_id);

-- Max 30 photos per trip, and a rate limit against bulk uploads.
create or replace function public.trip_photos_before_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.trips t where t.id = new.trip_id and t.user_id = new.user_id) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if (select count(*) from public.trip_photos p where p.trip_id = new.trip_id) >= 30 then
    raise exception 'trip_photo_limit_reached' using errcode = 'P0001';
  end if;
  if not public.consume_rate_limit('trip_photo:' || new.user_id::text, 200, 3600) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  new.created_at := now();
  return new;
end;
$$;

drop trigger if exists trip_photos_before_insert on public.trip_photos;
create trigger trip_photos_before_insert
  before insert on public.trip_photos
  for each row execute function public.trip_photos_before_insert();

revoke all on function public.trip_photos_before_insert() from public, anon, authenticated;

alter table public.trip_photos enable row level security;

drop policy if exists "read own trip photos" on public.trip_photos;
create policy "read own trip photos" on public.trip_photos
  for select to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists "add own trip photos" on public.trip_photos;
create policy "add own trip photos" on public.trip_photos
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "delete own trip photos" on public.trip_photos;
create policy "delete own trip photos" on public.trip_photos
  for delete to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));

grant select, insert, delete on public.trip_photos to authenticated;

-- Storage: signed-in members read (as with trips); owners upload into their own trip folders.
drop policy if exists "members read trip photos" on storage.objects;
create policy "members read trip photos" on storage.objects
  for select to authenticated using (bucket_id = 'trip-photos');

drop policy if exists "users upload own trip photos" on storage.objects;
create policy "users upload own trip photos" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'trip-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1 from public.trips t
       where t.id::text = (storage.foldername(objects.name))[2] and t.user_id = (select auth.uid())
    )
  );

drop policy if exists "users and admins delete trip photo files" on storage.objects;
create policy "users and admins delete trip photo files" on storage.objects
  for delete to authenticated using (
    bucket_id = 'trip-photos'
    and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_admin()))
  );

-- Trips of a profile with their photos; only signed-in visitors see them.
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
  photos jsonb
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
