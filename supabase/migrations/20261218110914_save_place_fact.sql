-- One-tap answers in the "Hard facts" section of a place: sets or clears a single fact of the caller
-- and leaves their other facts alone (save_place_facts replaces the whole set).
-- Moderation is the same as in save_place_facts from 20261126004818_owner_contributions_autoapprove.sql;
-- keep both in sync.

create or replace function public.save_place_fact(p_place_id uuid, p_key text, p_value jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_trusted boolean;
  v_status text;
  v_value jsonb;
begin
  if v_uid is null then
    raise exception 'not signed in';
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
$$;

revoke all on function public.save_place_fact(uuid, text, jsonb) from public, anon;
grant execute on function public.save_place_fact(uuid, text, jsonb) to authenticated;
