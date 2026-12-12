-- "So! Coffee" near Gare du Nord exists twice in OSM: way 1391773190 (so-coffee-paris) and way
-- 404083564 (so-coffee-paris-404083564, "So coffee"), 12 m apart. Same café, on two floors.
--
-- Keeps so-coffee-paris and moves the member photo of the duplicate onto it. The duplicate is archived
-- with its status locked rather than deleted, so the next OSM crawl neither re-inserts nor republishes it.
-- Checked on site by the team: practically no seating, so laptops are marked as not allowed every day.
-- Idempotent.

do $$
declare
  v_keep uuid;
  v_dup uuid;
begin
  select id into v_keep from public.places where slug = 'so-coffee-paris';
  select id into v_dup from public.places where slug = 'so-coffee-paris-404083564';
  if v_keep is null or v_dup is null then
    return;
  end if;

  update public.place_photos set place_id = v_keep where place_id = v_dup;
  update public.reviews r
     set place_id = v_keep
   where r.place_id = v_dup
     and not exists (select 1 from public.reviews k where k.place_id = v_keep and k.user_id = r.user_id);
  update public.favorites f
     set place_id = v_keep
   where f.place_id = v_dup
     and not exists (select 1 from public.favorites k where k.place_id = v_keep and k.user_id = f.user_id);
  update public.speed_tests set place_id = v_keep where place_id = v_dup;
  update public.place_suggestions set place_id = v_keep where place_id = v_dup;

  update public.places
     set status = 'archived',
         locked_fields = array(select distinct unnest(locked_fields || array['status']))
   where id = v_dup;

  update public.places
     set name = 'So! Coffee',
         description = 'Coffee shop on two floors, but with practically no seating, so it is not a place to work on a laptop.',
         laptop_hours = '{"mo":{"mode":"none"},"tu":{"mode":"none"},"we":{"mode":"none"},"th":{"mode":"none"},"fr":{"mode":"none"},"sa":{"mode":"none"},"su":{"mode":"none"}}'::jsonb,
         laptop_source = 'team',
         locked_fields = array(select distinct unnest(locked_fields || array['name']))
   where id = v_keep;
end $$;
