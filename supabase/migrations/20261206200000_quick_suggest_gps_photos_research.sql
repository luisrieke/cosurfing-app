-- Quick on-site suggestions: a name, the phone's GPS position and a few photos are enough.
-- research-places (edge function) then looks the place up in OpenStreetMap / Nominatim and fills in
-- the exact address, website, opening hours, phone and OSM link, without overwriting anything an
-- admin or the suggester entered.

alter table public.place_suggestions
  add column lat double precision,
  add column lng double precision,
  add column location_accuracy_m real,
  add column photos jsonb not null default '[]'::jsonb,
  add column research_status text,
  add column research jsonb,
  add column researched_at timestamptz,
  add column research_attempts integer not null default 0;

alter table public.place_suggestions
  add constraint place_suggestions_lat_lng_check check (
    (lat is null) = (lng is null)
    and (lat is null or (lat between -90 and 90 and lng between -180 and 180))
  ),
  add constraint place_suggestions_accuracy_check check (location_accuracy_m is null or location_accuracy_m >= 0),
  add constraint place_suggestions_photos_check check (jsonb_typeof(photos) = 'array' and jsonb_array_length(photos) <= 5),
  add constraint place_suggestions_research_status_check check (
    research_status is null or research_status in ('pending', 'running', 'done', 'no_match', 'failed')
  );

create index place_suggestions_research_idx on public.place_suggestions (created_at)
  where research_status in ('pending', 'running');

-- Clients may only send what the form asks for; research and photos are written by the server.
create or replace function public.tg_place_suggestion_defaults()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.photos := '[]'::jsonb;
  new.research := null;
  new.researched_at := null;
  new.research_attempts := 0;
  new.research_status := 'pending';
  return new;
end;
$$;

create trigger place_suggestions_defaults
  before insert on public.place_suggestions
  for each row execute function public.tg_place_suggestion_defaults();

-- Starts the research right after the suggestion is saved (pg_net sends it after commit).
-- The cron job below catches anything this misses.
create or replace function public.tg_kick_suggestion_research()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  begin
    perform public.invoke_crawler('research-places');
  exception when others then
    null;
  end;
  return null;
end;
$$;

create trigger place_suggestions_research_kick
  after insert on public.place_suggestions
  for each row execute function public.tg_kick_suggestion_research();

revoke all on function public.tg_place_suggestion_defaults() from public, anon, authenticated;
revoke all on function public.tg_kick_suggestion_research() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Nearest Cosurfing city for a GPS position (the form picks the city on its own)
-- ---------------------------------------------------------------------------

create or replace function public.nearest_city_for_point(p_lat double precision, p_lng double precision)
returns table (id uuid, slug text, name text, country_name text, distance_km double precision)
language sql
stable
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

-- ---------------------------------------------------------------------------
-- Photos of a suggestion that is still waiting for review
-- Stored in place-photos / place-previews under suggestions/{user}/{suggestion}/…, attached to the
-- place once it is published.
-- ---------------------------------------------------------------------------

create policy "users upload own suggestion photos"
  on storage.objects for insert to authenticated
  with check (
    bucket_id in ('place-photos', 'place-previews')
    and (storage.foldername(name))[1] = 'suggestions'
    and (storage.foldername(name))[2] = (select auth.uid())::text
    and exists (
      select 1 from public.place_suggestions s
       where s.id::text = (storage.foldername(objects.name))[3]
         and s.user_id = (select auth.uid())
         and s.status = 'pending'
    )
  );

create policy "approved suggestion photos are readable"
  on storage.objects for select
  using (
    bucket_id = 'place-photos'
    and (storage.foldername(name))[1] = 'suggestions'
    and exists (
      select 1 from public.place_photos ph
        join public.places p on p.id = ph.place_id
       where ph.full_path = objects.name and ph.status = 'approved' and p.status = 'published'
    )
  );

create or replace function public.add_suggestion_photo(p_suggestion uuid, p_path text, p_terms_version text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not signed in';
  end if;
  if p_path not like 'suggestions/' || v_uid::text || '/' || p_suggestion::text || '/%' or p_path like '%..%' then
    raise exception 'invalid path';
  end if;
  update public.place_suggestions
     set photos = photos || jsonb_build_array(jsonb_build_object(
           'path', p_path,
           'terms_version', left(p_terms_version, 40),
           'rights_accepted_at', now()
         ))
   where id = p_suggestion
     and user_id = v_uid
     and status = 'pending'
     and jsonb_array_length(photos) < 5;
  if not found then
    raise exception 'suggestion not open for photos';
  end if;
end;
$$;

revoke all on function public.add_suggestion_photo(uuid, text, text) from public, anon;
grant execute on function public.add_suggestion_photo(uuid, text, text) to authenticated;

create or replace function public.attach_suggestion_photos(p_suggestion uuid, p_place uuid)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.place_photos (place_id, full_path, preview_path, sort_order, uploaded_by, status, rights_accepted_at, terms_version)
  select p_place, ph.value ->> 'path', ph.value ->> 'path', 1000 + ph.ord::int, s.user_id, 'approved',
         coalesce((ph.value ->> 'rights_accepted_at')::timestamptz, s.created_at), ph.value ->> 'terms_version'
    from public.place_suggestions s
   cross join lateral jsonb_array_elements(s.photos) with ordinality as ph(value, ord)
   where s.id = p_suggestion
     and not exists (select 1 from public.place_photos x where x.full_path = ph.value ->> 'path');
$$;

revoke all on function public.attach_suggestion_photos(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Research results -> place (fills only empty, unlocked fields)
-- ---------------------------------------------------------------------------

create or replace function public.apply_suggestion_research(p_suggestion uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.place_suggestions%rowtype;
  p public.places%rowtype;
  c public.cities%rowtype;
  r jsonb;
  v_locked text[];
  v_osm_type text;
  v_osm_id bigint;
  v_website text;
  v_move boolean;
  v_fill_address boolean;
begin
  select * into s from public.place_suggestions where id = p_suggestion;
  if s.id is null or s.place_id is null or s.research_status <> 'done' or s.research is null then
    return;
  end if;
  r := s.research;
  select * into p from public.places where id = s.place_id for update;
  if p.id is null then
    return;
  end if;
  select * into c from public.cities where id = p.city_id;
  v_locked := coalesce(p.locked_fields, '{}');

  v_osm_type := r ->> 'osm_type';
  v_osm_id := nullif(r ->> 'osm_id', '')::bigint;
  if v_osm_id is not null and p.osm_id is null
     and v_osm_type in ('node', 'way', 'relation')
     and not exists (select 1 from public.places x where x.osm_type = v_osm_type and x.osm_id = v_osm_id) then
    update public.places
       set osm_type = v_osm_type,
           osm_id = v_osm_id,
           osm_tags = coalesce(r -> 'osm_tags', '{}'::jsonb),
           osm_seen_at = now()
     where id = p.id;
  end if;

  v_website := case
    when p.website is null and not ('website' = any(v_locked)) then nullif(r ->> 'website', '')
  end;
  -- Without a GPS fix the pin sits at the city centre; a confident OSM match is better than that.
  v_move := s.lat is null
    and (r ->> 'lat') is not null
    and not ('lat' = any(v_locked))
    and p.lat = c.lat and p.lng = c.lng;

  v_fill_address := coalesce(p.address, '') = ''
    and not ('address' = any(v_locked))
    and coalesce(r ->> 'address', '') <> '';

  update public.places
     set address = case when v_fill_address then left(r ->> 'address', 200) else address end,
         -- Reverse geocoding gives the nearest street address, not necessarily the venue's own.
         address_unconfirmed = case when v_fill_address and r ->> 'address_source' = 'reverse' then true else address_unconfirmed end,
         website = coalesce(v_website, website),
         web_crawl_status = case when v_website is not null then 'pending' else web_crawl_status end,
         opening_hours = case
           when coalesce(opening_hours, '') = '' and not ('opening_hours' = any(v_locked)) then nullif(left(r ->> 'opening_hours', 300), '')
           else opening_hours end,
         phone = case
           when coalesce(phone, '') = '' and not ('phone' = any(v_locked)) then nullif(left(r ->> 'phone', 40), '')
           else phone end,
         wifi = case
           when wifi = 'unknown' and not ('wifi' = any(v_locked)) and r ->> 'wifi' in ('yes', 'no') then r ->> 'wifi'
           else wifi end,
         outdoor_seating = case
           when coalesce(outdoor_seating, 'unknown') = 'unknown' and r ->> 'outdoor_seating' in ('yes', 'no') then r ->> 'outdoor_seating'
           else outdoor_seating end,
         wheelchair = case
           when coalesce(wheelchair, 'unknown') = 'unknown' and r ->> 'wheelchair' in ('yes', 'limited', 'no') then r ->> 'wheelchair'
           else wheelchair end,
         lat = case when v_move then (r ->> 'lat')::double precision else lat end,
         lng = case when v_move then (r ->> 'lng')::double precision else lng end
   where id = p.id;
end;
$$;

revoke all on function public.apply_suggestion_research(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Queue for research-places (service role only)
-- ---------------------------------------------------------------------------

create or replace function public.claim_suggestion_research(p_limit integer default 5)
returns table (
  id uuid, name text, category text, lat double precision, lng double precision, accuracy_m real,
  address text, website text, city_name text, country_code text, city_lat double precision, city_lng double precision,
  city_text text
)
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.place_suggestions s
     set research_status = 'pending'
   where s.research_status = 'running' and s.researched_at < now() - interval '10 minutes';
  return query
    with picked as (
      select s.id from public.place_suggestions s
       where s.research_status = 'pending' and s.research_attempts < 3
       order by s.created_at
       limit least(greatest(p_limit, 1), 20)
       for update skip locked
    )
    , claimed as (
      update public.place_suggestions s
         set research_status = 'running', researched_at = now(), research_attempts = s.research_attempts + 1
        from picked
       where s.id = picked.id
      returning s.id, s.name, s.category, s.lat, s.lng, s.location_accuracy_m, s.address, s.website, s.city_id, s.city_text
    )
    select cl.id, cl.name, cl.category, cl.lat, cl.lng, cl.location_accuracy_m, cl.address, cl.website,
           c.name, c.country_code, c.lat, c.lng, cl.city_text
      from claimed cl
      left join public.cities c on c.id = cl.city_id;
end;
$$;

create or replace function public.save_suggestion_research(p_id uuid, p_status text, p_research jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.place_suggestions
     set research_status = case when p_status = 'pending' and research_attempts >= 3 then 'failed' else p_status end,
         research = p_research,
         researched_at = now()
   where id = p_id;
  perform public.apply_suggestion_research(p_id);
end;
$$;

revoke all on function public.claim_suggestion_research(integer) from public, anon, authenticated;
revoke all on function public.save_suggestion_research(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.claim_suggestion_research(integer) to service_role;
grant execute on function public.save_suggestion_research(uuid, text, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- Publishing: GPS position instead of the city centre, photos and research carried over
-- ---------------------------------------------------------------------------

create or replace function public.publish_pending_admin_suggestion(p_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.place_suggestions%rowtype;
  v_city public.cities%rowtype;
  v_id uuid;
  v_slug text;
  v_base text;
  n int := 2;
begin
  select * into s from public.place_suggestions where id = p_id for update;
  if s.id is null or s.status <> 'pending' or s.city_id is null then
    return s.place_id;
  end if;
  if not public.is_trusted_author(s.user_id) and not public.is_admin() then
    return null;
  end if;
  select * into v_city from public.cities where id = s.city_id;
  if v_city.id is null then
    return null;
  end if;

  select p.id into v_id
  from public.places p
  where p.city_id = s.city_id
    and lower(p.name) = lower(s.name)
    and p.status <> 'archived'
    and (
      coalesce(p.address, '') = coalesce(s.address, '')
      or (s.lat is not null and public.approx_distance_km(p.lat, p.lng, s.lat, s.lng) <= 0.2)
    )
  limit 1;

  if v_id is null then
    v_base := public.place_slug(s.name, v_city.slug, 0);
    v_slug := v_base;
    while exists (select 1 from public.places where slug = v_slug) loop
      v_slug := trim(both '-' from left(v_base, 54)) || '-' || n::text;
      n := n + 1;
      exit when n > 40;
    end loop;

    insert into public.places (
      city_id, slug, name, category, status, address, website, description, lat, lng, source
    ) values (
      s.city_id, v_slug, s.name, s.category, 'published', s.address, s.website, s.notes,
      coalesce(s.lat, v_city.lat), coalesce(s.lng, v_city.lng),
      case when exists (select 1 from public.admin_users where user_id = s.user_id) then 'admin' else 'user' end
    )
    returning id into v_id;
  end if;

  update public.place_suggestions
    set status = 'approved', place_id = v_id
    where id = s.id;

  perform public.attach_suggestion_photos(s.id, v_id);
  perform public.apply_suggestion_research(s.id);

  return v_id;
end;
$$;

create or replace function public.approve_suggestion(p_id uuid, p_slug text, p_lat double precision, p_lng double precision)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.place_suggestions%rowtype;
  new_id uuid;
begin
  if not public.is_admin() then
    raise exception 'not allowed';
  end if;
  select * into s from public.place_suggestions where id = p_id for update;
  if s.id is null then
    raise exception 'suggestion not found';
  end if;
  if s.city_id is null then
    raise exception 'suggestion has no city';
  end if;
  insert into public.places (city_id, slug, name, category, status, address, website, description, lat, lng, source)
  values (s.city_id, p_slug, s.name, s.category, 'draft', s.address, s.website, s.notes, p_lat, p_lng, 'user')
  returning id into new_id;
  update public.place_suggestions set status = 'approved', place_id = new_id where id = p_id;
  perform public.attach_suggestion_photos(s.id, new_id);
  perform public.apply_suggestion_research(s.id);
  return new_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Catch-up schedule (the insert trigger normally starts the research within seconds)
-- ---------------------------------------------------------------------------

select cron.schedule(
  'cosurfing-research-places',
  '*/2 * * * *',
  $$select public.invoke_crawler('research-places')
     where exists (
       select 1 from public.place_suggestions
        where research_attempts < 3
          and (research_status = 'pending' or (research_status = 'running' and researched_at < now() - interval '10 minutes'))
     )$$
);
