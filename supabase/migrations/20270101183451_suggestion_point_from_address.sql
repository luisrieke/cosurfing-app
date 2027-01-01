-- research-places now also finds the point of a suggestion's street address in OpenStreetMap (point_source =
-- 'address') when the venue itself is not there. That is a real point, so a trusted author's suggestion can be
-- published with it. Otherwise unchanged from 20270101171003.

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
  elsif s.research_status = 'done' and (s.research ->> 'matched' = 'true' or s.research ->> 'point_source' = 'address') then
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
