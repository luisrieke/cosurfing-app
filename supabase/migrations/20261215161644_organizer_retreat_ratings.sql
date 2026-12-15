-- Average and count of the visible reviews of each published pop-up an organizer runs, past ones
-- included, so its page can rate ended pop-ups and count pop-ups that have no place of their own.
create function public.get_organizer_retreat_ratings(p_organizer_id uuid)
returns table (retreat_id uuid, place_id uuid, rating_avg numeric, review_count int)
language sql
stable
security definer
set search_path = public
as $$
  select t.id, t.place_id, round(avg(r.rating)::numeric, 2), count(*)::int
    from public.retreat_reviews r
    join public.retreats t on t.id = r.retreat_id and t.published
   where t.organizer_id = p_organizer_id
     and r.status = 'visible'
   group by t.id, t.place_id;
$$;

revoke all on function public.get_organizer_retreat_ratings(uuid) from public;
grant execute on function public.get_organizer_retreat_ratings(uuid) to anon, authenticated;
