-- "Handbestand" (Brunnenstraße 42, Berlin) existed twice: handbestand-berlin, a member suggestion without
-- coordinates that was pinned to the Berlin city centre, and the OSM import
-- handbestand-altbuchhandel-und-kaffeehaus-berlin (node 2167347246), which has the right pin.
--
-- Keeps the OSM place and moves the member's facts, description and suggestion onto it. The duplicate is
-- archived with its status locked rather than deleted. Idempotent.

do $$
declare
  v_keep uuid;
  v_dup uuid;
begin
  select id into v_keep from public.places where slug = 'handbestand-altbuchhandel-und-kaffeehaus-berlin';
  select id into v_dup from public.places where slug = 'handbestand-berlin';
  if v_keep is null or v_dup is null then
    return;
  end if;

  update public.place_facts f
     set place_id = v_keep
   where f.place_id = v_dup
     and not exists (
       select 1 from public.place_facts k
        where k.place_id = v_keep and k.user_id = f.user_id and k.key = f.key
     );
  update public.place_abouts a
     set place_id = v_keep
   where a.place_id = v_dup
     and not exists (select 1 from public.place_abouts k where k.place_id = v_keep);
  update public.place_suggestions set place_id = v_keep where place_id = v_dup;

  update public.places k
     set name = 'Handbestand',
         description = coalesce(k.description, d.description),
         created_at = least(k.created_at, d.created_at),
         locked_fields = array(select distinct unnest(k.locked_fields || array['name']))
    from public.places d
   where k.id = v_keep and d.id = v_dup;

  update public.places
     set status = 'archived',
         locked_fields = array(select distinct unnest(locked_fields || array['status']))
   where id = v_dup;
end $$;
