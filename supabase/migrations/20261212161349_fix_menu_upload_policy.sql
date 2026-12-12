-- Same bug as 20261109210000: 20261212140000 rewrote this policy with an unqualified `name`,
-- which inside the EXISTS subqueries resolves to places.name / place_suggestions.name instead
-- of the object path, so every menu and opening hours photo upload was rejected.
drop policy if exists "users upload own menus" on storage.objects;
create policy "users upload own menus" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'place-menus'
    and (
      (
        (storage.foldername(objects.name))[2] = (select auth.uid())::text
        and exists (
          select 1 from public.places p
           where p.id::text = (storage.foldername(objects.name))[1] and p.status = 'published'
        )
      )
      or (
        (storage.foldername(objects.name))[1] = 'suggestions'
        and (storage.foldername(objects.name))[2] = (select auth.uid())::text
        and exists (
          select 1 from public.place_suggestions s
           where s.id::text = (storage.foldername(objects.name))[3]
             and s.user_id = (select auth.uid())
             and s.status = 'pending'
        )
      )
    )
  );
