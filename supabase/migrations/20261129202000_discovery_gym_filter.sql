-- Kids' play gyms, standalone climbing towers and mountaineering clubs are tagged sport=climbing in
-- OSM but are not places to drop in and work from.
create or replace function public.discovery_public_gym(p_name text, p_tags jsonb)
returns boolean
language sql
immutable
set search_path = public
as $$
  select coalesce(p_tags ->> 'leisure', '') <> 'sports_hall'
     and coalesce(p_tags ->> 'access', '') not in ('private', 'no', 'members')
     and coalesce(p_name, '') !~* '(gymnase|gymnasium|turnhalle|sporthalle|schulsport|coll[eè]ge|lyc[ée]e|[ée]cole|school|schule|universi|campus|mur d.escalade|structure artificielle|salle de (bloc|difficult)|complexe sportif|centre sportif|polideportivo|pabell[oó]n|palazzetto|\mkid(''|’)?s?\M|kinder|enfants?\M|spectrum|trampolin|play ?centre|spielplatz|kletterturm|kletterwand|club alpin|alpenverein|ε\.?π\.?ο\.?σ|σύλλογος)'
     and coalesce(p_tags ->> 'operator', '') !~* '(mairie|ville d|commune|municipal|city of|stadt |gemeinde|ayuntamiento|comune di|f[ée]d[ée]ration|ffme|school|schule|universi)';
$$;

with gone as (
  update public.discovery_candidates c
     set status = 'rejected', status_reason = 'not_public_gym'
   where c.category = 'active'
     and c.status = 'published'
     and c.source <> 'curated'
     and not public.discovery_public_gym(c.name, coalesce(c.osm_tags, '{}'::jsonb))
  returning c.place_id
)
update public.places p
   set status = 'archived'
  from gone
 where p.id = gone.place_id and p.source = 'discovery';
