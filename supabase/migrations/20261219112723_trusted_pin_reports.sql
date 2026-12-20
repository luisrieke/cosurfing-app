-- "Pin on the map" corrections from admins and local guides apply at once, like their no-work
-- reports: the place moves to the position they put the pin on, lat and lng are locked so the
-- OpenStreetMap crawler does not move it back, and every open pin correction on the place,
-- including the new one, is resolved. Corrections from other members still wait for an admin.
-- Idempotent.

create or replace function public.place_reports_trusted_pin_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.kind <> 'location' or new.status <> 'open' or new.lat is null or new.lng is null
     or not public.is_trusted_author(new.user_id) then
    return null;
  end if;

  update public.places
     set lat = new.lat,
         lng = new.lng,
         locked_fields = locked_fields || array(select f from unnest(array['lat', 'lng']) f where not f = any(locked_fields))
   where id = new.place_id;

  update public.place_reports set status = 'resolved'
   where place_id = new.place_id and status = 'open' and kind = 'location';
  return null;
end;
$$;

revoke all on function public.place_reports_trusted_pin_trigger() from public, anon, authenticated;

drop trigger if exists place_reports_trusted_pin on public.place_reports;
create trigger place_reports_trusted_pin
  after insert on public.place_reports
  for each row execute function public.place_reports_trusted_pin_trigger();

-- Open pin corrections that admins and local guides already sent go live now, newest first per place.
do $$
declare
  r record;
begin
  for r in
    select distinct on (pr.place_id) pr.place_id, pr.lat, pr.lng
      from public.place_reports pr
     where pr.kind = 'location' and pr.status = 'open' and pr.lat is not null and pr.lng is not null
       and public.is_trusted_author(pr.user_id)
     order by pr.place_id, pr.created_at desc
  loop
    update public.places
       set lat = r.lat,
           lng = r.lng,
           locked_fields = locked_fields || array(select f from unnest(array['lat', 'lng']) f where not f = any(locked_fields))
     where id = r.place_id;
    update public.place_reports set status = 'resolved'
     where place_id = r.place_id and status = 'open' and kind = 'location';
  end loop;
end $$;
