-- lookup-addresses writes "1161 Mission Street" in countries that put the house number first,
-- so the queue also hands out the place's country.

drop function if exists public.claim_address_lookup(integer);

create function public.claim_address_lookup(p_limit integer default 100)
returns table (id uuid, lat double precision, lng double precision, osm_type text, osm_id bigint, country_code text)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
    with picked as (
      select p.id, p.lat, p.lng, p.osm_type, p.osm_id, ci.country_code
        from public.places p
        left join public.cities ci on ci.id = p.city_id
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
    select picked.id, picked.lat, picked.lng, picked.osm_type, picked.osm_id, picked.country_code
      from picked
      join marked on marked.place_id = picked.id;
end;
$$;

revoke all on function public.claim_address_lookup(integer) from public, anon, authenticated;
grant execute on function public.claim_address_lookup(integer) to service_role;

-- The first runs wrote every address street first; put the number first where that is the custom.
-- The trigger would take this rewrite for a new owner of the address and clear address_source.
alter table public.places disable trigger places_reset_address_source;
update public.places p
   set address = regexp_replace(p.address, '^(.+?) ([0-9][^ ,]*)(,|$)', '\2 \1\3')
  from public.cities ci
 where ci.id = p.city_id
   and p.address_source is not null
   and ci.country_code in ('US', 'CA', 'GB', 'IE', 'AU', 'NZ', 'FR', 'LU', 'MC', 'SG', 'MY', 'PH', 'ZA', 'IN', 'HK', 'IL')
   and p.address ~ '^.+? [0-9][^ ,]*(,|$)';
alter table public.places enable trigger places_reset_address_source;
