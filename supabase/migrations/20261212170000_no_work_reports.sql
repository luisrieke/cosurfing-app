-- Any signed-in member can say "you cannot work here" from the place page, with one tap and a reason:
-- 'not_allowed' (staff, a sign or the menu says no laptops) or 'unsuitable' (no seats or tables,
-- far too loud, no power…). Reports land in Admin → Reports like every correction.
-- Once two different members have an open report, places.no_work_flag is set and the place page
-- shows a warning: 'not_allowed' when two of them say laptops are not allowed, otherwise
-- 'unsuitable'. Resolving the reports clears the flag again. A venue-stated "no laptops" policy
-- (workForbidden in src/lib/hours.ts) stays separate and is still set by admins.
-- Idempotent.

alter table public.place_reports drop constraint if exists place_reports_kind_check;
alter table public.place_reports
  add constraint place_reports_kind_check
  check (kind in ('other', 'closed', 'name', 'address', 'location', 'hours', 'contact', 'no_work'));

alter table public.place_reports add column if not exists reason text;
alter table public.place_reports drop constraint if exists place_reports_reason_check;
alter table public.place_reports
  add constraint place_reports_reason_check
  check (reason is null or reason in ('not_allowed', 'unsuitable'));
alter table public.place_reports drop constraint if exists place_reports_no_work_reason;
alter table public.place_reports
  add constraint place_reports_no_work_reason
  check ((kind = 'no_work') = (reason is not null));

create unique index if not exists place_reports_one_no_work_per_user
  on public.place_reports (place_id, user_id) where kind = 'no_work' and status = 'open';

alter table public.places add column if not exists no_work_flag text;
alter table public.places drop constraint if exists places_no_work_flag_check;
alter table public.places
  add constraint places_no_work_flag_check
  check (no_work_flag is null or no_work_flag in ('not_allowed', 'unsuitable'));

create or replace function public.refresh_place_no_work_flag(p_place uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_allowed integer;
  v_total integer;
  v_flag text;
begin
  select count(distinct user_id) filter (where reason = 'not_allowed'), count(distinct user_id)
    into v_allowed, v_total
    from public.place_reports
   where place_id = p_place and kind = 'no_work' and status = 'open';
  v_flag := case when v_allowed >= 2 then 'not_allowed' when v_total >= 2 then 'unsuitable' end;
  update public.places set no_work_flag = v_flag
   where id = p_place and no_work_flag is distinct from v_flag;
end;
$$;

revoke all on function public.refresh_place_no_work_flag(uuid) from public, anon, authenticated;

create or replace function public.place_reports_no_work_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op <> 'INSERT' and old.kind = 'no_work' then
    perform public.refresh_place_no_work_flag(old.place_id);
  end if;
  if tg_op <> 'DELETE' and new.kind = 'no_work'
     and (tg_op = 'INSERT' or new.place_id is distinct from old.place_id or old.kind <> 'no_work') then
    perform public.refresh_place_no_work_flag(new.place_id);
  end if;
  return null;
end;
$$;

revoke all on function public.place_reports_no_work_trigger() from public, anon, authenticated;

drop trigger if exists place_reports_no_work on public.place_reports;
create trigger place_reports_no_work
  after insert or update or delete on public.place_reports
  for each row execute function public.place_reports_no_work_trigger();
