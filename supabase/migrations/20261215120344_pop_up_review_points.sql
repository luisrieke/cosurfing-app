-- Pop-up (retreat) reviews and details earn points like place reviews and facts: stars 3, a
-- sentence 10, 200+ characters 20, the first visible review of a pop-up 5 more, and 2 per detail.
-- Pending reviews count as pending points until a moderator accepts them. Details are not
-- moderated, so they count as confirmed points but not as accepted contributions.

-- Set once, when a review first goes live while no other review of that pop-up is live.
alter table public.retreat_reviews add column first_on_retreat boolean not null default false;

with firsts as (
  select distinct on (retreat_id) id
    from public.retreat_reviews
   where status = 'visible'
   order by retreat_id, created_at, id
)
update public.retreat_reviews set first_on_retreat = true where id in (select id from firsts);

create or replace function public.contribution_totals(p_user uuid)
returns table(points integer, points_pending integer, approved_count integer, rejected_count integer)
language sql
stable security definer
set search_path = public
as $$
  with c as (
    select
      (select count(*) from public.reviews where user_id = p_user and status = 'visible') as reviews_ok,
      (select coalesce(sum(public.review_points(body) + case when first_on_place then 5 else 0 end), 0)
         from public.reviews where user_id = p_user and status = 'visible') as reviews_ok_pts,
      (select coalesce(sum(public.review_points(body)), 0)
         from public.reviews where user_id = p_user and status = 'pending') as reviews_wait_pts,
      (select count(*) from public.reviews where user_id = p_user and status in ('rejected', 'hidden')) as reviews_no,
      (select count(*) from public.retreat_reviews where user_id = p_user and status = 'visible') as retreat_reviews_ok,
      (select coalesce(sum(public.review_points(body) + case when first_on_retreat then 5 else 0 end), 0)
         from public.retreat_reviews where user_id = p_user and status = 'visible') as retreat_reviews_ok_pts,
      (select coalesce(sum(public.review_points(body)), 0)
         from public.retreat_reviews where user_id = p_user and status = 'pending') as retreat_reviews_wait_pts,
      (select count(*) from public.retreat_reviews where user_id = p_user and status in ('rejected', 'hidden')) as retreat_reviews_no,
      (select count(*) from public.retreat_details where user_id = p_user) as retreat_details_n,
      (select count(*) from public.place_photos where uploaded_by = p_user and status = 'approved') as photos_ok,
      (select count(*) from public.place_photos where uploaded_by = p_user and status = 'pending') as photos_wait,
      (select count(*) from public.place_photos where uploaded_by = p_user and status = 'rejected') as photos_no,
      (select count(*) from public.place_suggestions where user_id = p_user and status = 'approved') as suggestions_ok,
      (select count(*) from public.place_suggestions where user_id = p_user and status = 'pending') as suggestions_wait,
      (select count(*) from public.place_suggestions where user_id = p_user and status = 'rejected') as suggestions_no,
      (select count(*) from public.speed_tests where user_id = p_user and status = 'visible') as tests_ok,
      (select count(*) from public.place_facts where user_id = p_user and status = 'approved') as facts_ok,
      (select count(*) from public.place_facts where user_id = p_user and status = 'pending') as facts_wait,
      (select count(*) from public.place_facts where user_id = p_user and status = 'rejected') as facts_no,
      (select count(*) from public.place_menus where user_id = p_user and status = 'approved') as menus_ok,
      (select count(*) from public.place_menus where user_id = p_user and status = 'pending') as menus_wait,
      (select count(*) from public.place_menus where user_id = p_user and status = 'rejected') as menus_no,
      (select count(*) from public.place_offers where user_id = p_user and status = 'approved') as offers_ok,
      (select count(*) from public.place_offers where user_id = p_user and status = 'pending') as offers_wait,
      (select count(*) from public.place_offers where user_id = p_user and status = 'rejected') as offers_no,
      (select coalesce(edit_rejections, 0) from public.profiles where id = p_user) as edits
  )
  select
    (reviews_ok_pts + reviews_wait_pts
      + retreat_reviews_ok_pts + retreat_reviews_wait_pts
      + retreat_details_n * 2
      + photos_ok * 5 + photos_wait * 5
      + suggestions_ok * 5 + suggestions_wait * 5
      + tests_ok * 5
      + facts_ok * 2 + facts_wait * 2
      + menus_ok * 5 + menus_wait * 5
      + offers_ok * 2 + offers_wait * 2)::integer,
    (reviews_wait_pts + retreat_reviews_wait_pts + photos_wait * 5 + suggestions_wait * 5
      + facts_wait * 2 + menus_wait * 5 + offers_wait * 2)::integer,
    (reviews_ok + retreat_reviews_ok + photos_ok + suggestions_ok + facts_ok + menus_ok + offers_ok)::integer,
    (reviews_no + retreat_reviews_no + photos_no + suggestions_no + facts_no + menus_no + offers_no + edits)::integer
  from c;
$$;

-- The "not started yet" check only runs when the edition is picked, so publishing a pending
-- review later (when its author becomes a Local Guide) never fails on it.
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
      new.first_on_retreat := not exists (
        select 1 from public.retreat_reviews
         where retreat_id = new.retreat_id and status = 'visible' and id <> new.id
      );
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
    new.first_on_retreat := not exists (
      select 1 from public.retreat_reviews
       where retreat_id = new.retreat_id and status = 'visible' and id <> new.id
    );
  end if;
  return new;
end;
$$;

-- Becoming a Local Guide publishes everything still waiting, pop-up reviews included.
create or replace function public.publish_user_pending(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
begin
  if p_user is null then
    return;
  end if;

  update public.reviews
     set rating = pending_rating,
         body = pending_body,
         wifi_rating = pending_wifi_rating,
         power_rating = pending_power_rating,
         quiet_rating = pending_quiet_rating,
         comfort_rating = pending_comfort_rating,
         value_rating = pending_value_rating,
         staff_rating = pending_staff_rating,
         welcome_rating = pending_welcome_rating,
         calls_ok = pending_calls_ok,
         visited_at = pending_visited_at,
         edit_status = null,
         pending_rating = null,
         pending_body = null,
         pending_wifi_rating = null,
         pending_power_rating = null,
         pending_quiet_rating = null,
         pending_comfort_rating = null,
         pending_value_rating = null,
         pending_staff_rating = null,
         pending_welcome_rating = null,
         pending_calls_ok = null,
         pending_visited_at = null
   where user_id = p_user and edit_status = 'pending' and pending_rating is not null;

  update public.reviews set status = 'visible' where user_id = p_user and status = 'pending';

  update public.retreat_reviews set status = 'visible' where user_id = p_user and status = 'pending';

  for r in
    select ph.id
      from public.place_photos ph
     where ph.uploaded_by = p_user and ph.status = 'pending'
     order by ph.created_at
  loop
    update public.place_photos ph
       set status = 'approved',
           rejected_reason = null,
           sort_order = coalesce((
             select max(x.sort_order) + 1 from public.place_photos x
              where x.place_id = ph.place_id and x.status = 'approved'
           ), 0)
     where ph.id = r.id;
  end loop;

  for r in
    select ps.id
      from public.place_suggestions ps
     where ps.user_id = p_user and ps.status = 'pending' and ps.city_id is not null
     order by ps.created_at
  loop
    perform public.publish_pending_admin_suggestion(r.id);
  end loop;

  update public.place_facts
     set value = pending_value, pending_value = null, pending_delete = false, updated_at = now()
   where user_id = p_user and status = 'approved' and pending_value is not null;

  delete from public.place_facts
   where user_id = p_user and status = 'approved' and pending_delete;

  update public.place_facts
     set status = 'approved', pending_value = null, pending_delete = false
   where user_id = p_user and status = 'pending';

  update public.place_menus set status = 'approved' where user_id = p_user and status = 'pending';
  update public.place_offers set status = 'approved' where user_id = p_user and status = 'pending';
end;
$$;

create trigger retreat_reviews_points
  after insert or update or delete on public.retreat_reviews
  for each row execute function public.touch_profile_points();

create trigger retreat_details_points
  after insert or update or delete on public.retreat_details
  for each row execute function public.touch_profile_points();

select public.refresh_profile_stats(u.user_id)
  from (select user_id from public.retreat_reviews union select user_id from public.retreat_details) u;
