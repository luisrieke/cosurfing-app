-- Points history for the signed-in member: every contribution that earns points, newest first,
-- plus a breakdown per kind. It follows contribution_totals(), so the rows add up to
-- profiles.points: visible or pending reviews and pop-up reviews (stars 3, a sentence 10, 200+
-- characters 20, first review +5), approved or pending photos, suggestions and menus (5), facts and
-- offers (2), visible speed tests (5) and pop-up details (2). Photos, facts, offers and pop-up
-- details are grouped per place (or pop-up) and day, so an upload of ten photos is one row.

create or replace function public.points_history_events(p_user uuid)
returns table (kind text, created_at timestamptz, points integer, item_count integer, pending boolean, first boolean, place_id uuid, retreat_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  select 'review'::text, r.created_at,
         public.review_points(r.body) + case when r.first_on_place then 5 else 0 end,
         1, r.status = 'pending', r.first_on_place, r.place_id, null::uuid
    from public.reviews r
   where r.user_id = p_user and r.status in ('visible', 'pending')
  union all
  select 'retreat_review', rr.created_at,
         public.review_points(rr.body) + case when rr.first_on_retreat then 5 else 0 end,
         1, rr.status = 'pending', rr.first_on_retreat, null, rr.retreat_id
    from public.retreat_reviews rr
   where rr.user_id = p_user and rr.status in ('visible', 'pending')
  union all
  select 'retreat_details', min(d.created_at), count(*)::integer * 2, count(*)::integer, false, false, null, d.retreat_id
    from public.retreat_details d
   where d.user_id = p_user
   group by d.retreat_id, (d.created_at at time zone 'Europe/Berlin')::date
  union all
  select 'photos', min(ph.created_at), count(*)::integer * 5, count(*)::integer,
         bool_or(ph.status = 'pending'), false, ph.place_id, null
    from public.place_photos ph
   where ph.uploaded_by = p_user and ph.status in ('approved', 'pending')
   group by ph.place_id, (ph.created_at at time zone 'Europe/Berlin')::date
  union all
  select 'suggestion', s.created_at, 5, 1, s.status = 'pending', false, s.place_id, null
    from public.place_suggestions s
   where s.user_id = p_user and s.status in ('approved', 'pending')
  union all
  select 'speed_test', t.created_at, 5, 1, false, false, t.place_id, null
    from public.speed_tests t
   where t.user_id = p_user and t.status = 'visible'
  union all
  select 'facts', min(f.created_at), count(*)::integer * 2, count(*)::integer,
         bool_or(f.status = 'pending'), false, f.place_id, null
    from public.place_facts f
   where f.user_id = p_user and f.status in ('approved', 'pending')
   group by f.place_id, (f.created_at at time zone 'Europe/Berlin')::date
  union all
  select 'menu', m.created_at, 5, 1, m.status = 'pending', false, m.place_id, null
    from public.place_menus m
   where m.user_id = p_user and m.status in ('approved', 'pending')
  union all
  select 'offers', min(o.created_at), count(*)::integer * 2, count(*)::integer,
         bool_or(o.status = 'pending'), false, o.place_id, null
    from public.place_offers o
   where o.user_id = p_user and o.status in ('approved', 'pending')
   group by o.place_id, (o.created_at at time zone 'Europe/Berlin')::date;
$$;

revoke all on function public.points_history_events(uuid) from public, anon, authenticated;

drop function if exists public.get_points_history(integer, integer);

create function public.get_points_history(p_limit integer default 50, p_offset integer default 0)
returns table (
  kind text,
  created_at timestamptz,
  points integer,
  item_count integer,
  pending boolean,
  first boolean,
  place_name text,
  place_slug text,
  retreat_name text,
  retreat_slug text
)
language sql
stable
security definer
set search_path = public
as $$
  select e.kind, e.created_at, e.points, e.item_count, e.pending, e.first,
         p.name, case when p.status = 'published' then p.slug end,
         rt.name, rt.slug
    from public.points_history_events(auth.uid()) e
    left join public.places p on p.id = e.place_id
    left join public.retreats rt on rt.id = e.retreat_id
   order by e.created_at desc, e.kind
   limit least(greatest(coalesce(p_limit, 50), 1), 200)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

revoke all on function public.get_points_history(integer, integer) from public, anon;
grant execute on function public.get_points_history(integer, integer) to authenticated;

create or replace function public.get_points_breakdown()
returns table (kind text, items integer, points integer, points_pending integer)
language sql
stable
security definer
set search_path = public
as $$
  select e.kind, sum(e.item_count)::integer, sum(e.points)::integer,
         coalesce(sum(e.points) filter (where e.pending), 0)::integer
    from public.points_history_events(auth.uid()) e
   group by e.kind
   order by 3 desc, 1;
$$;

revoke all on function public.get_points_breakdown() from public, anon;
grant execute on function public.get_points_breakdown() to authenticated;
