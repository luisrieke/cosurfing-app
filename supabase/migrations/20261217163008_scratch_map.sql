-- Scratch map: the world starts dark grey, and every place someone was active scratches the fog away.
--
-- The world is split into 1° × 1° cells (cell = y * 360 + x with x = floor(lng + 180), y = floor(lat + 90)).
-- A cell counts as discovered once it holds activity:
--   * a visible review, an approved photo or a visible speed test on a published place;
--   * a visible review of a published retreat;
--   * for a member's own map also their past travels (public.trips that already started). Like the
--     travels tab, those only count for signed-in visitors.
-- The member's own pending reviews and photos count on their own map, as on their profile.
--
-- get_scratch_cells(null) returns the community map (where anyone left something),
-- get_scratch_cells(<user>) one member's map. The app turns cells into the fog and into
-- "% of the Earth" (share of the Earth's land area, see src/lib/scratchMap.ts).

create or replace function public.scratch_cell(p_lat double precision, p_lng double precision)
returns integer
language sql
immutable
set search_path = public
as $$
  select least(greatest(floor(p_lat + 90)::integer, 0), 179) * 360
       + least(greatest(floor(p_lng + 180)::integer, 0), 359);
$$;

grant execute on function public.scratch_cell(double precision, double precision) to anon, authenticated;

create or replace function public.get_scratch_cells(p_user uuid default null)
returns integer[]
language sql
stable
security definer
set search_path = public
as $$
  with viewer as (
    select auth.uid() as uid,
           auth.uid() is not null as signed_in,
           p_user is not null and (auth.uid() = p_user or public.is_admin()) as own
  ),
  spots as (
    select p.lat, p.lng
      from public.reviews r
      join public.places p on p.id = r.place_id and p.status = 'published'
      cross join viewer v
     where (p_user is null or r.user_id = p_user)
       and (r.status = 'visible' or (v.own and r.status = 'pending'))
    union all
    select p.lat, p.lng
      from public.place_photos ph
      join public.places p on p.id = ph.place_id and p.status = 'published'
      cross join viewer v
     where (p_user is null or ph.uploaded_by = p_user)
       and (ph.status = 'approved' or (v.own and ph.status = 'pending'))
    union all
    select p.lat, p.lng
      from public.speed_tests s
      join public.places p on p.id = s.place_id and p.status = 'published'
     where (p_user is null or s.user_id = p_user)
       and s.status = 'visible'
    union all
    select t.lat, t.lng
      from public.retreat_reviews rr
      join public.retreats t on t.id = rr.retreat_id and t.published
     where (p_user is null or rr.user_id = p_user)
       and rr.status = 'visible'
    union all
    select tr.lat, tr.lng
      from public.trips tr
      cross join viewer v
     where p_user is not null
       and v.signed_in
       and tr.user_id = p_user
       and tr.starts_on <= current_date
       and tr.lat is not null
       and tr.lng is not null
  )
  select coalesce(array_agg(distinct public.scratch_cell(s.lat, s.lng) order by public.scratch_cell(s.lat, s.lng)), '{}')
    from spots s
   where s.lat is not null and s.lng is not null;
$$;

revoke all on function public.get_scratch_cells(uuid) from public;
grant execute on function public.get_scratch_cells(uuid) to anon, authenticated;
