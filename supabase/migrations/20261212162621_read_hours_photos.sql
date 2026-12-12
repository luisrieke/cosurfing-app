-- Approved opening hours sign photos are read by netlify/functions/read-hours-photo.mts, and the weekly
-- hours it reads replace the uploader's opening_hours answer for the place, so they show right away.
-- Owner-set hours (hours_source 'venue') are kept. Team hours give way to the photo.
--
-- Needs two Vault secrets, set outside migrations:
--   hours_reader_url     https://cosurfing.app/api/read-hours-photo
--   hours_reader_secret  random string; sent as x-hours-reader-secret and checked by the RPCs below
-- Without them, uploads work as before and nothing is read.

create table if not exists public.hours_photo_reads (
  menu_id uuid primary key references public.place_menus (id) on delete cascade,
  attempts int not null default 0,
  requested_at timestamptz,
  read_at timestamptz,
  hours jsonb,
  error text,
  model text
);

alter table public.hours_photo_reads enable row level security;

drop policy if exists "admins read hours photo reads" on public.hours_photo_reads;
create policy "admins read hours photo reads" on public.hours_photo_reads
  for select to authenticated using ((select public.is_admin()));

create or replace function public.hours_reader_secret_ok(p_secret text)
returns boolean
language sql
stable
security definer
set search_path = public, vault
as $$
  select coalesce(
    length(p_secret) >= 32
    and p_secret = (select decrypted_secret from vault.decrypted_secrets where name = 'hours_reader_secret'),
    false
  );
$$;

create or replace function public.request_hours_photo_read(p_menu uuid)
returns void
language plpgsql
security definer
set search_path = public, extensions, vault
as $$
declare
  v_url text;
  v_secret text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'hours_reader_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'hours_reader_secret';
  if v_url is null or v_secret is null then
    return;
  end if;
  insert into public.hours_photo_reads (menu_id, attempts, requested_at)
  values (p_menu, 1, now())
  on conflict (menu_id) do update
    set attempts = hours_photo_reads.attempts + 1, requested_at = now();
  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hours-reader-secret', v_secret),
    body := jsonb_build_object('menu_id', p_menu),
    timeout_milliseconds := 60000
  );
end;
$$;

create or replace function public.tg_place_menus_read_hours()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.kind = 'hours' and new.status = 'approved'
     and (tg_op = 'INSERT' or old.status is distinct from 'approved') then
    begin
      perform public.request_hours_photo_read(new.id);
    exception when others then
      raise warning 'hours photo read not requested for %: %', new.id, sqlerrm;
    end;
  end if;
  return null;
end;
$$;

drop trigger if exists place_menus_read_hours on public.place_menus;
create trigger place_menus_read_hours
  after insert or update of status on public.place_menus
  for each row execute function public.tg_place_menus_read_hours();

-- Photo to read for the Netlify function; empty when it is gone, not approved or already read.
create or replace function public.hours_photo_to_read(p_secret text, p_menu uuid)
returns table (path text, place_name text, city_name text)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.hours_reader_secret_ok(p_secret) then
    raise exception 'forbidden';
  end if;
  return query
    select m.path, p.name, c.name
      from public.place_menus m
      join public.places p on p.id = m.place_id
      left join public.cities c on c.id = p.city_id
     where m.id = p_menu
       and m.kind = 'hours'
       and m.status = 'approved'
       and not exists (select 1 from public.hours_photo_reads r where r.menu_id = m.id and r.read_at is not null);
end;
$$;

-- p_error 'failed: …' leaves the photo unread so the retry job tries again; any other result is final.
create or replace function public.save_hours_photo_reading(
  p_secret text,
  p_menu uuid,
  p_hours jsonb,
  p_error text,
  p_model text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  m public.place_menus%rowtype;
  v_hours jsonb := case when public.opening_hours_valid(p_hours) then p_hours end;
  v_error text := left(p_error, 300);
begin
  if not public.hours_reader_secret_ok(p_secret) then
    raise exception 'forbidden';
  end if;
  select * into m from public.place_menus where id = p_menu and kind = 'hours' and status = 'approved';
  if m.id is null then
    return;
  end if;
  if p_hours is not null and v_hours is null and v_error is null then
    v_error := 'invalid_hours';
  end if;
  if v_hours is not null and exists (
    select 1 from public.places p where p.id = m.place_id and p.hours_source = 'venue'
  ) then
    v_error := 'owner_hours_kept';
  end if;

  insert into public.hours_photo_reads (menu_id, attempts, requested_at)
  values (p_menu, 1, now())
  on conflict (menu_id) do nothing;
  update public.hours_photo_reads
     set read_at = case when v_error like 'failed:%' then null else now() end,
         hours = v_hours,
         error = v_error,
         model = left(p_model, 60)
   where menu_id = p_menu;

  if v_hours is null or v_error is not null then
    return;
  end if;

  update public.places set hours_source = null where id = m.place_id and hours_source = 'team';

  insert into public.place_facts (place_id, user_id, key, value, status)
  values (m.place_id, m.user_id, 'opening_hours', v_hours, 'approved')
  on conflict (place_id, user_id, key) do update
    set value = excluded.value,
        status = 'approved',
        pending_value = null,
        pending_delete = false,
        updated_at = now();
end;
$$;

-- Retries reads that never came back or failed, backing off to about a day in total, so photos uploaded
-- while the function is down are still read. Photos from before this feature are not read.
create or replace function public.retry_hours_photo_reads()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  for v_id in
    select m.id
      from public.place_menus m
      left join public.hours_photo_reads r on r.menu_id = m.id
     where m.kind = 'hours' and m.status = 'approved'
       and m.created_at >= '2026-12-12 16:00+00'
       and (r.menu_id is null
            or (r.read_at is null and r.attempts < 8
                and r.requested_at < now() - interval '10 minutes' * power(2, r.attempts - 1)))
     limit 20
  loop
    perform public.request_hours_photo_read(v_id);
  end loop;
end;
$$;

revoke all on function public.hours_reader_secret_ok(text) from public, anon, authenticated;
revoke all on function public.request_hours_photo_read(uuid) from public, anon, authenticated;
revoke all on function public.tg_place_menus_read_hours() from public, anon, authenticated;
revoke all on function public.retry_hours_photo_reads() from public, anon, authenticated;
revoke all on function public.hours_photo_to_read(text, uuid) from public;
revoke all on function public.save_hours_photo_reading(text, uuid, jsonb, text, text) from public;
grant execute on function public.hours_photo_to_read(text, uuid) to anon, authenticated;
grant execute on function public.save_hours_photo_reading(text, uuid, jsonb, text, text) to anon, authenticated;

select cron.schedule('cosurfing-read-hours-photos', '*/10 * * * *', $$select public.retry_hours_photo_reads()$$);
