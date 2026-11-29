-- No CPU-limit failures at six calls a minute; ten clear the worldwide hotel queue overnight.
select cron.unschedule('cosurfing-verify-places');

select cron.schedule(
  'cosurfing-verify-places',
  '* * * * *',
  $$select public.invoke_crawler('verify-places')
     from generate_series(1, 10)
    where exists (
       select 1 from public.discovery_candidates
        where website is not null and next_verify_at <= now()
          and status in ('new', 'insufficient', 'needs_review', 'published', 'no_city')
     )$$
);
