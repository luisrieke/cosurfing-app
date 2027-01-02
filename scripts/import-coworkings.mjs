#!/usr/bin/env node
/**
 * Turns hand-checked coworking lists (scripts/data/coworkings-*.json, one file per city) into one
 * idempotent SQL statement (run it in the Supabase SQL editor or through the Supabase MCP).
 *
 *   node scripts/import-coworkings.mjs > /tmp/coworkings.sql                       # every coworkings-*.json
 *   node scripts/import-coworkings.mjs scripts/data/coworkings-hamburg.json > /tmp/hamburg.sql
 *
 * Every entry was checked on the operator's own pages; `sources` lists them and `confidence` says
 * how sure we are (medium = the site blocks direct reads, facts come from the operator's portal or
 * search copies of its pages). Descriptions are our own words.
 *
 * - An entry with `existing_slug` is the same venue as a place on the map already (usually an
 *   OpenStreetMap pin within a few metres). Its curated fields are written to that row and locked,
 *   so the crawler keeps them.
 * - Every other entry is added as a published coworking space (source "admin") in the city named
 *   by `city` (a city slug; outer districts can be closer to a neighbouring town's centre than to
 *   their own), or else in the nearest active city within MAX_CITY_KM. Entries without such a city
 *   are listed in `skipped`.
 * - `day_pass_eur` is the gross price for one day in the shared area as published (0 = free).
 *   `opening_hours` (OSM syntax) only when the operator publishes them; parsed by the hours trigger.
 * - Re-running updates admin rows of this import and the named existing places, nothing else.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAX_CITY_KM = 40;
const ACCESS = new Set(['open', 'registration', 'members']);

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
      .filter((f) => /^coworkings-.+\.json$/.test(f))
      .map((f) => path.join(dataDir, f));
if (files.length === 0) throw new Error('No coworkings-*.json files found');

const seen = new Set();
const items = files.flatMap((file) =>
  JSON.parse(readFileSync(file, 'utf8')).map((e) => {
    const slug = e.existing_slug ?? e.slug ?? slugify(`${e.name} ${e.town}`);
    if (seen.has(slug)) throw new Error(`Duplicate slug ${slug}`);
    seen.add(slug);
    if (!Number.isFinite(e.lat) || !Number.isFinite(e.lng)) throw new Error(`${e.name}: no coordinates`);
    if (!ACCESS.has(e.access)) throw new Error(`${e.name}: bad access value ${e.access}`);
    if (e.access_note && e.access_note.length > 200) throw new Error(`${e.name}: access_note is longer than 200 characters`);
    if (!e.sources?.length) throw new Error(`${e.name}: no sources`);
    if (e.day_pass_eur !== null && e.day_pass_eur !== undefined && !(e.day_pass_eur >= 0 && e.day_pass_eur < 1000)) {
      throw new Error(`${e.name}: implausible day pass ${e.day_pass_eur}`);
    }
    return {
      slug,
      existing: Boolean(e.existing_slug),
      city: e.city ?? null,
      name: e.name.slice(0, 120),
      description: e.description ?? null,
      address: e.address,
      lat: e.lat,
      lng: e.lng,
      website: e.website ?? null,
      opening_hours: e.opening_hours ?? null,
      day_pass_price_cents: e.day_pass_eur === null || e.day_pass_eur === undefined ? null : Math.round(e.day_pass_eur * 100),
      access: e.access,
      access_note: e.access_note ?? null,
      checked_on: e.checked_on,
    };
  }),
);

const json = JSON.stringify(items).replace(/'/g, "''");

process.stdout.write(`do $coworkings$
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
      slug text, existing boolean, city text, name text, description text, address text, lat double precision,
      lng double precision, website text, opening_hours text, day_pass_price_cents integer, access text,
      access_note text, checked_on date
    )
  loop
    if it.existing then
      v_lock := array['name', 'description', 'address', 'lat', 'lng', 'access', 'access_note'];
      if it.website is not null then v_lock := array_append(v_lock, 'website'); end if;
      if it.opening_hours is not null then v_lock := array_append(v_lock, 'opening_hours'); end if;
      if it.day_pass_price_cents is not null then v_lock := array_append(v_lock, 'day_pass_price_cents'); end if;
      update public.places set
        name = it.name,
        category = case when category = 'cafe' then category else 'coworking' end,
        description = it.description,
        address = it.address,
        lat = it.lat,
        lng = it.lng,
        website = coalesce(it.website, website),
        opening_hours = coalesce(it.opening_hours, opening_hours),
        hours_source = case when it.opening_hours is not null then 'website' else hours_source end,
        day_pass_price_cents = coalesce(it.day_pass_price_cents, day_pass_price_cents),
        access = it.access,
        access_note = it.access_note,
        status = case when status = 'needs_review' then 'published' else status end,
        last_verified_at = it.checked_on,
        locked_fields = (select coalesce(array_agg(distinct f), '{}') from unnest(locked_fields || v_lock) f)
      where slug = it.slug
      returning city_id into v_city;
      if v_city is not null then
        v_updated := v_updated || it.slug;
        v_cities := v_cities || v_city;
      else
        v_skipped := v_skipped || it.slug;
      end if;
      continue;
    end if;

    select c.id into v_city from public.cities c
     where c.status = 'active'
       and (it.city is null or c.slug = it.city)
       and public.approx_distance_km(c.lat, c.lng, it.lat, it.lng) <= ${MAX_CITY_KM}
     order by public.approx_distance_km(c.lat, c.lng, it.lat, it.lng)
     limit 1;
    if v_city is null then
      v_skipped := v_skipped || it.slug;
      continue;
    end if;

    insert into public.places (
      city_id, slug, name, category, status, source, description, address, lat, lng, website,
      opening_hours, hours_source, day_pass_price_cents, access, access_note, last_verified_at
    ) values (
      v_city, it.slug, it.name, 'coworking', 'published', 'admin', it.description, it.address, it.lat, it.lng,
      it.website, it.opening_hours, case when it.opening_hours is not null then 'website' end,
      it.day_pass_price_cents, it.access, it.access_note, it.checked_on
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
      day_pass_price_cents = excluded.day_pass_price_cents,
      access = excluded.access,
      access_note = excluded.access_note,
      last_verified_at = excluded.last_verified_at
     where places.category = 'coworking' and places.source = 'admin';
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
  raise notice 'added or refreshed: %', array_length(v_added, 1);
  raise notice 'existing places updated: %', v_updated;
  raise notice 'skipped (no city, or slug taken by another place): %', v_skipped;
end
$coworkings$;
`);
