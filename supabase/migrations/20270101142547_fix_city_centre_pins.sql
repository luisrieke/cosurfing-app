-- Suggestions without coordinates were pinned to the city centre. Corrects three of those places:
--
-- * Nebenan Café, Kiel: pin from OSM way 41769346 "Nebenan cafe" (Photon, ODbL, checked 2026-12-31).
-- * Beaulieu Café Brocante, Paris: suggested twice by the same member. Keeps beaulieu-cafe-brocante-paris with
--   the full address; the pin is the middle of rue Bernard Palissy (OSM way 62302776), not the house number.
-- * Casa Flow Coliving, Puerto Escondido: already listed as casa-flow-coliving-puerto-escondido with a pin in
--   the right street. Keeps that one, takes the member's description and house number, and fills only
--   the attributes that were unknown.
--
-- Duplicates are archived with their status locked rather than deleted. Idempotent.

do $$
declare
  v_keep uuid;
  v_dup uuid;
begin
  update public.places set lat = 54.3229695, lng = 10.1353454
   where slug = 'nebenan-cafe' and lat = 54.32133 and lng = 10.13489;

  select id into v_keep from public.places where slug = 'beaulieu-cafe-brocante-paris' and status = 'published';
  select id into v_dup from public.places where slug = 'beaulieu-cafe-brocante-paris-0' and status = 'published';
  if v_keep is not null and v_dup is not null then
    update public.place_suggestions set place_id = v_keep where place_id = v_dup;
    update public.places
       set address = '14 Rue Bernard Palissy, 75006 Paris', lat = 48.8531614, lng = 2.3317257
     where id = v_keep;
    update public.places
       set status = 'archived', locked_fields = array(select distinct unnest(locked_fields || array['status']))
     where id = v_dup;
  end if;

  select id into v_keep from public.places where slug = 'casa-flow-coliving-puerto-escondido' and status = 'published';
  select id into v_dup from public.places where slug = 'casa-flow-coliving' and status = 'published';
  if v_keep is not null and v_dup is not null then
    update public.place_suggestions set place_id = v_keep where place_id = v_dup;
    update public.places k
       set address = 'Calle Jacarandas 19, Brisas de Zicatela, 70934 Puerto Escondido',
           description = d.description,
           wifi = case when k.wifi = 'unknown' then d.wifi else k.wifi end,
           calls = case when k.calls = 'unknown' then d.calls else k.calls end,
           focus = case when k.focus = 'unknown' then d.focus else k.focus end,
           season = case when k.season = 'unknown' then d.season else k.season end,
           wheelchair = case when k.wheelchair = 'unknown' then d.wheelchair else k.wheelchair end,
           internet_fee = case when k.internet_fee = 'unknown' then d.internet_fee else k.internet_fee end,
           power_outlets = case when k.power_outlets = 'unknown' then d.power_outlets else k.power_outlets end,
           non_guest_work = case when k.non_guest_work = 'unknown' then d.non_guest_work else k.non_guest_work end,
           outdoor_seating = case when k.outdoor_seating = 'unknown' then d.outdoor_seating else k.outdoor_seating end,
           price_level = coalesce(k.price_level, d.price_level),
           locked_fields = array(select distinct unnest(
             k.locked_fields || array['internet_fee', 'outdoor_seating', 'wheelchair', 'wifi']))
      from public.places d
     where k.id = v_keep and d.id = v_dup;
    update public.places
       set status = 'archived', locked_fields = array(select distinct unnest(locked_fields || array['status']))
     where id = v_dup;
  end if;
end $$;
