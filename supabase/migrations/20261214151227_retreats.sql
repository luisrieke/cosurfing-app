-- Retreats: time-limited events for remote workers and digital nomads (coworking/coliving
-- retreats, surf-and-work weeks, nomad camps). Unlike places they have no ratings or opening
-- hours, only a date range. They show on the map from their announcement until ends_on and then
-- disappear on their own: visitors can only read retreats that have not ended, so nothing has to
-- be cleaned up by hand. Admins still see past ones in /admin/retreats.

create table public.retreats (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 160),
  organizer text check (organizer is null or char_length(organizer) <= 160),
  description text check (description is null or char_length(description) <= 2000),
  -- Shown on the map card, e.g. "Ericeira, Portugal".
  location_name text not null check (char_length(location_name) between 1 and 160),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  starts_on date not null,
  ends_on date not null,
  -- Where to read more or book.
  url text check (url is null or url ~* '^https?://'),
  -- Where we learned about it (an Instagram post, a newsletter), for admins.
  source_url text check (source_url is null or source_url ~* '^https?://'),
  price_note text check (price_note is null or char_length(price_note) <= 160),
  published boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint retreats_dates_check check (ends_on >= starts_on),
  -- A retreat is an event, not a place: a year-long entry would never leave the map.
  constraint retreats_length_check check (ends_on - starts_on <= 120)
);

create index retreats_ends_on_idx on public.retreats (ends_on) where published;

create trigger retreats_updated_at
  before update on public.retreats
  for each row execute function public.set_updated_at();

alter table public.retreats enable row level security;

-- One day of slack so a retreat ending "today" somewhere west of UTC is still shown there.
create policy "anyone reads current retreats" on public.retreats
  for select to anon, authenticated
  using (published and ends_on >= current_date - 1);

create policy "admins manage retreats" on public.retreats
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

grant select on public.retreats to anon, authenticated;
grant insert, update, delete on public.retreats to authenticated;
