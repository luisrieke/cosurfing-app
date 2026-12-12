-- Menu / price-list photos on a place suggestion (Prices section of the suggest form).
-- Files live in place-menus under suggestions/{user}/{suggestion}/… until the place is
-- published; attach_suggestion_menus then inserts place_menus rows that keep those paths.

alter table public.place_suggestions
  add column if not exists menus jsonb not null default '[]'::jsonb;

alter table public.place_suggestions
  drop constraint if exists place_suggestions_menus_check;

alter table public.place_suggestions
  add constraint place_suggestions_menus_check check (
    jsonb_typeof(menus) = 'array' and jsonb_array_length(menus) <= 5
  );

-- Clients may not set menus on insert; add_suggestion_menu writes them afterwards.
create or replace function public.tg_place_suggestion_defaults()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.photos := '[]'::jsonb;
  new.menus := '[]'::jsonb;
  new.research := null;
  new.researched_at := null;
  new.research_attempts := 0;
  new.research_status := 'pending';
  new.details := public.clean_suggestion_details(new.details);
  return new;
end;
$$;

create or replace function public.add_suggestion_menu(p_suggestion uuid, p_path text, p_terms_version text)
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
  if p_path not like 'suggestions/' || v_uid::text || '/' || p_suggestion::text || '/%' or p_path like '%..%' then
    raise exception 'invalid path';
  end if;
  update public.place_suggestions
     set menus = menus || jsonb_build_array(jsonb_build_object(
           'path', p_path,
           'terms_version', left(p_terms_version, 40),
           'rights_accepted_at', now()
         ))
   where id = p_suggestion
     and user_id = v_uid
     and status = 'pending'
     and jsonb_array_length(menus) < 5;
  if not found then
    raise exception 'suggestion not open for menus';
  end if;
end;
$$;

revoke all on function public.add_suggestion_menu(uuid, text, text) from public, anon;
grant execute on function public.add_suggestion_menu(uuid, text, text) to authenticated;

-- place_menus paths are normally {place}/{user}/…; suggestion uploads keep suggestions/{user}/…
-- until/after publish so we do not need a storage copy.
alter table public.place_menus
  drop constraint if exists place_menus_path_own;

alter table public.place_menus
  add constraint place_menus_path_own check (
    path like place_id::text || '/' || user_id::text || '/%'
    or path like 'suggestions/' || user_id::text || '/%'
  );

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
         'menu',
         coalesce((m.value ->> 'rights_accepted_at')::timestamptz, s.created_at),
         m.value ->> 'terms_version'
    from public.place_suggestions s
   cross join lateral jsonb_array_elements(s.menus) with ordinality as m(value, ord)
   where s.id = p_suggestion
     and coalesce(m.value ->> 'path', '') <> ''
     and not exists (select 1 from public.place_menus x where x.path = m.value ->> 'path');
$$;

revoke all on function public.attach_suggestion_menus(uuid, uuid) from public, anon, authenticated;

-- Storage: allow suggestion menu uploads under suggestions/{user}/{suggestion}/…
drop policy if exists "users upload own menus" on storage.objects;
create policy "users upload own menus" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'place-menus'
    and (
      (
        (storage.foldername(name))[2] = (select auth.uid())::text
        and exists (
          select 1 from public.places p
           where p.id::text = (storage.foldername(name))[1] and p.status = 'published'
        )
      )
      or (
        (storage.foldername(name))[1] = 'suggestions'
        and (storage.foldername(name))[2] = (select auth.uid())::text
        and exists (
          select 1 from public.place_suggestions s
           where s.id::text = (storage.foldername(name))[3]
             and s.user_id = (select auth.uid())
             and s.status = 'pending'
        )
      )
    )
  );

-- Wire attach into both publish paths (auto-publish for trusted authors + admin approve).
create or replace function public.publish_pending_admin_suggestion(p_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.place_suggestions%rowtype;
  v_city public.cities%rowtype;
  v_id uuid;
  v_slug text;
  v_base text;
  n int := 2;
begin
  select * into s from public.place_suggestions where id = p_id for update;
  if s.id is null or s.status <> 'pending' or s.city_id is null then
    return s.place_id;
  end if;
  if not public.is_trusted_author(s.user_id) and not public.is_admin() then
    return null;
  end if;
  select * into v_city from public.cities where id = s.city_id;
  if v_city.id is null then
    return null;
  end if;

  select p.id into v_id
  from public.places p
  where p.city_id = s.city_id
    and lower(p.name) = lower(s.name)
    and p.status <> 'archived'
    and (
      coalesce(p.address, '') = coalesce(s.address, '')
      or (s.lat is not null and public.approx_distance_km(p.lat, p.lng, s.lat, s.lng) <= 0.2)
    )
  limit 1;

  if v_id is null then
    v_base := public.place_slug(s.name, v_city.slug, 0);
    v_slug := v_base;
    while exists (select 1 from public.places where slug = v_slug) loop
      v_slug := trim(both '-' from left(v_base, 54)) || '-' || n::text;
      n := n + 1;
      exit when n > 40;
    end loop;

    insert into public.places (
      city_id, slug, name, category, status, address, website, description, lat, lng, source
    ) values (
      s.city_id, v_slug, s.name, s.category, 'published', s.address, s.website, s.notes,
      coalesce(s.lat, v_city.lat), coalesce(s.lng, v_city.lng),
      case when exists (select 1 from public.admin_users where user_id = s.user_id) then 'admin' else 'user' end
    )
    returning id into v_id;
  end if;

  update public.place_suggestions
    set status = 'approved', place_id = v_id
    where id = s.id;

  perform public.attach_suggestion_photos(s.id, v_id);
  perform public.attach_suggestion_menus(s.id, v_id);
  perform public.apply_suggestion_research(s.id);

  return v_id;
end;
$$;

create or replace function public.approve_suggestion(p_id uuid, p_slug text, p_lat double precision, p_lng double precision)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.place_suggestions%rowtype;
  new_id uuid;
begin
  if not public.is_admin() then
    raise exception 'not allowed';
  end if;
  select * into s from public.place_suggestions where id = p_id for update;
  if s.id is null then
    raise exception 'suggestion not found';
  end if;
  if s.city_id is null then
    raise exception 'suggestion has no city';
  end if;
  insert into public.places (city_id, slug, name, category, status, address, website, description, lat, lng, source)
  values (s.city_id, p_slug, s.name, s.category, 'draft', s.address, s.website, s.notes, p_lat, p_lng, 'user')
  returning id into new_id;
  update public.place_suggestions set status = 'approved', place_id = new_id where id = p_id;
  perform public.attach_suggestion_photos(s.id, new_id);
  perform public.attach_suggestion_menus(s.id, new_id);
  perform public.apply_suggestion_research(s.id);
  return new_id;
end;
$$;
