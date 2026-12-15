-- Pop-ups that happen at the same place (a spring and an autumn edition in one house) share their
-- reviews: each review stays on the edition it was written for, but every edition's page lists and
-- averages the reviews of all editions at that place, and the place and its organizer count them
-- too. Pop-ups without a place keep their own reviews.

-- Reviews of every published edition at one place, or of one pop-up when it has no place.
create or replace function public.retreat_review_rows(p_place_id uuid, p_retreat_id uuid)
returns table (
  id uuid,
  retreat_id uuid,
  retreat_name text,
  retreat_slug text,
  retreat_starts_on date,
  retreat_ends_on date,
  rating int,
  attended text,
  body text,
  has_body boolean,
  community_rating int,
  organization_rating int,
  workspace_rating int,
  accommodation_rating int,
  value_rating int,
  author_id uuid,
  author_name text,
  author_avatar_path text,
  author_points int,
  author_points_pending int,
  author_is_guide boolean,
  is_locked boolean,
  is_own boolean,
  status text,
  created_at timestamptz,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select r.id,
         t.id,
         t.name,
         t.slug,
         t.starts_on,
         t.ends_on,
         r.rating,
         r.attended,
         case when auth.uid() is not null then r.body end,
         r.body is not null,
         case when auth.uid() is not null then r.community_rating end,
         case when auth.uid() is not null then r.organization_rating end,
         case when auth.uid() is not null then r.workspace_rating end,
         case when auth.uid() is not null then r.accommodation_rating end,
         case when auth.uid() is not null then r.value_rating end,
         case when auth.uid() is not null then r.user_id end,
         case when auth.uid() is not null then coalesce(pr.display_name, 'Cosurfer') end,
         case when auth.uid() is not null then pr.avatar_path end,
         case when auth.uid() is not null then pr.points end,
         case when auth.uid() is not null then pr.points_pending end,
         coalesce(pr.is_guide, false),
         auth.uid() is null,
         coalesce(r.user_id = auth.uid(), false),
         r.status,
         r.created_at,
         r.updated_at
    from public.retreat_reviews r
    join public.retreats t on t.id = r.retreat_id and (t.published or public.is_admin())
    left join public.profiles pr on pr.id = r.user_id
   where ((p_place_id is not null and t.place_id = p_place_id) or t.id = p_retreat_id)
     and (r.status = 'visible' or r.user_id = auth.uid() or public.is_admin())
   order by (r.body is not null) desc, r.created_at desc;
$$;

revoke all on function public.retreat_review_rows(uuid, uuid) from public, anon, authenticated;

drop function public.get_retreat_reviews(uuid);

-- The reviews shown on a pop-up's page: its own plus those of the other editions at its place.
create function public.get_retreat_reviews(p_retreat_id uuid)
returns table (
  id uuid,
  retreat_id uuid,
  retreat_name text,
  retreat_slug text,
  retreat_starts_on date,
  retreat_ends_on date,
  rating int,
  attended text,
  body text,
  has_body boolean,
  community_rating int,
  organization_rating int,
  workspace_rating int,
  accommodation_rating int,
  value_rating int,
  author_id uuid,
  author_name text,
  author_avatar_path text,
  author_points int,
  author_points_pending int,
  author_is_guide boolean,
  is_locked boolean,
  is_own boolean,
  status text,
  created_at timestamptz,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select x.*
    from public.retreats t
    cross join lateral public.retreat_review_rows(t.place_id, t.id) x
   where t.id = p_retreat_id
     and (t.published or public.is_admin());
$$;

revoke all on function public.get_retreat_reviews(uuid) from public;
grant execute on function public.get_retreat_reviews(uuid) to anon, authenticated;

-- Reviews of every pop-up held at a place, for the place page.
create function public.get_place_retreat_reviews(p_place_id uuid)
returns table (
  id uuid,
  retreat_id uuid,
  retreat_name text,
  retreat_slug text,
  retreat_starts_on date,
  retreat_ends_on date,
  rating int,
  attended text,
  body text,
  has_body boolean,
  community_rating int,
  organization_rating int,
  workspace_rating int,
  accommodation_rating int,
  value_rating int,
  author_id uuid,
  author_name text,
  author_avatar_path text,
  author_points int,
  author_points_pending int,
  author_is_guide boolean,
  is_locked boolean,
  is_own boolean,
  status text,
  created_at timestamptz,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select * from public.retreat_review_rows(p_place_id, null) where p_place_id is not null;
$$;

revoke all on function public.get_place_retreat_reviews(uuid) from public;
grant execute on function public.get_place_retreat_reviews(uuid) to anon, authenticated;

-- Average and count of the visible pop-up reviews per place, for organizer ratings.
create function public.get_place_retreat_ratings(p_place_ids uuid[])
returns table (place_id uuid, rating_avg numeric, review_count int)
language sql
stable
security definer
set search_path = public
as $$
  select t.place_id, round(avg(r.rating)::numeric, 2), count(*)::int
    from public.retreat_reviews r
    join public.retreats t on t.id = r.retreat_id and t.published
   where t.place_id = any (p_place_ids)
     and r.status = 'visible'
   group by t.place_id;
$$;

revoke all on function public.get_place_retreat_ratings(uuid[]) from public;
grant execute on function public.get_place_retreat_ratings(uuid[]) to anon, authenticated;

-- The first-review bonus now goes to the first visible review at the place, since all editions
-- there show one shared list.
create or replace function public.retreat_is_first_review(p_review_id uuid, p_retreat_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not exists (
    select 1
      from public.retreat_reviews o
      join public.retreats ot on ot.id = o.retreat_id
      join public.retreats me on me.id = p_retreat_id
     where o.status = 'visible'
       and o.id <> p_review_id
       and (ot.id = me.id or (me.place_id is not null and ot.place_id = me.place_id))
  );
$$;

revoke all on function public.retreat_is_first_review(uuid, uuid) from public, anon, authenticated;

create or replace function public.retreat_reviews_moderate()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_starts date;
begin
  if tg_op = 'UPDATE' and public.is_admin() then
    if new.status = 'visible' and old.status <> 'visible' and not old.first_on_retreat then
      new.first_on_retreat := public.retreat_is_first_review(new.id, new.retreat_id);
    end if;
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.first_on_retreat := false;
  else
    new.first_on_retreat := old.first_on_retreat;
  end if;
  if tg_op = 'UPDATE' then
    if old.status = 'hidden' then
      raise exception 'review_hidden' using errcode = 'P0001';
    end if;
    new.retreat_id := old.retreat_id;
    new.user_id := old.user_id;
  end if;

  if new.attended = 'this' and (tg_op = 'INSERT' or old.attended is distinct from 'this') then
    select starts_on into v_starts from public.retreats where id = new.retreat_id;
    -- One day of slack for time zones west of UTC.
    if v_starts is null or v_starts > current_date + 1 then
      raise exception 'retreat_not_started' using errcode = 'P0001';
    end if;
  end if;

  if public.is_trusted_author(new.user_id) then
    new.status := 'visible';
  elsif tg_op = 'INSERT' then
    new.status := 'pending';
  elsif new.rating is distinct from old.rating
     or new.body is distinct from old.body
     or new.attended is distinct from old.attended
     or new.community_rating is distinct from old.community_rating
     or new.organization_rating is distinct from old.organization_rating
     or new.workspace_rating is distinct from old.workspace_rating
     or new.accommodation_rating is distinct from old.accommodation_rating
     or new.value_rating is distinct from old.value_rating
  then
    new.status := 'pending';
  else
    new.status := old.status;
  end if;
  if new.status = 'visible' and (tg_op = 'INSERT' or old.status <> 'visible') and not new.first_on_retreat then
    new.first_on_retreat := public.retreat_is_first_review(new.id, new.retreat_id);
  end if;
  return new;
end;
$$;
