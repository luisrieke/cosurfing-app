-- "Phuket Town" (Thailand import of this branch) and "Phuket" (nomad hotspots of #95, imported the same
-- day) are the same town 1.3 km apart: keep "Phuket" and move the places, spellings and references over.
do $$
declare
  v_keep uuid := (select id from public.cities where slug = 'phuket' and country_code = 'TH');
  v_drop uuid := (select id from public.cities where slug = 'phuket-town' and country_code = 'TH');
  d public.cities;
begin
  if v_keep is null or v_drop is null then
    return;
  end if;
  select * into d from public.cities where id = v_drop;
  update public.places set city_id = v_keep where city_id = v_drop;
  update public.place_suggestions set city_id = v_keep where city_id = v_drop;
  update public.profiles set home_city_id = v_keep where home_city_id = v_drop;
  update public.discovery_candidates set city_id = v_keep where city_id = v_drop;
  insert into public.city_names (city_id, name, key, source)
  select v_keep, n.name, n.key, 'manual'
    from public.city_names n
   where n.city_id = v_drop and n.source in ('manual', 'geonames', 'name')
  on conflict do nothing;
  delete from public.cities where id = v_drop;
  update public.cities k
     set geonames_id = coalesce(k.geonames_id, d.geonames_id),
         cover_url = coalesce(k.cover_url, d.cover_url),
         cover_thumb_url = coalesce(k.cover_thumb_url, d.cover_thumb_url),
         cover_attribution = coalesce(k.cover_attribution, d.cover_attribution),
         cover_source_url = coalesce(k.cover_source_url, d.cover_source_url),
         region = coalesce(k.region, d.region),
         timezone = coalesce(k.timezone, d.timezone)
   where k.id = v_keep;
  perform public.refresh_city_stats(v_keep);
end $$;
