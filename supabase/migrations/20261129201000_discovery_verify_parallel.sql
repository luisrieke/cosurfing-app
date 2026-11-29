-- verify-places reads at most 12 sites per call to stay within the edge CPU budget; six calls a
-- minute keep the worldwide queue moving (about 70 sites a minute).
select cron.unschedule('cosurfing-verify-places');

select cron.schedule(
  'cosurfing-verify-places',
  '* * * * *',
  $$select public.invoke_crawler('verify-places')
     from generate_series(1, 6)
    where exists (
       select 1 from public.discovery_candidates
        where website is not null and next_verify_at <= now()
          and status in ('new', 'insufficient', 'needs_review', 'published', 'no_city')
     )$$
);
