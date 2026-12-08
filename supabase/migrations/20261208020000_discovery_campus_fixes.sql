-- Campus discovery fixes after the first worldwide run:
-- 1. Names with "univers…" also match public libraries ("University Place Public Library",
--    "Bibliothèque municipale de la Cité universitaire") and stacks ("… Research Annexe"). Those are
--    not campus places to work: they are neither published nor labelled as university libraries.
-- 2. A library place adopted by a campus candidate kept the "open" default from the crawler even
--    when the library's own pages say nothing about visitors. It becomes "unknown" instead, so the
--    page tells people to check before they go.

create or replace function public.discovery_campus_name_ok(p_name text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select p_name is not null
     and p_name !~* '(public library|city library|county library|municipal|community library|stadtbibliothek|stadtb[üu]cherei|gemeindebibliothek|gemeindeb[üu]cherei|[öo]ffentliche bibliothek|biblioth[eè]que (municipale|publique|d[ée]partementale)|m[ée]diath[eè]que|biblioteca (municipal|p[úu]blica|comunale|civica)|openbare bibliotheek|biblioteka publiczna|annex|depot|depository|storage|archive|archiv\M|magazin|speicher|school library|\mschulbibliothek|kindergarten|primary|elementary|high school|secondary school)'
     -- State and national libraries count only when they are also the university library
     -- ("Staats- und Universitätsbibliothek", "National and University Library").
     and (p_name !~* '(national library|state library|regional library|landesbibliothek|kreisbibliothek|staatsbibliothek|biblioteca (nacional|nazionale|regional))'
          or p_name ~* '(univers|hochschul|college)');
$$;
revoke all on function public.discovery_campus_name_ok(text) from public, anon, authenticated;

create or replace function public.discovery_listed_campus(p_name text, p_kind text, p_tags jsonb)
returns boolean
language sql
immutable
set search_path = public
as $$
  select p_name is not null
     and p_kind = 'academic_library'
     and coalesce(p_tags ->> 'access', '') not in ('private', 'no', 'students', 'university', 'employees', 'members', 'military', 'permit')
     and btrim(p_name, ' ."''') !~* '^(library|bibliothek|biblioth[eè]que|biblioteca|bibliotheek|biblioteka|kirjasto|bibliotek|图书馆|圖書館|図書館|도서관|المكتبة|библиотека)$'
     and public.discovery_campus_name_ok(p_name);
$$;
revoke all on function public.discovery_listed_campus(text, text, jsonb) from public, anon, authenticated;

-- discovery_assess: the campus rules also need a campus name.
do $$
declare
  v_def text;
begin
  v_def := pg_get_functiondef('public.discovery_assess(uuid)'::regprocedure);
  if position('discovery_campus_name_ok' in v_def) = 0 then
    v_def := replace(v_def,
      '(c.category = ''campus'' and (c.verified_at is not null or c.source = ''curated'')',
      '(c.category = ''campus'' and public.discovery_campus_name_ok(c.name) and (c.verified_at is not null or c.source = ''curated'')');
    v_def := replace(v_def,
      '(c.category = ''campus'' and agg.students_only and not agg.visitors)',
      '(c.category = ''campus'' and public.discovery_campus_name_ok(c.name) and agg.students_only and not agg.visitors)');
    if position('discovery_campus_name_ok' in v_def) = 0 then
      raise exception 'discovery_assess: campus rule not found';
    end if;
    execute v_def;
  end if;
end;
$$;

create or replace function public.discovery_campus_adopt(p_id uuid, p_place_id uuid, p_city_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.discovery_candidates;
  f jsonb;
  v_place public.places;
begin
  select * into c from public.discovery_candidates where id = p_id;
  f := public.discovery_place_fields(p_id);
  update public.places p set
    subtype = coalesce(p.subtype, f ->> 'subtype'),
    -- No visitor evidence: a crawler default of "open" is not a claim we can make for a campus library.
    access = case when 'access' = any(p.locked_fields) then p.access
                  when coalesce(f ->> 'access', 'unknown') = 'unknown' then case when p.access = 'open' then 'unknown' else p.access end
                  else f ->> 'access' end,
    access_note = case when 'access_note' = any(p.locked_fields) or 'access' = any(p.locked_fields) then p.access_note
                       when coalesce(f ->> 'access', 'unknown') = 'unknown' then p.access_note
                       else left(f ->> 'access_note', 200) end,
    website = case when 'website' = any(p.locked_fields) then p.website else coalesce(p.website, c.website) end,
    phone = case when 'phone' = any(p.locked_fields) then p.phone else coalesce(p.phone, c.phone) end,
    wifi = case when 'wifi' = any(p.locked_fields) or p.wifi <> 'unknown' then p.wifi else coalesce(f ->> 'wifi', p.wifi) end,
    power_outlets = case when 'power_outlets' = any(p.locked_fields) or p.power_outlets <> 'unknown' then p.power_outlets
                         else coalesce(f ->> 'power_outlets', p.power_outlets) end,
    last_verified_at = case when c.verified_at is not null then c.verified_at::date else p.last_verified_at end
  where p.id = p_place_id
  returning * into v_place;
  update public.discovery_candidates
     set status = 'published', status_reason = 'adopted_' || v_place.source, place_id = v_place.id, city_id = p_city_id
   where id = p_id;
  return jsonb_build_object('status', 'published', 'adopted', true, 'place_id', v_place.id, 'slug', v_place.slug);
end;
$$;
revoke all on function public.discovery_campus_adopt(uuid, uuid, uuid) from public, anon, authenticated;

-- Clean up the first run.
-- a) Public libraries labelled as campus places stay listed as plain libraries: the label and the
--    campus access note go. School libraries, stacks and archives the pipeline created are archived.
update public.places p
   set subtype = null,
       access = case when 'access' = any(p.locked_fields) or p.source <> 'discovery' then p.access else 'open' end,
       access_note = case when 'access_note' = any(p.locked_fields) or p.access_note not like 'University library:%' then p.access_note end,
       status = case when p.source = 'discovery' and not ('status' = any(p.locked_fields))
                      and p.name ~* '(annex|depot|depository|storage|archive|archiv\M|magazin|speicher|school|\mschulbibliothek|kindergarten|primary|elementary)'
                     then 'archived' else p.status end
  from public.discovery_candidates c
 where c.category = 'campus' and c.place_id = p.id and p.subtype is not null
   and not public.discovery_campus_name_ok(c.name);

update public.discovery_candidates
   set status = 'insufficient', status_reason = 'not_campus'
 where category = 'campus' and status in ('published', 'new', 'unverifiable', 'no_city') and not public.discovery_campus_name_ok(name);

-- b) Adopted campus libraries without visitor evidence: "open" was the crawler's default.
update public.places p
   set access = 'unknown'
  from public.discovery_candidates c
 where c.category = 'campus' and c.place_id = p.id and c.status = 'published' and c.status_reason like 'adopted_%'
   and p.subtype is not null and p.access = 'open' and p.access_note is null
   and not ('access' = any(p.locked_fields))
   and not exists (
     select 1 from public.discovery_evidence e
      where e.candidate_id = c.id and e.signal in ('public_access', 'work_without_membership')
   );
