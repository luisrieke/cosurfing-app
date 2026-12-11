-- University and college libraries and campus study spaces, worldwide.
--
-- A third discovery category, 'campus', feeds the existing pipeline:
--   discover-places  asks OSM (QLever) per map tile for libraries on a university or college campus
--                    (OSM containment), libraries run by a university (operator:type, library=academic,
--                    or an academic name) and campus study spaces (amenity=study_room, learning commons,
--                    study hubs, reading rooms inside a campus).
--   verify-places    reads the library's own website for who may come in: open to the public, guests
--                    with a visitor or day card, or students and staff only; and for study spaces,
--                    Wi-Fi and outlets.
--   discovery_apply  publishes them as places of category 'library' with subtype 'academic_library' or
--                    'study_space', and the access level the website states:
--                      open          the website says visitors / the public are welcome
--                      registration  visitors need a guest, reader or day card first
--                      unknown       the site does not say (the place page says to check first)
--                    Libraries whose site says "students and staff only" are not published; when the
--                    crawler already lists one, its access is corrected to 'members' with a note.
-- Libraries the city crawler already lists are adopted, not copied: they get the subtype, the access
-- level and the evidence, and keep everything else (admin edits in locked_fields are never touched).

-- ---------------------------------------------------------------------------
-- Schema
-- ---------------------------------------------------------------------------

alter table public.discovery_tiles drop constraint if exists discovery_tiles_category_check;
alter table public.discovery_tiles add constraint discovery_tiles_category_check
  check (category in ('active', 'hotel', 'campus'));
alter table public.discovery_candidates drop constraint if exists discovery_candidates_category_check;
alter table public.discovery_candidates add constraint discovery_candidates_category_check
  check (category in ('active', 'hotel', 'campus'));

-- What kind of library: a university or college library, or a campus study space. Null for every
-- other place. Keep in sync with src/lib/types.ts (PlaceSubtype).
alter table public.places
  add column if not exists subtype text
    check (subtype is null or subtype in ('academic_library', 'study_space'));

-- Academic libraries do not default to "open": many are for students and staff only.
create or replace function public.places_default_access()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.access = 'unknown' and new.subtype is null then
    new.access := public.default_place_access(new.category, new.name, new.non_guest_work);
  end if;
  return new;
end;
$$;
revoke all on function public.places_default_access() from public, anon, authenticated;

insert into public.discovery_signals (signal, kind, weight, label) values
  ('public_access', 'access', 0.3, 'Open to visitors and the public, not only students'),
  ('visitor_registration', 'access', 0.2, 'Visitors get a guest, reader or day card'),
  ('study_space', 'work', 0.4, 'Study spaces, reading rooms or desks to work at'),
  ('students_only', 'penalty', -0.3, 'Only for students and staff of the university')
on conflict (signal) do update set kind = excluded.kind, weight = excluded.weight, label = excluded.label;

-- Functions that only check the category name: widen the list in their current definitions.
do $$
declare
  f text;
  def text;
begin
  foreach f in array array[
    'public.seed_discovery_tiles(text, text, numeric)',
    'public.upsert_discovery_candidates(text, jsonb)',
    'public.discovery_import_curated(jsonb, boolean)'
  ] loop
    def := pg_get_functiondef(f::regprocedure);
    if position('''campus''' in def) = 0 then
      def := replace(def, '(''active'', ''hotel'')', '(''active'', ''hotel'', ''campus'')');
      execute def;
    end if;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Rules
-- ---------------------------------------------------------------------------

-- An academic library without a website to read is still listed when OSM names it clearly and does
-- not mark it private or students-only.
create or replace function public.discovery_listed_campus(p_name text, p_kind text, p_tags jsonb)
returns boolean
language sql
immutable
set search_path = public
as $$
  select p_name is not null
     and p_kind = 'academic_library'
     and coalesce(p_tags ->> 'access', '') not in ('private', 'no', 'students', 'university', 'employees', 'members', 'military', 'permit')
     and btrim(p_name, ' ."''') !~* '^(library|bibliothek|biblioth[eè]que|biblioteca|bibliotheek|biblioteka|kirjasto|bibliotek|图书馆|圖書館|図書館|도서관|المكتبة|библиотека)$'
     and p_name !~* '(archive|archiv|depot|magazin|storage|speicher|school library|schulbibliothek|kindergarten|primary|elementary)';
$$;
revoke all on function public.discovery_listed_campus(text, text, jsonb) from public, anon, authenticated;

create or replace function public.discovery_assess(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with s as (select * from public.discovery_settings),
  c as (select * from public.discovery_candidates where id = p_id),
  ev as (
    select distinct on (e.signal) e.signal, g.kind, g.weight, e.source_kind
      from public.discovery_evidence e
      join public.discovery_signals g on g.signal = e.signal
     where e.candidate_id = p_id
     order by e.signal, (e.source_kind in ('manual', 'website')) desc
  ),
  agg as (
    select greatest(coalesce(sum(ev.weight) filter (where ev.kind <> 'blocker'), 0), 0) as score,
           coalesce(bool_or(ev.kind = 'blocker'), false) as blocked,
           coalesce(bool_or(ev.kind = 'penalty'), false) as penalized,
           coalesce(bool_or(ev.kind = 'work' and ev.source_kind in ('website', 'manual', 'review')), false) as work,
           coalesce(bool_or(ev.source_kind in ('website', 'manual')), false) as official,
           coalesce(bool_or(ev.signal = 'wifi'), false) as wifi,
           coalesce(bool_or(ev.signal in ('lobby_workspace', 'coworking_space', 'laptop_friendly', 'work_without_membership')
                            and ev.source_kind in ('website', 'manual', 'review')), false) as lobby,
           coalesce(bool_or(ev.signal in ('public_access', 'visitor_registration', 'work_without_membership')), false) as visitors,
           coalesce(bool_or(ev.signal = 'students_only'), false) as students_only
      from ev
  ),
  r as (
    select agg.*, s.publish_threshold, s.review_threshold, c.category,
           (c.category = 'active' and c.kind in ('climbing_gym', 'bouldering_gym')
             and c.website is not null and (c.verified_at is not null or c.source = 'curated')
             and public.discovery_public_gym(c.name, coalesce(c.osm_tags, '{}'::jsonb))) as gym_rule,
           (c.category = 'hotel' and c.website is not null and c.verified_at is not null
             and not agg.penalized
             and (agg.lobby or public.discovery_lobby_brand(c.name, coalesce(c.osm_tags, '{}'::jsonb)))) as hotel_rule,
           -- Campus: every academic library or study space whose own site was read and does not say
           -- "students and staff only" (or says so but also welcomes visitors).
           (c.category = 'campus' and (c.verified_at is not null or c.source = 'curated')
             and (agg.visitors or not agg.students_only)) as campus_rule,
           (c.category = 'campus' and agg.students_only and not agg.visitors) as campus_restricted
      from agg, s, c
  )
  select jsonb_build_object(
    'score', round(r.score, 2),
    'work', r.work,
    'rule', case when r.gym_rule then 'public_climbing_gym' when r.hotel_rule then 'hotel_lobby'
                 when r.campus_rule then 'campus_library' end,
    'confidence', case
      when r.blocked then 'none'
      when r.category = 'campus' and r.campus_rule and r.visitors and r.official then 'high'
      when r.category = 'campus' and r.campus_rule then 'medium'
      when r.work and r.official and not r.penalized and r.score >= r.publish_threshold then 'high'
      when r.work and r.score >= r.review_threshold then 'medium'
      when r.score > 0 or r.gym_rule or r.hotel_rule then 'low'
      else 'none' end,
    'verdict', case
      when r.blocked then 'rejected'
      when r.campus_restricted then 'restricted'
      when r.campus_rule then 'publish'
      when r.category = 'campus' then 'insufficient'
      when r.work and r.official and not r.penalized and r.score >= r.publish_threshold then 'publish'
      when r.gym_rule or r.hotel_rule then 'publish'
      when r.work and r.score >= r.review_threshold then 'needs_review'
      else 'insufficient' end
  )
  from r;
$$;
revoke all on function public.discovery_assess(uuid) from public, anon, authenticated;

-- Place columns from the candidate. Campus places also get their subtype and an access note in our
-- own words (the quotes behind it are on the place page).
create or replace function public.discovery_place_fields(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with c as (
    select d.*, d.facts || d.manual_facts as f from public.discovery_candidates d where d.id = p_id
  ),
  sig as (
    select coalesce(array_agg(distinct e.signal), '{}') as s from public.discovery_evidence e where e.candidate_id = p_id
  ),
  campus as (
    select case
             when c.category <> 'campus' then null
             when 'visitor_registration' = any(sig.s) then 'registration'
             when 'public_access' = any(sig.s) or 'work_without_membership' = any(sig.s) then 'open'
             when 'students_only' = any(sig.s) then 'members'
             else 'unknown' end as access
      from c, sig
  )
  select jsonb_strip_nulls(jsonb_build_object(
    'wifi', coalesce(c.f ->> 'wifi', case when 'wifi' = any(sig.s) then 'yes' end),
    'power_outlets', coalesce(c.f ->> 'power_outlets', case when 'power_outlets' = any(sig.s) then 'some' end),
    'calls', coalesce(c.f ->> 'calls', case when 'phone_booth' = any(sig.s) then 'yes' end),
    'non_guest_work', coalesce(
      c.f ->> 'non_guest_work',
      case when c.category = 'campus' then null
           when 'work_without_membership' = any(sig.s) then 'yes' when 'members_only' = any(sig.s) then 'no' end
    ),
    'non_guest_note', c.f ->> 'non_guest_note',
    'access', coalesce(c.f ->> 'access', campus.access),
    'access_note', coalesce(c.f ->> 'access_note', case campus.access
      when 'open' then case when 'students_only' = any(sig.s)
        then 'University library: visitors are welcome, some areas or exam periods are for students only.'
        else 'University library: open to visitors, not only students.' end
      when 'registration' then 'University library: visitors need a guest, reader or day card first.'
      when 'members' then 'University library for students and staff only.'
      when 'unknown' then 'University library: check the website whether visitors can come in.' end),
    'subtype', case when c.category = 'campus' then coalesce(nullif(c.kind, ''), 'academic_library') end,
    'opening_hours', coalesce(c.f ->> 'opening_hours', c.opening_hours),
    'description', c.f ->> 'description',
    'laptops', case
      when 'no_laptops' = any(sig.s) then 'not_allowed'
      when 'coworking_space' = any(sig.s) or 'laptop_friendly' = any(sig.s) then 'welcome' end,
    'day_pass_cents', case
      when c.f -> 'day_pass' ->> 'currency' = 'EUR' then round((c.f -> 'day_pass' ->> 'amount')::numeric * 100)::int end
  ))
  from c, sig, campus;
$$;
revoke all on function public.discovery_place_fields(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Publishing
-- ---------------------------------------------------------------------------

-- Campus candidates that match a library already on Cosurfing update only what the pipeline knows
-- (subtype, access, missing basics) and link the candidate, so the place page shows the evidence.
create or replace function public.discovery_campus_adopt(p_id uuid, p_place_id uuid, p_city_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.discovery_candidates;
  f jsonb;
  v_place public.places;
begin
  select * into c from public.discovery_candidates where id = p_id;
  f := public.discovery_place_fields(p_id);
  update public.places p set
    subtype = coalesce(p.subtype, f ->> 'subtype'),
    access = case when 'access' = any(p.locked_fields) or coalesce(f ->> 'access', 'unknown') = 'unknown' then p.access
                  else f ->> 'access' end,
    access_note = case when 'access_note' = any(p.locked_fields) or 'access' = any(p.locked_fields) then p.access_note
                       when coalesce(f ->> 'access', 'unknown') = 'unknown' then p.access_note
                       else left(f ->> 'access_note', 200) end,
    website = case when 'website' = any(p.locked_fields) then p.website else coalesce(p.website, c.website) end,
    phone = case when 'phone' = any(p.locked_fields) then p.phone else coalesce(p.phone, c.phone) end,
    wifi = case when 'wifi' = any(p.locked_fields) or p.wifi <> 'unknown' then p.wifi else coalesce(f ->> 'wifi', p.wifi) end,
    power_outlets = case when 'power_outlets' = any(p.locked_fields) or p.power_outlets <> 'unknown' then p.power_outlets
                         else coalesce(f ->> 'power_outlets', p.power_outlets) end,
    last_verified_at = case when c.verified_at is not null then c.verified_at::date else p.last_verified_at end
  where p.id = p_place_id
  returning * into v_place;
  update public.discovery_candidates
     set status = 'published', status_reason = 'adopted_' || v_place.source, place_id = v_place.id, city_id = p_city_id
   where id = p_id;
  return jsonb_build_object('status', 'published', 'adopted', true, 'place_id', v_place.id, 'slug', v_place.slug);
end;
$$;
revoke all on function public.discovery_campus_adopt(uuid, uuid, uuid) from public, anon, authenticated;

create or replace function public.discovery_publish(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  c public.discovery_candidates;
  v_city public.cities;
  v_place public.places;
  f jsonb;
  v_laptop jsonb;
  v_category text;
begin
  select * into c from public.discovery_candidates where id = p_id for update;
  if c.id is null then
    raise exception 'candidate not found';
  end if;
  -- Campus spaces are libraries on Cosurfing; the subtype tells them apart.
  v_category := case when c.category = 'campus' then 'library' else c.category end;

  select * into v_city from public.cities where id = public.discovery_nearest_city(c.lat, c.lng);
  if v_city.id is null then
    update public.discovery_candidates set status = 'no_city', status_reason = 'no_city_within_range' where id = p_id;
    return jsonb_build_object('status', 'no_city');
  end if;

  if c.place_id is not null then
    select * into v_place from public.places where id = c.place_id;
  end if;
  if v_place.id is null and c.osm_id is not null then
    select * into v_place from public.places where osm_type = c.osm_type and osm_id = c.osm_id;
  end if;
  if v_place.id is null then
    select p.* into v_place from public.places p
     where p.status <> 'archived'
       and p.lat between c.lat - 0.002 and c.lat + 0.002
       and p.lng between c.lng - 0.003 and c.lng + 0.003
       and public.approx_distance_km(p.lat, p.lng, c.lat, c.lng) < 0.15
       and extensions.similarity(public.discovery_norm_name(p.name), c.name_norm) >= 0.5
     order by public.approx_distance_km(p.lat, p.lng, c.lat, c.lng)
     limit 1;
  end if;

  if c.category = 'campus' and v_place.id is not null and v_place.source <> 'discovery' then
    if v_place.category = 'library' then
      return public.discovery_campus_adopt(p_id, v_place.id, v_city.id);
    end if;
    update public.discovery_candidates
       set status = 'duplicate', status_reason = 'listed_as_' || v_place.category, place_id = v_place.id, city_id = v_city.id
     where id = p_id;
    return jsonb_build_object('status', 'duplicate', 'place_id', v_place.id);
  end if;

  -- Already listed by the crawler, a member or an editor as another kind of place: keep that
  -- listing as it is and link the candidate to it.
  if v_place.id is not null and v_place.source <> 'discovery' and v_place.category not in ('active', 'hotel') then
    update public.discovery_candidates
       set status = 'duplicate', status_reason = 'listed_as_' || v_place.category, place_id = v_place.id, city_id = v_city.id
     where id = p_id;
    return jsonb_build_object('status', 'duplicate', 'place_id', v_place.id);
  end if;

  f := public.discovery_place_fields(p_id);
  v_laptop := case f ->> 'laptops'
    when 'welcome' then '{"mo":{"mode":"all"},"tu":{"mode":"all"},"we":{"mode":"all"},"th":{"mode":"all"},"fr":{"mode":"all"},"sa":{"mode":"all"},"su":{"mode":"all"}}'::jsonb
    when 'not_allowed' then '{"mo":{"mode":"none"},"tu":{"mode":"none"},"we":{"mode":"none"},"th":{"mode":"none"},"fr":{"mode":"none"},"sa":{"mode":"none"},"su":{"mode":"none"}}'::jsonb
  end;

  if v_place.id is null then
    insert into public.places (
      city_id, slug, name, category, subtype, status, source, description, address, lat, lng, website, phone,
      opening_hours, wifi, power_outlets, calls, access, access_note, non_guest_work, non_guest_note,
      laptop_hours, laptop_source, day_pass_price_cents, osm_type, osm_id, osm_tags, last_verified_at, locked_fields
    ) values (
      v_city.id,
      public.place_slug(c.name, v_city.slug, coalesce(c.osm_id, abs(hashtext(c.id::text))::bigint)),
      c.name, v_category, f ->> 'subtype', 'published', 'discovery', f ->> 'description', c.address, c.lat, c.lng, c.website, c.phone,
      f ->> 'opening_hours',
      coalesce(f ->> 'wifi', 'unknown'), coalesce(f ->> 'power_outlets', 'unknown'), coalesce(f ->> 'calls', 'unknown'),
      coalesce(f ->> 'access', 'unknown'), left(f ->> 'access_note', 200),
      coalesce(f ->> 'non_guest_work', 'unknown'), left(f ->> 'non_guest_note', 200),
      v_laptop, case when v_laptop is not null then 'venue' end,
      (f ->> 'day_pass_cents')::int,
      c.osm_type, c.osm_id, c.osm_tags, coalesce(c.verified_at, now())::date,
      array['category']
    )
    returning * into v_place;
  else
    -- Fields an admin or owner edited are in locked_fields and stay as they are.
    update public.places p set
      city_id = case when 'city_id' = any(p.locked_fields) then p.city_id else v_city.id end,
      name = case when 'name' = any(p.locked_fields) then p.name else c.name end,
      category = case when 'category' = any(p.locked_fields) then p.category else v_category end,
      subtype = coalesce(f ->> 'subtype', p.subtype),
      status = case when p.status = 'archived' or 'status' = any(p.locked_fields) then p.status else 'published' end,
      description = case when 'description' = any(p.locked_fields) then p.description else coalesce(f ->> 'description', p.description) end,
      address = case when 'address' = any(p.locked_fields) then p.address else coalesce(c.address, p.address) end,
      lat = case when 'lat' = any(p.locked_fields) then p.lat else c.lat end,
      lng = case when 'lng' = any(p.locked_fields) then p.lng else c.lng end,
      website = case when 'website' = any(p.locked_fields) then p.website else coalesce(c.website, p.website) end,
      phone = case when 'phone' = any(p.locked_fields) then p.phone else coalesce(c.phone, p.phone) end,
      opening_hours = case when 'opening_hours' = any(p.locked_fields) then p.opening_hours else coalesce(f ->> 'opening_hours', p.opening_hours) end,
      wifi = case when 'wifi' = any(p.locked_fields) then p.wifi else coalesce(f ->> 'wifi', p.wifi) end,
      power_outlets = case when 'power_outlets' = any(p.locked_fields) then p.power_outlets else coalesce(f ->> 'power_outlets', p.power_outlets) end,
      calls = case when 'calls' = any(p.locked_fields) then p.calls else coalesce(f ->> 'calls', p.calls) end,
      access = case when 'access' = any(p.locked_fields) then p.access else coalesce(f ->> 'access', p.access) end,
      access_note = case when 'access_note' = any(p.locked_fields) then p.access_note else coalesce(left(f ->> 'access_note', 200), p.access_note) end,
      non_guest_work = case when 'non_guest_work' = any(p.locked_fields) then p.non_guest_work else coalesce(f ->> 'non_guest_work', p.non_guest_work) end,
      non_guest_note = case when 'non_guest_note' = any(p.locked_fields) then p.non_guest_note else coalesce(left(f ->> 'non_guest_note', 200), p.non_guest_note) end,
      laptop_hours = case when 'laptop_hours' = any(p.locked_fields) or p.laptop_source in ('team', 'community') then p.laptop_hours else coalesce(v_laptop, p.laptop_hours) end,
      laptop_source = case when 'laptop_hours' = any(p.locked_fields) or p.laptop_source in ('team', 'community') then p.laptop_source
                           when v_laptop is not null then 'venue' else p.laptop_source end,
      day_pass_price_cents = case when 'day_pass_price_cents' = any(p.locked_fields) then p.day_pass_price_cents
                                  else coalesce((f ->> 'day_pass_cents')::int, p.day_pass_price_cents) end,
      osm_type = coalesce(p.osm_type, c.osm_type),
      osm_id = coalesce(p.osm_id, c.osm_id),
      osm_tags = coalesce(c.osm_tags, p.osm_tags),
      last_verified_at = coalesce(c.verified_at, now())::date
    where p.id = v_place.id
    returning * into v_place;
  end if;

  update public.discovery_candidates
     set status = 'published', status_reason = null, place_id = v_place.id, city_id = v_city.id
   where id = p_id;
  return jsonb_build_object('status', 'published', 'place_id', v_place.id, 'slug', v_place.slug);
end;
$$;
revoke all on function public.discovery_publish(uuid) from public, anon, authenticated;

-- Students-only libraries are not published. When Cosurfing already lists one (the crawler), its
-- access is corrected so nobody walks there for nothing. A live discovery place is archived.
create or replace function public.discovery_campus_restrict(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  c public.discovery_candidates;
  v_place public.places;
  v_city uuid;
begin
  select * into c from public.discovery_candidates where id = p_id;
  if c.place_id is not null then
    select * into v_place from public.places where id = c.place_id;
  end if;
  if v_place.id is null and c.osm_id is not null then
    select * into v_place from public.places where osm_type = c.osm_type and osm_id = c.osm_id;
  end if;
  if v_place.id is null then
    select p.* into v_place from public.places p
     where p.status <> 'archived' and p.category = 'library'
       and p.lat between c.lat - 0.002 and c.lat + 0.002
       and p.lng between c.lng - 0.003 and c.lng + 0.003
       and public.approx_distance_km(p.lat, p.lng, c.lat, c.lng) < 0.15
       and extensions.similarity(public.discovery_norm_name(p.name), c.name_norm) >= 0.5
     limit 1;
  end if;

  if v_place.id is not null and v_place.category = 'library' then
    if v_place.source = 'discovery' and c.reviewed_at is null then
      update public.places set status = 'archived' where id = v_place.id and not ('status' = any(locked_fields));
    else
      v_city := v_place.city_id;
      perform public.discovery_campus_adopt(p_id, v_place.id, v_city);
    end if;
    update public.discovery_candidates
       set status = 'insufficient', status_reason = 'students_only', place_id = v_place.id
     where id = p_id;
    return jsonb_build_object('status', 'insufficient', 'reason', 'students_only', 'place_id', v_place.id);
  end if;
  update public.discovery_candidates set status = 'insufficient', status_reason = 'students_only' where id = p_id;
  return jsonb_build_object('status', 'insufficient', 'reason', 'students_only');
end;
$$;
revoke all on function public.discovery_campus_restrict(uuid) from public, anon, authenticated;

create or replace function public.discovery_apply(p_id uuid, p_publish boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.discovery_candidates;
  a jsonb;
  v_publish boolean;
  v_result jsonb;
begin
  select * into c from public.discovery_candidates where id = p_id;
  a := public.discovery_assess(p_id);
  update public.discovery_candidates
     set evidence_score = (a ->> 'score')::numeric, confidence = a ->> 'confidence'
   where id = p_id;

  if c.reviewed_at is not null and c.status in ('rejected', 'published', 'duplicate') and a ->> 'verdict' <> 'rejected' then
    if c.status = 'published' then
      v_result := public.discovery_publish(p_id);
    end if;
    return a || jsonb_build_object('status', c.status, 'sticky', true);
  end if;

  if a ->> 'verdict' = 'restricted' then
    return a || public.discovery_campus_restrict(p_id);
  end if;

  v_publish := p_publish or (select auto_publish from public.discovery_settings);
  if a ->> 'verdict' = 'publish' and (v_publish or c.status = 'published') then
    v_result := public.discovery_publish(p_id);
    return a || v_result;
  elsif a ->> 'verdict' = 'rejected' and c.status = 'published' then
    -- Live place, but the venue now says no laptops: an admin decides.
    update public.discovery_candidates set status = 'needs_review', status_reason = 'blocker_on_live_place' where id = p_id;
    return a || jsonb_build_object('status', 'needs_review');
  elsif c.status = 'published' then
    -- Weaker evidence than before: keep the live place, refresh its facts, flag it for a look.
    v_result := public.discovery_publish(p_id);
    update public.discovery_candidates set status_reason = 'evidence_weakened' where id = p_id and a ->> 'verdict' <> 'publish';
    return a || v_result;
  else
    update public.discovery_candidates
       set status = case a ->> 'verdict'
                      when 'publish' then 'needs_review'
                      when 'needs_review' then 'needs_review'
                      when 'rejected' then 'rejected'
                      else 'insufficient' end,
           status_reason = case a ->> 'verdict'
                      when 'publish' then 'high_confidence'
                      when 'rejected' then 'venue_says_no_laptops'
                      when 'insufficient' then case when (a ->> 'work')::boolean then 'weak_evidence' else 'no_work_signal' end
                      else null end
     where id = p_id;
    return a || jsonb_build_object('status', (select status from public.discovery_candidates where id = p_id));
  end if;
end;
$$;
revoke all on function public.discovery_apply(uuid, boolean) from public, anon, authenticated;

-- Academic libraries without a website: listed from OSM when the name is clear (run nightly, like
-- the listed climbing gyms). Their page says the access is not confirmed.
create or replace function public.discovery_publish_listed_campus(p_limit integer default 5000)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_result jsonb;
  n integer := 0;
begin
  for r in
    select id from public.discovery_candidates
     where category = 'campus'
       and status = 'unverifiable'
       and (coalesce(status_reason, '') <> 'listed_no_city' or public.discovery_nearest_city(lat, lng) is not null)
       and public.discovery_listed_campus(name, kind, coalesce(osm_tags, '{}'::jsonb))
     limit p_limit
     for update skip locked
  loop
    v_result := public.discovery_publish(r.id);
    if v_result ->> 'status' = 'published' then
      update public.discovery_candidates
         set status_reason = 'osm_listing', confidence = 'low'
       where id = r.id;
      n := n + 1;
    elsif v_result ->> 'status' = 'no_city' then
      -- Keep it unverifiable so enqueue_due_discovery does not pick it up as a website candidate.
      update public.discovery_candidates set status = 'unverifiable', status_reason = 'listed_no_city' where id = r.id;
    end if;
  end loop;
  return n;
end;
$$;
revoke all on function public.discovery_publish_listed_campus(integer) from public, anon, authenticated;

-- Read campus and climbing candidates before the long hotel queue.
create or replace function public.claim_discovery_candidates(p_limit integer default 10)
returns table (id uuid, category text, name text, website text, content_hash text, country_code text)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
    with picked as (
      select c.id from public.discovery_candidates c
       where c.website is not null
         and c.next_verify_at <= now()
         and (c.verifying_until is null or c.verifying_until < now())
         and c.status in ('new', 'insufficient', 'needs_review', 'published', 'no_city')
       -- New candidates near a Cosurfing city first: those can be published.
       order by (c.status = 'new') desc, (c.city_id is not null) desc, (c.category in ('active', 'campus')) desc, c.next_verify_at asc
       limit least(greatest(p_limit, 1), 50)
       for update skip locked
    )
    update public.discovery_candidates c
       set verifying_until = now() + interval '10 minutes'
      from picked
     where c.id = picked.id
    returning c.id, c.category, c.name, c.website, c.content_hash, c.country_code;
end;
$$;
revoke all on function public.claim_discovery_candidates(integer) from public, anon, authenticated;

select cron.schedule(
  'cosurfing-discovery-listed-campus',
  '40 3 * * *',
  $$select public.discovery_publish_listed_campus()$$
);

notify pgrst, 'reload schema';
