-- Approved menu photos are read by netlify/functions/read-menu-photo.mts (a background function). The
-- price list it reads is shown on the place page, and the prices it finds for the place's own facts
-- (price level, day/week/month pass, meeting room per hour) become the uploader's answers for them.
--
-- Uses the hours reader secret (hours_reader_secret) plus one more Vault secret, set outside migrations:
--   menu_reader_url   https://cosurfing.app/api/read-menu-photo
-- Without it, uploads work as before and nothing is read. Older menu photos are read too: the retry
-- job picks up every approved menu photo without a reading, 20 per run.

create table if not exists public.menu_photo_reads (
  menu_id uuid primary key references public.place_menus (id) on delete cascade,
  attempts int not null default 0,
  requested_at timestamptz,
  read_at timestamptz,
  currency text,
  items jsonb,
  facts jsonb,
  error text,
  model text
);

alter table public.menu_photo_reads enable row level security;

drop policy if exists "admins read menu photo reads" on public.menu_photo_reads;
create policy "admins read menu photo reads" on public.menu_photo_reads
  for select to authenticated using ((select public.is_admin()));

-- [{ section, name, price, note }], price in `currency`; section and note may be null.
create or replace function public.menu_items_valid(p_items jsonb)
returns boolean
language sql
immutable
set search_path = public
as $$
  select coalesce(
    jsonb_typeof(p_items) = 'array'
    and jsonb_array_length(p_items) between 1 and 300
    and not exists (
      select 1 from jsonb_array_elements(p_items) i
       where jsonb_typeof(i) <> 'object'
          or jsonb_typeof(i -> 'name') is distinct from 'string'
          or char_length(btrim(i ->> 'name')) not between 1 and 120
          or jsonb_typeof(i -> 'price') is distinct from 'number'
          or (i ->> 'price')::numeric not between 0 and 100000
          or (i ? 'section' and jsonb_typeof(i -> 'section') not in ('string', 'null'))
          or char_length(coalesce(i ->> 'section', '')) > 80
          or (i ? 'note' and jsonb_typeof(i -> 'note') not in ('string', 'null'))
          or char_length(coalesce(i ->> 'note', '')) > 120
    ),
    false
  );
$$;

create or replace function public.request_menu_photo_read(p_menu uuid)
returns void
language plpgsql
security definer
set search_path = public, extensions, vault
as $$
declare
  v_url text;
  v_secret text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'menu_reader_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'hours_reader_secret';
  if v_url is null or v_secret is null then
    return;
  end if;
  insert into public.menu_photo_reads (menu_id, attempts, requested_at)
  values (p_menu, 1, now())
  on conflict (menu_id) do update
    set attempts = menu_photo_reads.attempts + 1, requested_at = now();
  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hours-reader-secret', v_secret),
    body := jsonb_build_object('menu_id', p_menu),
    timeout_milliseconds := 10000
  );
end;
$$;

create or replace function public.tg_place_menus_read_menu()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.kind = 'menu' and new.status = 'approved'
     and (tg_op = 'INSERT' or old.status is distinct from 'approved') then
    begin
      perform public.request_menu_photo_read(new.id);
    exception when others then
      raise warning 'menu photo read not requested for %: %', new.id, sqlerrm;
    end;
  end if;
  return null;
end;
$$;

drop trigger if exists place_menus_read_menu on public.place_menus;
create trigger place_menus_read_menu
  after insert or update of status on public.place_menus
  for each row execute function public.tg_place_menus_read_menu();

-- Photo to read for the Netlify function; empty when it is gone, not approved or already read.
create or replace function public.menu_photo_to_read(p_secret text, p_menu uuid)
returns table (path text, place_name text, category text, city_name text, country_name text)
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
    select m.path, p.name, p.category, c.name, c.country_name
      from public.place_menus m
      join public.places p on p.id = m.place_id
      left join public.cities c on c.id = p.city_id
     where m.id = p_menu
       and m.kind = 'menu'
       and m.status = 'approved'
       and not exists (select 1 from public.menu_photo_reads r where r.menu_id = m.id and r.read_at is not null);
end;
$$;

-- p_error 'failed: …' leaves the photo unread so the retry job tries again; any other result is final.
-- p_facts holds place fact values by key; only keys that apply to the place's category and pass
-- place_fact_value_ok are saved, as approved answers of the uploader.
create or replace function public.save_menu_photo_reading(
  p_secret text,
  p_menu uuid,
  p_currency text,
  p_items jsonb,
  p_facts jsonb,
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
  v_category text;
  v_items jsonb := case when public.menu_items_valid(p_items) then p_items end;
  v_currency text := case when p_currency ~ '^[A-Z]{3}$' then p_currency end;
  v_error text := left(p_error, 300);
  v_saved jsonb := '{}'::jsonb;
  f record;
begin
  if not public.hours_reader_secret_ok(p_secret) then
    raise exception 'forbidden';
  end if;
  select * into m from public.place_menus where id = p_menu and kind = 'menu' and status = 'approved';
  if m.id is null then
    return;
  end if;
  select category into v_category from public.places where id = m.place_id;
  if v_currency is null then
    v_items := null;
  end if;
  if p_items is not null and v_items is null and v_error is null then
    v_error := 'invalid_items';
  end if;

  if v_error is null and jsonb_typeof(p_facts) = 'object' then
    for f in select key, value from jsonb_each(p_facts) loop
      continue when not (
        (f.key = 'price_range' and v_category in ('cafe', 'library', 'hotel'))
        or (f.key = 'day_pass' and v_category in ('coworking', 'active'))
        or (f.key in ('week_pass', 'month_pass') and v_category = 'coworking')
        or (f.key = 'meeting_room_hour' and v_category in ('coworking', 'library', 'coliving', 'hotel'))
      );
      continue when not public.place_fact_value_ok(f.key, f.value);
      insert into public.place_facts (place_id, user_id, key, value, status)
      values (m.place_id, m.user_id, f.key, f.value, 'approved')
      on conflict (place_id, user_id, key) do update
        set value = excluded.value,
            status = 'approved',
            pending_value = null,
            pending_delete = false,
            updated_at = now();
      v_saved := v_saved || jsonb_build_object(f.key, f.value);
    end loop;
  end if;

  insert into public.menu_photo_reads (menu_id, attempts, requested_at)
  values (p_menu, 1, now())
  on conflict (menu_id) do nothing;
  update public.menu_photo_reads
     set read_at = case when v_error like 'failed:%' then null else now() end,
         currency = v_currency,
         items = case when v_error is null then v_items end,
         facts = nullif(v_saved, '{}'::jsonb),
         error = v_error,
         model = left(p_model, 60)
   where menu_id = p_menu;
end;
$$;

-- Price lists read from a place's approved menu photos, newest photo first.
create or replace function public.place_menu_prices(p_place uuid)
returns table (menu_id uuid, currency text, items jsonb, read_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select r.menu_id, r.currency, r.items, r.read_at
    from public.menu_photo_reads r
    join public.place_menus m on m.id = r.menu_id
   where m.place_id = p_place
     and m.kind = 'menu'
     and m.status = 'approved'
     and r.items is not null
   order by m.created_at desc;
$$;

-- Retries reads that never came back or failed, backing off to about a day in total, so photos uploaded
-- while the function is down are still read.
create or replace function public.retry_menu_photo_reads()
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
      left join public.menu_photo_reads r on r.menu_id = m.id
     where m.kind = 'menu' and m.status = 'approved'
       and (r.menu_id is null
            or (r.read_at is null and r.attempts < 8
                and r.requested_at < now() - interval '10 minutes' * power(2, r.attempts - 1)))
     order by m.created_at desc
     limit 20
  loop
    perform public.request_menu_photo_read(v_id);
  end loop;
end;
$$;

revoke all on function public.request_menu_photo_read(uuid) from public, anon, authenticated;
revoke all on function public.tg_place_menus_read_menu() from public, anon, authenticated;
revoke all on function public.retry_menu_photo_reads() from public, anon, authenticated;
revoke all on function public.menu_photo_to_read(text, uuid) from public;
revoke all on function public.save_menu_photo_reading(text, uuid, text, jsonb, jsonb, text, text) from public;
revoke all on function public.place_menu_prices(uuid) from public;
grant execute on function public.menu_photo_to_read(text, uuid) to anon, authenticated;
grant execute on function public.save_menu_photo_reading(text, uuid, text, jsonb, jsonb, text, text) to anon, authenticated;
grant execute on function public.place_menu_prices(uuid) to anon, authenticated;

select cron.schedule('cosurfing-read-menu-photos', '*/10 * * * *', $$select public.retry_menu_photo_reads()$$);
