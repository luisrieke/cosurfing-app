#!/usr/bin/env node
/**
 * Adds a city for every discovery candidate that waits in "No city yet" (status no_city: good enough to
 * publish, but no Cosurfing city within discovery_settings.max_city_km). Each candidate gets the GeoNames
 * town (cities1000, CC BY 4.0) it belongs to, with cover photos from Wikimedia Commons, and the SQL
 * publishes the candidates once the towns exist.
 *
 *   1. Export the waiting candidates and the existing cities (Supabase SQL editor or MCP), save as JSON:
 *        select json_agg(json_build_object('id', id, 'name', name, 'lat', lat, 'lng', lng,
 *                                          'listed', status_reason = 'listed_no_city'))
 *          from discovery_candidates
 *         where status = 'no_city'
 *            or (category = 'campus' and status = 'unverifiable' and status_reason = 'listed_no_city'
 *                and public.discovery_listed_campus(name, kind, coalesce(osm_tags, '{}'::jsonb)));
 *        select json_agg(json_build_array(name, country_code, slug, geonames_id)) from cities;
 *   2. node scripts/import-discovery-towns.mjs candidates.json cities.json /tmp/towns
 *      writes scripts/data/discovery-towns.generated.json and /tmp/towns/towns-N.sql + publish.sql
 *   3. Run the towns-N.sql files, then publish.sql.
 *
 * A town is picked by population / (distance + 2 km)², among towns within PICK_KM, so a gym on the edge
 * of a small village goes to the market town next door; without one, the nearest town within the
 * pipeline's 40 km. Towns closer than MERGE_KM to a bigger picked town are folded into it. A town whose
 * name a city in the same country already has gets its region in brackets ("Springfield (Missouri)").
 * New cities start with crawl_status pending, so the place crawler picks them up; their hotel lobbies
 * are queued for the discovery pipeline as well.
 *
 * Listed campus libraries (`listed: true`: university libraries without a website, published by name once
 * a city exists) only get a town of their own when it collects at least MIN_LISTED of them, so a single
 * research station does not become a city. publish.sql then runs discovery_publish_listed_campus for them.
 */
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { coverFields, commonsInfo, fileNameFromCommonsUrl, isCollage, sparql, USER_AGENT } from './lib/covers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [candidatesFile, citiesFile, outDir] = process.argv.slice(2);
if (!candidatesFile || !citiesFile || !outDir) {
  console.error('Usage: node scripts/import-discovery-towns.mjs candidates.json cities.json out-dir');
  process.exit(1);
}

const PICK_KM = 25;
const MAX_KM = 40;
const MERGE_KM = 10;
const BATCH = 150;
const MIN_LISTED = 2;
const EXCLUDED_CODES = new Set(['PPLX', 'PPLH', 'PPLQ', 'PPLW', 'PPLCH', 'PPLR', 'STLMT']);

const cacheDir = path.join(tmpdir(), 'cosurfing-geonames');
mkdirSync(cacheDir, { recursive: true });

async function download(url, file) {
  const target = path.join(cacheDir, file);
  if (existsSync(target)) return target;
  console.error(`Downloading ${url}`);
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  writeFileSync(target, Buffer.from(await res.arrayBuffer()));
  return target;
}

function slugify(input) {
  return input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/ł/g, 'l')
    .replace(/ħ/g, 'h')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
}

function distanceKm(a, b) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

function crawlRadiusKm(population) {
  const r = 3 + 2.2 * Math.sqrt((population ?? 0) / 100_000);
  return Math.round(Math.min(25, Math.max(3, r)) * 10) / 10;
}

function zoomFor(radiusKm) {
  if (radiusKm <= 4) return 14;
  if (radiusKm <= 8) return 13;
  if (radiusKm <= 15) return 12;
  return 11;
}

async function loadTowns() {
  const zip = await download('https://download.geonames.org/export/dump/cities1000.zip', 'cities1000.zip');
  const countryFile = await download('https://download.geonames.org/export/dump/countryInfo.txt', 'countryInfo.txt');
  const admin1File = await download('https://download.geonames.org/export/dump/admin1CodesASCII.txt', 'admin1.txt');
  const countries = new Map();
  for (const line of readFileSync(countryFile, 'utf8').split('\n')) {
    if (!line || line.startsWith('#')) continue;
    const c = line.split('\t');
    countries.set(c[0], { name: c[4], continent: c[8] });
  }
  const admin1 = new Map();
  for (const line of readFileSync(admin1File, 'utf8').split('\n')) {
    if (!line) continue;
    const c = line.split('\t');
    admin1.set(c[0], c[1]);
  }
  const text = execFileSync('unzip', ['-p', zip, 'cities1000.txt'], { maxBuffer: 256 * 1024 * 1024 }).toString('utf8');
  const towns = [];
  for (const line of text.split('\n')) {
    if (!line) continue;
    const c = line.split('\t');
    if (c[6] !== 'P' || EXCLUDED_CODES.has(c[7])) continue;
    const country = countries.get(c[8]);
    if (!country) continue;
    towns.push({
      geonames_id: Number(c[0]),
      name: c[1],
      country_code: c[8],
      country_name: country.name,
      continent: country.continent || null,
      region: admin1.get(`${c[8]}.${c[10]}`) ?? null,
      lat: Number(c[4]),
      lng: Number(c[5]),
      population: Number(c[14]) || 0,
      timezone: c[17] || null,
    });
  }
  return towns;
}

/** Towns bucketed by whole degree, so a candidate only looks at the nine cells around it. */
function grid(towns) {
  const cells = new Map();
  for (const t of towns) {
    const key = `${Math.floor(t.lat)}|${Math.floor(t.lng)}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(t);
  }
  return (p) => {
    const out = [];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) out.push(...(cells.get(`${Math.floor(p.lat) + dy}|${Math.floor(p.lng) + dx}`) ?? []));
    }
    return out;
  };
}

function pickTown(candidate, near) {
  let best = null;
  let bestScore = -1;
  let nearest = null;
  let nearestKm = Infinity;
  for (const t of near(candidate)) {
    const km = distanceKm(candidate, t);
    if (km < nearestKm) {
      nearest = t;
      nearestKm = km;
    }
    if (km > PICK_KM) continue;
    const score = Math.max(t.population, 1) / (km + 2) ** 2;
    if (score > bestScore) {
      best = t;
      bestScore = score;
    }
  }
  return best ?? (nearestKm <= MAX_KM ? nearest : null);
}

async function covers(towns) {
  const images = new Map();
  for (let i = 0; i < towns.length; i += 150) {
    const values = towns
      .slice(i, i + 150)
      .map((t) => `"${t.geonames_id}"`)
      .join(' ');
    const rows = await sparql(`SELECT ?gn ?img WHERE { VALUES ?gn { ${values} } ?item wdt:P1566 ?gn; wdt:P18 ?img. }`);
    for (const r of rows) {
      const id = Number(r.gn.value);
      if (!images.has(id)) images.set(id, fileNameFromCommonsUrl(r.img.value));
    }
  }
  const info = await commonsInfo([...images.values()]);
  let found = 0;
  for (const t of towns) {
    const cover = info.get(images.get(t.geonames_id));
    if (!cover || isCollage(cover)) continue;
    Object.assign(t, coverFields(cover));
    found += 1;
  }
  console.error(`Covers: ${found}/${towns.length}`);
}

const lit = (value) => `'${JSON.stringify(value).replace(/'/g, "''")}'::jsonb`;

function townsSql(batch) {
  return `insert into public.cities (
  slug, name, country_code, country_name, lat, lng, zoom, status, geonames_id, population, continent,
  region, timezone, crawl_radius_km, cover_url, cover_thumb_url, cover_attribution, cover_source_url
)
select t.slug, t.name, t.country_code, t.country_name, t.lat, t.lng, t.zoom, 'active', t.geonames_id, t.population,
       t.continent, t.region, t.timezone, t.crawl_radius_km, t.cover_url, t.cover_thumb_url, t.cover_attribution,
       t.cover_source_url
  from jsonb_to_recordset(${lit(batch)}) as t(
    slug text, name text, country_code text, country_name text, lat double precision, lng double precision,
    zoom int, geonames_id int, population int, continent text, region text, timezone text,
    crawl_radius_km numeric, cover_url text, cover_thumb_url text, cover_attribution text, cover_source_url text
  )
 where not exists (select 1 from public.cities c where c.geonames_id = t.geonames_id)
on conflict do nothing;

insert into public.discovery_tiles (category, south, west, north, east, city_id, priority)
select 'hotel',
       c.lat - c.crawl_radius_km / 111.0,
       c.lng - c.crawl_radius_km / (111.0 * greatest(cos(radians(c.lat)), 0.05)),
       c.lat + c.crawl_radius_km / 111.0,
       c.lng + c.crawl_radius_km / (111.0 * greatest(cos(radians(c.lat)), 0.05)),
       c.id,
       5
  from public.cities c
 where c.slug in (${batch.map((t) => `'${t.slug.replace(/'/g, "''")}'`).join(', ')})
on conflict (category, south, west, north, east) do nothing;
`;
}

// Gyms whose OpenStreetMap entry has no website miss the pipeline's gym rule; they waited in
// "No city yet" as public gyms, so they are published as an admin approval would.
const publishSql = (ids) => `do $$
declare
  r record;
  v jsonb;
begin
  perform set_config('cosurfing.bulk', 'on', true);
  for r in
    select id, category, kind, name, osm_tags from public.discovery_candidates
     where id = any('{${ids.join(',')}}'::uuid[]) and status in ('no_city', 'insufficient')
  loop
    v := public.discovery_apply(r.id, false);
    if v ->> 'status' is distinct from 'published' and v ->> 'verdict' <> 'rejected'
       and r.category = 'active' and r.kind in ('climbing_gym', 'bouldering_gym')
       and public.discovery_public_gym(r.name, coalesce(r.osm_tags, '{}'::jsonb)) then
      v := public.discovery_publish(r.id);
      update public.discovery_candidates set reviewed_at = now() where id = r.id and status = 'published';
    end if;
  end loop;
  perform set_config('cosurfing.bulk', 'off', true);
end;
$$;

select public.refresh_city_stats(city_id)
  from (select distinct city_id from public.discovery_candidates
         where id = any('{${ids.join(',')}}'::uuid[]) and status = 'published' and city_id is not null) t;
`;

async function main() {
  const candidates = JSON.parse(readFileSync(candidatesFile, 'utf8')).map((c) => ({ ...c, lat: Number(c.lat), lng: Number(c.lng) }));
  const existing = JSON.parse(readFileSync(citiesFile, 'utf8'));
  const takenNames = new Set(existing.map(([name, cc]) => `${name.toLowerCase()}|${cc.toUpperCase()}`));
  const takenSlugs = new Set(existing.map(([, , slug]) => slug));
  const takenGeonames = new Set(existing.map(([, , , id]) => id).filter(Boolean));

  const near = grid(await loadTowns());
  const picked = new Map();
  const unplaced = [];
  for (const c of candidates) {
    const town = pickTown(c, near);
    if (!town) {
      unplaced.push(c);
      continue;
    }
    if (!picked.has(town.geonames_id)) picked.set(town.geonames_id, { ...town, candidates: [] });
    picked.get(town.geonames_id).candidates.push(c);
  }

  const kept = [];
  for (const town of [...picked.values()].sort((a, b) => b.population - a.population)) {
    const host = kept.find((k) => distanceKm(k, town) < MERGE_KM && town.candidates.every((c) => distanceKm(k, c) <= MAX_KM));
    if (host) host.candidates.push(...town.candidates);
    else if (!takenGeonames.has(town.geonames_id)) kept.push(town);
  }

  const towns = [];
  let tooFew = 0;
  for (const t of kept) {
    if (t.candidates.every((c) => c.listed) && t.candidates.length < MIN_LISTED) {
      tooFew += t.candidates.length;
      continue;
    }
    let name = t.name;
    if (takenNames.has(`${name.toLowerCase()}|${t.country_code}`)) {
      name = t.region ? `${t.name} (${t.region})` : null;
      if (!name || takenNames.has(`${name.toLowerCase()}|${t.country_code}`)) {
        console.error(`  ! ${t.name} (${t.country_code}) skipped: name taken`);
        continue;
      }
    }
    takenNames.add(`${name.toLowerCase()}|${t.country_code}`);
    let slug = slugify(name) || `city-${t.geonames_id}`;
    if (takenSlugs.has(slug)) slug = `${slug}-${t.country_code.toLowerCase()}`;
    if (takenSlugs.has(slug)) slug = `${slug}-${t.geonames_id}`;
    takenSlugs.add(slug);
    const radius = crawlRadiusKm(t.population);
    towns.push({
      slug,
      name,
      country_code: t.country_code,
      country_name: t.country_name,
      continent: t.continent,
      region: t.region,
      timezone: t.timezone,
      lat: t.lat,
      lng: t.lng,
      population: t.population,
      geonames_id: t.geonames_id,
      crawl_radius_km: radius,
      zoom: zoomFor(radius),
      places: t.candidates.map((c) => c.name),
    });
  }
  console.error(`${candidates.length} candidates -> ${towns.length} towns (${unplaced.length} without a town within ${MAX_KM} km)`);
  for (const c of unplaced) console.error(`  ! no town: ${c.name} (${c.lat}, ${c.lng})`);
  if (tooFew) console.error(`${tooFew} listed campus libraries left out: fewer than ${MIN_LISTED} in their town`);

  await covers(towns);
  writeFileSync(path.join(root, 'scripts/data/discovery-towns.generated.json'), JSON.stringify(towns, null, 1));

  mkdirSync(outDir, { recursive: true });
  const rows = towns.map(({ places: _places, ...t }) => t);
  for (let i = 0; i < rows.length; i += BATCH) {
    writeFileSync(path.join(outDir, `towns-${i / BATCH + 1}.sql`), townsSql(rows.slice(i, i + BATCH)));
  }
  const ids = candidates.filter((c) => !c.listed && c.id).map((c) => c.id);
  const listedSql = candidates.some((c) => c.listed)
    ? '\n-- Listed campus libraries: repeat until it returns 0, or leave it to the cosurfing-discovery-listed-campus cron.\nselect public.discovery_publish_listed_campus(300);\n'
    : '';
  writeFileSync(path.join(outDir, 'publish.sql'), (ids.length ? publishSql(ids) : '') + listedSql);
  console.error(`Wrote ${Math.ceil(rows.length / BATCH)} town batches and publish.sql to ${outDir}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
