-- Scratch map: trips a member joined (public.trip_members, accepted) count on their map like their own trips.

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
    select coalesce(p.lat, t.lat), coalesce(p.lng, t.lng)
      from public.check_ins ci
      left join public.places p on p.id = ci.place_id and p.status = 'published'
      left join public.retreats t on t.id = ci.retreat_id and t.published
      cross join viewer v
     where ci.starts_on <= current_date
       and (p_user is null or (ci.user_id = p_user and v.signed_in))
    union all
    select tr.lat, tr.lng
      from public.trips tr
      cross join viewer v
     where p_user is not null
       and v.signed_in
       and (
         tr.user_id = p_user
         or exists (
           select 1 from public.trip_members tm
            where tm.trip_id = tr.id and tm.user_id = p_user and tm.status = 'accepted'
         )
       )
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
