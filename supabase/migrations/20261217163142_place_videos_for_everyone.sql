-- Everyone can add whole shoots, videos included: owners for their own place, and members for
-- places they love (organizers ask their guests to). Members' photos and videos still wait for
-- review; owners, local guides and admins go live right away (place_photos_trusted_autoapprove).
-- Replaces the owner/admin-only video rules of 20261217142947_place_videos.sql.

-- Members may put JPEG photos and video files into their own folder of a published place.
drop policy if exists "users upload own full photos" on storage.objects;
create policy "users upload own full photos" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'place-photos'
    and (storage.foldername(name))[2] = (select auth.uid())::text
    and exists (select 1 from public.places p where p.id::text = (storage.foldername(objects.name))[1] and p.status = 'published')
    and lower(storage.extension(name)) in ('jpg', 'mp4', 'mov', 'webm', 'm4v')
  );

drop policy if exists "users upload pending photos" on public.place_photos;
create policy "users upload pending photos" on public.place_photos
  for insert to authenticated with check (
    uploaded_by = (select auth.uid())
    and (
      status = 'pending'
      or (status = 'approved' and ((select public.is_admin()) or (select public.is_local_guide()) or public.is_place_owner(place_id)))
    )
    and rights_accepted_at is not null
    and full_path like place_id::text || '/' || (select auth.uid())::text || '/%'
    and preview_path like place_id::text || '/' || (select auth.uid())::text || '/%'
    and (video_path is null or video_path like place_id::text || '/' || (select auth.uid())::text || '/%')
    and exists (select 1 from public.places p where p.id = place_photos.place_id and p.status = 'published')
  );

-- One round can now hold 200 files (MAX_PLACE_MEDIA_PER_UPLOAD), so the review cap follows.
create or replace function public.place_photos_pending_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.uploaded_by is null or public.is_admin()
     or exists (select 1 from public.place_owners o where o.place_id = new.place_id and o.user_id = new.uploaded_by) then
    return new;
  end if;
  if (select count(*) from public.place_photos where uploaded_by = new.uploaded_by and status = 'pending') >= 200 then
    raise exception 'You already have 200 photos and videos waiting for review. Please wait until they are checked.';
  end if;
  return new;
end;
$$;

revoke all on function public.place_photos_pending_limit() from public, anon, authenticated;
