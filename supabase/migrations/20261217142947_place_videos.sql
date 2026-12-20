-- Videos in place galleries, so organizers and venues can show their places the way they do on
-- Instagram. A video is a place_photos row like any photo: full_path / preview_path hold a JPEG
-- poster frame (so every grid, cover and blurred preview keeps working), video_path holds the
-- video file next to it in the place-photos bucket. Read access, signing and moderation follow
-- the photo rules unchanged. Only admins and the place's owners can add videos.

alter table public.place_photos
  add column video_path text
    check (video_path is null or video_path ~* '\.(mp4|mov|webm|m4v)$');

-- 200 MB per object so a phone video fits; photos are still resized to ~0.5 MB in the app.
-- The project-wide Storage upload limit (dashboard) must be at least as high for this to apply.
update storage.buckets
   set file_size_limit = 209715200,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime', 'video/webm', 'video/x-m4v']
 where id = 'place-photos';

-- Video files share their row's status, like the poster and the preview.
create or replace function public.place_photo_file_status(p_path text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select ph.status from public.place_photos ph
   where ph.full_path = p_path or ph.preview_path = p_path or ph.video_path = p_path
   limit 1;
$$;

-- Members may only put JPEGs into their folder; video files need an admin or the place's owner.
drop policy if exists "users upload own full photos" on storage.objects;
create policy "users upload own full photos" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'place-photos'
    and (storage.foldername(name))[2] = (select auth.uid())::text
    and exists (select 1 from public.places p where p.id::text = (storage.foldername(objects.name))[1] and p.status = 'published')
    and (lower(storage.extension(name)) = 'jpg' or (select public.is_admin()) or public.owns_place_folder(name))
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
    and (
      video_path is null
      or (
        video_path like place_id::text || '/' || (select auth.uid())::text || '/%'
        and ((select public.is_admin()) or public.is_place_owner(place_id))
      )
    )
    and exists (select 1 from public.places p where p.id = place_photos.place_id and p.status = 'published')
  );

-- Owners upload whole shoots at once; their rows are approved right away, so only members'
-- pending photos count against the review cap. Unchanged apart from skipping place owners.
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
  if (select count(*) from public.place_photos where uploaded_by = new.uploaded_by and status = 'pending') >= 25 then
    raise exception 'You already have 25 photos waiting for review. Please wait until they are checked.';
  end if;
  return new;
end;
$$;

revoke all on function public.place_photos_pending_limit() from public, anon, authenticated;

drop function public.get_place_photos(uuid);
create function public.get_place_photos(p_place_id uuid)
returns table (id uuid, sort_order integer, preview_path text, full_path text, stars integer, video_path text)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_status text;
begin
  select status into v_status from public.places where places.id = p_place_id;
  if v_status is null then
    return;
  end if;
  if v_status <> 'published' and not public.is_admin() then
    return;
  end if;
  return query
    select ph.id, ph.sort_order, ph.preview_path, ph.full_path,
           case when public.is_admin() then ph.stars end,
           ph.video_path
    from public.place_photos ph
    where ph.place_id = p_place_id and ph.status = 'approved'
    order by ph.stars desc, ph.sort_order asc, ph.created_at asc;
end;
$$;

revoke all on function public.get_place_photos(uuid) from public;
grant execute on function public.get_place_photos(uuid) to anon, authenticated;

drop function public.owner_get_place_photos(uuid);
create function public.owner_get_place_photos(p_place_id uuid)
returns table (id uuid, sort_order integer, preview_path text, full_path text, own boolean, video_path text)
language sql
stable
security definer
set search_path = public
as $$
  select ph.id, ph.sort_order, ph.preview_path, ph.full_path, ph.uploaded_by = auth.uid(), ph.video_path
    from public.place_photos ph
   where ph.place_id = p_place_id
     and ph.status = 'approved'
     and (public.is_place_owner(p_place_id) or public.is_admin())
   order by ph.sort_order asc, ph.created_at asc;
$$;

revoke all on function public.owner_get_place_photos(uuid) from public, anon;
grant execute on function public.owner_get_place_photos(uuid) to authenticated;
