-- The first hotel run counted any "라운지" (lounge), including restaurants and guests-only lounges,
-- as a workable lobby. After re-reading with the stricter matcher, take down discovered hotels that
-- no longer qualify (published places otherwise stay up when evidence weakens).
delete from public.discovery_evidence e
 using public.discovery_candidates c
 where e.candidate_id = c.id
   and c.category = 'hotel'
   and e.signal = 'lobby_workspace'
   and ((e.snippet ~ '라운지' and e.snippet !~ '(로비|공용) ?라운지')
     or e.snippet ~* '(executive|club (lounge|floor|level)|exclusive|guests? only|members? only|vip|r[ée]serv[ée]e? aux|uniquement|nur f[üu]r|투숙객 전용|전용 라운지|宿泊者専用|行政)');

with gone as (
  update public.discovery_candidates c
     set status = 'insufficient', status_reason = 'no_lobby_evidence', reviewed_at = null
   where c.category = 'hotel'
     and c.status = 'published'
     and c.source = 'osm'
     and public.discovery_assess(c.id) ->> 'verdict' <> 'publish'
  returning c.place_id
)
update public.places p
   set status = 'archived'
  from gone
 where p.id = gone.place_id and p.source = 'discovery';
