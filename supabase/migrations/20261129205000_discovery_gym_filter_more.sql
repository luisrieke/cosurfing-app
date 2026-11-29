-- More school, university, municipal and club walls, in the languages where they showed up.
create or replace function public.discovery_public_gym(p_name text, p_tags jsonb)
returns boolean
language sql
immutable
set search_path = public
as $$
  select coalesce(p_tags ->> 'leisure', '') <> 'sports_hall'
     and coalesce(p_tags ->> 'access', '') not in ('private', 'no', 'members')
     and coalesce(p_name, '') !~* '(gymnase|gymnasium|turnhalle|sporthalle|schulsport|coll[eè]ge|lyc[ée]e|[ée]cole|school|schule|universi|campus|mur d.escalade|structure artificielle|salle de (bloc|difficult)|complexe sportif|centre sportif|polideportivo|pabell[oó]n|palazzetto|\mkid(''|’)?s?\M|kinder|enfants?\M|spectrum|trampolin|play ?centre|spielplatz|kletterturm|kletterwand|club alpin|alpenverein|ε\.?π\.?ο\.?σ|σύλλογος|comunale|municipal|comunal\M|大学|大學|学校|學校|中学|小学|高校|대학교|학교)'
     and coalesce(p_tags ->> 'operator', '') !~* '(mairie|ville d|commune|municipal|city of|stadt |gemeinde|ayuntamiento|comune di|f[ée]d[ée]ration|ffme|school|schule|universi)';
$$;

-- Without a website nothing shows the wall is open to the public, so club walls stay out too.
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
          or p_name ~* '(kletterhalle|kletterzentrum|kletter(anlage|welt|werk|fabrik|bar)|boulder|\mbloc|climbing ?(gym|centre|center|lounge|hall)|climb(ing)? ?(gym|works|zone|hub|house|factory|lab|base|center|centre)|\mgym\M|salle d.escalade|roc[óo]dromo|palestra (di |d.)?(arrampicata|boulder)|klatresenter|klätterhall|klimhal|klimcentrum|wspinalnia|lezeck|скалодром|クライミング|ボルダリング|클라이밍|클라임|볼더|암장|攀岩|抱石|hapik|arkose|climb up|vertical ?art|block.?out|indoor)')
     and p_name !~* '(sector|secteur|sektor|carri[eè]re|quarry|falaise|crag|rocher|\mvia\M|klettergarten|felsen|parete|falesia|outdoor|\mspot\M|tower|turm|tour d|municipal|pan d.escalade|palestra di roccia|placca|club|verein|\mcai\M|\msac\M|\mdav\M|\maav\M)'
     and btrim(p_name, ' ."''') !~* '^(roc[óo]dromo( de .*)?|bouldering|boulder|climbing( gym| wall| boulder)?|kletterhalle|boulderhalle|indoor|gym|palestra|скалодром|攀岩場|攀岩馆|클라이밍|(umělá )?lezecká stěna)$';
$$;

with gone as (
  update public.discovery_candidates c
     set status = case when c.website is null then 'unverifiable' else 'rejected' end,
         status_reason = 'not_public_gym'
   where c.category = 'active'
     and c.status = 'published'
     and c.source = 'osm'
     and (not public.discovery_public_gym(c.name, coalesce(c.osm_tags, '{}'::jsonb))
          or (c.website is null and not public.discovery_listed_gym(c.name, coalesce(c.osm_tags, '{}'::jsonb))))
  returning c.place_id
)
update public.places p
   set status = 'archived'
  from gone
 where p.id = gone.place_id and p.source = 'discovery';

-- Gyms are few and mostly publishable; read them before the long hotel queue.
create or replace function public.claim_discovery_candidates(p_limit integer default 10)
returns table (id uuid, category text, name text, website text, content_hash text, country_code text)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
    with picked as (
      select c.id from public.discovery_candidates c
       where c.website is not null
         and c.next_verify_at <= now()
         and (c.verifying_until is null or c.verifying_until < now())
         and c.status in ('new', 'insufficient', 'needs_review', 'published', 'no_city')
       -- New candidates near a Cosurfing city first: those can be published.
       order by (c.status = 'new') desc, (c.city_id is not null) desc, (c.category = 'active') desc, c.next_verify_at asc
       limit least(greatest(p_limit, 1), 50)
       for update skip locked
    )
    update public.discovery_candidates c
       set verifying_until = now() + interval '10 minutes'
      from picked
     where c.id = picked.id
    returning c.id, c.category, c.name, c.website, c.content_hash, c.country_code;
end;
$$;
