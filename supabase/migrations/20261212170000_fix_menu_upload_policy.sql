-- Inside the EXISTS subqueries an unqualified `name` resolves to places.name /
-- place_suggestions.name, not the uploaded object's path, so every menu upload was rejected.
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
