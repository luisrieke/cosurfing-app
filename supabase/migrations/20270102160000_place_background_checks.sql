-- Background checks of newly added places: every place a member or an admin adds (places.source 'user' or
-- 'admin') is checked ten minutes later against the venue's website, Google Maps, OpenStreetMap and a web search
-- (netlify/functions/check-places.mts). The delay lets research-places (OSM match of a suggestion) and
-- enrich-places (the venue's website) finish first. The crawler and discovery pipelines are not included:
-- they add thousands of places a day and verify websites on their own.
--
-- What the check finds is written to the place right away only when src/lib/placeCheck.ts allows it (empty
-- fields backed by a source other than Google Maps; address, website and phone corrected by two agreeing
-- sources incl. the website or OSM), and only while the field is unlocked and unchanged since the check read it.
-- Everything else waits in /admin/checks, where applied changes can be undone.
--
-- No new Vault secrets: uses hours_reader_secret, and the host of menu_reader_url (like write-place-about).

create table if not exists public.place_checks (
  id uuid primary key default gen_random_uuid(),
  place_id uuid not null references public.places (id) on delete cascade,
  reason text not null default 'new' check (reason in ('new', 'admin')),
  status text not null default 'pending' check (status in ('pending', 'running', 'done', 'failed')),
  due_at timestamptz not null default now(),
  attempts int not null default 0,
  started_at timestamptz,
  checked_at timestamptz,
  model text,
  error text,
  summary text,
  -- 'open', 'temporarily_closed', 'permanently_closed' or 'unknown'
  place_status text,
  -- Each change: field, from, to, kind ('fill' | 'correct'), auto, confidence, sources, urls, and its state:
  -- 'applied' (written by the check), 'open' (waiting for an admin), 'accepted', 'dismissed' or 'undone'.
  changes jsonb not null default '[]'::jsonb,
  confirmed text[] not null default '{}',
  -- What the tools returned: OSM match, Google Maps and web results, pages read.
  evidence jsonb,
  created_at timestamptz not null default now()
);

create unique index if not exists place_checks_one_open on public.place_checks (place_id) where status in ('pending', 'running');
create index if not exists place_checks_due on public.place_checks (due_at) where status = 'pending';
create index if not exists place_checks_started on public.place_checks (started_at);
create index if not exists place_checks_checked on public.place_checks (checked_at desc) where status = 'done';

-- Only read and written through the functions below.
alter table public.place_checks enable row level security;
revoke all on public.place_checks from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Queue
-- ---------------------------------------------------------------------------

create or replace function public.tg_queue_place_check()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.source in ('user', 'admin') and new.status <> 'archived' and not coalesce(new.is_example, false) then
    insert into public.place_checks (place_id, reason, due_at)
    values (new.id, 'new', now() + interval '10 minutes')
    on conflict do nothing;
  end if;
  return null;
end;
$$;

drop trigger if exists places_queue_check on public.places;
create trigger places_queue_check
  after insert on public.places
  for each row execute function public.tg_queue_place_check();

-- Model calls per hour: bulk imports are spread out instead of checked all at once.
create or replace function public.place_checks_hourly_cap()
returns int
language sql
immutable
as $$ select 40 $$;

-- Sends the Netlify function a request when checks are due. Run by pg_cron and when an admin queues a check.
create or replace function public.kick_place_checks()
returns void
language plpgsql
security definer
set search_path = public, extensions, vault
as $$
declare
  v_url text;
  v_secret text;
begin
  -- A run that died (timeout, deploy) gives its check back; after three attempts it stays failed.
  update public.place_checks
     set status = case when attempts >= 3 then 'failed' else 'pending' end,
         error = coalesce(error, 'timed out')
   where status = 'running' and started_at < now() - interval '20 minutes';

  if not exists (select 1 from public.place_checks where status = 'pending' and due_at <= now())
     or (select count(*) from public.place_checks where started_at > now() - interval '1 hour') >= public.place_checks_hourly_cap() then
    return;
  end if;

  select regexp_replace(decrypted_secret, '/api/.*$', '/api/check-places') into v_url
    from vault.decrypted_secrets where name = 'menu_reader_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'hours_reader_secret';
  if v_url is null or v_secret is null then
    return;
  end if;
  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hours-reader-secret', v_secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 10000
  );
end;
$$;

-- The next due check with what the listing says now; empty when nothing is due or the hourly cap is reached.
create or replace function public.claim_place_checks(p_secret text, p_limit int default 1)
returns table (
  check_id uuid, place_id uuid, name text, category text, subtype text,
  city_name text, region text, country_name text, country_code text,
  address text, address_unconfirmed boolean, lat double precision, lng double precision,
  website text, phone text, opening_hours text, hours_source text,
  wifi text, outdoor_seating text, wheelchair text, locked_fields text[],
  osm_type text, osm_id bigint, osm_tags jsonb, description text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room int;
begin
  if not public.hours_reader_secret_ok(p_secret) then
    raise exception 'forbidden';
  end if;
  select public.place_checks_hourly_cap() - count(*) into v_room
    from public.place_checks x where x.started_at > now() - interval '1 hour';
  if v_room <= 0 then
    return;
  end if;
  return query
    with picked as (
      select x.id from public.place_checks x
       where x.status = 'pending' and x.due_at <= now()
       order by x.due_at
       limit least(greatest(p_limit, 1), 5, v_room)
       for update skip locked
    ), claimed as (
      update public.place_checks x
         set status = 'running', started_at = now(), attempts = x.attempts + 1
        from picked
       where x.id = picked.id
      returning x.id, x.place_id
    )
    select cl.id, p.id, p.name, p.category::text, p.subtype,
           c.name, c.region, c.country_name, c.country_code,
           p.address, p.address_unconfirmed, p.lat, p.lng,
           p.website, p.phone, p.opening_hours, p.hours_source,
           p.wifi, p.outdoor_seating, p.wheelchair, coalesce(p.locked_fields, '{}'),
           p.osm_type, p.osm_id, p.osm_tags, coalesce(nullif(btrim(p.description), ''), p.web_facts -> 'description' ->> 'value')
      from claimed cl
      join public.places p on p.id = cl.place_id
      left join public.cities c on c.id = p.city_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Writing a change to the place
-- ---------------------------------------------------------------------------

-- p_admin: an admin accepts a proposal or undoes a change. Then locked fields may be changed and the field is
-- locked afterwards, like every admin edit. Otherwise (the check itself) the change is only written while the
-- field is unlocked and still holds the value the check saw. Returns whether the place was changed.
create or replace function public.apply_place_check_change(p_place uuid, p_change jsonb, p_admin boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.places%rowtype;
  f text := p_change ->> 'field';
  v_to text := nullif(btrim(p_change ->> 'to'), '');
  v_from text := nullif(btrim(p_change ->> 'from'), '');
  v_current text;
  v_lat double precision;
  v_lng double precision;
  v_lock text[];
begin
  select * into p from public.places where id = p_place for update;
  if p.id is null or v_to is null then
    return false;
  end if;

  v_current := case f
    when 'name' then p.name
    when 'address' then p.address
    when 'website' then p.website
    when 'phone' then p.phone
    when 'opening_hours' then p.opening_hours
    when 'wifi' then nullif(p.wifi, 'unknown')
    when 'outdoor_seating' then nullif(p.outdoor_seating, 'unknown')
    when 'wheelchair' then nullif(p.wheelchair, 'unknown')
  end;
  v_lock := case f when 'location' then array['lat', 'lng'] else array[f] end;

  if not p_admin then
    if f not in ('address', 'website', 'phone', 'opening_hours', 'wifi', 'outdoor_seating', 'wheelchair')
       or coalesce(p.locked_fields, '{}') && v_lock
       or coalesce(nullif(btrim(v_current), ''), '') <> coalesce(v_from, '')
       or (f = 'opening_hours' and p.hours_source in ('team', 'venue')) then
      return false;
    end if;
  end if;

  if f = 'name' then
    if char_length(v_to) > 120 then return false; end if;
    update public.places set name = v_to where id = p.id;
  elsif f = 'address' then
    if char_length(v_to) > 200 then return false; end if;
    update public.places set address = v_to, address_unconfirmed = false, address_source = null where id = p.id;
  elsif f = 'website' then
    if v_to !~* '^https?://[^\s/]+\.[^\s]+$' or char_length(v_to) > 500 then return false; end if;
    update public.places
       set website = v_to, website_status = null, website_fail_count = 0, web_crawl_status = 'pending'
     where id = p.id;
  elsif f = 'phone' then
    if char_length(v_to) > 40 then return false; end if;
    update public.places set phone = v_to where id = p.id;
  elsif f = 'opening_hours' then
    if char_length(v_to) > 300 then return false; end if;
    update public.places set opening_hours = v_to where id = p.id;
  elsif f = 'wifi' then
    if v_to not in ('yes', 'no') then return false; end if;
    update public.places set wifi = v_to where id = p.id;
  elsif f = 'outdoor_seating' then
    if v_to not in ('yes', 'no') then return false; end if;
    update public.places set outdoor_seating = v_to where id = p.id;
  elsif f = 'wheelchair' then
    if v_to not in ('yes', 'limited', 'no') then return false; end if;
    update public.places set wheelchair = v_to where id = p.id;
  elsif f = 'location' and p_admin then
    begin
      v_lat := split_part(v_to, ',', 1)::double precision;
      v_lng := split_part(v_to, ',', 2)::double precision;
    exception when others then
      return false;
    end;
    if v_lat not between -90 and 90 or v_lng not between -180 and 180 then return false; end if;
    update public.places set lat = v_lat, lng = v_lng where id = p.id;
  elsif f = 'status' and p_admin then
    update public.places set status = case when v_to = 'closed' then 'archived' else 'published' end where id = p.id;
    v_lock := array['status'];
  else
    return false;
  end if;

  if p_admin then
    update public.places
       set locked_fields = (select array_agg(distinct x) from unnest(coalesce(locked_fields, '{}') || v_lock) x)
     where id = p.id;
  end if;
  return true;
end;
$$;

-- p_error: the check failed and is tried again later (at most three attempts).
create or replace function public.save_place_check(p_secret text, p_check uuid, p_result jsonb, p_error text, p_model text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  k public.place_checks%rowtype;
  v_change jsonb;
  v_changes jsonb := '[]'::jsonb;
  v_state text;
begin
  if not public.hours_reader_secret_ok(p_secret) then
    raise exception 'forbidden';
  end if;
  select * into k from public.place_checks where id = p_check and status = 'running' for update;
  if k.id is null then
    return;
  end if;

  if p_error is not null or p_result is null or jsonb_typeof(p_result) <> 'object' then
    update public.place_checks
       set status = case when attempts >= 3 then 'failed' else 'pending' end,
           due_at = now() + interval '15 minutes' * attempts,
           error = left(coalesce(p_error, 'no result'), 300),
           model = left(p_model, 60)
     where id = k.id;
    return;
  end if;

  for v_change in select value from jsonb_array_elements(coalesce(p_result -> 'changes', '[]'::jsonb)) limit 20 loop
    v_state := 'open';
    if (v_change ->> 'auto')::boolean is true and public.apply_place_check_change(k.place_id, v_change, false) then
      v_state := 'applied';
    end if;
    v_changes := v_changes || jsonb_build_object(
      'field', left(v_change ->> 'field', 20),
      'from', left(v_change ->> 'from', 500),
      'to', left(v_change ->> 'to', 500),
      'kind', left(v_change ->> 'kind', 10),
      'auto', coalesce((v_change ->> 'auto')::boolean, false),
      'confidence', left(v_change ->> 'confidence', 10),
      'sources', coalesce(v_change -> 'sources', '[]'::jsonb),
      'urls', coalesce(v_change -> 'urls', '[]'::jsonb),
      'state', v_state
    );
  end loop;

  update public.place_checks
     set status = 'done',
         checked_at = now(),
         error = null,
         model = left(p_model, 60),
         summary = left(p_result ->> 'summary', 800),
         place_status = case when p_result ->> 'place_status' in ('open', 'temporarily_closed', 'permanently_closed') then p_result ->> 'place_status' else 'unknown' end,
         changes = v_changes,
         confirmed = coalesce((select array_agg(left(x, 20)) from jsonb_array_elements_text(coalesce(p_result -> 'confirmed', '[]'::jsonb)) x), '{}'),
         evidence = jsonb_strip_nulls(jsonb_build_object(
           'osm_match', p_result -> 'osm_match',
           'osm_candidates', p_result -> 'osm_candidates',
           'osm_error', p_result -> 'osm_error',
           'google_maps', p_result -> 'google_maps',
           'web', p_result -> 'web',
           'read', p_result -> 'read'
         ))
   where id = k.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin
-- ---------------------------------------------------------------------------

-- Checks with open proposals first, then the latest ones.
create or replace function public.admin_get_place_checks(p_limit int default 150)
returns table (
  id uuid, place_id uuid, place_name text, place_slug text, place_status text, city_name text,
  reason text, status text, due_at timestamptz, checked_at timestamptz, attempts int, error text,
  summary text, found_status text, changes jsonb, confirmed text[], evidence jsonb, model text, open_count int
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
    select k.id, p.id, p.name, p.slug, p.status, c.name,
           k.reason, k.status, k.due_at, k.checked_at, k.attempts, k.error,
           k.summary, k.place_status, k.changes, k.confirmed, k.evidence, k.model,
           (select count(*)::int from jsonb_array_elements(k.changes) ch where ch ->> 'state' = 'open')
      from public.place_checks k
      join public.places p on p.id = k.place_id
      left join public.cities c on c.id = p.city_id
     order by (exists (select 1 from jsonb_array_elements(k.changes) ch where ch ->> 'state' = 'open')) desc,
              coalesce(k.checked_at, k.due_at) desc
     limit least(greatest(p_limit, 1), 500);
end;
$$;

create or replace function public.admin_place_check_open_count()
returns int
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'not allowed';
  end if;
  return (
    select count(*)::int from public.place_checks k
     where k.status = 'done'
       and exists (select 1 from jsonb_array_elements(k.changes) ch where ch ->> 'state' = 'open')
  );
end;
$$;

-- p_decision: 'accept' (open proposal), 'dismiss' (open proposal) or 'undo' (applied or accepted change).
create or replace function public.admin_decide_place_check_change(p_check uuid, p_index int, p_decision text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  k public.place_checks%rowtype;
  v_change jsonb;
  v_state text;
  v_next text;
begin
  if not public.is_admin() then
    raise exception 'not allowed';
  end if;
  select * into k from public.place_checks where id = p_check for update;
  v_change := k.changes -> p_index;
  if v_change is null then
    raise exception 'change not found';
  end if;
  v_state := v_change ->> 'state';

  if p_decision = 'accept' and v_state = 'open' then
    if not public.apply_place_check_change(k.place_id, v_change, true) then
      raise exception 'could not apply this value';
    end if;
    v_next := 'accepted';
  elsif p_decision = 'dismiss' and v_state = 'open' then
    v_next := 'dismissed';
  elsif p_decision = 'undo' and v_state in ('applied', 'accepted') then
    if v_change ->> 'from' is null then
      -- The field was empty before: clear it again and keep the check from filling it once more.
      update public.places
         set address = case when v_change ->> 'field' = 'address' then null else address end,
             website = case when v_change ->> 'field' = 'website' then null else website end,
             phone = case when v_change ->> 'field' = 'phone' then null else phone end,
             opening_hours = case when v_change ->> 'field' = 'opening_hours' then null else opening_hours end,
             wifi = case when v_change ->> 'field' = 'wifi' then 'unknown' else wifi end,
             outdoor_seating = case when v_change ->> 'field' = 'outdoor_seating' then 'unknown' else outdoor_seating end,
             wheelchair = case when v_change ->> 'field' = 'wheelchair' then 'unknown' else wheelchair end,
             locked_fields = (select array_agg(distinct x) from unnest(coalesce(locked_fields, '{}') || array[v_change ->> 'field']) x)
       where id = k.place_id;
    elsif not public.apply_place_check_change(k.place_id, v_change || jsonb_build_object('to', v_change ->> 'from', 'from', v_change ->> 'to'), true) then
      raise exception 'could not restore the old value';
    end if;
    v_next := 'undone';
  else
    raise exception 'invalid decision';
  end if;

  update public.place_checks
     set changes = jsonb_set(changes, array[p_index::text, 'state'], to_jsonb(v_next))
   where id = k.id;
  return v_next;
end;
$$;

-- Checks a place (again) now, e.g. after an admin edit or for a place that was added before checks existed.
create or replace function public.admin_queue_place_check(p_place uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'not allowed';
  end if;
  insert into public.place_checks (place_id, reason, due_at)
  values (p_place, 'admin', now())
  on conflict (place_id) where status in ('pending', 'running') do update set due_at = now();
  perform public.kick_place_checks();
end;
$$;

revoke all on function public.tg_queue_place_check() from public, anon, authenticated;
revoke all on function public.kick_place_checks() from public, anon, authenticated;
revoke all on function public.apply_place_check_change(uuid, jsonb, boolean) from public, anon, authenticated;
revoke all on function public.claim_place_checks(text, int) from public;
revoke all on function public.save_place_check(text, uuid, jsonb, text, text) from public;
revoke all on function public.admin_get_place_checks(int) from public, anon;
revoke all on function public.admin_place_check_open_count() from public, anon;
revoke all on function public.admin_decide_place_check_change(uuid, int, text) from public, anon;
revoke all on function public.admin_queue_place_check(uuid) from public, anon;
grant execute on function public.claim_place_checks(text, int) to anon, authenticated;
grant execute on function public.save_place_check(text, uuid, jsonb, text, text) to anon, authenticated;
grant execute on function public.admin_get_place_checks(int) to authenticated;
grant execute on function public.admin_place_check_open_count() to authenticated;
grant execute on function public.admin_decide_place_check_change(uuid, int, text) to authenticated;
grant execute on function public.admin_queue_place_check(uuid) to authenticated;

select cron.schedule('cosurfing-place-checks', '*/2 * * * *', $$select public.kick_place_checks()$$);

notify pgrst, 'reload schema';
