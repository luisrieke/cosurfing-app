-- Wi‑Fi cost gets a fourth answer: free, but only after filling in a sign-up form (email, phone
-- number, social login). Keep values in sync with InternetFeeValue in src/lib/types.ts and
-- CHOICE_FACT_VALUES in src/lib/facts.ts.
--
-- NOTE: replaces place_fact_value_ok from 20261212190000_place_detail_facts.sql and
-- clean_suggestion_details from 20261210130000_suggestion_details.sql; only the internet_fee lists
-- changed.

alter table public.places drop constraint places_internet_fee_check;
alter table public.places add constraint places_internet_fee_check
  check (internet_fee in ('no', 'signup', 'customers', 'yes', 'unknown'));

create or replace function public.place_fact_value_ok(p_key text, p_value jsonb)
returns boolean
language sql
immutable
as $$
  select case p_key
    when 'access' then p_value in ('"open"'::jsonb, '"registration"'::jsonb, '"on_request"'::jsonb, '"application"'::jsonb, '"members"'::jsonb)
    when 'open_24_7' then jsonb_typeof(p_value) = 'boolean'
    when 'meeting_rooms' then jsonb_typeof(p_value) = 'boolean'
    when 'phone_booths' then jsonb_typeof(p_value) = 'boolean'
    when 'wifi' then jsonb_typeof(p_value) = 'boolean' or p_value = '"unreliable"'::jsonb
    when 'laptops' then p_value in ('"welcome"'::jsonb, '"not_allowed"'::jsonb)
    when 'opening_hours' then
      case jsonb_typeof(p_value)
        when 'string' then char_length(p_value #>> '{}') between 3 and 300
        when 'object' then public.opening_hours_valid(p_value)
        else false
      end
    when 'laptop_hours' then
      jsonb_typeof(p_value) = 'object'
      and public.laptop_hours_valid(p_value)
      and exists (select 1 from jsonb_each(p_value) e where e.value ->> 'mode' <> 'unknown')
    when 'price_range' then
      case when jsonb_typeof(p_value) = 'number' then (p_value #>> '{}')::numeric in (1, 2, 3, 4) else false end
    when 'day_pass' then
      case when jsonb_typeof(p_value) = 'object' and jsonb_typeof(p_value -> 'amount') = 'number'
             then (p_value ->> 'amount')::numeric between 0 and 10000 and coalesce(p_value ->> 'currency', '') ~ '^[A-Z]{3}$'
                  and (not (p_value ? 'note') or (jsonb_typeof(p_value -> 'note') = 'string' and char_length(p_value ->> 'note') <= 200))
           else false end
    when 'week_pass' then
      case when jsonb_typeof(p_value) = 'object' and jsonb_typeof(p_value -> 'amount') = 'number'
             then (p_value ->> 'amount')::numeric > 0 and (p_value ->> 'amount')::numeric <= 10000
                  and coalesce(p_value ->> 'currency', '') ~ '^[A-Z]{3}$'
                  and (not (p_value ? 'note') or (jsonb_typeof(p_value -> 'note') = 'string' and char_length(p_value ->> 'note') <= 200))
           else false end
    when 'month_pass' then
      case when jsonb_typeof(p_value) = 'object' and jsonb_typeof(p_value -> 'amount') = 'number'
             then (p_value ->> 'amount')::numeric > 0 and (p_value ->> 'amount')::numeric <= 10000
                  and coalesce(p_value ->> 'currency', '') ~ '^[A-Z]{3}$'
                  and (not (p_value ? 'note') or (jsonb_typeof(p_value -> 'note') = 'string' and char_length(p_value ->> 'note') <= 200))
           else false end
    -- Price of one hour in a meeting room; 0 means the rooms are free for members.
    when 'meeting_room_hour' then
      case when jsonb_typeof(p_value) = 'object' and jsonb_typeof(p_value -> 'amount') = 'number'
             then (p_value ->> 'amount')::numeric between 0 and 10000 and coalesce(p_value ->> 'currency', '') ~ '^[A-Z]{3}$'
           else false end
    when 'meeting_room_details' then
      jsonb_typeof(p_value) = 'string' and char_length(btrim(p_value #>> '{}')) between 3 and 300
    when 'internet_fee' then p_value in ('"no"'::jsonb, '"signup"'::jsonb, '"customers"'::jsonb, '"yes"'::jsonb)
    when 'power_outlets' then p_value in ('"plenty"'::jsonb, '"some"'::jsonb, '"none"'::jsonb)
    when 'focus' then p_value in ('"great"'::jsonb, '"okay"'::jsonb, '"poor"'::jsonb)
    when 'calls' then p_value in ('"yes"'::jsonb, '"limited"'::jsonb, '"no"'::jsonb)
    when 'outdoor_seating' then jsonb_typeof(p_value) = 'boolean'
    when 'wheelchair' then p_value in ('"yes"'::jsonb, '"limited"'::jsonb, '"no"'::jsonb)
    else false
  end;
$$;

revoke all on function public.place_fact_value_ok(text, jsonb) from public, anon, authenticated;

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
      ('internet_fee', array['no', 'signup', 'customers', 'yes']),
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
