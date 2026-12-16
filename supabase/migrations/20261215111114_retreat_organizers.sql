-- Retreat organizers get their own page: who runs a retreat, their website, what else they have
-- coming up, and the year-round colivings they run (Casa Basilico runs Banana House in Madeira
-- next to its travelling chapters). retreats.organizer (free text) stays for now so app builds
-- that still read it keep working; organizer_id is the source of truth from here on.

create table public.retreat_organizers (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 80),
  name text not null check (char_length(name) between 1 and 160),
  website text check (website is null or website ~* '^https?://'),
  description text check (description is null or char_length(description) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index retreat_organizers_name_idx on public.retreat_organizers (lower(name));

create trigger retreat_organizers_updated_at
  before update on public.retreat_organizers
  for each row execute function public.set_updated_at();

alter table public.retreat_organizers enable row level security;

create policy "anyone reads retreat organizers" on public.retreat_organizers
  for select to anon, authenticated
  using (true);

create policy "admins manage retreat organizers" on public.retreat_organizers
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

grant select on public.retreat_organizers to anon, authenticated;
grant insert, update, delete on public.retreat_organizers to authenticated;

-- Places (colivings) an organizer runs all year, listed on the organizer page.
create table public.retreat_organizer_places (
  organizer_id uuid not null references public.retreat_organizers (id) on delete cascade,
  place_id uuid not null references public.places (id) on delete cascade,
  primary key (organizer_id, place_id)
);

create index retreat_organizer_places_place_idx on public.retreat_organizer_places (place_id);

alter table public.retreat_organizer_places enable row level security;

create policy "anyone reads retreat organizer places" on public.retreat_organizer_places
  for select to anon, authenticated
  using (true);

create policy "admins manage retreat organizer places" on public.retreat_organizer_places
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

grant select on public.retreat_organizer_places to anon, authenticated;
grant insert, update, delete on public.retreat_organizer_places to authenticated;

alter table public.retreats
  add column organizer_id uuid references public.retreat_organizers (id) on delete set null;

create index retreats_organizer_idx on public.retreats (organizer_id) where published;

insert into public.retreat_organizers (slug, name)
select distinct on (lower(trim(organizer)))
  trim(both '-' from regexp_replace(lower(trim(organizer)), '[^a-z0-9]+', '-', 'g')),
  trim(organizer)
from public.retreats
where organizer is not null and trim(organizer) <> '';

update public.retreats r
set organizer_id = o.id
from public.retreat_organizers o
where lower(trim(r.organizer)) = lower(o.name);
