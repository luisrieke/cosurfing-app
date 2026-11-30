-- Admin list of Local Guides: people added by hand (local_guides) and people who earned it
-- through confirmed points (profiles.is_guide, kept in step by refresh_profile_stats).

create or replace function public.admin_get_local_guides()
returns table (
  user_id uuid,
  email text,
  display_name text,
  points integer,
  points_pending integer,
  manual boolean,
  since timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'not allowed';
  end if;
  return query
    select pr.id, u.email::text, pr.display_name, pr.points, pr.points_pending,
           g.user_id is not null, coalesce(g.created_at, pr.created_at)
      from public.profiles pr
      left join public.local_guides g on g.user_id = pr.id
      left join auth.users u on u.id = pr.id
     where g.user_id is not null or pr.is_guide
     order by (g.user_id is not null) desc, coalesce(g.created_at, pr.created_at) desc;
end;
$$;

revoke all on function public.admin_get_local_guides() from public, anon;
grant execute on function public.admin_get_local_guides() to authenticated;

notify pgrst, 'reload schema';
