-- Opening hours photos on a place suggestion. They share place_suggestions.menus with the
-- menu photos; each entry carries a `kind` ('menu' or 'hours', missing = 'menu') that
-- attach_suggestion_menus copies into place_menus.kind. Up to 5 photos per kind.

alter table public.place_suggestions
  drop constraint if exists place_suggestions_menus_check;

alter table public.place_suggestions
  add constraint place_suggestions_menus_check check (
    jsonb_typeof(menus) = 'array' and jsonb_array_length(menus) <= 10
  );

drop function if exists public.add_suggestion_menu(uuid, text, text);

create function public.add_suggestion_menu(p_suggestion uuid, p_path text, p_terms_version text, p_kind text default 'menu')
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not signed in';
  end if;
  if p_kind not in ('menu', 'hours') then
    raise exception 'invalid kind';
  end if;
  if p_path not like 'suggestions/' || v_uid::text || '/' || p_suggestion::text || '/%' or p_path like '%..%' then
    raise exception 'invalid path';
  end if;
  update public.place_suggestions
     set menus = menus || jsonb_build_array(jsonb_build_object(
           'path', p_path,
           'kind', p_kind,
           'terms_version', left(p_terms_version, 40),
           'rights_accepted_at', now()
         ))
   where id = p_suggestion
     and user_id = v_uid
     and status = 'pending'
     and (
       select count(*) from jsonb_array_elements(menus) e
        where coalesce(e ->> 'kind', 'menu') = p_kind
     ) < 5;
  if not found then
    raise exception 'suggestion not open for menus';
  end if;
end;
$$;

revoke all on function public.add_suggestion_menu(uuid, text, text, text) from public, anon;
grant execute on function public.add_suggestion_menu(uuid, text, text, text) to authenticated;

create or replace function public.attach_suggestion_menus(p_suggestion uuid, p_place uuid)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.place_menus (place_id, user_id, path, kind, rights_accepted_at, terms_version)
  select p_place,
         s.user_id,
         m.value ->> 'path',
         case when m.value ->> 'kind' = 'hours' then 'hours' else 'menu' end,
         coalesce((m.value ->> 'rights_accepted_at')::timestamptz, s.created_at),
         m.value ->> 'terms_version'
    from public.place_suggestions s
   cross join lateral jsonb_array_elements(s.menus) with ordinality as m(value, ord)
   where s.id = p_suggestion
     and coalesce(m.value ->> 'path', '') <> ''
     and not exists (select 1 from public.place_menus x where x.path = m.value ->> 'path');
$$;

revoke all on function public.attach_suggestion_menus(uuid, uuid) from public, anon, authenticated;
