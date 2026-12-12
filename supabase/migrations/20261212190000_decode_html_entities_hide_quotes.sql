-- Quotes read from venue websites kept HTML entities the crawler did not know ("d&eacute;tente",
-- "&agrave;"), so place pages showed them as written. Decode what is stored; the crawler now decodes
-- every named and numeric entity (supabase/functions/_shared/web.ts).
--
-- The public evidence RPC also stops returning those quotes: the place page shows the signal in our
-- own words with a link to the venue page instead. The quotes stay in discovery_evidence for the
-- admin review queue.

create function pg_temp.decode_html(s text) returns text
language plpgsql immutable as $$
declare
  named constant jsonb := '{
    "nbsp":" ","amp":"&","quot":"\"","apos":"''","lt":"<","gt":">","shy":"","zwj":"","zwnj":"",
    "euro":"€","pound":"£","yen":"¥","cent":"¢","copy":"©","reg":"®","trade":"™","deg":"°","sect":"§","para":"¶",
    "ndash":"–","mdash":"—","lsquo":"‘","rsquo":"’","sbquo":"‚","ldquo":"“","rdquo":"”","bdquo":"„",
    "laquo":"«","raquo":"»","lsaquo":"‹","rsaquo":"›","hellip":"…","bull":"•","middot":"·","acute":"´",
    "iexcl":"¡","iquest":"¿","times":"×","divide":"÷","plusmn":"±","frac12":"½","frac14":"¼","frac34":"¾",
    "sup2":"²","sup3":"³","micro":"µ","ordf":"ª","ordm":"º","larr":"←","rarr":"→","uarr":"↑","darr":"↓",
    "harr":"↔","rArr":"⇒","lArr":"⇐","lowast":"∗","diams":"♦","hearts":"♥","spades":"♠","clubs":"♣","star":"☆",
    "check":"✓","dagger":"†","Dagger":"‡","permil":"‰","prime":"′","Prime":"″","thinsp":" ","ensp":" ","emsp":" ",
    "szlig":"ß","aelig":"æ","AElig":"Æ","oelig":"œ","OElig":"Œ","oslash":"ø","Oslash":"Ø","aring":"å","Aring":"Å",
    "ccedil":"ç","Ccedil":"Ç","eth":"ð","ETH":"Ð","thorn":"þ","THORN":"Þ","scaron":"š","Scaron":"Š","zcaron":"ž",
    "Zcaron":"Ž","yuml":"ÿ","Yuml":"Ÿ"
  }';
  result text := s;
  ref text;
  rep text;
  code bigint;
begin
  if s is null or s !~ '&(#[xX][0-9a-fA-F]+|#[0-9]+|[a-zA-Z][a-zA-Z0-9]{1,8});' then
    return s;
  end if;
  -- Two passes for double-encoded text such as "&amp;eacute;".
  for pass in 1..2 loop
    for ref in
      select distinct m[1] from regexp_matches(result, '&(#[xX][0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-zA-Z][a-zA-Z0-9]{1,8});', 'g') m
    loop
      rep := null;
      if ref ~ '^#[xX]' then
        code := ('x' || lpad(substr(ref, 3), 8, '0'))::bit(32)::bigint;
      elsif ref ~ '^#' then
        code := substr(ref, 2)::bigint;
      else
        code := null;
      end if;
      if code is not null then
        if code between 1 and 1114111 and code not between 55296 and 57343 then
          rep := chr(code::int);
        end if;
      elsif named ? ref then
        rep := named ->> ref;
      elsif ref ~ '^[a-zA-Z](acute|grave|circ|tilde|uml)$' then
        rep := normalize(left(ref, 1) || case substr(ref, 2)
          when 'acute' then U&'\0301' when 'grave' then U&'\0300' when 'circ' then U&'\0302'
          when 'tilde' then U&'\0303' else U&'\0308' end, NFC);
      end if;
      if rep is not null then
        result := replace(result, '&' || ref || ';', rep);
      end if;
    end loop;
  end loop;
  return result;
end;
$$;

update public.discovery_evidence
   set snippet = pg_temp.decode_html(snippet)
 where snippet ~ '&(#[xX][0-9a-fA-F]+|#[0-9]+|[a-zA-Z][a-zA-Z0-9]{1,8});';

update public.discovery_evidence
   set url = replace(url, '&amp;', '&')
 where url like '%&amp;%';

update public.cities
   set cover_attribution = pg_temp.decode_html(cover_attribution)
 where cover_attribution ~ '&(#[0-9]+|[a-zA-Z][a-zA-Z0-9]{1,8});';

alter table public.places disable trigger places_updated_at;

update public.places p
   set web_facts = (
     select jsonb_object_agg(
              f.key,
              case when jsonb_typeof(f.value) = 'object' then
                f.value
                || case when jsonb_typeof(f.value -> 'snippet') = 'string'
                        then jsonb_build_object('snippet', pg_temp.decode_html(f.value ->> 'snippet')) else '{}' end
                || case when jsonb_typeof(f.value -> 'value') = 'string'
                        then jsonb_build_object('value', pg_temp.decode_html(f.value ->> 'value')) else '{}' end
              else f.value end)
       from jsonb_each(p.web_facts) f
   )
 where jsonb_typeof(p.web_facts) = 'object'
   and p.web_facts::text ~ '&(#[xX][0-9a-fA-F]+|#[0-9]+|[a-zA-Z][a-zA-Z0-9]{1,8});';

alter table public.places enable trigger places_updated_at;

create or replace function public.get_place_evidence(p_place_id uuid)
returns jsonb
language sql
stable security definer
set search_path to 'public'
as $function$
  select jsonb_build_object(
    'confidence', c.confidence,
    'score', c.evidence_score,
    'verified_at', c.verified_at,
    'source', c.source,
    'listing', c.website is null and c.source = 'osm',
    'unverified', coalesce((c.facts || c.manual_facts) -> 'unverified', '[]'::jsonb),
    'evidence', coalesce((
      select jsonb_agg(jsonb_build_object(
               'signal', e.signal, 'label', g.label, 'kind', g.kind, 'source_kind', e.source_kind, 'url', e.url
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
$function$;
