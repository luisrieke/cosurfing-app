-- The DB Lounge and transit workspace imports (scripts/import-db-lounges.mjs,
-- scripts/import-transit-workspaces.mjs) stored the hours they researched on operator websites as
-- hours_source 'venue'. 'venue' means entered by a claimed venue and is never replaced, so member
-- corrections of these hours were saved but never shown. Clearing the source re-derives the hours
-- from the listing text, or from member answers where there are any. Laptop policies stay 'venue'.
update public.places p
   set hours_source = null
 where p.hours_source = 'venue'
   and 'access_note' = any(p.locked_fields)
   and 'laptop_hours' = any(p.locked_fields)
   and not exists (select 1 from public.place_owners o where o.place_id = p.id);
