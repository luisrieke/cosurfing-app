-- "Pin on the map" corrections from admins and local guides apply at once. Run with `supabase test db`.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(6);

insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000000a'),
  ('00000000-0000-0000-0000-00000000000c'),
  ('00000000-0000-0000-0000-0000000000b1');
insert into public.admin_users (user_id) values ('00000000-0000-0000-0000-00000000000a');
insert into public.local_guides (user_id) values ('00000000-0000-0000-0000-00000000000c');

insert into public.cities (id, slug, name, country_code, country_name, lat, lng, status)
values ('10000000-0000-0000-0000-000000000000', 'pintown', 'Pintown', 'DE', 'Germany', 52.5, 13.4, 'active');

insert into public.places (id, city_id, slug, name, category, status, lat, lng, locked_fields) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000000', 'pin-one', 'Pin One', 'cafe', 'published', 52.5, 13.4, '{name}'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000000', 'pin-two', 'Pin Two', 'cafe', 'published', 52.5, 13.4, '{}');

-- A regular member: the correction waits for an admin.
insert into public.place_reports (place_id, user_id, body, kind, lat, lng) values
  ('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000b1', 'The pin is in the wrong place', 'location', 52.51, 13.41);

select results_eq(
  $$ select p.lat, p.lng, r.status from public.places p
       join public.place_reports r on r.place_id = p.id
      where p.id = '20000000-0000-0000-0000-000000000001' $$,
  $$ values (52.5::double precision, 13.4::double precision, 'open'::text) $$,
  'a member correction stays open and does not move the pin'
);

-- A local guide moves it: the place moves to their pin and both corrections are resolved.
insert into public.place_reports (place_id, user_id, body, kind, lat, lng) values
  ('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000c', 'The pin is in the wrong place', 'location', 52.52, 13.42);

select results_eq(
  $$ select lat, lng, locked_fields from public.places where id = '20000000-0000-0000-0000-000000000001' $$,
  $$ values (52.52::double precision, 13.42::double precision, '{name,lat,lng}'::text[]) $$,
  'a local guide correction moves the pin right away and locks it'
);

select is(
  (select count(*) from public.place_reports
    where place_id = '20000000-0000-0000-0000-000000000001' and status = 'open'),
  0::bigint,
  'all open pin corrections on the place are resolved'
);

-- An admin correction applies at once too.
insert into public.place_reports (place_id, user_id, body, kind, lat, lng) values
  ('20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', 'The pin is in the wrong place', 'location', 48.1, 11.5);

select results_eq(
  $$ select lat, lng from public.places where id = '20000000-0000-0000-0000-000000000002' $$,
  $$ values (48.1::double precision, 11.5::double precision) $$,
  'an admin correction moves the pin right away'
);

-- A trusted text-only pin correction has nothing to apply and stays open.
insert into public.place_reports (place_id, user_id, body, kind) values
  ('20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'Entrance is across the street', 'location');

select is(
  (select count(*) from public.place_reports
    where place_id = '20000000-0000-0000-0000-000000000002' and status = 'open'),
  1::bigint,
  'a trusted pin correction without a position waits for an admin'
);

-- Other report kinds from trusted authors do not touch the pin.
insert into public.place_reports (place_id, user_id, body, kind) values
  ('20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'Wrong opening hours', 'hours');

select results_eq(
  $$ select lat, lng from public.places where id = '20000000-0000-0000-0000-000000000002' $$,
  $$ values (48.1::double precision, 11.5::double precision) $$,
  'other corrections from local guides leave the pin alone'
);

select * from finish();
rollback;
