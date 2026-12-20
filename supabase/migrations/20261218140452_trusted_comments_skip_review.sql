-- Comments from admins and local guides (public.is_trusted_author) go live immediately, like their
-- photos and place suggestions; only other members' comments wait for the filter.

create or replace function public.add_post_comment(p_post text, p_body text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_body text := btrim(regexp_replace(coalesce(p_body, ''), '\s+', ' ', 'g'));
  v_parts text[];
  v_author uuid;
  v_target uuid;
  v_day date;
  v_place uuid;
  v_retreat uuid;
  v_trusted boolean;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;
  if char_length(v_body) < 1 or char_length(v_body) > 500 then
    raise exception 'invalid_body' using errcode = 'P0001';
  end if;
  v_parts := regexp_match(coalesce(p_post, ''),
    '^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):(\d{4}-\d{2}-\d{2})$');
  if v_parts is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  v_author := v_parts[1]::uuid;
  v_target := v_parts[2]::uuid;
  begin
    v_day := v_parts[3]::date;
  exception when others then
    raise exception 'not_found' using errcode = 'P0001';
  end;
  if exists (select 1 from public.places p where p.id = v_target) then
    v_place := v_target;
  else
    v_retreat := v_target;
  end if;
  if not public.feed_post_exists(v_author, v_place, v_retreat, v_day) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if not public.consume_rate_limit('post_comment:' || v_uid::text, 30, 3600) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;

  v_trusted := public.is_trusted_author(v_uid);
  insert into public.post_comments (post_key, author_id, user_id, place_id, retreat_id, posted_on, body, status)
  values (p_post, v_author, v_uid, v_place, v_retreat, v_day, v_body, case when v_trusted then 'visible' else 'pending' end)
  returning id into v_id;

  if not v_trusted then
    begin
      perform public.request_comment_moderation(v_id);
    exception when others then
      raise warning 'comment moderation not requested for %: %', v_id, sqlerrm;
    end;
  end if;
  return v_id;
end;
$$;

revoke all on function public.add_post_comment(text, text) from public, anon;
grant execute on function public.add_post_comment(text, text) to authenticated;

update public.post_comments c
   set status = 'visible'
 where c.status = 'pending'
   and public.is_trusted_author(c.user_id);
