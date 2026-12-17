-- Collections: public, named lists of places ("Rainy days in Paris") that members build while saving
-- places. Every collection has its own page at /collections/<slug>, rendered for crawlers by
-- netlify/edge-functions/seo.ts and listed in the sitemap once it holds 3 places.
--
-- The private "Saved" list stays in public.favorites; saving a place there opens a sheet that asks
-- which collections it should go in as well.

-- ---------------------------------------------------------------------------------------------
-- Tables

create table if not exists public.collections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Set once from the title on insert and never changed, so shared links and indexed URLs keep working.
  slug text not null unique,
  title text not null check (char_length(title) between 1 and 80),
  description text check (description is null or char_length(description) <= 500),
  place_count integer not null default 0,
  -- Removed by moderation (Art. 16 DSA report): only the owner and admins still see it.
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists collections_user_idx on public.collections (user_id, updated_at desc);

create table if not exists public.collection_places (
  collection_id uuid not null references public.collections (id) on delete cascade,
  place_id uuid not null references public.places (id) on delete cascade,
  note text check (note is null or char_length(note) <= 280),
  created_at timestamptz not null default now(),
  primary key (collection_id, place_id)
);
create index if not exists collection_places_place_idx on public.collection_places (place_id);

alter table public.collections enable row level security;
alter table public.collection_places enable row level security;

-- ---------------------------------------------------------------------------------------------
-- Slug, limits and counters

create or replace function public.collection_slug(p_title text)
returns text
language sql
volatile
set search_path = public, extensions
as $$
  select coalesce(
           nullif(trim(both '-' from left(regexp_replace(lower(extensions.unaccent(coalesce(p_title, ''))), '[^a-z0-9]+', '-', 'g'), 60)), ''),
           'collection'
         ) || '-' || substr(md5(gen_random_uuid()::text), 1, 6);
$$;
revoke all on function public.collection_slug(text) from public, anon, authenticated;

create or replace function public.collections_before_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.title := btrim(regexp_replace(new.title, '\s+', ' ', 'g'));
  new.description := nullif(btrim(new.description), '');
  if tg_op = 'INSERT' then
    if (select count(*) from public.collections c where c.user_id = new.user_id) >= 100 then
      raise exception 'too_many_collections' using errcode = 'P0001';
    end if;
    if not public.consume_rate_limit('collection_create:' || new.user_id::text, 30, 3600) then
      raise exception 'rate_limited' using errcode = 'P0001';
    end if;
    new.slug := public.collection_slug(new.title);
    new.place_count := 0;
    new.hidden := false;
  else
    new.slug := old.slug;
    new.user_id := old.user_id;
    new.created_at := old.created_at;
    if not public.is_admin() then
      new.hidden := old.hidden;
    end if;
    new.updated_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists collections_before_write on public.collections;
create trigger collections_before_write
  before insert or update on public.collections
  for each row execute function public.collections_before_write();

create or replace function public.collection_places_before_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select c.place_count from public.collections c where c.id = new.collection_id) >= 500 then
    raise exception 'collection_full' using errcode = 'P0001';
  end if;
  new.note := nullif(btrim(new.note), '');
  return new;
end;
$$;

drop trigger if exists collection_places_before_insert on public.collection_places;
create trigger collection_places_before_insert
  before insert on public.collection_places
  for each row execute function public.collection_places_before_insert();

create or replace function public.collection_places_count()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid := coalesce(new.collection_id, old.collection_id);
begin
  update public.collections c
     set place_count = (select count(*) from public.collection_places cp where cp.collection_id = v_id),
         updated_at = now()
   where c.id = v_id;
  return null;
end;
$$;

drop trigger if exists collection_places_count on public.collection_places;
create trigger collection_places_count
  after insert or update or delete on public.collection_places
  for each row execute function public.collection_places_count();

-- ---------------------------------------------------------------------------------------------
-- Row level security: collections are public, only the owner changes them.

drop policy if exists "collections are public" on public.collections;
create policy "collections are public" on public.collections
  for select to anon, authenticated
  using (not hidden or user_id = (select auth.uid()) or public.is_admin());

drop policy if exists "create own collections" on public.collections;
create policy "create own collections" on public.collections
  for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "edit own collections" on public.collections;
create policy "edit own collections" on public.collections
  for update to authenticated
  using (user_id = (select auth.uid()) or public.is_admin())
  with check (user_id = (select auth.uid()) or public.is_admin());

drop policy if exists "delete own collections" on public.collections;
create policy "delete own collections" on public.collections
  for delete to authenticated
  using (user_id = (select auth.uid()) or public.is_admin());

drop policy if exists "collection places are public" on public.collection_places;
create policy "collection places are public" on public.collection_places
  for select to anon, authenticated
  using (exists (select 1 from public.collections c where c.id = collection_places.collection_id));

drop policy if exists "add to own collections" on public.collection_places;
create policy "add to own collections" on public.collection_places
  for insert to authenticated
  with check (
    exists (select 1 from public.collections c where c.id = collection_places.collection_id and c.user_id = (select auth.uid()))
    and exists (select 1 from public.places p where p.id = collection_places.place_id and p.status = 'published')
  );

drop policy if exists "edit own collection places" on public.collection_places;
create policy "edit own collection places" on public.collection_places
  for update to authenticated
  using (exists (select 1 from public.collections c where c.id = collection_places.collection_id and c.user_id = (select auth.uid())))
  with check (exists (select 1 from public.collections c where c.id = collection_places.collection_id and c.user_id = (select auth.uid())));

drop policy if exists "remove from own collections" on public.collection_places;
create policy "remove from own collections" on public.collection_places
  for delete to authenticated
  using (exists (select 1 from public.collections c where c.id = collection_places.collection_id and c.user_id = (select auth.uid())));

grant select on public.collections, public.collection_places to anon;
grant select, insert, update, delete on public.collections, public.collection_places to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Reads

-- One collection page: the collection, its curator and its published places in the order added.
create or replace function public.get_collection(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
           'id', c.id,
           'slug', c.slug,
           'title', c.title,
           'description', c.description,
           'place_count', c.place_count,
           'hidden', c.hidden,
           'created_at', c.created_at,
           'updated_at', c.updated_at,
           'owner', jsonb_build_object(
             'id', c.user_id,
             'display_name', coalesce(pr.display_name, 'Cosurfer'),
             'avatar_path', pr.avatar_path
           ),
           'places', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'id', p.id,
                      'slug', p.slug,
                      'name', p.name,
                      'category', p.category,
                      'subtype', p.subtype,
                      'address', p.address,
                      'lat', p.lat,
                      'lng', p.lng,
                      'city_name', ci.name,
                      'city_slug', ci.slug,
                      'country_name', ci.country_name,
                      'work_score', p.work_score,
                      'rating_avg', p.rating_avg,
                      'review_count', p.review_count,
                      'download_median_mbps', p.download_median_mbps,
                      'cover_preview_path', ph.preview_path,
                      'note', cp.note,
                      'added_at', cp.created_at
                    ) order by cp.created_at, p.name)
               from public.collection_places cp
               join public.places p on p.id = cp.place_id and p.status = 'published'
               join public.cities ci on ci.id = p.city_id
               left join lateral (
                 select x.preview_path from public.place_photos x
                  where x.place_id = p.id and x.status = 'approved'
                  order by x.stars desc, x.sort_order asc, x.created_at asc
                  limit 1
               ) ph on true
              where cp.collection_id = c.id
           ), '[]'::jsonb)
         )
    from public.collections c
    left join public.profiles pr on pr.id = c.user_id
   where c.slug = p_slug
     and (not c.hidden or c.user_id = auth.uid() or public.is_admin());
$$;
revoke all on function public.get_collection(text) from public;
grant execute on function public.get_collection(text) to anon, authenticated;

-- A member's collections for their profile and account pages, newest change first.
create or replace function public.get_user_collections(p_user uuid)
returns table (
  id uuid,
  slug text,
  title text,
  description text,
  place_count integer,
  hidden boolean,
  updated_at timestamptz,
  cover_preview_path text
)
language sql
stable
security definer
set search_path = public
as $$
  select c.id, c.slug, c.title, c.description, c.place_count, c.hidden, c.updated_at, cover.preview_path
    from public.collections c
    left join lateral (
      select x.preview_path
        from public.collection_places cp
        join public.places p on p.id = cp.place_id and p.status = 'published'
        join public.place_photos x on x.place_id = p.id and x.status = 'approved'
       where cp.collection_id = c.id
       order by cp.created_at, x.stars desc, x.sort_order
       limit 1
    ) cover on true
   where c.user_id = p_user
     and (not c.hidden or c.user_id = auth.uid() or public.is_admin())
   order by c.updated_at desc
   limit 100;
$$;
revoke all on function public.get_user_collections(uuid) from public;
grant execute on function public.get_user_collections(uuid) to anon, authenticated;

-- The signed-in member's collections, each saying whether it already holds p_place (the save sheet).
create or replace function public.get_my_collections_for_place(p_place uuid)
returns table (id uuid, slug text, title text, place_count integer, has_place boolean)
language sql
stable
security invoker
set search_path = public
as $$
  select c.id, c.slug, c.title, c.place_count,
         exists (select 1 from public.collection_places cp where cp.collection_id = c.id and cp.place_id = p_place)
    from public.collections c
   where c.user_id = (select auth.uid())
   order by c.updated_at desc
   limit 100;
$$;
revoke all on function public.get_my_collections_for_place(uuid) from public, anon;
grant execute on function public.get_my_collections_for_place(uuid) to authenticated;

-- Collections worth indexing (3+ places, not removed), for /sitemaps/pages.xml.
create or replace function public.get_collection_sitemap()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('s', c.slug, 'u', c.updated_at) order by c.updated_at desc), '[]'::jsonb)
    from (
      select slug, updated_at from public.collections
       where not hidden and place_count >= 3
       order by updated_at desc
       limit 10000
    ) c;
$$;
revoke all on function public.get_collection_sitemap() from public;
grant execute on function public.get_collection_sitemap() to anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Reports (Art. 16 DSA): collections are public content, so anyone can report one.

alter table public.content_reports drop constraint if exists content_reports_target_type_check;
alter table public.content_reports add constraint content_reports_target_type_check
  check (target_type in ('review', 'photo', 'menu', 'offer', 'wifi_note', 'profile', 'retreat_review', 'collection'));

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
