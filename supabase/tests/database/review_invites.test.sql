-- Asking members to review a place by email. Run with `supabase test db`.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(18);

-- a reviewed the place and invites; b follows a; a follows c, who reviewed it; d is a stranger;
-- e follows a but turned review requests off; f never reviewed it.
insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000b1'),
  ('00000000-0000-0000-0000-0000000000c1'),
  ('00000000-0000-0000-0000-0000000000d1'),
  ('00000000-0000-0000-0000-0000000000e1'),
  ('00000000-0000-0000-0000-0000000000f1');
update public.profiles set display_name = case id
    when '00000000-0000-0000-0000-0000000000a1' then 'Anna Inviter'
    when '00000000-0000-0000-0000-0000000000b1' then 'Ben Follower'
    when '00000000-0000-0000-0000-0000000000c1' then 'Cleo Reviewer'
    when '00000000-0000-0000-0000-0000000000d1' then 'Dora Stranger'
    when '00000000-0000-0000-0000-0000000000e1' then 'Emil Optout'
    else 'Finn Other' end
 where id::text like '00000000-0000-0000-0000-0000000000_1';

insert into public.cities (id, slug, name, country_code, country_name, lat, lng, status)
values ('10000000-0000-0000-0000-0000000000a0', 'invitetown', 'Invitetown', 'DE', 'Germany', 52.5, 13.4, 'active');
insert into public.places (id, city_id, slug, name, category, status, lat, lng)
values ('20000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-0000000000a0', 'invite-cafe', 'Invite Café', 'cafe', 'published', 52.5, 13.4);

insert into public.reviews (place_id, user_id, rating, body, status) values
  ('20000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', 5, 'Great wifi and quiet.', 'visible'),
  ('20000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000c1', 4, 'Good coffee, outlets.', 'visible');

insert into public.follows (follower_id, followee_id) values
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000c1'),
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000a1');
select public.apply_email_preference('00000000-0000-0000-0000-0000000000e1', 'review_invite', false);

-- f has not reviewed the place.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}', true);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', true);
select throws_ok(
  $$ select * from public.search_review_invitees('20000000-0000-0000-0000-0000000000a1') $$,
  'P0001', 'not_reviewed', 'only members who reviewed the place can look for people to invite'
);
select throws_ok(
  $$ select * from public.invite_to_review('20000000-0000-0000-0000-0000000000a1', array['00000000-0000-0000-0000-0000000000b1'::uuid]) $$,
  'P0001', 'not_reviewed', 'only members who reviewed the place can invite'
);

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);

select results_eq(
  $$ select display_name, connected, status from public.search_review_invitees('20000000-0000-0000-0000-0000000000a1') $$,
  $$ values ('Ben Follower', true, null::text), ('Cleo Reviewer', true, 'reviewed'), ('Emil Optout', true, null) $$,
  'without a search term: followers and people followed, with who reviewed it already'
);
select results_eq(
  $$ select display_name, connected from public.search_review_invitees('20000000-0000-0000-0000-0000000000a1', 'dor') $$,
  $$ values ('Dora Stranger', false) $$,
  'members can be found by name'
);

select results_eq(
  $$ select user_id::text, result from public.invite_to_review('20000000-0000-0000-0000-0000000000a1', array[
       '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1',
       '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000d1',
       '00000000-0000-0000-0000-0000000000e1']::uuid[]) order by user_id $$,
  $$ values ('00000000-0000-0000-0000-0000000000a1', 'invalid_user'),
            ('00000000-0000-0000-0000-0000000000b1', 'invited'),
            ('00000000-0000-0000-0000-0000000000c1', 'already_reviewed'),
            ('00000000-0000-0000-0000-0000000000d1', 'invited'),
            ('00000000-0000-0000-0000-0000000000e1', 'invited') $$,
  'never the sender or someone who reviewed it'
);
select results_eq(
  $$ select result from public.invite_to_review('20000000-0000-0000-0000-0000000000a1', array['00000000-0000-0000-0000-0000000000b1'::uuid]) $$,
  $$ values ('already_invited') $$,
  'the same sender cannot ask the same member twice for a place'
);
select is((select count(*)::integer from public.review_invites), 3, 'three invites recorded');
select is(
  (select status from public.search_review_invitees('20000000-0000-0000-0000-0000000000a1') where display_name = 'Ben Follower'),
  'invited', 'the picker shows who was invited already'
);
select throws_ok(
  $$ select * from public.invite_to_review('20000000-0000-0000-0000-0000000000a1',
       (select array_agg(gen_random_uuid()) from generate_series(1, 21))) $$,
  'P0001', 'too_many_invitees', 'at most 20 people per request'
);

-- Sending: the opted-out member is skipped, the others are claimed once.
select results_eq(
  $$ select user_id::text, place_slug, inviter_name, inviter_rating from public.claim_review_invite_emails(50) order by user_id $$,
  $$ values ('00000000-0000-0000-0000-0000000000b1', 'invite-cafe', 'Anna Inviter', 5),
            ('00000000-0000-0000-0000-0000000000d1', 'invite-cafe', 'Anna Inviter', 5) $$,
  'claims the invites to send with the inviter and their stars'
);
select is(
  (select skipped from public.review_invites where invitee_id = '00000000-0000-0000-0000-0000000000e1'),
  'unsubscribed', 'members who turned review requests off get no email'
);
select is((select count(*)::integer from public.claim_review_invite_emails(50)), 0, 'claimed invites are not claimed again');

-- Limits: 3 requests a day per recipient, 20 invitees per place and sender.
insert into auth.users (id) select ('00000000-0000-0000-0000-0000000001' || lpad(i::text, 2, '0'))::uuid from generate_series(1, 25) i;
insert into public.review_invites (place_id, inviter_id, invitee_id)
select '20000000-0000-0000-0000-0000000000a1', ('00000000-0000-0000-0000-0000000001' || lpad(i::text, 2, '0'))::uuid, '00000000-0000-0000-0000-0000000000f1'
  from generate_series(1, 3) i;
select results_eq(
  $$ select result from public.invite_to_review('20000000-0000-0000-0000-0000000000a1', array['00000000-0000-0000-0000-0000000000f1'::uuid]) $$,
  $$ values ('recipient_limit') $$,
  'a member gets at most 3 review requests a day'
);
insert into public.review_invites (place_id, inviter_id, invitee_id)
select '20000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', ('00000000-0000-0000-0000-0000000001' || lpad(i::text, 2, '0'))::uuid
  from generate_series(4, 20) i;
select results_eq(
  $$ select result from public.invite_to_review('20000000-0000-0000-0000-0000000000a1', array['00000000-0000-0000-0000-000000000121'::uuid]) $$,
  $$ values ('place_limit') $$,
  'at most 20 invitees per place and sender'
);

-- Someone reviews before the email goes out, or the inviter's review is taken down.
insert into public.review_invites (place_id, inviter_id, invitee_id)
values ('20000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000122');
insert into public.reviews (place_id, user_id, rating, body, status)
values ('20000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000122', 3, 'Fine for a morning.', 'visible');
update public.reviews set status = 'hidden' where user_id = '00000000-0000-0000-0000-0000000000a1';
select is((select count(*)::integer from public.claim_review_invite_emails(50)), 0, 'nothing left to send');
select is(
  (select skipped from public.review_invites where invitee_id = '00000000-0000-0000-0000-000000000122'),
  'already_reviewed', 'no email once they reviewed the place'
);
select is(
  (select skipped from public.review_invites where invitee_id = '00000000-0000-0000-0000-000000000104'),
  'inviter_review_gone', 'no email when the inviter''s review was taken down'
);
select throws_ok(
  $$ select * from public.search_review_invitees('20000000-0000-0000-0000-0000000000a1') $$,
  'P0001', 'not_reviewed', 'a hidden review does not allow inviting'
);

select * from finish();
rollback;
