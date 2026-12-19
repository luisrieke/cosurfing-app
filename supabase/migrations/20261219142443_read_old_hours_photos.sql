-- One-off: reads the approved hours sign photos uploaded before photo reading existed.
-- retry_hours_photo_reads skips photos from before 2026-12-12, so these are requested once here.
select public.request_hours_photo_read(m.id)
  from public.place_menus m
 where m.kind = 'hours'
   and m.status = 'approved'
   and m.created_at < '2026-12-12 16:00+00'
   and not exists (select 1 from public.hours_photo_reads r where r.menu_id = m.id);
