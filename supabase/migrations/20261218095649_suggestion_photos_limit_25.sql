-- Suggesting a new place now takes up to 25 photos (MAX_SUGGESTION_PHOTOS) instead of 5.
alter table public.place_suggestions
  drop constraint place_suggestions_photos_check,
  add constraint place_suggestions_photos_check check (jsonb_typeof(photos) = 'array' and jsonb_array_length(photos) <= 25);

create or replace function public.add_suggestion_photo(p_suggestion uuid, p_path text, p_terms_version text)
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
     set photos = photos || jsonb_build_array(jsonb_build_object(
           'path', p_path,
           'terms_version', left(p_terms_version, 40),
           'rights_accepted_at', now()
         ))
   where id = p_suggestion
     and user_id = v_uid
     and status = 'pending'
     and jsonb_array_length(photos) < 25;
  if not found then
    raise exception 'suggestion not open for photos';
  end if;
end;
$$;

revoke all on function public.add_suggestion_photo(uuid, text, text) from public, anon;
grant execute on function public.add_suggestion_photo(uuid, text, text) to authenticated;
