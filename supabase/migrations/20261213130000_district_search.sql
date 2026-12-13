-- Search by neighbourhood ("Montmartre", "Le Marais", "Kreuzberg"): the app looks the name up in
-- OpenStreetMap (Photon) and asks here how many published places lie in each candidate's box, so the
-- dropdown only offers neighbourhoods that have places and can say how many.
create or replace function public.count_places_in_boxes(p_boxes jsonb)
returns table(idx integer, place_count integer)
language sql
stable
security definer
set search_path to 'public'
as $$
  select (b.ord - 1)::int as idx,
         (select count(*)::int
            from public.places p
           where p.status = 'published'
             and p.lat between (b.box ->> 'south')::double precision and (b.box ->> 'north')::double precision
             and p.lng between (b.box ->> 'west')::double precision and (b.box ->> 'east')::double precision) as place_count
    from jsonb_array_elements(case when jsonb_typeof(p_boxes) = 'array' then p_boxes else '[]'::jsonb end)
         with ordinality as b(box, ord)
   -- Neighbourhood-sized boxes only (about 55 km across at most), and few of them.
   where b.ord <= 10
     and (b.box ->> 'north')::double precision - (b.box ->> 'south')::double precision between 0 and 0.5
     and (b.box ->> 'east')::double precision - (b.box ->> 'west')::double precision between 0 and 0.5;
$$;

revoke all on function public.count_places_in_boxes(jsonb) from public;
grant execute on function public.count_places_in_boxes(jsonb) to anon, authenticated;
