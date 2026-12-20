-- enrich-places now also reads monthly desk and office prices (web_facts flex_desk_month,
-- fixed_desk_month, private_office_month), day passes laid out as pricing cards, and email
-- addresses from imprint pages. Read every coworking website again; failed ones get another try.
update public.places
   set web_crawl_status = 'pending'
 where category = 'coworking'
   and status = 'published'
   and website is not null
   and web_crawl_status in ('done', 'failed');
