-- Suggestions without coordinates used to be published on the city centre, where nobody could find them and
-- later imports of the same place were not recognised as duplicates.
--
-- Now a suggestion is only published with a real point: the member's pin, else the OpenStreetMap match found by
-- research-places. Without either it stays pending. Suggestions of trusted authors are published as soon as
-- the research finds the point; for the rest an admin enters the coordinates (approve_suggestion).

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
  v_lat double precision;
  v_lng double precision;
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

  if s.lat is not null and s.lng is not null then
    v_lat := s.lat;
    v_lng := s.lng;
  elsif s.research_status = 'done' and s.research ->> 'matched' = 'true' then
    v_lat := (s.research ->> 'lat')::double precision;
    v_lng := (s.research ->> 'lng')::double precision;
  end if;

  select p.id into v_id
  from public.places p
  where p.city_id = s.city_id
    and lower(p.name) = lower(s.name)
    and p.status <> 'archived'
    and (
      coalesce(p.address, '') = coalesce(s.address, '')
      or (v_lat is not null and v_lng is not null and public.approx_distance_km(p.lat, p.lng, v_lat, v_lng) <= 0.2)
    )
  limit 1;

  if v_id is null then
    if v_lat is null or v_lng is null then
      return null;
    end if;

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
      v_lat, v_lng,
      case when exists (select 1 from public.admin_users where user_id = s.user_id) then 'admin' else 'user' end
    )
    returning id into v_id;
  end if;

  update public.place_suggestions
    set status = 'approved', place_id = v_id
    where id = s.id;

  perform public.attach_suggestion_photos(s.id, v_id);
  perform public.attach_suggestion_menus(s.id, v_id);
  perform public.apply_suggestion_research(s.id);

  return v_id;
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
  -- A trusted author's suggestion that was waiting for its point goes live now; does nothing for anyone else.
  perform public.publish_pending_admin_suggestion(p_id);
  perform public.apply_suggestion_research(p_id);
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
  if p_lat is null or p_lng is null
     or exists (select 1 from public.cities c where c.id = s.city_id and c.lat = p_lat and c.lng = p_lng) then
    raise exception 'suggestion_needs_pin' using errcode = 'P0001';
  end if;
  insert into public.places (city_id, slug, name, category, status, address, website, description, lat, lng, source)
  values (s.city_id, p_slug, s.name, s.category, 'draft', s.address, s.website, s.notes, p_lat, p_lng, 'user')
  returning id into new_id;
  update public.place_suggestions set status = 'approved', place_id = new_id where id = p_id;
  perform public.attach_suggestion_photos(s.id, new_id);
  perform public.attach_suggestion_menus(s.id, new_id);
  perform public.apply_suggestion_research(s.id);
  return new_id;
end;
$$;
