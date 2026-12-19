-- Full photos took about 1.7 s each to sign for everyone except admins: the read policy compared
-- `places.id::text` with the folder name, which skips the primary key and scans every place per
-- photo. A profile with a few hundred photos timed out, so signed-out visitors and regular
-- members only ever saw the blurred previews. Comparing uuids keeps the policy on the index.
-- Idempotent.

-- Folder names that are not uuids (like `suggestions`) give null instead of a cast error.
create or replace function public.storage_folder_uuid(p_name text, p_index int)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when (storage.foldername(p_name))[p_index] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then ((storage.foldername(p_name))[p_index])::uuid
  end;
$$;

drop policy if exists "full photos readable when allowed" on storage.objects;
create policy "full photos readable when allowed" on storage.objects
  for select using (
    bucket_id = 'place-photos'
    and (
      public.is_admin()
      or (storage.foldername(objects.name))[2] = (select auth.uid())::text
      or (
        exists (
          select 1 from public.places p
           where p.id = public.storage_folder_uuid(objects.name, 1)
             and p.status = 'published'
        )
        and coalesce(public.place_photo_file_status(objects.name), 'approved') = 'approved'
      )
    )
  );

create or replace function public.owns_place_folder(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.place_owners o
     where o.user_id = auth.uid() and o.place_id = public.storage_folder_uuid(p_name, 1)
  );
$$;
