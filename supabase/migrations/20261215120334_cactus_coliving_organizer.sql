-- Cactus Coliving runs three coliving and coworking houses in the Canary Islands: Adeje and Valle
-- San Lorenzo on Tenerife, and San Sebastián on La Gomera (cactuscoliving.com, checked 2026-12-15).
-- Each house page now says who runs it and links to the organizer page with a combined rating.

insert into public.retreat_organizers (slug, name, website, description, email, phone)
values
  ('cactus-coliving', 'Cactus Coliving',
   'https://www.cactuscoliving.com/',
   'Three coliving and coworking houses in the Canary Islands: Adeje and Valle San Lorenzo on Tenerife, and San Sebastián on La Gomera. Weekly programme with family dinners, hikes, workshops and yoga; the Cactus Pass lets you split a stay between Tenerife and La Gomera with long-term discounts of up to 35%.',
   'info@cactuscoliving.com',
   '+34 679 553 608')
on conflict (slug) do update
  set name = excluded.name, website = excluded.website, description = excluded.description,
      email = excluded.email, phone = excluded.phone;

insert into public.retreat_organizer_places (organizer_id, place_id)
select o.id, p.id
from public.retreat_organizers o
join public.places p on p.category = 'coliving' and p.website like 'https://www.cactuscoliving.com/%'
where o.slug = 'cactus-coliving'
on conflict do nothing;
