-- "Add photos" now takes up to 25 photos per round (MAX_PLACE_PHOTOS_PER_UPLOAD), so the cap on
-- photos waiting for review goes from 10 to 25: otherwise a full round would fail after the 10th.
create or replace function public.place_photos_pending_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.uploaded_by is null or public.is_admin() then
    return new;
  end if;
  if (select count(*) from public.place_photos where uploaded_by = new.uploaded_by and status = 'pending') >= 25 then
    raise exception 'You already have 25 photos waiting for review. Please wait until they are checked.';
  end if;
  return new;
end;
$$;

revoke all on function public.place_photos_pending_limit() from public, anon, authenticated;
