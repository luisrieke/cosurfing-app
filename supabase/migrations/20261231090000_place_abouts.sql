-- "About" texts in German and English, written about the place in the third person instead of showing
-- the venue's own "we ..." website text. The text is written the first time someone opens the place
-- (get_place_about -> pg_net -> netlify/functions/write-place-about.mts) and again when its source
-- (places.description, else web_facts.description) changes. Until then the app shows the source.
--
-- No new Vault secrets: uses hours_reader_secret, and the host of menu_reader_url.

create table if not exists public.place_abouts (
  place_id uuid primary key references public.places (id) on delete cascade,
  -- The text de/en were written from; a different current source makes them outdated.
  source_text text not null,
  de text,
  en text,
  attempts int not null default 0,
  requested_at timestamptz,
  written_at timestamptz,
  -- 'unusable': the source says nothing about the place (only an address, a slogan, ...).
  error text,
  model text
);

create index if not exists place_abouts_requested_at on public.place_abouts (requested_at);

-- Only read and written through the functions below.
alter table public.place_abouts enable row level security;
revoke all on public.place_abouts from anon, authenticated;

create or replace function public.place_about_source(p public.places)
returns text
language sql
immutable
set search_path = public
as $$
  select coalesce(nullif(btrim(p.description), ''), nullif(btrim(p.web_facts -> 'description' ->> 'value'), ''));
$$;

-- status: 'ready' (de and en are set), 'pending' (being written, ask again), 'unusable' or 'none'.
create or replace function public.get_place_about(p_place uuid)
returns table (status text, de text, en text)
language plpgsql
volatile
security definer
set search_path = public, extensions, vault
as $$
declare
  v_source text;
  a public.place_abouts%rowtype;
  v_url text;
  v_secret text;
  v_claimed uuid;
begin
  select public.place_about_source(p) into v_source
    from public.places p where p.id = p_place and p.status = 'published';
  if v_source is null then
    return query select 'none'::text, null::text, null::text;
    return;
  end if;

  select * into a from public.place_abouts x where x.place_id = p_place;
  if a.source_text = v_source then
    if a.written_at is not null then
      return query select case when a.error is null then 'ready' else 'unusable' end, a.de, a.en;
      return;
    end if;
    if a.requested_at > now() - interval '1 minute' then
      return query select 'pending'::text, null::text, null::text;
      return;
    end if;
    if a.attempts >= 5 or a.requested_at > now() - interval '10 minutes' * power(2, a.attempts - 1) then
      return query select 'none'::text, null::text, null::text;
      return;
    end if;
  end if;

  select regexp_replace(decrypted_secret, '/api/.*$', '/api/write-place-about') into v_url
    from vault.decrypted_secrets where name = 'menu_reader_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'hours_reader_secret';
  -- Anyone can open a place page, so the number of model calls per hour is capped.
  if v_url is null or v_secret is null
     or (select count(*) from public.place_abouts x where x.requested_at > now() - interval '1 hour') >= 500 then
    return query select 'none'::text, null::text, null::text;
    return;
  end if;

  -- Of several visitors at the same moment only one gets the row and sends the request.
  insert into public.place_abouts as x (place_id, source_text, attempts, requested_at)
  values (p_place, v_source, 1, now())
  on conflict (place_id) do update
    set attempts = case when x.source_text = excluded.source_text then x.attempts + 1 else 1 end,
        source_text = excluded.source_text,
        requested_at = now(),
        de = null, en = null, written_at = null, error = null, model = null
    where x.source_text <> excluded.source_text
       or (x.written_at is null and x.requested_at <= now() - interval '1 minute')
  returning x.place_id into v_claimed;

  if v_claimed is not null then
    perform net.http_post(
      url := v_url,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-hours-reader-secret', v_secret),
      body := jsonb_build_object('place_id', p_place),
      timeout_milliseconds := 10000
    );
  end if;
  return query select 'pending'::text, null::text, null::text;
end;
$$;

-- Source text for the Netlify function; empty when nothing is waiting to be written.
create or replace function public.place_about_to_write(p_secret text, p_place uuid)
returns table (source_text text, place_name text, category text, city_name text)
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
    select a.source_text, p.name, p.category::text, c.name
      from public.place_abouts a
      join public.places p on p.id = a.place_id
      left join public.cities c on c.id = p.city_id
     where a.place_id = p_place and a.written_at is null and p.status = 'published';
end;
$$;

-- p_error 'failed: ...' leaves the text open for another attempt; 'unusable' is final for this source.
create or replace function public.save_place_about(
  p_secret text,
  p_place uuid,
  p_source text,
  p_de text,
  p_en text,
  p_error text,
  p_model text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_de text := nullif(btrim(p_de), '');
  v_en text := nullif(btrim(p_en), '');
  v_error text := left(p_error, 300);
begin
  if not public.hours_reader_secret_ok(p_secret) then
    raise exception 'forbidden';
  end if;
  if v_error is null and (v_de is null or v_en is null or char_length(v_de) > 1500 or char_length(v_en) > 1500) then
    v_error := 'failed: invalid text';
  end if;
  update public.place_abouts
     set de = case when v_error is null then v_de end,
         en = case when v_error is null then v_en end,
         error = v_error,
         written_at = case when v_error like 'failed:%' then null else now() end,
         model = left(p_model, 60)
   where place_id = p_place and source_text = p_source and written_at is null;
end;
$$;

revoke all on function public.place_about_source(public.places) from public, anon, authenticated;
revoke all on function public.get_place_about(uuid) from public;
revoke all on function public.place_about_to_write(text, uuid) from public;
revoke all on function public.save_place_about(text, uuid, text, text, text, text, text) from public;
grant execute on function public.get_place_about(uuid) to anon, authenticated;
grant execute on function public.place_about_to_write(text, uuid) to anon, authenticated;
grant execute on function public.save_place_about(text, uuid, text, text, text, text, text) to anon, authenticated;

-- COBL in Kiel, written by hand from its website.
insert into public.place_abouts (place_id, source_text, de, en, written_at)
select p.id,
       public.place_about_source(p),
       'Das COBL ist ein Coworking Space von opencampus.sh in der Legienstraße 40 in Kiel. Es verbindet flexibles Arbeiten mit einer bunten Community, Specialty Coffee, Events und Kultur. Zum Haus gehören ein separater Besprechungsraum, ein Balkon und ein Wintergarten.',
       'COBL is a coworking space run by opencampus.sh at Legienstraße 40 in Kiel. It combines flexible work with a diverse community, specialty coffee, events and culture. There is a separate meeting room, a balcony and a winter garden.',
       now()
  from public.places p
 where p.slug = 'cobl-kiel' and public.place_about_source(p) is not null
on conflict (place_id) do nothing;
