-- Climbing gyms without a website cannot be read by verify-places. Publish them from the OSM listing
-- when the name or tags clearly describe an indoor hall: crags, quarry sectors, towers and names that
-- are only a generic term ("Rocódromo", "Bouldering", usually a municipal wall) stay out.
create or replace function public.discovery_listed_gym(p_name text, p_tags jsonb)
returns boolean
language sql
immutable
set search_path = public
as $$
  select p_name is not null
     and public.discovery_public_gym(p_name, p_tags)
     and (p_tags ->> 'indoor' = 'yes'
          or p_tags ? 'building'
          or p_name ~* '(kletterhalle|kletterzentrum|kletter(anlage|welt|werk|fabrik|bar)|boulder|\mbloc|climbing ?(gym|centre|center|lounge|hall)|climb(ing)? ?(gym|works|zone|hub|house|factory|lab|base|center|centre)|\mgym\M|salle d.escalade|roc[óo]dromo|palestra|klatresenter|klätterhall|klimhal|klimcentrum|wspinalnia|lezeck|скалодром|クライミング|ボルダリング|클라이밍|클라임|볼더|암장|攀岩|抱石|hapik|arkose|climb up|vertical ?art|block.?out|indoor)')
     and p_name !~* '(sector|secteur|sektor|carri[eè]re|quarry|falaise|crag|rocher|\mvia\M|klettergarten|felsen|parete|falesia|outdoor|\mspot\M|tower|turm|tour d|municipal|pan d.escalade)'
     and btrim(p_name, ' ."''') !~* '^(roc[óo]dromo( de .*)?|bouldering|boulder|climbing( gym| wall| boulder)?|kletterhalle|boulderhalle|indoor|gym|palestra|скалодром|攀岩場|攀岩馆|클라이밍|(umělá )?lezecká stěna)$';
$$;

create or replace function public.discovery_publish_listed_gyms()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_result jsonb;
  n integer := 0;
begin
  for r in
    select id from public.discovery_candidates
     where category = 'active'
       and status = 'unverifiable'
       and website is null
       and public.discovery_listed_gym(name, coalesce(osm_tags, '{}'::jsonb))
     for update skip locked
  loop
    v_result := public.discovery_publish(r.id);
    if v_result ->> 'status' = 'published' then
      update public.discovery_candidates
         set status_reason = 'osm_listing', confidence = 'low'
       where id = r.id;
      n := n + 1;
    end if;
  end loop;
  return n;
end;
$$;

revoke all on function public.discovery_publish_listed_gyms() from public, anon, authenticated;

-- Places published from the listing alone have no pages behind them; the place page says so.
create or replace function public.get_place_evidence(p_place_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'confidence', c.confidence,
    'score', c.evidence_score,
    'verified_at', c.verified_at,
    'source', c.source,
    'listing', c.website is null and c.source = 'osm',
    'unverified', coalesce((c.facts || c.manual_facts) -> 'unverified', '[]'::jsonb),
    'evidence', coalesce((
      select jsonb_agg(jsonb_build_object(
               'signal', e.signal, 'label', g.label, 'kind', g.kind, 'source_kind', e.source_kind,
               'url', e.url, 'snippet', e.snippet
             ) order by g.weight desc, e.signal, e.source_kind)
        from public.discovery_evidence e
        join public.discovery_signals g on g.signal = e.signal
       where e.candidate_id = c.id
    ), '[]'::jsonb)
  )
    from public.discovery_candidates c
    join public.places p on p.id = c.place_id
   where c.place_id = p_place_id
     and c.status = 'published'
     and p.status = 'published'
   order by c.verified_at desc nulls last
   limit 1;
$$;

select public.discovery_publish_listed_gyms();

select cron.schedule(
  'cosurfing-discovery-listed-gyms',
  '30 3 * * *',
  $$select public.discovery_publish_listed_gyms()$$
);
