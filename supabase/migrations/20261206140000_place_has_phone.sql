-- Whether a place has a phone number, without revealing it: visitors see a locked "Call" button
-- on the place page only when signing up would actually give them a number to call.

create or replace function public.place_has_phone(p_place_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.place_contacts c
    join public.places p on p.id = c.place_id
    where c.place_id = p_place_id
      and c.phone is not null
      and p.status = 'published'
  );
$$;

revoke all on function public.place_has_phone(uuid) from public;
grant execute on function public.place_has_phone(uuid) to anon, authenticated;
