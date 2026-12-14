-- "You can't work here" reports from admins and local guides apply at once. Run with `supabase test db`.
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
values ('10000000-0000-0000-0000-000000000000', 'worktown', 'Worktown', 'DE', 'Germany', 52.5, 13.4, 'active');

insert into public.places (id, city_id, slug, name, category, status, lat, lng) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000000', 'nowork-one', 'No Work One', 'cafe', 'published', 52.5, 13.4),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000000', 'nowork-two', 'No Work Two', 'cafe', 'published', 52.5, 13.4),
  ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000000', 'nowork-three', 'No Work Three', 'cafe', 'published', 52.5, 13.4);

-- A regular member: the report waits for an admin.
insert into public.place_reports (place_id, user_id, body, kind, reason) values
  ('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000b1', 'Not suitable for working', 'no_work', 'unsuitable');

select results_eq(
  $$ select p.laptop_source, r.status from public.places p
       join public.place_reports r on r.place_id = p.id
      where p.id = '20000000-0000-0000-0000-000000000001' $$,
  $$ values (null::text, 'open'::text) $$,
  'a member report stays open and does not change the place'
);

-- A local guide joins in: the place is confirmed and both reports are resolved.
insert into public.place_reports (place_id, user_id, body, kind, reason) values
  ('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000c', 'Laptops are not allowed here', 'no_work', 'not_allowed');

select ok(
  (select public.place_work_forbidden(laptop_hours, laptop_source) and 'laptop_hours' = any(locked_fields)
          and no_work_reason = 'not_allowed'
     from public.places where id = '20000000-0000-0000-0000-000000000001'),
  'a local guide report marks the place as not workable right away, with their reason'
);

select is(
  (select count(*) from public.place_reports
    where place_id = '20000000-0000-0000-0000-000000000001' and status = 'open'),
  0::bigint,
  'all open no-work reports on the place are resolved'
);

select is(
  (select no_work_flag from public.places where id = '20000000-0000-0000-0000-000000000001'),
  null::text,
  'the two-member warning flag is not left behind'
);

-- An admin report applies at once too.
insert into public.place_reports (place_id, user_id, body, kind, reason) values
  ('20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', 'Not suitable for working', 'no_work', 'unsuitable');

select ok(
  (select public.place_work_forbidden(laptop_hours, laptop_source)
     from public.places where id = '20000000-0000-0000-0000-000000000002'),
  'an admin report marks the place as not workable right away'
);

-- Other report kinds from trusted authors are unchanged.
insert into public.place_reports (place_id, user_id, body, kind) values
  ('20000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000c', 'Wrong opening hours', 'hours');

select is(
  (select laptop_source from public.places where id = '20000000-0000-0000-0000-000000000003'),
  null::text,
  'other corrections from local guides are not applied'
);

select * from finish();
rollback;
