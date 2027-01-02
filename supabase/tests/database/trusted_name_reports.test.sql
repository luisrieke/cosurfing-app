-- Name corrections from admins and local guides apply at once. Run with `supabase test db`.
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
values ('10000000-0000-0000-0000-000000000000', 'nametown', 'Nametown', 'DE', 'Germany', 52.5, 13.4, 'active');

insert into public.places (id, city_id, slug, name, category, status, lat, lng, locked_fields) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000000', 'name-one', 'Cafe Wrong', 'cafe', 'published', 52.5, 13.4, '{lat}'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000000', 'name-two', 'Bar Wrong', 'cafe', 'published', 52.5, 13.4, '{}');

-- A regular member: the correction waits for an admin.
insert into public.place_reports (place_id, user_id, body, kind, name) values
  ('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000b1', 'The name is wrong', 'name', 'Café Right');

select results_eq(
  $$ select p.name, r.status from public.places p
       join public.place_reports r on r.place_id = p.id
      where p.id = '20000000-0000-0000-0000-000000000001' $$,
  $$ values ('Cafe Wrong'::text, 'open'::text) $$,
  'a member correction stays open and does not rename the place'
);

-- A local guide renames it: the place gets their name, the slug stays, and both corrections are resolved.
insert into public.place_reports (place_id, user_id, body, kind, name) values
  ('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000c', 'The name is wrong', 'name', '  Café Right  ');

select results_eq(
  $$ select name, slug, locked_fields from public.places where id = '20000000-0000-0000-0000-000000000001' $$,
  $$ values ('Café Right'::text, 'name-one'::text, '{lat,name}'::text[]) $$,
  'a local guide correction renames the place right away, keeps the slug and locks the name'
);

select is(
  (select count(*) from public.place_reports
    where place_id = '20000000-0000-0000-0000-000000000001' and status = 'open'),
  0::bigint,
  'all open name corrections on the place are resolved'
);

-- An admin correction applies at once too.
insert into public.place_reports (place_id, user_id, body, kind, name) values
  ('20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', 'The name is wrong', 'name', 'Bar Right');

select results_eq(
  $$ select name from public.places where id = '20000000-0000-0000-0000-000000000002' $$,
  $$ values ('Bar Right'::text) $$,
  'an admin correction renames the place right away'
);

-- A proposed name only fits a name correction.
select throws_ok(
  $$ insert into public.place_reports (place_id, user_id, body, kind, name) values
       ('20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000b1', 'Wrong opening hours', 'hours', 'Something') $$,
  '23514',
  null,
  'a name can only be sent with a name correction'
);

-- A trusted text-only name correction has nothing to apply and stays open.
insert into public.place_reports (place_id, user_id, body, kind) values
  ('20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'Sign says something else', 'name');

select is(
  (select count(*) from public.place_reports
    where place_id = '20000000-0000-0000-0000-000000000002' and status = 'open'),
  1::bigint,
  'a trusted name correction without a name waits for an admin'
);

select * from finish();
rollback;
