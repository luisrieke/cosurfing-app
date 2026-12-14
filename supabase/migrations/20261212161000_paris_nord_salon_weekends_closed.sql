-- Salon Grand Voyageur Paris Nord, checked on site on 2026-12-12: the door sign says Mo-Fr 06:30-21:00
-- and weekends 07:00-20:00, but the reception confirmed it is closed on weekends (and it was closed that Saturday).
update public.places
   set opening_hours = 'Mo-Fr 06:30-21:00',
       description = 'SNCF''s TGV INOUI lounge for frequent and first-class travellers at Gare du Nord, used by travellers heading to Lille and northern France. Hosts serve a hot-drinks corner, water, light snacks (pastries in the morning, fruit in the afternoon), newspapers and fast free Wi-Fi. Closed on weekends and public holidays: the sign on the door still says 07:00-20:00, but the reception confirmed the salon does not open then. Inside Gare du Nord, entered from the station concourse opposite track 14.',
       last_verified_at = date '2026-12-12'
 where slug = 'sncf-salon-grand-voyageur-paris-nord';
