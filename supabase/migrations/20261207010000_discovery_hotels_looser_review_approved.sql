-- Hotels and hostels: a lobby lounge or common room described on the hotel's own site is enough on its
-- own (Wi-Fi no longer has to be mentioned as well), and so is a site saying laptops or remote workers
-- are welcome, that there is a coworking area, or that you can work there without booking a room.
-- "Only for guests or members" still holds a hotel back; Wi-Fi with seats or sockets alone does not
-- publish a hotel.
--
-- The 23 candidates waiting for review are approved.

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
           coalesce(bool_or(ev.signal in ('lobby_workspace', 'coworking_space', 'laptop_friendly', 'work_without_membership')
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
             and (agg.lobby or public.discovery_lobby_brand(c.name, coalesce(c.osm_tags, '{}'::jsonb)))) as hotel_rule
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

create temporary table touched_cities (city_id uuid) on commit drop;

do $$
declare
  r record;
  v jsonb;
begin
  perform set_config('cosurfing.bulk', 'on', true);

  for r in
    select c.id from public.discovery_candidates c
     where c.status = 'needs_review'
  loop
    v := public.discovery_publish(r.id);
    update public.discovery_candidates set reviewed_at = now() where id = r.id and status = 'published';
    insert into touched_cities select city_id from public.discovery_candidates where id = r.id;
  end loop;

  for r in
    select c.id from public.discovery_candidates c
     where c.category = 'hotel' and c.status = 'insufficient'
       and exists (
         select 1 from public.discovery_evidence e
          where e.candidate_id = c.id
            and e.signal in ('lobby_workspace', 'coworking_space', 'laptop_friendly', 'work_without_membership')
       )
  loop
    v := public.discovery_apply(r.id, false);
    if v ->> 'status' = 'published' then
      insert into touched_cities select city_id from public.discovery_candidates where id = r.id;
    end if;
  end loop;

  perform set_config('cosurfing.bulk', 'off', true);
end;
$$;

select public.refresh_city_stats(city_id) from (select distinct city_id from touched_cities where city_id is not null) t;
