#!/usr/bin/env node
/**
 * Turns hand-checked lists of work-friendly cafés (scripts/data/cafes-*.json, one file per city)
 * into one idempotent SQL statement (run it in the Supabase SQL editor or through the Supabase MCP).
 *
 *   node scripts/import-work-cafes.mjs > /tmp/cafes.sql
 *   node scripts/import-work-cafes.mjs scripts/data/cafes-frankfurt.json > /tmp/frankfurt-cafes.sql
 *
 * Facts come from the café's own site or from remote-work guides that tested it; `sources` lists
 * them. Descriptions are our own words.
 *
 * - An entry with `existing_slug` is a café on the map already (usually from OpenStreetMap). The
 *   fields given are written to that row and locked, so the crawler keeps them.
 * - Every other entry is added as a published café (source "admin") in the nearest active city
 *   within MAX_CITY_KM. Entries without such a city are listed in `skipped`.
 * - `wifi` yes/no/unknown, `power_outlets` plenty/some/none; null leaves the field as it is.
 * - `laptops`: "weekdays" (Mo-Fr allowed, weekends not), "all" (every day) or null (not known).
 * - Re-running updates admin rows of this import and the named existing places, nothing else.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAX_CITY_KM = 40;
const WIFI = new Set(['yes', 'no', 'unknown']);
const OUTLETS = new Set(['plenty', 'some', 'none']);
const DAYS = ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'];
const LAPTOPS = {
  all: Object.fromEntries(DAYS.map((d) => [d, { mode: 'all' }])),
  weekdays: Object.fromEntries(DAYS.map((d) => [d, { mode: d === 'sa' || d === 'su' ? 'none' : 'all' }])),
};

function slugify(input) {
  return input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/æ/gi, 'ae')
    .replace(/ø/gi, 'o')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/, '');
}

const dataDir = path.join(root, 'scripts/data');
const files = process.argv.slice(2).length
  ? process.argv.slice(2)
  : readdirSync(dataDir)
      .filter((f) => /^cafes-.+\.json$/.test(f))
      .map((f) => path.join(dataDir, f));
if (files.length === 0) throw new Error('No cafes-*.json files found');

const seen = new Set();
const items = files.flatMap((file) =>
  JSON.parse(readFileSync(file, 'utf8')).map((e) => {
    const existing = Boolean(e.existing_slug);
    if (!existing && !e.town) throw new Error(`${e.name}: no town`);
    const slug = e.existing_slug ?? e.slug ?? slugify(`${e.name} ${e.town}`);
    if (seen.has(slug)) throw new Error(`Duplicate slug ${slug}`);
    seen.add(slug);
    if (!existing && (!Number.isFinite(e.lat) || !Number.isFinite(e.lng))) throw new Error(`${e.name}: no coordinates`);
    if (!existing && !e.address) throw new Error(`${e.name}: no address`);
    if (e.wifi != null && !WIFI.has(e.wifi)) throw new Error(`${e.name}: bad wifi value ${e.wifi}`);
    if (e.power_outlets != null && !OUTLETS.has(e.power_outlets)) throw new Error(`${e.name}: bad power_outlets ${e.power_outlets}`);
    if (e.laptops != null && !LAPTOPS[e.laptops]) throw new Error(`${e.name}: bad laptops value ${e.laptops}`);
    if (e.laptop_rules && e.laptop_rules.length > 500) throw new Error(`${e.name}: laptop_rules is longer than 500 characters`);
    if (!e.sources?.length) throw new Error(`${e.name}: no sources`);
    return {
      slug,
      existing,
      name: e.name.slice(0, 120),
      description: e.description ?? null,
      address: e.address ?? null,
      lat: e.lat ?? null,
      lng: e.lng ?? null,
      website: e.website ?? null,
      opening_hours: e.opening_hours ?? null,
      wifi: e.wifi ?? null,
      power_outlets: e.power_outlets ?? null,
      laptop_hours: e.laptops ? LAPTOPS[e.laptops] : null,
      laptop_rules: e.laptop_rules ?? null,
      checked_on: e.checked_on,
    };
  }),
);

const json = JSON.stringify(items).replace(/'/g, "''");

process.stdout.write(`do $cafes$
declare
  it record;
  v_city uuid;
  v_cities uuid[] := '{}';
  v_lock text[];
  v_added text[] := '{}';
  v_updated text[] := '{}';
  v_skipped text[] := '{}';
begin
  perform set_config('cosurfing.bulk', 'on', true);
  for it in
    select * from jsonb_to_recordset('${json}'::jsonb) as x(
      slug text, existing boolean, name text, description text, address text, lat double precision,
      lng double precision, website text, opening_hours text, wifi text, power_outlets text,
      laptop_hours jsonb, laptop_rules text, checked_on date
    )
  loop
    if it.existing then
      v_lock := array['name'];
      if it.description is not null then v_lock := array_append(v_lock, 'description'); end if;
      if it.address is not null then v_lock := array_append(v_lock, 'address'); end if;
      if it.website is not null then v_lock := array_append(v_lock, 'website'); end if;
      if it.opening_hours is not null then v_lock := array_append(v_lock, 'opening_hours'); end if;
      if it.wifi is not null then v_lock := array_append(v_lock, 'wifi'); end if;
      if it.power_outlets is not null then v_lock := array_append(v_lock, 'power_outlets'); end if;
      if it.laptop_hours is not null then v_lock := array_append(v_lock, 'laptop_hours'); end if;
      if it.laptop_rules is not null then v_lock := array_append(v_lock, 'laptop_rules'); end if;
      update public.places set
        name = it.name,
        description = coalesce(it.description, description),
        address = coalesce(it.address, address),
        website = coalesce(it.website, website),
        opening_hours = coalesce(it.opening_hours, opening_hours),
        hours_source = case when it.opening_hours is not null then 'website' else hours_source end,
        wifi = coalesce(it.wifi, wifi),
        power_outlets = coalesce(it.power_outlets, power_outlets),
        laptop_hours = coalesce(it.laptop_hours, laptop_hours),
        laptop_source = case when it.laptop_hours is not null then 'team' else laptop_source end,
        laptop_rules = coalesce(it.laptop_rules, laptop_rules),
        last_verified_at = it.checked_on,
        locked_fields = (select coalesce(array_agg(distinct f), '{}') from unnest(locked_fields || v_lock) f)
      where slug = it.slug and category = 'cafe'
      returning city_id into v_city;
      if found then
        v_updated := v_updated || it.slug;
        v_cities := v_cities || v_city;
      else
        v_skipped := v_skipped || it.slug;
      end if;
      continue;
    end if;

    select c.id into v_city from public.cities c
     where c.status = 'active'
       and public.approx_distance_km(c.lat, c.lng, it.lat, it.lng) <= ${MAX_CITY_KM}
     order by public.approx_distance_km(c.lat, c.lng, it.lat, it.lng)
     limit 1;
    if v_city is null then
      v_skipped := v_skipped || it.slug;
      continue;
    end if;

    insert into public.places (
      city_id, slug, name, category, status, source, description, address, lat, lng, website,
      opening_hours, hours_source, wifi, power_outlets, laptop_hours, laptop_source, laptop_rules, last_verified_at
    ) values (
      v_city, it.slug, it.name, 'cafe', 'published', 'admin', it.description, it.address, it.lat, it.lng,
      it.website, it.opening_hours, case when it.opening_hours is not null then 'website' end,
      coalesce(it.wifi, 'unknown'), coalesce(it.power_outlets, 'unknown'), it.laptop_hours,
      case when it.laptop_hours is not null then 'team' end, it.laptop_rules, it.checked_on
    )
    on conflict (slug) do update set
      city_id = excluded.city_id,
      name = excluded.name,
      description = excluded.description,
      address = excluded.address,
      lat = excluded.lat,
      lng = excluded.lng,
      website = excluded.website,
      opening_hours = excluded.opening_hours,
      hours_source = excluded.hours_source,
      wifi = excluded.wifi,
      power_outlets = excluded.power_outlets,
      laptop_hours = excluded.laptop_hours,
      laptop_source = excluded.laptop_source,
      laptop_rules = excluded.laptop_rules,
      last_verified_at = excluded.last_verified_at
     where places.category = 'cafe' and places.source = 'admin';
    if found then
      v_added := v_added || it.slug;
      v_cities := v_cities || v_city;
    else
      v_skipped := v_skipped || it.slug;
    end if;
  end loop;
  perform set_config('cosurfing.bulk', 'off', true);

  for v_city in select distinct unnest(v_cities) loop
    perform public.refresh_city_stats(v_city);
  end loop;
  raise notice 'added or refreshed: %', v_added;
  raise notice 'existing places updated: %', v_updated;
  raise notice 'skipped (no city, or slug taken by another place): %', v_skipped;
end
$cafes$;
`);
