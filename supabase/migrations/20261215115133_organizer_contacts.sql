-- Organizer pages become a small profile: how to reach the organizer and where their office is.
-- These are the organizer's own published business contacts, so they are public like the rest of
-- the row (place contacts stay member-only). Social columns hold handles or page paths, not URLs.

alter table public.retreat_organizers
  add column email text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  add column phone text check (phone is null or char_length(phone) <= 40),
  add column address text check (address is null or char_length(address) <= 300),
  add column instagram text check (instagram is null or instagram ~ '^[A-Za-z0-9._]{1,30}$'),
  add column facebook text check (facebook is null or facebook ~ '^[A-Za-z0-9.\-]{1,100}$'),
  add column linkedin text check (linkedin is null or linkedin ~ '^[A-Za-z0-9\-_]{1,100}$');

-- corners.co/contact and the site footer, checked 2026-12-15.
update public.retreat_organizers
set email = 'info@corners.co',
    address = 'Chaussée d''Alsemberg 842, 1180 Uccle, Brussels',
    instagram = 'corners_coliving',
    facebook = 'corners.coliving',
    linkedin = 'corners-coliving'
where slug = 'corners';
