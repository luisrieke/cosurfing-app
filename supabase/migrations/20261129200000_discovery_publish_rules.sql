-- Publishing rules for running the discovery pipeline worldwide.
--
-- Climbing and bouldering gyms: every gym open to the public is a place to work between sessions,
-- so it is published once its own website could be read, whatever the site says about coworking.
-- School, municipal and club walls (gymnase, collège, sports_hall, operated by a town or a
-- federation) are left out. A "members only" coworking area does not hold a gym back; the place
-- page says so.
--
-- Hotels and hostels: published only when there is good reason to expect a lobby you can work
-- from: their own site describes a lobby lounge, lounge or common room and Wi-Fi, or the hotel
-- belongs to a brand known for laptop-friendly lobbies.
--
-- Auto-publish is turned on; the admin queue keeps candidates the rules do not cover.

insert into public.discovery_signals (signal, kind, weight, label) values
  ('lobby_workspace', 'work', 0.4, 'A lobby lounge or common room to sit and work in')
on conflict (signal) do update set kind = excluded.kind, weight = excluded.weight, label = excluded.label;

create or replace function public.discovery_public_gym(p_name text, p_tags jsonb)
returns boolean
language sql
immutable
set search_path = public
as $$
  select coalesce(p_tags ->> 'leisure', '') <> 'sports_hall'
     and coalesce(p_tags ->> 'access', '') not in ('private', 'no', 'members')
     and coalesce(p_name, '') !~* '(gymnase|gymnasium|turnhalle|sporthalle|schulsport|coll[eè]ge|lyc[ée]e|[ée]cole|school|schule|universi|campus|mur d.escalade|structure artificielle|salle de (bloc|difficult)|complexe sportif|centre sportif|polideportivo|pabell[oó]n|palazzetto)'
     and coalesce(p_tags ->> 'operator', '') !~* '(mairie|ville d|commune|municipal|city of|stadt |gemeinde|ayuntamiento|comune di|f[ée]d[ée]ration|ffme|school|schule|universi)';
$$;

create or replace function public.discovery_lobby_brand(p_name text, p_tags jsonb)
returns boolean
language sql
immutable
set search_path = public
as $$
  select concat_ws(' ', p_name, p_tags ->> 'brand', p_tags ->> 'operator')
           ~* '(citizen ?m\M|hoxton|ace hotel|mama shelter|25 ?hours|\mmoxy\M|\mgenerator\M|\mselina\M|social hub|student hotel|\mzoku\M|jo ?& ?joe|\mkex hostel|freehand|motel one|wombat|yotel|\mnhow\M|\mtribe hotel)'
      or coalesce(p_tags ->> 'brand', '') ~* '^(ruby|tribe)\M';
$$;

create or replace function public.discovery_assess(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with s as (select * from public.discovery_settings),
  c as (select * from public.discovery_candidates where id = p_id),
  ev as (
    select distinct on (e.signal) e.signal, g.kind, g.weight, e.source_kind
      from public.discovery_evidence e
      join public.discovery_signals g on g.signal = e.signal
     where e.candidate_id = p_id
     order by e.signal, (e.source_kind in ('manual', 'website')) desc
  ),
  agg as (
    select greatest(coalesce(sum(ev.weight) filter (where ev.kind <> 'blocker'), 0), 0) as score,
           coalesce(bool_or(ev.kind = 'blocker'), false) as blocked,
           coalesce(bool_or(ev.kind = 'penalty'), false) as penalized,
           coalesce(bool_or(ev.kind = 'work' and ev.source_kind in ('website', 'manual', 'review')), false) as work,
           coalesce(bool_or(ev.source_kind in ('website', 'manual')), false) as official,
           coalesce(bool_or(ev.signal = 'wifi'), false) as wifi,
           coalesce(bool_or(ev.signal in ('lobby_workspace', 'coworking_space', 'laptop_friendly')
                            and ev.source_kind in ('website', 'manual', 'review')), false) as lobby
      from ev
  ),
  r as (
    select agg.*, s.publish_threshold, s.review_threshold,
           (c.category = 'active' and c.kind in ('climbing_gym', 'bouldering_gym')
             and c.website is not null and (c.verified_at is not null or c.source = 'curated')
             and public.discovery_public_gym(c.name, coalesce(c.osm_tags, '{}'::jsonb))) as gym_rule,
           (c.category = 'hotel' and c.website is not null and c.verified_at is not null
             and not agg.penalized
             and ((agg.lobby and agg.wifi) or public.discovery_lobby_brand(c.name, coalesce(c.osm_tags, '{}'::jsonb)))) as hotel_rule
      from agg, s, c
  )
  select jsonb_build_object(
    'score', round(r.score, 2),
    'work', r.work,
    'rule', case when r.gym_rule then 'public_climbing_gym' when r.hotel_rule then 'hotel_lobby' end,
    'confidence', case
      when r.blocked then 'none'
      when r.work and r.official and not r.penalized and r.score >= r.publish_threshold then 'high'
      when r.work and r.score >= r.review_threshold then 'medium'
      when r.score > 0 or r.gym_rule or r.hotel_rule then 'low'
      else 'none' end,
    'verdict', case
      when r.blocked then 'rejected'
      when r.work and r.official and not r.penalized and r.score >= r.publish_threshold then 'publish'
      when r.gym_rule or r.hotel_rule then 'publish'
      when r.work and r.score >= r.review_threshold then 'needs_review'
      else 'insufficient' end
  )
  from r;
$$;

revoke all on function public.discovery_assess(uuid) from public, anon, authenticated;
revoke all on function public.discovery_public_gym(text, jsonb) from public, anon, authenticated;
revoke all on function public.discovery_lobby_brand(text, jsonb) from public, anon, authenticated;

update public.discovery_settings set auto_publish = true, updated_at = now();

-- Worldwide runs: scan and read every minute, with two website readers in parallel (candidates are
-- claimed with skip locked, so they never read the same site twice).
select cron.unschedule(jobname)
  from cron.job
 where jobname in ('cosurfing-discover-places', 'cosurfing-verify-places', 'cosurfing-verify-places-2');

select cron.schedule(
  'cosurfing-discover-places',
  '* * * * *',
  $$select public.invoke_crawler('discover-places')
     where exists (select 1 from public.discovery_tiles where status = 'queued' and run_after <= now())$$
);
select cron.schedule(
  'cosurfing-verify-places',
  '* * * * *',
  $$select public.invoke_crawler('verify-places')
     from generate_series(1, 2)
    where exists (
       select 1 from public.discovery_candidates
        where website is not null and next_verify_at <= now()
          and status in ('new', 'insufficient', 'needs_review', 'published', 'no_city')
     )$$
);
