-- A dead or parked website no longer hides a place. Most of these are outdated OpenStreetMap links
-- (renamed councils, chain sites that moved, expired café domains) while the venue still exists,
-- and two thirds of all published places have no website at all. The website is dropped and kept in
-- flagged_website; only user reports of a permanent closure send a place to the review queue.

create or replace function public.flag_bad_website(p_place_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.places
     set flagged_website = coalesce(website, flagged_website),
         website = null,
         web_facts = '{}'::jsonb,
         website_status = case when p_reason = 'website_parked' then 'parked' else 'dead' end
   where id = p_place_id
     and not ('website' = any(locked_fields));
end;
$$;

revoke all on function public.flag_bad_website(uuid, text) from public, anon, authenticated;

-- Publish again every place that was only hidden for its website.
create temporary table republished_cities on commit drop as
  select distinct city_id
    from public.places
   where status = 'needs_review' and review_reason in ('website_dead', 'website_parked');

do $$
begin
  perform set_config('cosurfing.bulk', 'on', true);
  update public.places p
     set status = 'published',
         review_reason = null
   where p.status = 'needs_review'
     and p.review_reason in ('website_dead', 'website_parked')
     and not exists (
       select 1 from public.place_reports r
        where r.place_id = p.id and r.kind = 'closed' and r.status = 'open'
     );
  perform set_config('cosurfing.bulk', 'off', true);
end;
$$;

select public.refresh_city_stats(city_id) from republished_cities where city_id is not null;
