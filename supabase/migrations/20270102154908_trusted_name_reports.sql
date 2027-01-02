-- A "name" correction can carry the name the member typed in, so admins can rename the place with
-- one tap. Name corrections from admins and local guides apply at once, like their pin corrections:
-- the place gets the new name, name is locked so the OpenStreetMap crawler does not rename it back,
-- and every open name correction on the place, including the new one, is resolved. The slug stays,
-- so links to the place keep working. Idempotent.

alter table public.place_reports
  add column if not exists name text;

alter table public.place_reports drop constraint if exists place_reports_name_check;
alter table public.place_reports
  add constraint place_reports_name_check
  check (name is null or (kind = 'name' and char_length(btrim(name)) between 2 and 120));

create or replace function public.place_reports_trusted_name_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.kind <> 'name' or new.status <> 'open' or new.name is null
     or not public.is_trusted_author(new.user_id) then
    return null;
  end if;

  update public.places
     set name = btrim(new.name),
         locked_fields = locked_fields || array(select f from unnest(array['name']) f where not f = any(locked_fields))
   where id = new.place_id;

  update public.place_reports set status = 'resolved'
   where place_id = new.place_id and status = 'open' and kind = 'name';
  return null;
end;
$$;

revoke all on function public.place_reports_trusted_name_trigger() from public, anon, authenticated;

drop trigger if exists place_reports_trusted_name on public.place_reports;
create trigger place_reports_trusted_name
  after insert on public.place_reports
  for each row execute function public.place_reports_trusted_name_trigger();
