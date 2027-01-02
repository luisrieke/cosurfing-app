-- Blocking a member hides their content and stops both from interacting. Run with `supabase test db`.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(17);

-- a = Anna (blocks), b = Ben (gets blocked), c = Cleo (bystander and admin)
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'anna@blocks.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'ben@blocks.test'),
  ('00000000-0000-0000-0000-0000000000c1', 'cleo@blocks.test');
insert into public.admin_users (user_id) values ('00000000-0000-0000-0000-0000000000c1');

insert into public.cities (id, slug, name, country_code, country_name, lat, lng, status)
values ('10000000-0000-0000-0000-0000000000b0', 'blocktown', 'Blocktown', 'DE', 'Germany', 52.5, 13.4, 'active');
insert into public.places (id, city_id, slug, name, category, status, lat, lng) values
  ('20000000-0000-0000-0000-0000000000b0', '10000000-0000-0000-0000-0000000000b0', 'block-cafe', 'Block Cafe', 'cafe', 'published', 52.5, 13.4);
insert into public.reviews (id, place_id, user_id, rating, body, status) values
  ('30000000-0000-0000-0000-0000000000b0', '20000000-0000-0000-0000-0000000000b0', '00000000-0000-0000-0000-0000000000b1', 4, 'Quiet upstairs, good coffee.', 'visible');
-- New reviews wait for approval, so Cleo publishes it.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select public.admin_set_review_status('30000000-0000-0000-0000-0000000000b0', 'visible', null);
insert into public.place_photos (id, place_id, uploaded_by, full_path, preview_path, status, created_at) values
  ('40000000-0000-0000-0000-0000000000b0', '20000000-0000-0000-0000-0000000000b0', '00000000-0000-0000-0000-0000000000b1', 'b/full.jpg', 'b/full.jpg', 'approved', '2026-12-01 12:00+00'),
  ('40000000-0000-0000-0000-0000000000b9', '20000000-0000-0000-0000-0000000000b0', null, 'team/full.jpg', 'team/full.jpg', 'approved', '2026-12-01 12:00+00');
update public.place_photos set status = 'approved' where id = '40000000-0000-0000-0000-0000000000b0';
insert into public.follows (follower_id, followee_id) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1'),
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1');

-- Before the block Anna sees everything.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select is((select count(*)::integer from public.get_place_reviews('20000000-0000-0000-0000-0000000000b0')), 1, 'the review shows before the block');
select is((select count(*)::integer from public.get_place_photos('20000000-0000-0000-0000-0000000000b0')), 2, 'both photos show before the block');
select is(
  (select count(*)::integer from public.feed_posts(0, 12, 'all', '00000000-0000-0000-0000-0000000000b1:20000000-0000-0000-0000-0000000000b0:2026-12-01')),
  1, 'the post shows before the block');

select is(public.set_user_block('00000000-0000-0000-0000-0000000000b1', true), true, 'Anna blocks Ben');

select is((select count(*)::integer from public.follows f where '00000000-0000-0000-0000-0000000000b1' in (f.follower_id, f.followee_id)), 0, 'both follows are gone');
select is((select count(*)::integer from public.get_place_reviews('20000000-0000-0000-0000-0000000000b0')), 0, 'the review is hidden from Anna');
select is((select count(*)::integer from public.get_place_photos('20000000-0000-0000-0000-0000000000b0')), 1, 'only the photo without an uploader is left for Anna');
select is(
  (select count(*)::integer from public.feed_posts(0, 12, 'all', '00000000-0000-0000-0000-0000000000b1:20000000-0000-0000-0000-0000000000b0:2026-12-01')),
  0, 'the post is hidden from Anna');
select is((select count(*)::integer from public.get_my_blocks()), 1, 'Anna sees Ben in her block list');
select throws_ok(
  $$ select public.set_follow('00000000-0000-0000-0000-0000000000b1', true) $$,
  'P0001', 'blocked', 'Anna cannot follow Ben while he is blocked');

-- Ben cannot reach Anna and does not learn about the block.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
select throws_ok(
  $$ select public.set_follow('00000000-0000-0000-0000-0000000000a1', true) $$,
  'P0001', 'blocked', 'Ben cannot follow Anna');
select is((select count(*)::integer from public.get_my_blocks()), 0, 'Ben has no block list entry');
select throws_ok(
  $$ select public.admin_get_safety_stats() $$,
  'P0001', 'not allowed', 'members cannot read the admin stats');

-- Everyone else still sees Ben's content, and the admin sees the numbers.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select isnt(
  public.submit_content_report('review', '30000000-0000-0000-0000-0000000000b0', 'spam', 'This is an advert, not a review.'),
  null, 'Anna reports the review');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select is((select count(*)::integer from public.get_place_reviews('20000000-0000-0000-0000-0000000000b0')), 1, 'others still see the review');
select is(
  (select jsonb_build_array(m -> 'blocks_received', m -> 'reports_received', m -> 'blocks_made')
     from jsonb_array_elements(public.admin_get_safety_stats(30) -> 'members') m
    where m ->> 'user_id' = '00000000-0000-0000-0000-0000000000b1'),
  '[1, 1, 0]'::jsonb, 'the stats count the block and the report against Ben');

-- Unblocking brings the content back.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select public.set_user_block('00000000-0000-0000-0000-0000000000b1', false);
select is((select count(*)::integer from public.get_place_reviews('20000000-0000-0000-0000-0000000000b0')), 1, 'the review is back after unblocking');

select * from finish();
rollback;
