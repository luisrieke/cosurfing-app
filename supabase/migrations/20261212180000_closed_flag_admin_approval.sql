-- "Permanently closed / does not exist" reports are shown to every visitor and wait for an admin.
--
-- places.closed_report_count counts the members with an open closed report; from the first one the
-- place page warns visitors. Two reports used to hide the place automatically; now nothing changes
-- on the place until an admin decides on /admin/verify, which also handles open "you can't work
-- here" reports (kind 'no_work'):
--   'exists'      the place exists: publish (again), optionally with a corrected website; closes closed reports.
--   'closed'      archive and lock the status so OSM re-crawls do not bring the place back; closes all flags.
--   'work_ok'     you can work here: closes no-work reports (which clears places.no_work_flag).
--   'no_work'     confirmed: laptop hours "none" every day from the team, locked; closes no-work reports.
-- A team-confirmed "none" every day now counts as forbidden like a venue-stated one (grey pin,
-- score 0, no new reviews). Mirrors workForbidden in src/lib/hours.ts.
-- Idempotent.

drop trigger if exists place_reports_closed on public.place_reports;
drop function if exists public.place_reports_closed_trigger();

alter table public.places add column if not exists closed_report_count integer not null default 0;

create or replace function public.refresh_place_closed_count(p_place uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  select count(distinct user_id) into v_count
    from public.place_reports
   where place_id = p_place and kind = 'closed' and status = 'open';
  update public.places set closed_report_count = v_count
   where id = p_place and closed_report_count is distinct from v_count;
end;
$$;

revoke all on function public.refresh_place_closed_count(uuid) from public, anon, authenticated;

create or replace function public.place_reports_closed_count_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op <> 'INSERT' and old.kind = 'closed' then
    perform public.refresh_place_closed_count(old.place_id);
  end if;
  if tg_op <> 'DELETE' and new.kind = 'closed'
     and (tg_op = 'INSERT' or new.place_id is distinct from old.place_id or old.kind <> 'closed') then
    perform public.refresh_place_closed_count(new.place_id);
  end if;
  return null;
end;
$$;

revoke all on function public.place_reports_closed_count_trigger() from public, anon, authenticated;

drop trigger if exists place_reports_closed_count on public.place_reports;
create trigger place_reports_closed_count
  after insert or update or delete on public.place_reports
  for each row execute function public.place_reports_closed_count_trigger();

create index if not exists place_reports_open_flags_idx
  on public.place_reports (place_id)
  where kind in ('closed', 'no_work') and status = 'open';

create or replace function public.place_work_forbidden(p_laptop jsonb, p_source text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select p_source in ('venue', 'team')
     and p_laptop is not null
     and (select bool_and(p_laptop -> d ->> 'mode' = 'none')
            from unnest(array['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su']) d)
$$;

create or replace function public.review_place(p_place_id uuid, p_decision text, p_website text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_website text := nullif(trim(coalesce(p_website, '')), '');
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
    update public.places
       set laptop_hours = '{"mo":{"mode":"none"},"tu":{"mode":"none"},"we":{"mode":"none"},"th":{"mode":"none"},"fr":{"mode":"none"},"sa":{"mode":"none"},"su":{"mode":"none"}}'::jsonb,
           laptop_source = 'team',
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

revoke all on function public.review_place(uuid, text, text) from public, anon;
grant execute on function public.review_place(uuid, text, text) to authenticated;

-- Backfill the counter, and recompute the score of places that already had a team-sourced "none" every day.
update public.places p
   set closed_report_count = c.n
  from (select place_id, count(distinct user_id)::integer as n
          from public.place_reports
         where kind = 'closed' and status = 'open'
         group by place_id) c
 where p.id = c.place_id and p.closed_report_count is distinct from c.n;

update public.places
   set updated_at = updated_at
 where laptop_source = 'team'
   and public.place_work_forbidden(laptop_hours, laptop_source);
