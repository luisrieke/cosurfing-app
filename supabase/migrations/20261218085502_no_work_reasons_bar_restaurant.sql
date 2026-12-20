-- Two more reasons why you cannot work at a place:
--   'bar'         more a bar where people come to drink alcohol than a place to sit with a laptop
--   'restaurant'  more a restaurant where you are expected to order a meal
-- Mirrors NO_WORK_REASONS in src/lib/placeReports.ts.
-- Idempotent.

alter table public.place_reports drop constraint if exists place_reports_reason_check;
alter table public.place_reports
  add constraint place_reports_reason_check
  check (reason is null or reason in ('not_allowed', 'no_seating', 'too_crowded', 'too_loud', 'no_wifi_power', 'bar', 'restaurant', 'unsuitable'));

alter table public.places drop constraint if exists places_no_work_flag_check;
alter table public.places
  add constraint places_no_work_flag_check
  check (no_work_flag is null or no_work_flag in ('not_allowed', 'no_seating', 'too_crowded', 'too_loud', 'no_wifi_power', 'bar', 'restaurant', 'unsuitable'));

alter table public.places drop constraint if exists places_no_work_reason_check;
alter table public.places
  add constraint places_no_work_reason_check
  check (no_work_reason is null or no_work_reason in ('not_allowed', 'no_seating', 'too_crowded', 'too_loud', 'no_wifi_power', 'bar', 'restaurant', 'unsuitable'));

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
     and v_reason not in ('not_allowed', 'no_seating', 'too_crowded', 'too_loud', 'no_wifi_power', 'bar', 'restaurant', 'unsuitable') then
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

notify pgrst, 'reload schema';
