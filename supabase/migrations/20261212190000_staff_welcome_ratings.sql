-- Two more detail ratings on reviews: how friendly the staff is and how welcome
-- you feel working there. Same 1-5 scale, same pending/moderation flow as the others.

alter table public.reviews
  add column staff_rating integer check (staff_rating is null or staff_rating between 1 and 5),
  add column welcome_rating integer check (welcome_rating is null or welcome_rating between 1 and 5),
  add column pending_staff_rating integer check (pending_staff_rating is null or pending_staff_rating between 1 and 5),
  add column pending_welcome_rating integer check (pending_welcome_rating is null or pending_welcome_rating between 1 and 5);

alter table public.place_rating_stats
  add column staff_avg numeric(3, 2),
  add column welcome_avg numeric(3, 2);

drop function if exists public.get_place_reviews(uuid);

create or replace function public.get_place_reviews(p_place_id uuid)
 RETURNS TABLE(id uuid, place_id uuid, user_id uuid, rating integer, body text, author_name text, author_points integer, wifi_rating integer, power_rating integer, quiet_rating integer, comfort_rating integer, value_rating integer, staff_rating integer, welcome_rating integer, calls_ok boolean, visited_at date, has_body boolean, created_at timestamp with time zone, updated_at timestamp with time zone, is_locked boolean, body_locked boolean, is_own boolean, status text, author_id uuid, author_avatar_path text, author_points_pending integer, author_is_guide boolean, edit_status text, coffee_program boolean, is_first boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_status text;
  v_uid uuid := auth.uid();
  v_signed_in boolean := auth.uid() is not null;
  v_all_bodies boolean := public.is_plus() or public.is_admin();
begin
  select places.status into v_status from public.places where places.id = p_place_id;
  if v_status is null then
    return;
  end if;
  if v_status <> 'published' and not public.is_admin() then
    return;
  end if;
  return query
    select r.id,
           r.place_id,
           case when r.user_id = v_uid or public.is_admin() then r.user_id end,
           r.rating,
           case when x.body_visible then r.body end,
           case when v_signed_in then coalesce(pr.display_name, 'Cosurfer') end,
           case when v_signed_in then pr.points end,
           case when v_signed_in then r.wifi_rating end,
           case when v_signed_in then r.power_rating end,
           case when v_signed_in then r.quiet_rating end,
           case when v_signed_in then r.comfort_rating end,
           case when v_signed_in then r.value_rating end,
           case when v_signed_in then r.staff_rating end,
           case when v_signed_in then r.welcome_rating end,
           case when v_signed_in then r.calls_ok end,
           case when v_signed_in then r.visited_at end,
           r.body is not null,
           r.created_at,
           r.updated_at,
           not v_signed_in,
           r.body is not null and not x.body_visible,
           coalesce(r.user_id = v_uid, false),
           r.status,
           case when v_signed_in then r.user_id end,
           case when v_signed_in then pr.avatar_path end,
           case when v_signed_in then pr.points_pending end,
           coalesce(pr.is_guide, false),
           case when r.user_id = v_uid or public.is_admin() then r.edit_status end,
           coalesce((to_jsonb(r) ->> 'coffee_program')::boolean, false),
           r.first_on_place
      from public.reviews r
      left join public.profiles pr on pr.id = r.user_id
      cross join lateral (
        select v_all_bodies
            or coalesce(r.user_id = v_uid, false)
            or (v_signed_in and exists (
                  select 1 from public.review_unlocks u where u.user_id = v_uid and u.review_id = r.id
                )) as body_visible
      ) x
     where r.place_id = p_place_id
       and (r.status = 'visible' or r.user_id = v_uid or public.is_admin())
     order by (r.body is not null) desc, r.created_at desc;
end;
$function$
;

create or replace function public.reviews_moderate()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if tg_op = 'INSERT' then
    if public.is_trusted_author(new.user_id) then
      new.status := 'visible';
    else
      new.status := 'pending';
    end if;
    new.edit_status := null;
    new.pending_rating := null;
    new.pending_body := null;
    new.pending_wifi_rating := null;
    new.pending_power_rating := null;
    new.pending_quiet_rating := null;
    new.pending_comfort_rating := null;
    new.pending_value_rating := null;
    new.pending_staff_rating := null;
    new.pending_welcome_rating := null;
    new.pending_calls_ok := null;
    new.pending_visited_at := null;
    return new;
  end if;

  if old.status = 'hidden' and not public.is_admin() then
    raise exception 'review_hidden' using errcode = 'P0001';
  end if;
  if public.is_admin() then
    return new;
  end if;

  if public.is_trusted_author(new.user_id) then
    if old.status <> 'hidden' then
      new.status := 'visible';
    end if;
    new.edit_status := null;
    new.pending_rating := null;
    new.pending_body := null;
    new.pending_wifi_rating := null;
    new.pending_power_rating := null;
    new.pending_quiet_rating := null;
    new.pending_comfort_rating := null;
    new.pending_value_rating := null;
    new.pending_staff_rating := null;
    new.pending_welcome_rating := null;
    new.pending_calls_ok := null;
    new.pending_visited_at := null;
    return new;
  end if;

  if old.status = 'visible' then
    if new.rating is distinct from old.rating
      or new.body is distinct from old.body
      or new.wifi_rating is distinct from old.wifi_rating
      or new.power_rating is distinct from old.power_rating
      or new.quiet_rating is distinct from old.quiet_rating
      or new.comfort_rating is distinct from old.comfort_rating
      or new.value_rating is distinct from old.value_rating
      or new.staff_rating is distinct from old.staff_rating
      or new.welcome_rating is distinct from old.welcome_rating
      or new.calls_ok is distinct from old.calls_ok
      or new.visited_at is distinct from old.visited_at
    then
      new.pending_rating := new.rating;
      new.pending_body := new.body;
      new.pending_wifi_rating := new.wifi_rating;
      new.pending_power_rating := new.power_rating;
      new.pending_quiet_rating := new.quiet_rating;
      new.pending_comfort_rating := new.comfort_rating;
      new.pending_value_rating := new.value_rating;
      new.pending_staff_rating := new.staff_rating;
      new.pending_welcome_rating := new.welcome_rating;
      new.pending_calls_ok := new.calls_ok;
      new.pending_visited_at := new.visited_at;
      new.edit_status := 'pending';
    end if;
    new.rating := old.rating;
    new.body := old.body;
    new.wifi_rating := old.wifi_rating;
    new.power_rating := old.power_rating;
    new.quiet_rating := old.quiet_rating;
    new.comfort_rating := old.comfort_rating;
    new.value_rating := old.value_rating;
    new.staff_rating := old.staff_rating;
    new.welcome_rating := old.welcome_rating;
    new.calls_ok := old.calls_ok;
    new.visited_at := old.visited_at;
    new.status := 'visible';
    return new;
  end if;

  if old.status = 'rejected' then
    update public.profiles set edit_rejections = edit_rejections + 1 where id = new.user_id;
  end if;
  new.status := 'pending';
  new.edit_status := null;
  new.pending_rating := null;
  new.pending_body := null;
  new.pending_wifi_rating := null;
  new.pending_power_rating := null;
  new.pending_quiet_rating := null;
  new.pending_comfort_rating := null;
  new.pending_value_rating := null;
  new.pending_staff_rating := null;
  new.pending_welcome_rating := null;
  new.pending_calls_ok := null;
  new.pending_visited_at := null;
  return new;
end;
$function$
;

create or replace function public.refresh_place_rating()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  target uuid;
begin
  target := coalesce(new.place_id, old.place_id);
  if not exists (select 1 from public.places where id = target) then
    perform public.refresh_profile_stats(coalesce(new.user_id, old.user_id));
    return null;
  end if;

  insert into public.place_rating_stats as prs (
    place_id, wifi_avg, power_avg, quiet_avg, comfort_avg, value_avg, staff_avg, welcome_avg, calls_ok_count, calls_answers, updated_at
  )
  select target,
         round(avg(wifi_rating)::numeric, 2),
         round(avg(power_rating)::numeric, 2),
         round(avg(quiet_rating)::numeric, 2),
         round(avg(comfort_rating)::numeric, 2),
         round(avg(value_rating)::numeric, 2),
         round(avg(staff_rating)::numeric, 2),
         round(avg(welcome_rating)::numeric, 2),
         count(*) filter (where calls_ok is true)::int,
         count(calls_ok)::int,
         now()
    from public.reviews
   where place_id = target and status = 'visible'
  on conflict (place_id) do update
    set wifi_avg = excluded.wifi_avg,
        power_avg = excluded.power_avg,
        quiet_avg = excluded.quiet_avg,
        comfort_avg = excluded.comfort_avg,
        value_avg = excluded.value_avg,
        staff_avg = excluded.staff_avg,
        welcome_avg = excluded.welcome_avg,
        calls_ok_count = excluded.calls_ok_count,
        calls_answers = excluded.calls_answers,
        updated_at = now();

  update public.places p
     set review_count = s.cnt,
         rating_avg = s.avg,
         text_review_count = s.text_cnt
    from (
      select count(*)::int as cnt,
             round(avg(rating)::numeric, 2) as avg,
             count(*) filter (where body is not null)::int as text_cnt
        from public.reviews
       where place_id = target and status = 'visible'
    ) s
   where p.id = target;

  perform public.refresh_profile_stats(coalesce(new.user_id, old.user_id));
  return null;
end;
$function$
;

create or replace function public.publish_user_pending(p_user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$
;

create or replace function public.moderate_contribution(p_kind text, p_decision text, p_id uuid DEFAULT NULL::uuid, p_place_id uuid DEFAULT NULL::uuid, p_user_id uuid DEFAULT NULL::uuid, p_key text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user uuid;
  v_status text;
  v_edit text;
  v_place uuid;
begin
  if not public.is_admin() then
    raise exception 'not allowed';
  end if;
  if p_decision not in ('approve', 'reject') then
    raise exception 'invalid decision';
  end if;

  if p_kind = 'review' then
    select user_id, status, edit_status into v_user, v_status, v_edit from public.reviews where id = p_id;
    if v_user is null then
      return;
    end if;
    if v_status = 'pending' then
      update public.reviews
         set status = case when p_decision = 'approve' then 'visible' else 'rejected' end
       where id = p_id;
    elsif v_edit = 'pending' then
      if p_decision = 'reject' then
        update public.profiles set edit_rejections = edit_rejections + 1 where id = v_user;
        update public.reviews
           set edit_status = 'rejected',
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
         where id = p_id;
      else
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
         where id = p_id and pending_rating is not null;
      end if;
    end if;
    return;
  end if;

  if p_kind = 'photo' then
    if p_decision = 'approve' then
      perform public.approve_place_photo(p_id);
    else
      update public.place_photos set status = 'rejected', rejected_reason = 'rejected' where id = p_id and status = 'pending';
    end if;
    return;
  end if;

  if p_kind = 'suggestion' then
    if p_decision = 'approve' then
      v_place := public.publish_pending_admin_suggestion(p_id);
      if v_place is null or not exists (select 1 from public.place_suggestions where id = p_id and status = 'approved') then
        raise exception 'suggestion_needs_city' using errcode = 'P0001';
      end if;
    else
      update public.place_suggestions set status = 'rejected' where id = p_id and status = 'pending';
    end if;
    return;
  end if;

  if p_kind = 'fact' then
    select user_id, status into v_user, v_status
      from public.place_facts
     where place_id = p_place_id and user_id = p_user_id and key = p_key;
    if v_user is null then
      return;
    end if;
    if v_status = 'pending' then
      update public.place_facts
         set status = case when p_decision = 'approve' then 'approved' else 'rejected' end,
             pending_value = null,
             pending_delete = false
       where place_id = p_place_id and user_id = p_user_id and key = p_key;
    elsif p_decision = 'approve' then
      if exists (
        select 1 from public.place_facts
         where place_id = p_place_id and user_id = p_user_id and key = p_key and pending_delete
      ) then
        delete from public.place_facts where place_id = p_place_id and user_id = p_user_id and key = p_key;
      else
        update public.place_facts
           set value = pending_value, pending_value = null, pending_delete = false, updated_at = now()
         where place_id = p_place_id and user_id = p_user_id and key = p_key and pending_value is not null;
      end if;
    else
      update public.profiles set edit_rejections = edit_rejections + 1 where id = v_user;
      update public.place_facts
         set pending_value = null, pending_delete = false
       where place_id = p_place_id and user_id = p_user_id and key = p_key;
    end if;
    return;
  end if;

  if p_kind = 'menu' then
    update public.place_menus
       set status = case when p_decision = 'approve' then 'approved' else 'rejected' end
     where id = p_id and status = 'pending';
    return;
  end if;

  if p_kind = 'offer' then
    update public.place_offers
       set status = case when p_decision = 'approve' then 'approved' else 'rejected' end
     where id = p_id and status = 'pending';
    return;
  end if;

  raise exception 'invalid kind';
end;
$function$
;

grant execute on function public.get_place_reviews(uuid) to anon, authenticated;
