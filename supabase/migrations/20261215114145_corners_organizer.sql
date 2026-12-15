-- Corners runs eight coliving houses in Brussels (corners.co, checked 2026-12-15). Each house page
-- now says who runs it and links to the organizer page, which lists every house with a combined
-- rating. Organizers without retreats are fine: the page then only shows their places.

insert into public.retreat_organizers (slug, name, website, description)
values
  ('corners', 'Corners',
   'https://www.corners.co/',
   'Coliving houses across Brussels (Forest, Saint-Gilles, Schaerbeek and the City of Brussels) with 10 to 14 furnished rooms each, every one with its own shower. One monthly rent covers utilities, internet and weekly cleaning; stays start at 6 months and run up to 3 years.')
on conflict (slug) do update
  set name = excluded.name, website = excluded.website, description = excluded.description;

insert into public.retreat_organizer_places (organizer_id, place_id)
select o.id, p.id
from public.retreat_organizers o
join public.places p on p.category = 'coliving' and p.website like 'https://www.corners.co/housing/%'
where o.slug = 'corners'
on conflict do nothing;
