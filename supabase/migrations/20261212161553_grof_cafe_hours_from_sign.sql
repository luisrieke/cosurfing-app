-- Grof Café / Swanbase (Paris 02): hours sign photo reads "Lun-Sam 8h30-17h30, mercredi jusqu'à 15h".
-- The structured schedule already matched; the text still said Saturday 10:30-18:00.
update public.places
   set opening_hours = 'Mo,Tu,Th,Fr,Sa 08:30-17:30; We 08:30-15:00; Su off'
 where id = '92761983-cfe3-4d95-9364-f6cbdf3356b2';
