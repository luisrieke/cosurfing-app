-- Why you cannot work at a place, in more detail. "Can't work here" reports and confirmed places now
-- carry one of:
--   'not_allowed'   laptops are not allowed (the venue told us, staff asked, a sign or the menu says so)
--   'no_seating'    no seats or tables, standing or takeaway only
--   'too_crowded'   always packed, you hardly ever get a seat
--   'too_loud'      far too loud to concentrate or take a call
--   'no_wifi_power' no Wi-Fi and no power outlets for guests
--   'unsuitable'    another reason (kept for older reports)
--
-- places.no_work_flag (shown once two members have an open report) is 'not_allowed' when two of them
-- say so, otherwise the reason most of them gave when at least two agree, otherwise 'unsuitable'.
-- places.no_work_reason is the confirmed reason for places where work is forbidden (laptop hours
-- "none" every day from the venue or the team); review_place takes it as p_reason. The place page
-- and the map show it instead of always saying "laptops not allowed". Mirrors NO_WORK_REASONS in
-- src/lib/placeReports.ts.
-- Idempotent.

alter table public.place_reports drop constraint if exists place_reports_reason_check;
alter table public.place_reports
  add constraint place_reports_reason_check
  check (reason is null or reason in ('not_allowed', 'no_seating', 'too_crowded', 'too_loud', 'no_wifi_power', 'unsuitable'));

alter table public.places drop constraint if exists places_no_work_flag_check;
alter table public.places
  add constraint places_no_work_flag_check
  check (no_work_flag is null or no_work_flag in ('not_allowed', 'no_seating', 'too_crowded', 'too_loud', 'no_wifi_power', 'unsuitable'));

alter table public.places add column if not exists no_work_reason text;
alter table public.places drop constraint if exists places_no_work_reason_check;
alter table public.places
  add constraint places_no_work_reason_check
  check (no_work_reason is null or no_work_reason in ('not_allowed', 'no_seating', 'too_crowded', 'too_loud', 'no_wifi_power', 'unsuitable'));

create or replace function public.refresh_place_no_work_flag(p_place uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_flag text;
begin
  with c as (
    select reason, count(distinct user_id)::integer as n
      from public.place_reports
     where place_id = p_place and kind = 'no_work' and status = 'open'
     group by reason
  )
  select case
           when coalesce((select sum(n) from c), 0) < 2 then null
           when coalesce((select n from c where reason = 'not_allowed'), 0) >= 2 then 'not_allowed'
           else coalesce(
             (select c1.reason from c c1
               where c1.n >= 2 and c1.n > all (select c2.n from c c2 where c2.reason <> c1.reason)),
             'unsuitable')
         end
    into v_flag;
  update public.places set no_work_flag = v_flag
   where id = p_place and no_work_flag is distinct from v_flag;
end;
$$;

revoke all on function public.refresh_place_no_work_flag(uuid) from public, anon, authenticated;

drop function if exists public.review_place(uuid, text, text);

create or replace function public.review_place(
  p_place_id uuid,
  p_decision text,
  p_website text default null,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_website text := nullif(trim(coalesce(p_website, '')), '');
  v_reason text := p_reason;
begin
  if not public.is_admin() then
    raise exception 'not allowed';
  end if;
  if p_decision not in ('exists', 'closed', 'work_ok', 'no_work') then
    raise exception 'invalid decision';
  end if;
  if v_website is not null and v_website !~* '^https?://[^\s/]+\.[^\s]+$' then
    raise exception 'invalid website';
  end if;
  if v_reason is not null
     and v_reason not in ('not_allowed', 'no_seating', 'too_crowded', 'too_loud', 'no_wifi_power', 'unsuitable') then
    raise exception 'invalid reason';
  end if;

  if p_decision = 'exists' then
    update public.places
       set status = 'published',
           review_reason = null,
           last_verified_at = current_date,
           website = coalesce(v_website, website),
           website_status = case when v_website is not null then null else website_status end,
           website_fail_count = 0,
           web_crawl_status = case when v_website is not null then 'pending' else web_crawl_status end,
           locked_fields = case
             when v_website is not null and not ('website' = any(locked_fields)) then array_append(locked_fields, 'website')
             else locked_fields end
     where id = p_place_id;
  elsif p_decision = 'closed' then
    update public.places
       set status = 'archived',
           locked_fields = case
             when 'status' = any(locked_fields) then locked_fields
             else array_append(locked_fields, 'status') end
     where id = p_place_id;
  elsif p_decision = 'no_work' then
    if v_reason is null then
      select coalesce(
               (select no_work_flag from public.places where id = p_place_id),
               (select reason from public.place_reports
                 where place_id = p_place_id and kind = 'no_work' and status = 'open'
                 group by reason order by count(*) desc, min(created_at) limit 1),
               'not_allowed')
        into v_reason;
    end if;
    update public.places
       set laptop_hours = '{"mo":{"mode":"none"},"tu":{"mode":"none"},"we":{"mode":"none"},"th":{"mode":"none"},"fr":{"mode":"none"},"sa":{"mode":"none"},"su":{"mode":"none"}}'::jsonb,
           laptop_source = 'team',
           no_work_reason = v_reason,
           last_verified_at = current_date,
           locked_fields = case
             when 'laptop_hours' = any(locked_fields) then locked_fields
             else array_append(locked_fields, 'laptop_hours') end
     where id = p_place_id;
  end if;

  update public.place_reports set status = 'resolved'
   where place_id = p_place_id
     and status = 'open'
     and kind = any(case p_decision
                      when 'exists' then array['closed']
                      when 'closed' then array['closed', 'no_work']
                      else array['no_work'] end);
end;
$$;

revoke all on function public.review_place(uuid, text, text, text) from public, anon;
grant execute on function public.review_place(uuid, text, text, text) to authenticated;

drop function if exists public.get_places_in_bounds(double precision, double precision, double precision, double precision, text[], integer, boolean, boolean, boolean);

create function public.get_places_in_bounds(
  p_south double precision,
  p_north double precision,
  p_west double precision,
  p_east double precision,
  p_categories text[],
  p_limit integer default 300,
  p_open_now boolean default false,
  p_work_now boolean default false,
  p_reviewed boolean default false
)
returns table (
  id uuid, slug text, name text, category text, lat double precision, lng double precision, address text,
  work_score numeric, review_count integer, rating_avg numeric, city_slug text, city_name text,
  timezone text, hours jsonb, hours_status text, laptop_hours jsonb, laptop_source text, no_work_reason text
)
language sql
stable
security definer
set search_path = public
as $$
  with pl as (
    select p.id, p.slug, p.name, p.category, p.lat, p.lng, p.address, p.work_score, p.review_count,
           p.rating_avg, c.slug as city_slug, c.name as city_name, c.timezone, p.hours, p.hours_status,
           p.laptop_hours, p.laptop_source, p.no_work_reason, p.open_ranges, p.laptop_ranges
      from public.places p
      left join public.cities c on c.id = p.city_id
     where p.status = 'published'
       and p.category = any(p_categories)
       and p.lat between p_south and p_north
       and (p_west > p_east or p.lng between p_west and p_east)
       and (not p_reviewed or p.review_count > 0)
       and (not (p_open_now or p_work_now) or p.open_ranges is not null)
       and (not p_work_now or p.laptop_ranges is not null)
  ),
  zones as (
    select z.timezone, public.local_week_minute(z.timezone) as m
      from (select distinct pl.timezone from pl where p_open_now or p_work_now) z
  )
  select pl.id, pl.slug, pl.name, pl.category, pl.lat, pl.lng, pl.address, pl.work_score, pl.review_count,
         pl.rating_avg, pl.city_slug, pl.city_name, pl.timezone, pl.hours, pl.hours_status, pl.laptop_hours,
         pl.laptop_source, pl.no_work_reason
    from pl
    left join zones z on z.timezone = pl.timezone
   where (not (p_open_now or p_work_now) or coalesce(pl.open_ranges @> z.m, false))
     and (not p_work_now or coalesce(pl.laptop_ranges @> z.m, false))
   order by pl.work_score desc
   limit least(greatest(p_limit, 1), 500);
$$;

revoke all on function public.get_places_in_bounds(double precision, double precision, double precision, double precision, text[], integer, boolean, boolean, boolean) from public;
grant execute on function public.get_places_in_bounds(double precision, double precision, double precision, double precision, text[], integer, boolean, boolean, boolean) to anon, authenticated;

-- Places already marked as "no work": the reasons the team and the venues gave.
update public.places set no_work_reason = 'no_seating'
 where slug in ('so-coffee-paris', 'cafe-barbucha-berlin') and no_work_reason is null;
update public.places set no_work_reason = 'not_allowed'
 where slug = 'companion-tea-coffee-berlin' and no_work_reason is null;
update public.places set no_work_reason = 'unsuitable'
 where slug = 'bistro-freiflache-berlin' and no_work_reason is null;

notify pgrst, 'reload schema';
