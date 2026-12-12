-- "Regus Paris Gare du Nord" (regus-paris-gare-du-nord) and "Salon Grand Voyageur Le Club TGV INOUI
-- Paris Nord" (sncf-salon-grand-voyageur-paris-nord) are the same room: Regus operates the TGV INOUI
-- salon opposite track 14, and both brands are on its door (confirmed on site by an admin, 2026-12-12).
-- The Regus row sat on the generic station pin, so it was the wrong one.
--
-- Keeps the salon (its photos live under its id, and it has the OSM way, hours and access note) and
-- moves everything of the Regus row onto it before deleting the Regus row.
-- Idempotent: does nothing once the duplicate is gone.

do $$
declare
  v_keep uuid;
  v_dup uuid;
  v_dup_created timestamptz;
begin
  select id into v_keep from public.places where slug = 'sncf-salon-grand-voyageur-paris-nord';
  select id, created_at into v_dup, v_dup_created from public.places where slug = 'regus-paris-gare-du-nord';
  if v_keep is null or v_dup is null then
    return;
  end if;

  update public.places
     set created_at = least(created_at, v_dup_created)
   where id = v_keep;

  update public.place_facts f
     set place_id = v_keep
   where f.place_id = v_dup
     and not exists (
       select 1 from public.place_facts k
        where k.place_id = v_keep and k.user_id = f.user_id and k.key = f.key
     );

  update public.reviews r
     set place_id = v_keep
   where r.place_id = v_dup
     and not exists (select 1 from public.reviews k where k.place_id = v_keep and k.user_id = r.user_id);

  update public.favorites f
     set place_id = v_keep
   where f.place_id = v_dup
     and not exists (select 1 from public.favorites k where k.place_id = v_keep and k.user_id = f.user_id);

  insert into public.place_view_counts (place_id, day, views)
  select v_keep, day, views from public.place_view_counts where place_id = v_dup
  on conflict (place_id, day) do update set views = public.place_view_counts.views + excluded.views;

  update public.place_photos set place_id = v_keep where place_id = v_dup;
  update public.speed_tests set place_id = v_keep where place_id = v_dup;
  update public.place_wifi_notes set place_id = v_keep where place_id = v_dup;
  update public.place_offers set place_id = v_keep where place_id = v_dup;
  update public.place_menus set place_id = v_keep where place_id = v_dup;
  update public.place_reports set place_id = v_keep where place_id = v_dup;
  update public.place_suggestions set place_id = v_keep where place_id = v_dup;
  update public.content_reports set place_id = v_keep where place_id = v_dup;
  update public.moderation_notices set place_id = v_keep where place_id = v_dup;
  update public.discovery_candidates set place_id = v_keep where place_id = v_dup;

  delete from public.places where id = v_dup;

  perform public.refresh_place_hours(v_keep);
  perform public.refresh_place_wifi_community(v_keep);
  update public.places set updated_at = now() where id = v_keep;
end $$;
