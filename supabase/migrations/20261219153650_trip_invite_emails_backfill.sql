-- Invites sent before invite emails existed get their email too.
insert into public.trip_invite_emails (trip_id, user_id)
select m.trip_id, m.user_id
  from public.trip_members m
 where m.status = 'invited' and m.invited_by is not null
   and m.created_at > now() - interval '7 days'
on conflict do nothing;
