-- Opening hours photos: only real photos of the sign are shown, never screenshots (Google Maps, websites).
-- The hours are still read from a screenshot. The reader says which it is; until it has, only the
-- uploader sees the photo.
alter table public.hours_photo_reads add column if not exists real_photo boolean;
comment on column public.hours_photo_reads.real_photo is
  'True for a camera photo of the sign, false for a screenshot, null when not known. Only true is shown on the place page.';

CREATE OR REPLACE FUNCTION public.get_place_menus(p_place_id uuid)
 RETURNS TABLE(id uuid, path text, kind text, author_name text, is_own boolean, created_at timestamp with time zone, status text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select m.id,
         m.path,
         m.kind,
         case when auth.uid() is not null then coalesce(pr.display_name, 'Cosurfer') end,
         coalesce(m.user_id = auth.uid(), false),
         m.created_at,
         m.status
    from public.place_menus m
    join public.places p on p.id = m.place_id and (p.status = 'published' or public.is_admin())
    left join public.profiles pr on pr.id = m.user_id
    left join public.hours_photo_reads r on r.menu_id = m.id
   where m.place_id = p_place_id
     and (m.status = 'approved' or m.user_id = auth.uid() or public.is_admin())
     and (
       m.kind <> 'hours'
       or r.real_photo
       or (m.user_id = auth.uid() and r.read_at is null)
     )
   order by m.created_at desc;
$function$;

drop function if exists public.save_hours_photo_reading(text, uuid, jsonb, text, text);
CREATE OR REPLACE FUNCTION public.save_hours_photo_reading(p_secret text, p_menu uuid, p_hours jsonb, p_error text, p_model text, p_real_photo boolean DEFAULT NULL::boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  m public.place_menus%rowtype;
  v_hours jsonb := case when public.opening_hours_valid(p_hours) then p_hours end;
  v_error text := left(p_error, 300);
begin
  if not public.hours_reader_secret_ok(p_secret) then
    raise exception 'forbidden';
  end if;
  select * into m from public.place_menus where id = p_menu and kind = 'hours' and status = 'approved';
  if m.id is null then
    return;
  end if;
  if p_hours is not null and v_hours is null and v_error is null then
    v_error := 'invalid_hours';
  end if;
  if v_hours is not null and exists (
    select 1 from public.places p where p.id = m.place_id and p.hours_source = 'venue'
  ) then
    v_error := 'owner_hours_kept';
  end if;

  insert into public.hours_photo_reads (menu_id, attempts, requested_at)
  values (p_menu, 1, now())
  on conflict (menu_id) do nothing;
  update public.hours_photo_reads
     set read_at = case when v_error like 'failed:%' then null else now() end,
         hours = v_hours,
         error = v_error,
         real_photo = p_real_photo,
         model = left(p_model, 60)
   where menu_id = p_menu;

  if v_hours is null or v_error is not null then
    return;
  end if;

  update public.places set hours_source = null where id = m.place_id and hours_source = 'team';

  insert into public.place_facts (place_id, user_id, key, value, status)
  values (m.place_id, m.user_id, 'opening_hours', v_hours, 'approved')
  on conflict (place_id, user_id, key) do update
    set value = excluded.value,
        status = 'approved',
        pending_value = null,
        pending_delete = false,
        updated_at = now();
end;
$function$;
revoke all on function public.save_hours_photo_reading(text, uuid, jsonb, text, text, boolean) from public;
grant execute on function public.save_hours_photo_reading(text, uuid, jsonb, text, text, boolean) to anon, authenticated;

-- Members change opening hours only with a photo (save_hours_photo_reading); admins and venue owners have
-- their own forms. So both functions below ignore opening_hours. Before, saving other facts from a page
-- that was opened before the photo was read deleted the hours read from it.
CREATE OR REPLACE FUNCTION public.save_place_facts(p_place_id uuid, p_facts jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_trusted boolean;
  e record;
  v_status text;
  v_value jsonb;
begin
  if v_uid is null then
    raise exception 'not signed in';
  end if;
  if jsonb_typeof(p_facts) is distinct from 'object' then
    raise exception 'invalid facts';
  end if;
  if not exists (select 1 from public.places where id = p_place_id and status = 'published') then
    raise exception 'place not found';
  end if;
  v_trusted := public.is_trusted_author(v_uid) or public.is_owner_of_place(v_uid, p_place_id);

  for e in select key, value from jsonb_each(p_facts)
  loop
    if jsonb_typeof(e.value) = 'null' or e.key = 'opening_hours' then
      continue;
    end if;
    if not public.place_fact_value_ok(e.key, e.value) then
      raise exception 'invalid facts';
    end if;

    select f.status, f.value into v_status, v_value
      from public.place_facts f
     where f.place_id = p_place_id and f.user_id = v_uid and f.key = e.key;

    if v_trusted then
      insert into public.place_facts (place_id, user_id, key, value, status, pending_value, pending_delete)
      values (p_place_id, v_uid, e.key, e.value, 'approved', null, false)
      on conflict (place_id, user_id, key) do update
        set value = excluded.value,
            status = 'approved',
            pending_value = null,
            pending_delete = false,
            updated_at = now()
      where place_facts.value is distinct from excluded.value
         or place_facts.status is distinct from 'approved'
         or place_facts.pending_value is not null
         or place_facts.pending_delete;
    elsif v_status = 'approved' then
      if v_value is distinct from e.value then
        update public.place_facts
           set pending_value = e.value, pending_delete = false, updated_at = now()
         where place_id = p_place_id and user_id = v_uid and key = e.key;
      else
        update public.place_facts
           set pending_value = null, pending_delete = false
         where place_id = p_place_id and user_id = v_uid and key = e.key
           and (pending_value is not null or pending_delete);
      end if;
    else
      if v_status = 'rejected' then
        update public.profiles set edit_rejections = edit_rejections + 1 where id = v_uid;
      end if;
      insert into public.place_facts (place_id, user_id, key, value, status, pending_value, pending_delete)
      values (p_place_id, v_uid, e.key, e.value, 'pending', null, false)
      on conflict (place_id, user_id, key) do update
        set value = excluded.value,
            status = 'pending',
            pending_value = null,
            pending_delete = false,
            updated_at = now()
      where place_facts.value is distinct from excluded.value
         or place_facts.status is distinct from 'pending'
         or place_facts.pending_value is not null
         or place_facts.pending_delete;
    end if;
  end loop;

  for e in
    select f.key, f.status
      from public.place_facts f
     where f.place_id = p_place_id
       and f.user_id = v_uid
       and f.key <> 'opening_hours'
       and (not (p_facts ? f.key) or jsonb_typeof(p_facts -> f.key) = 'null')
  loop
    if e.status = 'rejected' then
      update public.profiles set edit_rejections = edit_rejections + 1 where id = v_uid;
    end if;
    if v_trusted or e.status <> 'approved' then
      delete from public.place_facts
       where place_id = p_place_id and user_id = v_uid and key = e.key;
    else
      update public.place_facts
         set pending_delete = true, pending_value = null, updated_at = now()
       where place_id = p_place_id and user_id = v_uid and key = e.key
         and not pending_delete;
    end if;
  end loop;
end;
$function$;

CREATE OR REPLACE FUNCTION public.save_place_fact(p_place_id uuid, p_key text, p_value jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_trusted boolean;
  v_status text;
  v_value jsonb;
begin
  if v_uid is null then
    raise exception 'not signed in';
  end if;
  if p_key = 'opening_hours' then
    return;
  end if;
  if not exists (select 1 from public.places where id = p_place_id and status = 'published') then
    raise exception 'place not found';
  end if;
  v_trusted := public.is_trusted_author(v_uid) or public.is_owner_of_place(v_uid, p_place_id);

  select f.status, f.value into v_status, v_value
    from public.place_facts f
   where f.place_id = p_place_id and f.user_id = v_uid and f.key = p_key;

  if p_value is null or jsonb_typeof(p_value) = 'null' then
    if v_status is null then
      return;
    end if;
    if v_status = 'rejected' then
      update public.profiles set edit_rejections = edit_rejections + 1 where id = v_uid;
    end if;
    if v_trusted or v_status <> 'approved' then
      delete from public.place_facts
       where place_id = p_place_id and user_id = v_uid and key = p_key;
    else
      update public.place_facts
         set pending_delete = true, pending_value = null, updated_at = now()
       where place_id = p_place_id and user_id = v_uid and key = p_key
         and not pending_delete;
    end if;
    return;
  end if;

  if not public.place_fact_value_ok(p_key, p_value) then
    raise exception 'invalid facts';
  end if;

  if v_trusted then
    insert into public.place_facts (place_id, user_id, key, value, status, pending_value, pending_delete)
    values (p_place_id, v_uid, p_key, p_value, 'approved', null, false)
    on conflict (place_id, user_id, key) do update
      set value = excluded.value,
          status = 'approved',
          pending_value = null,
          pending_delete = false,
          updated_at = now()
    where place_facts.value is distinct from excluded.value
       or place_facts.status is distinct from 'approved'
       or place_facts.pending_value is not null
       or place_facts.pending_delete;
  elsif v_status = 'approved' then
    if v_value is distinct from p_value then
      update public.place_facts
         set pending_value = p_value, pending_delete = false, updated_at = now()
       where place_id = p_place_id and user_id = v_uid and key = p_key;
    else
      update public.place_facts
         set pending_value = null, pending_delete = false
       where place_id = p_place_id and user_id = v_uid and key = p_key
         and (pending_value is not null or pending_delete);
    end if;
  else
    if v_status = 'rejected' then
      update public.profiles set edit_rejections = edit_rejections + 1 where id = v_uid;
    end if;
    insert into public.place_facts (place_id, user_id, key, value, status, pending_value, pending_delete)
    values (p_place_id, v_uid, p_key, p_value, 'pending', null, false)
    on conflict (place_id, user_id, key) do update
      set value = excluded.value,
          status = 'pending',
          pending_value = null,
          pending_delete = false,
          updated_at = now()
    where place_facts.value is distinct from excluded.value
       or place_facts.status is distinct from 'pending'
       or place_facts.pending_value is not null
       or place_facts.pending_delete;
  end if;
end;
$function$;
