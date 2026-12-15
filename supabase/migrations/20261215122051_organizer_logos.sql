-- Organizer pages show the organizer's real logo instead of their initials. Logos are square
-- images in public/organizers/ (served through the Netlify Image CDN like city covers), taken from
-- each organizer's own website on 2026-12-15: the Cactus Coliving cactus mark, the Corners
-- favicon colours with its wordmark, and the round Casa Basilico and Tursi Digital Nomads badges.

alter table public.retreat_organizers
  add column logo_url text check (logo_url is null or logo_url ~ '^(/organizers/[a-z0-9-]+\.(png|jpg|webp)|https://.+)$');

update public.retreat_organizers o
set logo_url = v.logo_url
from (values
  ('cactus-coliving', '/organizers/cactus-coliving.png'),
  ('casa-basilico', '/organizers/casa-basilico.png'),
  ('corners', '/organizers/corners.png'),
  ('tursi-digital-nomads', '/organizers/tursi-digital-nomads.png')
) as v (slug, logo_url)
where o.slug = v.slug;
