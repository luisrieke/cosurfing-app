-- Social profiles: an Instagram-like profile page per member.
--
-- * profiles gets a short bio, an optional relationship status and social links.
-- * public.trips holds the travels a member made and plans to make (a destination picked from the
--   city search, with dates). Trips are linked to the nearest Cosurfing city so the profile can link
--   to its ranking. Like check-ins, they are only shown to signed-in visitors (future plans say when
--   someone is away from home).
-- * public.photo_likes lets members like photos; place_photos.like_count is kept by a trigger.
--
-- get_public_profile and get_profile_photos return more columns, so they are dropped and recreated.

-- ---------------------------------------------------------------------------
-- Profile fields
-- ---------------------------------------------------------------------------

alter table public.profiles
  add column if not exists bio text,
  add column if not exists relationship_status text,
  add column if not exists links jsonb not null default '{}'::jsonb;

alter table public.profiles drop constraint if exists profiles_bio_check;
alter table public.profiles add constraint profiles_bio_check
  check (bio is null or char_length(bio) <= 300);

alter table public.profiles drop constraint if exists profiles_relationship_status_check;
alter table public.profiles add constraint profiles_relationship_status_check
  check (relationship_status is null or relationship_status in ('single', 'relationship', 'engaged', 'married', 'open', 'complicated'));

alter table public.profiles drop constraint if exists profiles_links_check;
alter table public.profiles add constraint profiles_links_check
  check (jsonb_typeof(links) = 'object');

-- Keeps only known link keys with short, non-empty string values and trims the bio.
create or replace function public.profiles_clean_social()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.bio := nullif(btrim(regexp_replace(coalesce(new.bio, ''), '\n{3,}', E'\n\n', 'g')), '');
  new.links := coalesce((
    select jsonb_object_agg(e.key, left(btrim(e.value #>> '{}'), 200))
      from jsonb_each(coalesce(new.links, '{}'::jsonb)) e
     where e.key in ('instagram', 'tiktok', 'youtube', 'linkedin', 'x', 'website')
       and jsonb_typeof(e.value) = 'string'
       and btrim(e.value #>> '{}') <> ''
  ), '{}'::jsonb);
  return new;
end;
$$;

drop trigger if exists profiles_clean_social on public.profiles;
create trigger profiles_clean_social
  before insert or update of bio, links on public.profiles
  for each row execute function public.profiles_clean_social();

revoke all on function public.profiles_clean_social() from public, anon, authenticated;

-- Moderators resetting a reported profile also clear the bio and links.
create or replace function public.profiles_reset_social()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.display_name is null and new.avatar_path is null
     and (old.display_name is not null or old.avatar_path is not null)
     and public.is_admin() and old.id <> auth.uid() then
    new.bio := null;
    new.links := '{}'::jsonb;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_reset_social on public.profiles;
create trigger profiles_reset_social
  before update of display_name, avatar_path on public.profiles
  for each row execute function public.profiles_reset_social();

revoke all on function public.profiles_reset_social() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Trips
-- ---------------------------------------------------------------------------

create table if not exists public.trips (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  region text check (region is null or char_length(region) <= 120),
  country_code text check (country_code is null or country_code ~ '^[A-Z]{2}$'),
  country_name text check (country_name is null or char_length(country_name) <= 120),
  lat double precision check (lat is null or lat between -90 and 90),
  lng double precision check (lng is null or lng between -180 and 180),
  city_id uuid references public.cities (id) on delete set null,
  starts_on date not null,
  ends_on date,
  note text check (note is null or char_length(note) <= 280),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint trips_dates_check check (ends_on is null or ends_on >= starts_on),
  constraint trips_length_check check (ends_on is null or ends_on - starts_on <= 730),
  constraint trips_start_check check (starts_on >= date '1950-01-01')
);

create index if not exists trips_user_idx on public.trips (user_id, starts_on desc);
create index if not exists trips_city_idx on public.trips (city_id) where city_id is not null;

drop trigger if exists trips_updated_at on public.trips;
create trigger trips_updated_at
  before update on public.trips
  for each row execute function public.set_updated_at();

create or replace function public.trips_before_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.starts_on > current_date + 1095 then
    raise exception 'Trips can start at most three years ahead.' using errcode = 'P0001';
  end if;
  new.name := btrim(regexp_replace(new.name, '\s+', ' ', 'g'));
  new.region := nullif(btrim(new.region), '');
  new.country_name := nullif(btrim(new.country_name), '');
  new.note := nullif(btrim(new.note), '');
  new.country_code := nullif(upper(btrim(new.country_code)), '');

  if tg_op = 'INSERT' then
    if (select count(*) from public.trips t where t.user_id = new.user_id) >= 500 then
      raise exception 'too_many_trips' using errcode = 'P0001';
    end if;
    if not public.consume_rate_limit('trip_create:' || new.user_id::text, 60, 3600) then
      raise exception 'rate_limited' using errcode = 'P0001';
    end if;
  else
    new.user_id := old.user_id;
    new.created_at := old.created_at;
  end if;

  -- Link the nearest Cosurfing city within ~40 km, so the profile can open its ranking.
  if new.lat is not null and new.lng is not null then
    select c.id into new.city_id
      from public.cities c
     where c.lat between new.lat - 0.4 and new.lat + 0.4
       and c.lng between new.lng - 0.6 and new.lng + 0.6
       and (new.country_code is null or c.country_code = new.country_code)
     order by (c.lat - new.lat) ^ 2 + ((c.lng - new.lng) * cos(radians(new.lat))) ^ 2
     limit 1;
  else
    new.city_id := null;
  end if;
  return new;
end;
$$;

drop trigger if exists trips_before_write on public.trips;
create trigger trips_before_write
  before insert or update on public.trips
  for each row execute function public.trips_before_write();

revoke all on function public.trips_before_write() from public, anon, authenticated;

alter table public.trips enable row level security;

drop policy if exists "read own trips" on public.trips;
create policy "read own trips" on public.trips
  for select to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));
drop policy if exists "create own trips" on public.trips;
create policy "create own trips" on public.trips
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "update own trips" on public.trips;
create policy "update own trips" on public.trips
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "delete own trips" on public.trips;
create policy "delete own trips" on public.trips
  for delete to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));

grant select, insert, update, delete on public.trips to authenticated;

-- Everyone's trips for a profile; only signed-in visitors see them.
create or replace function public.get_profile_trips(p_user uuid)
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
  note text
)
language sql
stable
security definer
set search_path = public
as $$
  select t.id, t.name, t.region, t.country_code, t.country_name, t.lat, t.lng, c.slug,
         t.starts_on, t.ends_on, t.note
    from public.trips t
    left join public.cities c on c.id = t.city_id
   where auth.uid() is not null
     and t.user_id = p_user
   order by t.starts_on desc
   limit 500;
$$;

revoke all on function public.get_profile_trips(uuid) from public;
grant execute on function public.get_profile_trips(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Photo likes
-- ---------------------------------------------------------------------------

alter table public.place_photos add column if not exists like_count integer not null default 0;

-- Members insert their own photo rows; the count only ever comes from photo_likes.
create or replace function public.place_photos_like_count_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.like_count := case when tg_op = 'INSERT' then 0 else old.like_count end;
  end if;
  return new;
end;
$$;

drop trigger if exists place_photos_like_count_guard on public.place_photos;
create trigger place_photos_like_count_guard
  before insert or update of like_count on public.place_photos
  for each row execute function public.place_photos_like_count_guard();

revoke all on function public.place_photos_like_count_guard() from public, anon, authenticated;

create table if not exists public.photo_likes (
  photo_id uuid not null references public.place_photos (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (photo_id, user_id)
);
create index if not exists photo_likes_user_idx on public.photo_likes (user_id, created_at desc);

alter table public.photo_likes enable row level security;

drop policy if exists "read own photo likes" on public.photo_likes;
create policy "read own photo likes" on public.photo_likes
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "remove own photo likes" on public.photo_likes;
create policy "remove own photo likes" on public.photo_likes
  for delete to authenticated using (user_id = (select auth.uid()));

grant select, delete on public.photo_likes to authenticated;

create or replace function public.photo_likes_count()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid := coalesce(new.photo_id, old.photo_id);
begin
  update public.place_photos ph
     set like_count = (select count(*) from public.photo_likes l where l.photo_id = v_id)
   where ph.id = v_id;
  return null;
end;
$$;

drop trigger if exists photo_likes_count on public.photo_likes;
create trigger photo_likes_count
  after insert or delete on public.photo_likes
  for each row execute function public.photo_likes_count();

revoke all on function public.photo_likes_count() from public, anon, authenticated;

-- Likes or unlikes an approved photo and returns the new state.
create or replace function public.set_photo_like(p_photo uuid, p_liked boolean)
returns table (liked boolean, like_count integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.place_photos ph where ph.id = p_photo and ph.status = 'approved') then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if p_liked then
    if not public.consume_rate_limit('photo_like:' || v_uid::text, 300, 3600) then
      raise exception 'rate_limited' using errcode = 'P0001';
    end if;
    insert into public.photo_likes (photo_id, user_id) values (p_photo, v_uid) on conflict do nothing;
  else
    delete from public.photo_likes l where l.photo_id = p_photo and l.user_id = v_uid;
  end if;
  return query
    select exists (select 1 from public.photo_likes l where l.photo_id = p_photo and l.user_id = v_uid),
           ph.like_count
      from public.place_photos ph
     where ph.id = p_photo;
end;
$$;

revoke all on function public.set_photo_like(uuid, boolean) from public, anon;
grant execute on function public.set_photo_like(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Profile reads
-- ---------------------------------------------------------------------------

drop function if exists public.get_profile_photos(uuid);
create function public.get_profile_photos(p_user uuid)
returns table (
  id uuid,
  place_id uuid,
  place_slug text,
  place_name text,
  city_name text,
  preview_path text,
  full_path text,
  status text,
  created_at timestamptz,
  like_count integer,
  liked boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select ph.id, ph.place_id, p.slug, p.name, c.name, ph.preview_path, ph.full_path, ph.status, ph.created_at,
         ph.like_count,
         exists (select 1 from public.photo_likes l where l.photo_id = ph.id and l.user_id = auth.uid())
    from public.place_photos ph
    join public.places p on p.id = ph.place_id and (p.status = 'published' or public.is_admin())
    left join public.cities c on c.id = p.city_id
   where ph.uploaded_by = p_user
     and (
       ph.status = 'approved'
       or ((auth.uid() = p_user or public.is_admin()) and ph.status = 'pending')
     )
   order by ph.created_at desc;
$$;

revoke all on function public.get_profile_photos(uuid) from public;
grant execute on function public.get_profile_photos(uuid) to anon, authenticated;

drop function if exists public.get_public_profile(uuid);
create function public.get_public_profile(p_user uuid)
returns table (
  id uuid,
  display_name text,
  avatar_path text,
  points integer,
  points_pending integer,
  is_guide boolean,
  review_count integer,
  photo_count integer,
  guide_revoked boolean,
  first_review_count integer,
  bio text,
  relationship_status text,
  links jsonb,
  home_city_name text,
  home_city_slug text,
  joined_at timestamptz,
  like_count integer,
  trip_count integer,
  country_count integer,
  collection_count integer
)
language sql
stable
security definer
set search_path = public
as $$
  select pr.id,
         coalesce(pr.display_name, 'Cosurfer'),
         pr.avatar_path,
         pr.points,
         pr.points_pending,
         pr.is_guide,
         pr.review_count,
         (select count(*)::integer from public.place_photos ph where ph.uploaded_by = pr.id and ph.status = 'approved'),
         public.is_admin() and exists (select 1 from public.guide_revokes g where g.user_id = pr.id),
         (select count(*)::integer from public.reviews r where r.user_id = pr.id and r.status = 'visible' and r.first_on_place),
         pr.bio,
         pr.relationship_status,
         pr.links,
         hc.name,
         hc.slug,
         pr.created_at,
         (select coalesce(sum(ph.like_count), 0)::integer from public.place_photos ph where ph.uploaded_by = pr.id and ph.status = 'approved'),
         (select count(*)::integer from public.trips t where t.user_id = pr.id),
         (select count(distinct t.country_code)::integer from public.trips t where t.user_id = pr.id and t.starts_on <= current_date),
         (select count(*)::integer from public.collections c
           where c.user_id = pr.id and (not c.hidden or c.user_id = auth.uid() or public.is_admin()))
    from public.profiles pr
    left join public.cities hc on hc.id = pr.home_city_id
   where pr.id = p_user;
$$;

revoke all on function public.get_public_profile(uuid) from public;
grant execute on function public.get_public_profile(uuid) to anon, authenticated;
