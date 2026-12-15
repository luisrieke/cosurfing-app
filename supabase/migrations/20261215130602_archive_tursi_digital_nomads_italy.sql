-- "Tursi Digital Nomads Italy" was an early import of the organizer itself, geocoded to the whole
-- country (address "Italy"), with no reviews, photos or favorites. Tursi Digital Nomads has no
-- year-round venue: its pop-ups run in Tursi, Matera and Parga, which have their own pop-up-only
-- places, so this row is only a stray pin.
update public.places
   set status = 'archived'
 where slug = 'tursi-digital-nomads-italy-coliving'
   and status <> 'archived'
   and review_count = 0
   and not exists (select 1 from public.place_photos ph where ph.place_id = places.id);

delete from public.retreat_organizer_places rop
 using public.places p
 where p.id = rop.place_id
   and p.slug = 'tursi-digital-nomads-italy-coliving'
   and p.status = 'archived';
