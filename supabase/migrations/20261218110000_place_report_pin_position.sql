-- A "pin on the map" correction can carry the position the member moved the pin to, so admins
-- can move the place's pin there with one tap instead of guessing from a text description.

alter table public.place_reports
  add column if not exists lat double precision,
  add column if not exists lng double precision;

alter table public.place_reports drop constraint if exists place_reports_position_check;
alter table public.place_reports
  add constraint place_reports_position_check
  check (
    (lat is null and lng is null)
    or (kind = 'location' and lat is not null and lng is not null
        and lat between -90 and 90 and lng between -180 and 180)
  );
