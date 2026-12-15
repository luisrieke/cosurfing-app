-- Retreats belong to a lasting place. A retreat can now point at the place it happens in (a
-- coliving that hosts it, or a spot that only opens for retreats), so recurring dates in the same
-- spot share one pin, one page, its reviews and photos, instead of a new map entry per date.
--
-- places.retreats_only marks places that only open for retreats: the map draws them grey while no
-- retreat is planned there soon, but they stay on the map with everything people wrote about them.

alter table public.retreats
  add column place_id uuid references public.places (id) on delete set null;

create index retreats_place_id_idx on public.retreats (place_id) where place_id is not null;

alter table public.places
  add column retreats_only boolean not null default false;

create index places_retreats_only_idx on public.places (id) where retreats_only;

-- The Tursi Digital Nomads retreats happen in the colivings already on the map.
update public.retreats r
set place_id = p.id, lat = p.lat, lng = p.lng
from public.places p
where p.slug = case r.location_name
    when 'Parga, Greece' then 'coliving-parga-tursi-digital-nomads'
    when 'Matera, Italy' then 'coliving-matera-tursi-digital-nomads'
    when 'Tursi, Italy' then 'tursi-digital-nomads-coliving'
  end
  and r.organizer = 'Tursi Digital Nomads';

update public.places
set retreats_only = true
where slug in ('coliving-parga-tursi-digital-nomads', 'coliving-matera-tursi-digital-nomads', 'tursi-digital-nomads-coliving');
