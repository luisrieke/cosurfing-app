-- Comments on community feed posts, checked by an AI filter before they go live.
-- Builds on 20261218090639_post_likes_activity (feed_post_exists) and uses the same post_key as
-- post_likes / post_reposts: '<author>:<place or retreat>:<YYYY-MM-DD>'.
--
-- * public.post_comments: written through add_post_comment (signed-in members, rate limited, only on
--   posts the feed shows). Every comment starts as 'pending' and only its author sees it.
-- * netlify/functions/moderate-comment.mts classifies each new comment (requested through pg_net, like
--   the opening hours reader). 'ok' publishes it; anything else, or no answer at all, keeps it pending
--   for a person in /admin/comments. The model can only publish or hold: removals are always made by a
--   person, who then sends the statement of reasons (Art. 17 DSA).
-- * Comments can be reported like any other content (target_type 'comment').
-- * Commenters delete their own comments; post authors can delete comments under their posts.
--
-- Needs two Vault secrets (set by this migration if missing; the URL can be changed later):
--   comment_moderator_url     https://cosurfing.app/api/moderate-comment
--   comment_moderator_secret  random string; sent as x-comment-moderator-secret and checked by the RPCs below
-- Without them, comments wait in /admin/comments for a person.

create table if not exists public.post_comments (
  id uuid primary key default gen_random_uuid(),
  post_key text not null,
  author_id uuid not null references auth.users (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  place_id uuid references public.places (id) on delete cascade,
  retreat_id uuid references public.retreats (id) on delete cascade,
  posted_on date not null,
  body text not null check (char_length(body) between 1 and 500),
  status text not null default 'pending' check (status in ('pending', 'visible', 'hidden')),
  ai_label text check (ai_label in ('ok', 'unsure', 'spam', 'abusive', 'personal_data', 'illegal', 'link')),
  ai_reason text check (ai_reason is null or char_length(ai_reason) <= 300),
  ai_model text,
  ai_attempts integer not null default 0,
  ai_requested_at timestamptz,
  ai_checked_at timestamptz,
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  constraint post_comments_one_target check ((place_id is null) <> (retreat_id is null))
);

create index if not exists post_comments_post_idx on public.post_comments (post_key, created_at);
create index if not exists post_comments_pending_idx on public.post_comments (created_at) where status = 'pending';
create index if not exists post_comments_user_idx on public.post_comments (user_id, created_at desc);
create index if not exists post_comments_author_idx on public.post_comments (author_id, created_at desc);

alter table public.post_comments enable row level security;

drop policy if exists "read own comments" on public.post_comments;
create policy "read own comments" on public.post_comments
  for select to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));

grant select on public.post_comments to authenticated;

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'comment_moderator_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'comment_moderator_secret');
  end if;
  if not exists (select 1 from vault.secrets where name = 'comment_moderator_url') then
    perform vault.create_secret('https://cosurfing.app/api/moderate-comment', 'comment_moderator_url');
  end if;
end;
$$;

create or replace function public.comment_moderator_secret_ok(p_secret text)
returns boolean
language sql
stable
security definer
set search_path = public, vault
as $$
  select coalesce(
    length(p_secret) >= 32
    and p_secret = (select decrypted_secret from vault.decrypted_secrets where name = 'comment_moderator_secret'),
    false
  );
$$;

create or replace function public.request_comment_moderation(p_comment uuid)
returns void
language plpgsql
security definer
set search_path = public, extensions, vault
as $$
declare
  v_url text;
  v_secret text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'comment_moderator_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'comment_moderator_secret';
  if v_url is null or v_secret is null then
    return;
  end if;
  update public.post_comments
     set ai_attempts = ai_attempts + 1, ai_requested_at = now()
   where id = p_comment;
  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-comment-moderator-secret', v_secret),
    body := jsonb_build_object('comment_id', p_comment),
    timeout_milliseconds := 30000
  );
end;
$$;

-- Comments a member writes under a feed post. Returns the new comment's id; it is pending until checked.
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

  insert into public.post_comments (post_key, author_id, user_id, place_id, retreat_id, posted_on, body)
  values (p_post, v_author, v_uid, v_place, v_retreat, v_day, v_body)
  returning id into v_id;

  begin
    perform public.request_comment_moderation(v_id);
  exception when others then
    raise warning 'comment moderation not requested for %: %', v_id, sqlerrm;
  end;
  return v_id;
end;
$$;

-- Comments of a post, oldest first: the visible ones, plus the viewer's own pending ones.
-- Like review texts, only signed-in members can read comments.
create or replace function public.get_post_comments(p_post text)
returns table (
  id uuid,
  user_id uuid,
  display_name text,
  avatar_path text,
  points integer,
  points_pending integer,
  is_guide boolean,
  body text,
  status text,
  created_at timestamptz,
  can_delete boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select c.id,
         c.user_id,
         coalesce(pr.display_name, 'Cosurfer'),
         pr.avatar_path,
         pr.points,
         pr.points_pending,
         coalesce(pr.is_guide, false),
         c.body,
         c.status,
         c.created_at,
         c.user_id = auth.uid() or c.author_id = auth.uid()
    from public.post_comments c
    left join public.profiles pr on pr.id = c.user_id
   where auth.uid() is not null
     and c.post_key = p_post
     and (c.status = 'visible' or (c.status = 'pending' and c.user_id = auth.uid()))
   order by c.created_at
   limit 300;
$$;

-- Visible comment counts of the posts on a feed page.
create or replace function public.get_post_comment_counts(p_posts text[])
returns table (post_key text, comment_count integer)
language sql
stable
security definer
set search_path = public
as $$
  select c.post_key, count(*)::integer
    from public.post_comments c
   where c.post_key = any (p_posts[1:50])
     and c.status = 'visible'
   group by c.post_key;
$$;

-- Deletes a comment: its writer, the post's author or an admin.
create or replace function public.delete_post_comment(p_comment uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_signed_in' using errcode = 'P0001';
  end if;
  delete from public.post_comments c
   where c.id = p_comment
     and (c.user_id = v_uid or c.author_id = v_uid or public.is_admin());
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
end;
$$;

-- The comment for moderate-comment.mts; empty when it is gone, no longer pending or already checked.
-- Only the comment text goes to the model, never names or other data.
create or replace function public.comment_to_moderate(p_secret text, p_comment uuid)
returns table (body text)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.comment_moderator_secret_ok(p_secret) then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;
  return query
    select c.body from public.post_comments c
     where c.id = p_comment and c.status = 'pending' and c.ai_checked_at is null;
end;
$$;

-- Saves the filter's verdict. Only 'ok' publishes; every other label keeps the comment for a person.
create or replace function public.save_comment_moderation(p_secret text, p_comment uuid, p_label text, p_reason text, p_model text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_label text := case
    when p_label in ('ok', 'unsure', 'spam', 'abusive', 'personal_data', 'illegal', 'link') then p_label
    else 'unsure'
  end;
begin
  if not public.comment_moderator_secret_ok(p_secret) then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;
  update public.post_comments c
     set ai_label = v_label,
         ai_reason = left(nullif(btrim(coalesce(p_reason, '')), ''), 300),
         ai_model = left(p_model, 100),
         ai_checked_at = now(),
         status = case when v_label = 'ok' then 'visible' else c.status end
   where c.id = p_comment
     and c.status = 'pending'
     and c.ai_checked_at is null;
end;
$$;

-- Pending comments for /admin/comments, oldest first; ones the filter flagged come first.
create or replace function public.admin_get_pending_comments()
returns table (
  id uuid,
  post_key text,
  user_id uuid,
  display_name text,
  body text,
  ai_label text,
  ai_reason text,
  ai_checked_at timestamptz,
  created_at timestamptz,
  place_name text,
  retreat_name text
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
    select c.id, c.post_key, c.user_id, coalesce(pr.display_name, 'Cosurfer'), c.body, c.ai_label, c.ai_reason,
           c.ai_checked_at, c.created_at, p.name, t.name
      from public.post_comments c
      left join public.profiles pr on pr.id = c.user_id
      left join public.places p on p.id = c.place_id
      left join public.retreats t on t.id = c.retreat_id
     where c.status = 'pending'
     order by (c.ai_label is not null and c.ai_label <> 'unsure') desc, c.created_at
     limit 300;
end;
$$;

-- Publishes or rejects a pending comment. A rejection queues the statement of reasons for the writer.
create or replace function public.admin_decide_comment(p_comment uuid, p_decision text, p_reason text default 'rules')
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.post_comments;
begin
  if not public.is_admin() then
    raise exception 'not allowed';
  end if;
  if p_decision not in ('approve', 'reject') or not public.moderation_reason_valid(p_reason) then
    raise exception 'invalid input';
  end if;
  update public.post_comments pc
     set status = case when p_decision = 'approve' then 'visible' else 'hidden' end,
         decided_by = auth.uid(),
         decided_at = now()
   where pc.id = p_comment and pc.status = 'pending'
  returning * into c;
  if c.id is null then
    raise exception 'not found';
  end if;
  if p_decision = 'reject' then
    insert into public.moderation_notices (kind, user_id, target_type, place_id, summary, action, reason)
    values ('decision', c.user_id, 'comment', c.place_id, left(c.body, 200), 'not_published', p_reason);
  end if;
end;
$$;

revoke all on function public.comment_moderator_secret_ok(text) from public, anon, authenticated;
revoke all on function public.request_comment_moderation(uuid) from public, anon, authenticated;
revoke all on function public.add_post_comment(text, text) from public, anon;
grant execute on function public.add_post_comment(text, text) to authenticated;
revoke all on function public.get_post_comments(text) from public;
grant execute on function public.get_post_comments(text) to anon, authenticated;
revoke all on function public.get_post_comment_counts(text[]) from public;
grant execute on function public.get_post_comment_counts(text[]) to anon, authenticated;
revoke all on function public.delete_post_comment(uuid) from public, anon;
grant execute on function public.delete_post_comment(uuid) to authenticated;
revoke all on function public.comment_to_moderate(text, uuid) from public;
grant execute on function public.comment_to_moderate(text, uuid) to anon, authenticated;
revoke all on function public.save_comment_moderation(text, uuid, text, text, text) from public;
grant execute on function public.save_comment_moderation(text, uuid, text, text, text) to anon, authenticated;
revoke all on function public.admin_get_pending_comments() from public, anon;
grant execute on function public.admin_get_pending_comments() to authenticated;
revoke all on function public.admin_decide_comment(uuid, text, text) from public, anon;
grant execute on function public.admin_decide_comment(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Reports (Art. 16 DSA): visible comments can be reported like any other content.

alter table public.content_reports drop constraint if exists content_reports_target_type_check;
alter table public.content_reports add constraint content_reports_target_type_check
  check (target_type in ('review', 'photo', 'menu', 'offer', 'wifi_note', 'profile', 'retreat_review', 'collection', 'comment'));

create or replace function public.submit_content_report(p_target_type text, p_target_id uuid, p_reason text, p_body text, p_email text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := nullif(lower(trim(coalesce(p_email, ''))), '');
  v_place uuid;
  v_exists boolean;
  v_id uuid;
begin
  if v_uid is null and v_email is null then
    raise exception 'email_required' using errcode = 'P0001';
  end if;
  if not public.consume_rate_limit('content_report:' || coalesce(v_uid::text, v_email), 10, 3600) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;

  case p_target_type
    when 'review' then select true, place_id into v_exists, v_place from public.reviews where id = p_target_id;
    when 'photo' then select true, place_id into v_exists, v_place from public.place_photos where id = p_target_id;
    when 'menu' then select true, place_id into v_exists, v_place from public.place_menus where id = p_target_id;
    when 'offer' then select true, place_id into v_exists, v_place from public.place_offers where id = p_target_id;
    when 'wifi_note' then select true, place_id into v_exists, v_place from public.place_wifi_notes where id = p_target_id;
    when 'profile' then select true into v_exists from public.profiles where id = p_target_id;
    when 'retreat_review' then select true into v_exists from public.retreat_reviews where id = p_target_id;
    when 'collection' then select true into v_exists from public.collections where id = p_target_id;
    when 'comment' then select true, place_id into v_exists, v_place from public.post_comments where id = p_target_id and status = 'visible';
    else raise exception 'invalid_target' using errcode = 'P0001';
  end case;
  if not coalesce(v_exists, false) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  insert into public.content_reports (target_type, target_id, place_id, reporter_id, reporter_email, reason, body)
  values (p_target_type, p_target_id, v_place, v_uid, case when v_uid is null then v_email end, p_reason, trim(p_body))
  returning id into v_id;

  insert into public.moderation_notices (kind, user_id, email, target_type, place_id, report_id)
  values ('report_received', v_uid, case when v_uid is null then v_email end, p_target_type, v_place, v_id);

  return v_id;
end;
$$;


create or replace function public.admin_get_content_reports()
returns table (
  id uuid, target_type text, target_id uuid, reason text, body text, status text, decision_reason text,
  decision_note text, decided_at timestamptz, created_at timestamptz, reporter_is_user boolean,
  place_name text, place_slug text, author_id uuid, author_name text, content_text text, content_image text,
  content_exists boolean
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
  select r.id, r.target_type, r.target_id, r.reason, r.body, r.status, r.decision_reason, r.decision_note,
         r.decided_at, r.created_at, r.reporter_id is not null,
         coalesce(p.name, t.retreat_name), p.slug,
         t.author_id, pr.display_name, t.content_text, t.content_image, t.author_id is not null
    from public.content_reports r
    left join public.places p on p.id = r.place_id
    left join lateral (
      select rv.user_id as author_id, rv.body as content_text, null::text as content_image, null::text as retreat_name
        from public.reviews rv where r.target_type = 'review' and rv.id = r.target_id
      union all
      select ph.uploaded_by, null, ph.preview_path, null
        from public.place_photos ph where r.target_type = 'photo' and ph.id = r.target_id
      union all
      select m.user_id, null, m.path, null
        from public.place_menus m where r.target_type = 'menu' and m.id = r.target_id
      union all
      select o.user_id, concat_ws(' · ', o.title, o.details, o.url, o.code), null, null
        from public.place_offers o where r.target_type = 'offer' and o.id = r.target_id
      union all
      select w.user_id, w.body, null, null
        from public.place_wifi_notes w where r.target_type = 'wifi_note' and w.id = r.target_id
      union all
      select pf.id, pf.display_name, pf.avatar_path, null
        from public.profiles pf where r.target_type = 'profile' and pf.id = r.target_id
      union all
      select rr.user_id, rr.body, null, rt.name
        from public.retreat_reviews rr
        join public.retreats rt on rt.id = rr.retreat_id
       where r.target_type = 'retreat_review' and rr.id = r.target_id
      union all
      select c.user_id, concat_ws(' · ', 'Collection: ' || c.title, c.description, '/collections/' || c.slug), null, null
        from public.collections c where r.target_type = 'collection' and c.id = r.target_id
      union all
      select pc.user_id, 'Comment: ' || pc.body, null, rt.name
        from public.post_comments pc
        left join public.retreats rt on rt.id = pc.retreat_id
       where r.target_type = 'comment' and pc.id = r.target_id
      limit 1
    ) t on true
    left join public.profiles pr on pr.id = t.author_id
   order by (r.status = 'open') desc, r.created_at desc
   limit 300;
end;
$$;

create or replace function public.admin_decide_content_report(p_report_id uuid, p_decision text, p_reason text default 'rules', p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.content_reports;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_owner uuid;
begin
  if not public.is_admin() then
    raise exception 'not allowed';
  end if;
  if p_decision not in ('remove', 'keep') or not public.moderation_reason_valid(p_reason) then
    raise exception 'invalid input';
  end if;
  select * into r from public.content_reports where id = p_report_id for update;
  if r.id is null then
    raise exception 'not found';
  end if;

  perform set_config('cosurfing.moderation_reason', p_reason, true);

  if p_decision = 'remove' then
    case r.target_type
      when 'review' then update public.reviews set status = 'hidden' where id = r.target_id;
      when 'photo' then update public.place_photos set status = 'rejected', rejected_reason = p_reason where id = r.target_id;
      when 'menu' then update public.place_menus set status = 'rejected' where id = r.target_id;
      when 'offer' then update public.place_offers set status = 'rejected' where id = r.target_id;
      when 'wifi_note' then delete from public.place_wifi_notes where id = r.target_id;
      when 'retreat_review' then update public.retreat_reviews set status = 'hidden' where id = r.target_id;
      when 'profile' then
        update public.profiles set display_name = null, avatar_path = null where id = r.target_id;
        insert into public.moderation_notices (kind, user_id, target_type, summary, action, reason, note, report_id)
        values ('decision', r.target_id, 'profile', null, 'profile_reset', p_reason, v_note, r.id);
      when 'collection' then
        update public.collections set hidden = true where id = r.target_id returning user_id into v_owner;
        if v_owner is not null then
          insert into public.moderation_notices (kind, user_id, target_type, summary, action, reason, note, report_id)
          values ('decision', v_owner, 'collection', null, 'hidden', p_reason, v_note, r.id);
        end if;
      when 'comment' then
        update public.post_comments
           set status = 'hidden', decided_by = auth.uid(), decided_at = now()
         where id = r.target_id and status <> 'hidden'
        returning user_id into v_owner;
        if v_owner is not null then
          insert into public.moderation_notices (kind, user_id, target_type, place_id, summary, action, reason, note, report_id)
          select 'decision', v_owner, 'comment', pc.place_id, left(pc.body, 200), 'hidden', p_reason, v_note, r.id
            from public.post_comments pc where pc.id = r.target_id;
        end if;
    end case;
    -- Attach the admin's note to the statement of reasons the triggers just queued.
    update public.moderation_notices
       set note = coalesce(note, v_note), report_id = coalesce(report_id, r.id)
     where kind = 'decision' and sent_at is null and created_at = now();
  end if;

  update public.content_reports
     set status = case when p_decision = 'remove' then 'removed' else 'kept' end,
         decision_reason = p_reason,
         decision_note = v_note,
         decided_at = now()
   where id = r.id;

  if r.reporter_id is not null or r.reporter_email is not null then
    insert into public.moderation_notices (kind, user_id, email, target_type, place_id, action, reason, note, report_id)
    values ('report_result', r.reporter_id, r.reporter_email, r.target_type, r.place_id,
            case when p_decision = 'remove' then 'removed' else 'kept' end, p_reason, v_note, r.id);
  end if;
end;
$$;
