-- Scratch map cells are now 0.2° × 0.2° (about 22 × 14 km in central Europe) instead of 1°, so the
-- blind spots clear around the places a member actually was, not whole regions.
-- cell = y * 1800 + x, with x = floor((lng + 180) * 5) and y = floor((lat + 90) * 5); see src/lib/scratchMap.ts.
create or replace function public.scratch_cell(p_lat double precision, p_lng double precision)
returns integer
language sql
immutable
set search_path = public
as $$
  select least(greatest(floor((p_lat + 90) * 5)::integer, 0), 899) * 1800
       + least(greatest(floor((p_lng + 180) * 5)::integer, 0), 1799);
$$;
