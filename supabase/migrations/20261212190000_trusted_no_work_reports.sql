-- "You can't work here" reports from admins and local guides apply at once, like photos and
-- suggestions from them: the place gets the same result as the admin decision 'no_work' on
-- /admin/verify (laptop hours "none" every day from the team, locked, with the reporter's reason)
-- and every open no-work report on the place, including the new one, is resolved. Reports from
-- other members still wait for an admin as before.
-- Idempotent.

alter table public.places add column if not exists no_work_reason text;

create or replace function public.place_reports_trusted_no_work_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.kind <> 'no_work' or new.status <> 'open' or not public.is_trusted_author(new.user_id) then
    return null;
  end if;

  update public.places
     set laptop_hours = '{"mo":{"mode":"none"},"tu":{"mode":"none"},"we":{"mode":"none"},"th":{"mode":"none"},"fr":{"mode":"none"},"sa":{"mode":"none"},"su":{"mode":"none"}}'::jsonb,
         laptop_source = 'team',
         no_work_reason = new.reason,
         last_verified_at = current_date,
         locked_fields = case
           when 'laptop_hours' = any(locked_fields) then locked_fields
           else array_append(locked_fields, 'laptop_hours') end
   where id = new.place_id;

  update public.place_reports set status = 'resolved'
   where place_id = new.place_id and status = 'open' and kind = 'no_work';
  return null;
end;
$$;

revoke all on function public.place_reports_trusted_no_work_trigger() from public, anon, authenticated;

drop trigger if exists place_reports_trusted_no_work on public.place_reports;
create trigger place_reports_trusted_no_work
  after insert on public.place_reports
  for each row execute function public.place_reports_trusted_no_work_trigger();

-- Open no-work reports that admins and local guides already sent go live now, newest first per place.
do $$
declare
  r record;
begin
  for r in
    select distinct on (pr.place_id) pr.place_id, pr.reason
      from public.place_reports pr
     where pr.kind = 'no_work' and pr.status = 'open' and public.is_trusted_author(pr.user_id)
     order by pr.place_id, pr.created_at desc
  loop
    update public.places
       set laptop_hours = '{"mo":{"mode":"none"},"tu":{"mode":"none"},"we":{"mode":"none"},"th":{"mode":"none"},"fr":{"mode":"none"},"sa":{"mode":"none"},"su":{"mode":"none"}}'::jsonb,
           laptop_source = 'team',
           no_work_reason = r.reason,
           last_verified_at = current_date,
           locked_fields = case
             when 'laptop_hours' = any(locked_fields) then locked_fields
             else array_append(locked_fields, 'laptop_hours') end
     where id = r.place_id;
    update public.place_reports set status = 'resolved'
     where place_id = r.place_id and status = 'open' and kind = 'no_work';
  end loop;
end $$;
