-- Campus discovery, second clean-up after the worldwide run:
-- - school libraries written in Chinese, Japanese or Korean ("…附中圖書館", "校图书馆") are not
--   campus places;
-- - libraries on or next to a campus but run by a public library system or a city
--   ("Ross-University Hills Library", operator Denver Public Library) are public libraries, not
--   university libraries. County and community colleges stay.

create or replace function public.discovery_campus_operator_ok(p_tags jsonb)
returns boolean
language sql
immutable
set search_path = public
as $$
  select coalesce(p_tags ->> 'operator', '') !~* '(public library|library district|library system|county library|city of|municipal|ayuntamiento|comune di|ville de|stadt |gemeinde)'
      or coalesce(p_tags ->> 'operator', '') ~* '(univers|college|hochschul|institute of technology)';
$$;
revoke all on function public.discovery_campus_operator_ok(jsonb) from public, anon, authenticated;

-- Schools in CJK names, and the bare "school library".
do $$
declare
  v_def text;
begin
  v_def := pg_get_functiondef('public.discovery_campus_name_ok(text)'::regprocedure);
  if position('附中' in v_def) = 0 then
    v_def := replace(v_def,
      'and (p_name !~* ''(national library',
      'and p_name !~ ''(附中|附小|中学|中學|小学|小學|高中|高級中學|高级中学|초등|중학교|고등학교|小学校|中学校|高等学校|^校图书馆$|^校圖書館$)''
     and (p_name !~* ''(national library');
    if position('附中' in v_def) = 0 then
      raise exception 'discovery_campus_name_ok: anchor not found';
    end if;
    execute v_def;
  end if;
end;
$$;

-- The operator check joins the name check wherever a campus candidate is judged.
do $$
declare
  v_def text;
begin
  v_def := pg_get_functiondef('public.discovery_assess(uuid)'::regprocedure);
  if position('discovery_campus_operator_ok' in v_def) = 0 then
    v_def := replace(v_def,
      'public.discovery_campus_name_ok(c.name)',
      'public.discovery_campus_name_ok(c.name) and public.discovery_campus_operator_ok(coalesce(c.osm_tags, ''{}''::jsonb))');
    execute v_def;
  end if;
  v_def := pg_get_functiondef('public.discovery_listed_campus(text,text,jsonb)'::regprocedure);
  if position('discovery_campus_operator_ok' in v_def) = 0 then
    v_def := replace(v_def,
      'and public.discovery_campus_name_ok(p_name)',
      'and public.discovery_campus_name_ok(p_name) and public.discovery_campus_operator_ok(p_tags)');
    execute v_def;
  end if;
end;
$$;

-- Clean up: drop the label. Places the pipeline created for schools are archived; public
-- libraries it created stay as plain libraries with the default open access.
update public.places p
   set subtype = null,
       access = case when 'access' = any(p.locked_fields) or p.source <> 'discovery' then p.access else 'open' end,
       access_note = case when 'access_note' = any(p.locked_fields) or p.access_note not like 'University library:%' then p.access_note end,
       status = case when p.source = 'discovery' and not ('status' = any(p.locked_fields))
                      and not public.discovery_campus_name_ok(c.name) then 'archived' else p.status end
  from public.discovery_candidates c
 where c.category = 'campus' and c.place_id = p.id and p.subtype is not null
   and not (public.discovery_campus_name_ok(c.name) and public.discovery_campus_operator_ok(coalesce(c.osm_tags, '{}'::jsonb)));

update public.discovery_candidates
   set status = 'insufficient', status_reason = 'not_campus'
 where category = 'campus' and status in ('published', 'new', 'unverifiable', 'no_city')
   and not (public.discovery_campus_name_ok(name) and public.discovery_campus_operator_ok(coalesce(osm_tags, '{}'::jsonb)));

-- The nightly run tried to publish 5000 listings in one statement and hit the statement timeout.
-- Small batches every 20 minutes instead.
select cron.alter_job(j.jobid, schedule := '*/20 * * * *', command := 'select public.discovery_publish_listed_campus(300)')
  from cron.job j where j.jobname = 'cosurfing-discovery-listed-campus';
