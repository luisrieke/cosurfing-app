-- A candidate with "members only" evidence never publishes by itself: chains often describe their
-- coworking for the whole network, while one location is for members only (Climbing District
-- Annette K.). Such candidates go to the admin review queue instead.

create or replace function public.discovery_assess(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with s as (select * from public.discovery_settings),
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
           coalesce(bool_or(ev.source_kind in ('website', 'manual')), false) as official
      from ev
  )
  select jsonb_build_object(
    'score', round(agg.score, 2),
    'work', agg.work,
    'confidence', case
      when agg.blocked then 'none'
      when agg.work and agg.official and not agg.penalized and agg.score >= s.publish_threshold then 'high'
      when agg.work and agg.score >= s.review_threshold then 'medium'
      when agg.score > 0 then 'low'
      else 'none' end,
    'verdict', case
      when agg.blocked then 'rejected'
      when agg.work and agg.official and not agg.penalized and agg.score >= s.publish_threshold then 'publish'
      when agg.work and agg.score >= s.review_threshold then 'needs_review'
      else 'insufficient' end
  )
  from agg, s;
$$;

revoke all on function public.discovery_assess(uuid) from public, anon, authenticated;
