-- Street addresses for places whose OSM element carries none. The lookup-addresses function asks
-- Overpass for the element's current tags, an addressed building around the pin, or the nearest
-- house number, and saves what it finds here. scripts/backfill-addresses.ts uses the same lookup for
-- the one-off backfill of all existing places.
-- Keep in sync with src/lib/types.ts (Place.address_source).

alter table public.places
  add column if not exists address_source text
    check (address_source in ('osm_building', 'osm_nearby'));

comment on column public.places.address_source is
  'null: entered or tagged on the place itself; osm_building: the addressed building the pin lies in, or an address point within 10 m; osm_nearby: nearest house number within 25 m.';

-- Whoever writes the address next (crawler, admin, research) owns it.
create or replace function public.places_reset_address_source()
returns trigger
language plpgsql
as $$
begin
  if new.address is distinct from old.address and new.address_source is not distinct from old.address_source then
    new.address_source := null;
  end if;
  return new;
end;
$$;

drop trigger if exists places_reset_address_source on public.places;
create trigger places_reset_address_source
  before update of address on public.places
  for each row execute function public.places_reset_address_source();

-- Separate table so a lookup without result does not touch places (updated_at, score and hours triggers).
create table if not exists public.place_address_checks (
  place_id uuid primary key references public.places (id) on delete cascade,
  checked_at timestamptz not null default now(),
  found boolean not null default false
);

alter table public.place_address_checks enable row level security;
revoke all on public.place_address_checks from anon, authenticated;

create index if not exists places_missing_address_idx
  on public.places (city_id, id)
  where status = 'published' and address is null;

-- ---------------------------------------------------------------------------
-- Queue (service role only)
-- ---------------------------------------------------------------------------

create or replace function public.claim_address_lookup(p_limit integer default 100)
returns table (id uuid, lat double precision, lng double precision, osm_type text, osm_id bigint)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
    with picked as (
      select p.id, p.lat, p.lng, p.osm_type, p.osm_id
        from public.places p
        left join public.place_address_checks c on c.place_id = p.id
       where p.status = 'published'
         and p.address is null
         and p.lat is not null
         and not ('address' = any(coalesce(p.locked_fields, '{}')))
         -- OSM keeps growing: retry places without a result every 60 days.
         and (c.place_id is null or c.checked_at < now() - interval '60 days')
       -- One city per batch keeps the Overpass request small.
       order by c.checked_at nulls first, p.city_id, p.id
       limit least(greatest(p_limit, 1), 500)
    ),
    marked as (
      insert into public.place_address_checks as c (place_id, checked_at, found)
      select picked.id, now(), false from picked
      on conflict (place_id) do update set checked_at = excluded.checked_at, found = false
      returning c.place_id
    )
    select picked.id, picked.lat, picked.lng, picked.osm_type, picked.osm_id
      from picked
      join marked on marked.place_id = picked.id;
end;
$$;

-- p_results: [{ "id": uuid, "address": text, "source": null | "osm_building" | "osm_nearby" }]
create or replace function public.save_address_lookup(p_results jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  with r as (
    select x.id, left(btrim(x.address), 200) as address, x.source
      from jsonb_to_recordset(p_results) as x(id uuid, address text, source text)
     where coalesce(btrim(x.address), '') <> ''
       and (x.source is null or x.source in ('osm_building', 'osm_nearby'))
  ),
  changed as (
    update public.places p
       set address = r.address,
           address_source = r.source
      from r
     where p.id = r.id
       and coalesce(p.address, '') = ''
       and not ('address' = any(coalesce(p.locked_fields, '{}')))
    returning p.id
  ),
  noted as (
    insert into public.place_address_checks (place_id, checked_at, found)
    select id, now(), true from changed
    on conflict (place_id) do update set checked_at = excluded.checked_at, found = true
    returning 1
  )
  select count(*) into v_count from noted;
  return v_count;
end;
$$;

revoke all on function public.claim_address_lookup(integer) from public, anon, authenticated;
revoke all on function public.save_address_lookup(jsonb) from public, anon, authenticated;
grant execute on function public.claim_address_lookup(integer) to service_role;
grant execute on function public.save_address_lookup(jsonb) to service_role;

-- New places from the city crawler get their address within minutes.
select cron.unschedule('cosurfing-lookup-addresses')
 where exists (select 1 from cron.job where jobname = 'cosurfing-lookup-addresses');
select cron.schedule(
  'cosurfing-lookup-addresses',
  '*/5 * * * *',
  $$select public.invoke_crawler('lookup-addresses')
     where exists (
       select 1 from public.places p
        where p.status = 'published' and p.address is null and p.lat is not null
          and not ('address' = any(coalesce(p.locked_fields, '{}')))
          and not exists (
            select 1 from public.place_address_checks c
             where c.place_id = p.id and c.checked_at >= now() - interval '60 days'
          )
     )$$
);
