-- The suggest form asks for every detail a place can have (phone, opening hours, access, Wi‑Fi,
-- outlets, calls, prices, house rules, coliving/hotel/active space specifics). They travel in
-- place_suggestions.details and are copied onto the place when the suggestion is published or
-- approved. Only empty / unknown place fields are filled, so a suggestion that matches an existing
-- place never overwrites it. research-places runs afterwards and only fills what is still empty.

alter table public.place_suggestions
  add column details jsonb not null default '{}'::jsonb,
  add constraint place_suggestions_details_check check (jsonb_typeof(details) = 'object');

-- Keeps only known keys with valid values; 'unknown' and empty strings are dropped.
create or replace function public.clean_suggestion_details(p jsonb)
returns jsonb
language plpgsql
immutable
set search_path = public
as $$
declare
  r jsonb := '{}'::jsonb;
  k text;
  n int;
  opts text[];
  v text;
  num numeric;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    return r;
  end if;

  for k, n in
    select * from (values
      ('name_local', 120), ('phone', 40), ('access_note', 200), ('laptop_rules', 500),
      ('non_guest_note', 200), ('season_note', 200), ('min_stay', 60)
    ) t(key, max_len)
  loop
    if jsonb_typeof(p -> k) = 'string' then
      v := left(btrim(p ->> k), n);
      if v <> '' then
        r := r || jsonb_build_object(k, v);
      end if;
    end if;
  end loop;

  for k, opts in
    select * from (values
      ('access', array['open', 'registration', 'on_request', 'application', 'members']),
      ('wifi', array['yes', 'no']),
      ('internet_fee', array['no', 'customers', 'yes']),
      ('power_outlets', array['plenty', 'some', 'none']),
      ('focus', array['great', 'okay', 'poor']),
      ('calls', array['yes', 'limited', 'no']),
      ('outdoor_seating', array['yes', 'no']),
      ('wheelchair', array['yes', 'limited', 'no']),
      ('non_guest_work', array['yes', 'no']),
      ('season', array['year_round', 'seasonal'])
    ) t(key, allowed)
  loop
    v := p ->> k;
    if v = any (opts) then
      r := r || jsonb_build_object(k, v);
    end if;
  end loop;

  if jsonb_typeof(p -> 'price_level') = 'number' then
    num := (p ->> 'price_level')::numeric;
    if num in (1, 2, 3) then
      r := r || jsonb_build_object('price_level', num::int);
    end if;
  end if;
  if jsonb_typeof(p -> 'day_pass_price_cents') = 'number' then
    num := round((p ->> 'day_pass_price_cents')::numeric);
    if num between 0 and 100000 then
      r := r || jsonb_build_object('day_pass_price_cents', num::int);
    end if;
  end if;
  if public.opening_hours_valid(p -> 'hours') then
    r := r || jsonb_build_object('hours', p -> 'hours');
  end if;
  return r;
end;
$$;

create or replace function public.tg_place_suggestion_defaults()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.photos := '[]'::jsonb;
  new.research := null;
  new.researched_at := null;
  new.research_attempts := 0;
  new.research_status := 'pending';
  new.details := public.clean_suggestion_details(new.details);
  return new;
end;
$$;

-- Runs when publish_pending_admin_suggestion / approve_suggestion link the suggestion to its place,
-- before apply_suggestion_research, so what the suggester entered wins over OpenStreetMap.
create or replace function public.tg_apply_suggestion_details()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  d jsonb := public.clean_suggestion_details(new.details);
  p public.places%rowtype;
  v_lock text[] := '{}';
begin
  if new.place_id is null or d is null or d = '{}'::jsonb then
    return null;
  end if;
  select * into p from public.places where id = new.place_id for update;
  if p.id is null then
    return null;
  end if;

  -- Fields the OpenStreetMap crawler would otherwise overwrite.
  if d ? 'phone' and coalesce(p.phone, '') = '' then v_lock := array_append(v_lock, 'phone'); end if;
  if d ? 'hours' and p.hours is null then v_lock := array_append(v_lock, 'opening_hours'); end if;
  if d ? 'wifi' and p.wifi = 'unknown' then v_lock := array_append(v_lock, 'wifi'); end if;
  if d ? 'internet_fee' and p.internet_fee = 'unknown' then v_lock := array_append(v_lock, 'internet_fee'); end if;
  if d ? 'outdoor_seating' and p.outdoor_seating = 'unknown' then v_lock := array_append(v_lock, 'outdoor_seating'); end if;
  if d ? 'wheelchair' and p.wheelchair = 'unknown' then v_lock := array_append(v_lock, 'wheelchair'); end if;

  update public.places set
    name_local = coalesce(nullif(name_local, ''), d ->> 'name_local'),
    phone = coalesce(nullif(phone, ''), d ->> 'phone'),
    hours = case when hours is null and d ? 'hours' then d -> 'hours' else hours end,
    hours_source = case when hours is null and d ? 'hours' then 'team' else hours_source end,
    -- A place created in this transaction only has the category default (places_default_access).
    access = case when d ? 'access' and (access = 'unknown' or p.created_at = now()) then d ->> 'access' else access end,
    access_note = coalesce(nullif(access_note, ''), d ->> 'access_note'),
    wifi = case when wifi = 'unknown' and d ? 'wifi' then d ->> 'wifi' else wifi end,
    internet_fee = case when internet_fee = 'unknown' and d ? 'internet_fee' then d ->> 'internet_fee' else internet_fee end,
    power_outlets = case when power_outlets = 'unknown' and d ? 'power_outlets' then d ->> 'power_outlets' else power_outlets end,
    focus = case when focus = 'unknown' and d ? 'focus' then d ->> 'focus' else focus end,
    calls = case when calls = 'unknown' and d ? 'calls' then d ->> 'calls' else calls end,
    outdoor_seating = case when outdoor_seating = 'unknown' and d ? 'outdoor_seating' then d ->> 'outdoor_seating' else outdoor_seating end,
    wheelchair = case when wheelchair = 'unknown' and d ? 'wheelchair' then d ->> 'wheelchair' else wheelchair end,
    price_level = coalesce(price_level, (d ->> 'price_level')::int),
    day_pass_price_cents = coalesce(day_pass_price_cents, (d ->> 'day_pass_price_cents')::int),
    laptop_rules = coalesce(nullif(laptop_rules, ''), d ->> 'laptop_rules'),
    non_guest_work = case when non_guest_work = 'unknown' and d ? 'non_guest_work' then d ->> 'non_guest_work' else non_guest_work end,
    non_guest_note = coalesce(nullif(non_guest_note, ''), d ->> 'non_guest_note'),
    season = case when season = 'unknown' and d ? 'season' then d ->> 'season' else season end,
    season_note = coalesce(nullif(season_note, ''), d ->> 'season_note'),
    min_stay = coalesce(nullif(min_stay, ''), d ->> 'min_stay'),
    locked_fields = case when cardinality(v_lock) = 0 then locked_fields
      else (select array(select distinct x from unnest(coalesce(locked_fields, '{}') || v_lock) x order by 1)) end
  where id = p.id;
  return null;
end;
$$;

create trigger place_suggestions_apply_details
  after update of place_id on public.place_suggestions
  for each row
  when (old.place_id is null and new.place_id is not null)
  execute function public.tg_apply_suggestion_details();

-- clean_suggestion_details stays executable: tg_place_suggestion_defaults runs as the inserting user.
revoke all on function public.tg_apply_suggestion_details() from public, anon, authenticated;

notify pgrst, 'reload schema';
