#!/usr/bin/env node
/**
 * Imports every city with at least 500,000 inhabitants (GeoNames, CC BY 4.0) plus the curated
 * nomad hotspots in scripts/data/nomad-hotspots.json, with cover photos from Wikimedia Commons
 * (found through Wikidata P18), and queues them for the place crawler.
 *
 *   CRAWLER_SECRET=... node scripts/import-cities.mjs            # import
 *   node scripts/import-cities.mjs --dry-run                      # only write scripts/data/cities.generated.json
 *   node scripts/import-cities.mjs --min-population 300000        # different threshold
 *   node scripts/import-cities.mjs --country DE --min-population 20000 --dedupe-km 6   # one country, small towns
 *   node scripts/import-cities.mjs --country CH --min-population 1 --dedupe-km 1.5 --keep-suburbs --keep-namesakes   # every village
 *   node scripts/import-cities.mjs --country ES --min-population 1 --dedupe-km 1.5 --keep-suburbs --keep-namesakes --merge-districts
 *   node scripts/import-cities.mjs --country US --min-population 1 --dedupe-km 1.5 --keep-suburbs --keep-namesakes --drop-neighbourhoods
 *   node scripts/import-cities.mjs --hotspots-only                # only the curated hotspots
 *
 * Below 15,000 inhabitants the import reads GeoNames cities1000, below 1,000 cities500.
 *
 * Hotspots are only merged into a GeoNames city with the same name or within HOTSPOT_MERGE_KM, so small
 * nomad towns next to big cities (Canggu next to Denpasar) stay separate. An optional `radius_km` in the
 * hotspot file overrides the population-based crawl radius, `region` and `timezone` fill in what GeoNames lacks.
 * The crawler secret is stored in Supabase Vault (`crawler_secret`); the import-cities edge function
 * checks it. SUPABASE_URL defaults to EXPO_PUBLIC_SUPABASE_URL from .env.
 */
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  commonsInfo,
  coverFields,
  fileNameFromCommonsUrl,
  isCollage,
  replaceCollages,
  sparql,
  USER_AGENT,
} from './lib/covers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const minPopArg = args.indexOf('--min-population');
const MIN_POPULATION = minPopArg >= 0 ? Number(args[minPopArg + 1]) : 500_000;
const countryArg = args.indexOf('--country');
const COUNTRY = countryArg >= 0 ? args[countryArg + 1].toUpperCase() : null;
const dedupeArg = args.indexOf('--dedupe-km');
const DEDUPE_KM = dedupeArg >= 0 ? Number(args[dedupeArg + 1]) : 12;
const HOTSPOTS_ONLY = args.includes('--hotspots-only');
// Villages next to a bigger town stay separate cities (only --dedupe-km applies, not the crawl radius).
const KEEP_SUBURBS = args.includes('--keep-suburbs');
// Places sharing a name in one country become "Buchs SG", "Buchs AG", ... instead of keeping only the biggest.
const KEEP_NAMESAKES = args.includes('--keep-namesakes');
// With --keep-suburbs: a place in the same municipality as a bigger one, inside its
// crawl area, is a district (Chamartín in Madrid, Son Rapinya in Palma) and stays part of that city.
const MERGE_DISTRICTS = args.includes('--merge-districts');
// With --keep-suburbs: drop neighbourhoods, boroughs, stations, bases, ... by their Wikidata type (P31).
const DROP_NEIGHBOURHOODS = args.includes('--drop-neighbourhoods');
const HOTSPOT_MERGE_KM = 3;
// A GeoNames city with the hotspot's name counts as the same place only within this distance.
const SAME_NAME_KM = 25;
// Distance between a hotspot's coordinates and its Wikidata item above which the import warns.
const COORD_WARN_KM = 10;

function readDotEnv() {
  const file = path.join(root, '.env');
  if (!existsSync(file)) return {};
  return Object.fromEntries(
    readFileSync(file, 'utf8')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#') && l.includes('='))
      .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]),
  );
}

const dotenv = readDotEnv();
const SUPABASE_URL = (process.env.SUPABASE_URL ?? dotenv.EXPO_PUBLIC_SUPABASE_URL ?? '').replace(/\/$/, '');
const CRAWLER_SECRET = process.env.CRAWLER_SECRET ?? '';

// ---------------------------------------------------------------------------
// Downloads
// ---------------------------------------------------------------------------

const cacheDir = path.join(tmpdir(), 'cosurfing-geonames');
mkdirSync(cacheDir, { recursive: true });

async function download(url, file) {
  const target = path.join(cacheDir, file);
  if (existsSync(target)) return target;
  console.log(`Downloading ${url}`);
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

/** Search radius for the place crawler: grows with the square root of the population, 3-25 km. */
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

// Feature codes that are not cities in their own right (sections, abandoned, historical, ...).
const EXCLUDED_CODES = new Set(['PPLX', 'PPLH', 'PPLQ', 'PPLW', 'PPLCH', 'PPLR', 'STLMT']);
// GeoNames rows that are not a town of their own or carry another town's data.
const EXCLUDED_GEONAMES_IDS = new Set([
  7284896, // Marseille 15 (an arrondissement of Marseille)
  2978771, // Saint-Leu, FR: La Réunion's population on a point in Burgundy
  3372707, // Ribeira Grande, PT: the São Miguel municipality's population on a point on Faial
  // Parts of Canadian cities without a Wikidata link (--drop-neighbourhoods cannot tell).
  5950268, // Etobicoke (Toronto)
  6094835, // Ottawa South
  6138671, // Saint-Louis-de-Terrebonne (Terrebonne)
  5954556, // Fleetwood (Surrey)
  6165683, // Thornhill (Vaughan / Markham)
  4297999, // Lexington-Fayette, KY (second row for Lexington)
  7289169, // Tri-Cities, WA (a region)
]);
// GeoNames uses English or other-language names for a few places; these are the local ones.
const NAME_OVERRIDES = new Map([
  [2660646, 'Genève'],
  [2658576, 'Sion'],
  // Sri Lanka: GeoNames adds the census section ("South", "Ihala", "Town", "Junction") to the town name.
  [1230089, 'Sri Jayawardenepura Kotte'],
  [1225142, 'Valvettithurai'],
  [1250164, 'Battaramulla'],
  [1246924, 'Eravur'],
  [1244773, 'Hanwella'],
  [1243867, 'Horana'],
  [6285792, 'Horawala'],
]);

function localName(geonamesId, name, countryCode) {
  const override = NAME_OVERRIDES.get(geonamesId);
  if (override) return override;
  // Swiss places are written "St. Gallen", GeoNames spells them "Sankt Gallen".
  if (countryCode === 'CH') return name.replace(/^Sankt /, 'St. ');
  return name;
}

// GeoNames admin1 codes of Canadian provinces are numbers; namesakes get the postal abbreviation.
const CA_PROVINCES = {
  '01': 'AB', '02': 'BC', '03': 'MB', '04': 'NB', '05': 'NL', '07': 'NS', '08': 'ON',
  '09': 'PE', '10': 'QC', '11': 'SK', '12': 'YT', '13': 'NT', '14': 'NU',
};

/** "Buchs SG" in Switzerland, "Springfield, IL" and "Richmond, BC" in North America. */
function namesakeName(k) {
  if (k.country_code === 'US' && /^[A-Z]{2}$/.test(k.admin1_code)) return `${k.name}, ${k.admin1_code}`;
  if (k.country_code === 'CA' && CA_PROVINCES[k.admin1_code]) return `${k.name}, ${CA_PROVINCES[k.admin1_code]}`;
  return /^[A-Z]{2,3}$/.test(k.admin1_code) ? `${k.name} ${k.admin1_code}` : `${k.name} (${k.region})`;
}

// Wikidata classes (P31) of GeoNames "populated places" that are part of another town or no town at all.
const NOT_A_TOWN = new Set([
  'Q123705', // neighborhood
  'Q12063697', // neighborhood of Washington, D.C.
  'Q3413329', // neighborhood in Boston
  'Q188509', // suburb
  'Q2983893', // quarter
  'Q15243209', // historic district
  'Q748198', // gay village
  'Q28203007', // administrative sector
  'Q408804', // borough of New York City
  'Q55488', // railway station
  'Q928830', // metro station
  'Q22808403', // underground station
  'Q88397339', // railway point in Canada
  'Q245016', // military base
  'Q695850', // airbase
  'Q74047', // ghost town
  'Q19730508', // former municipality
  'Q106071744', // former town
  'Q131463097', // former municipality of the United States
  'Q19953632', // former administrative territorial entity
  'Q17362920', // Wikimedia duplicated page
  'Q618123', // geographical feature
]);

/** GeoNames id -> { classes: Wikidata P31, population: highest P1082 }, for rows with a Wikidata item. */
async function wikidataFacts(rows) {
  const facts = new Map();
  for (let i = 0; i < rows.length; i += 300) {
    const values = rows
      .slice(i, i + 300)
      .map((r) => `"${r.geonames_id}"`)
      .join(' ');
    const result = await sparql(
      `SELECT ?gn (GROUP_CONCAT(DISTINCT STRAFTER(STR(?t), "entity/"); separator=" ") AS ?types) (MAX(?p) AS ?pop) WHERE { VALUES ?gn { ${values} } ?item wdt:P1566 ?gn. OPTIONAL { ?item wdt:P31 ?t } OPTIONAL { ?item wdt:P1082 ?p } } GROUP BY ?gn`,
    );
    for (const r of result) {
      facts.set(Number(r.gn.value), {
        classes: (r.types?.value ?? '').split(' ').filter(Boolean),
        population: r.pop ? Number(r.pop.value) : null,
      });
    }
    process.stdout.write(`\rWikidata classes: ${Math.min(i + 300, rows.length)}/${rows.length}`);
  }
  process.stdout.write('\n');
  return facts;
}

// Above this, an unverified population (see dropNeighbourhoods) does not widen the crawl radius.
const UNVERIFIED_RADIUS_POPULATION = 15_000;
const TRUSTED_CODES = new Set(['PPLC', 'PPLA', 'PPLA2']);

/**
 * Drops rows Wikidata calls a neighbourhood, borough, station, base, ... Montréal's arrondissements
 * (PPLA4 in Canada) have no Wikidata link at all. GeoNames gives some neighbourhood points the
 * population of the whole city (Tempe Junction, Meads KY): a population more than three times
 * Wikidata's is replaced by Wikidata's, and rows with no Wikidata population (except capitals and
 * county seats) are marked `unverified`: the dedupe treats them like suburbs and their crawl
 * radius stays that of a small town.
 */
async function dropNeighbourhoods(rows) {
  const facts = await wikidataFacts(rows);
  const out = [];
  let dropped = 0;
  let corrected = 0;
  for (const row of rows) {
    const f = facts.get(row.geonames_id);
    if (f?.classes.some((t) => NOT_A_TOWN.has(t)) || (!f && row.country_code === 'CA' && row.feature_code === 'PPLA4')) {
      dropped += 1;
      continue;
    }
    if (f?.population && row.population > 3 * f.population) {
      row.population = f.population;
      corrected += 1;
    }
    if (!f?.population && !TRUSTED_CODES.has(row.feature_code)) {
      row.unverified = true;
      row.radius_population = Math.min(row.population, UNVERIFIED_RADIUS_POPULATION);
    }
    out.push(row);
  }
  console.log(
    `Wikidata: ${dropped} neighbourhoods, boroughs and other non-towns dropped, ${corrected} populations corrected, ${out.filter((r) => r.unverified).length} rows without a confirmed population`,
  );
  return out;
}

/** The smallest GeoNames extract that still has every place down to the threshold. */
function geoNamesExtract(minPopulation) {
  if (minPopulation < 1000) return 'cities500';
  if (minPopulation < 15000) return 'cities1000';
  return 'cities15000';
}

async function loadGeoNames(minPopulation) {
  const extract = geoNamesExtract(minPopulation);
  const zip = await download(`https://download.geonames.org/export/dump/${extract}.zip`, `${extract}.zip`);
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
  const admin2File = await download('https://download.geonames.org/export/dump/admin2Codes.txt', 'admin2.txt');
  const admin2 = new Map();
  for (const line of readFileSync(admin2File, 'utf8').split('\n')) {
    if (!line) continue;
    const c = line.split('\t');
    admin2.set(c[0], c[1].replace(/^Provincia de /, ''));
  }

  const text = execFileSync('unzip', ['-p', zip, `${extract}.txt`], { maxBuffer: 256 * 1024 * 1024 }).toString('utf8');
  const rows = [];
  for (const line of text.split('\n')) {
    if (!line) continue;
    const c = line.split('\t');
    const population = Number(c[14]);
    if (c[6] !== 'P' || EXCLUDED_CODES.has(c[7]) || !(population >= minPopulation)) continue;
    if (EXCLUDED_GEONAMES_IDS.has(Number(c[0]))) continue;
    if (COUNTRY && c[8] !== COUNTRY) continue;
    const country = countries.get(c[8]);
    if (!country) continue;
    rows.push({
      geonames_id: Number(c[0]),
      name: localName(Number(c[0]), c[1], c[8]),
      admin1_code: c[10],
      // GeoNames keeps the municipality in admin3 (ES: INE code), Portugal in admin2 (concelho; admin3 is the parish).
      municipality_code: c[8] === 'PT' ? c[11] : c[12],
      feature_code: c[7],
      country_code: c[8],
      country_name: country.name,
      continent: country.continent,
      region: admin1.get(`${c[8]}.${c[10]}`) ?? null,
      admin2_name: admin2.get(`${c[8]}.${c[10]}.${c[11]}`) ?? null,
      lat: Number(c[4]),
      lng: Number(c[5]),
      population,
      timezone: c[17] || null,
      is_hotspot: false,
      wiki: null,
    });
  }
  return { rows, countries };
}

// ---------------------------------------------------------------------------
// Covers: Wikidata P18 -> Wikimedia Commons (license + author for attribution), see lib/covers.mjs
// ---------------------------------------------------------------------------

const qidOf = (r) => r.item.value.split('/').pop();

async function findImages(cities) {
  const images = new Map(); // key -> { file: commons file name, qid }
  const byGeonames = cities.filter((c) => c.geonames_id);
  for (let i = 0; i < byGeonames.length; i += 150) {
    const batch = byGeonames.slice(i, i + 150);
    const values = batch.map((c) => `"${c.geonames_id}"`).join(' ');
    const rows = await sparql(`SELECT ?gn ?item ?img WHERE { VALUES ?gn { ${values} } ?item wdt:P1566 ?gn; wdt:P18 ?img. }`);
    for (const r of rows) {
      const key = `gn:${r.gn.value}`;
      if (!images.has(key)) images.set(key, { file: fileNameFromCommonsUrl(r.img.value), qid: qidOf(r) });
    }
    process.stdout.write(`\rWikidata images: ${Math.min(i + 150, byGeonames.length)}/${byGeonames.length}`);
  }
  process.stdout.write('\n');
  // Fallback: English Wikipedia article with the city's name (GeoNames ids are missing on some items).
  for (const c of cities) {
    if (!c.wiki && !images.has(`gn:${c.geonames_id}`)) c.wiki = c.name;
  }
  const byWiki = cities.filter((c) => c.wiki && (c.is_hotspot || !images.has(`gn:${c.geonames_id}`)));
  for (let i = 0; i < byWiki.length; i += 50) {
    const batch = byWiki.slice(i, i + 50);
    const values = batch.map((c) => `"${c.wiki.replace(/"/g, '\\"')}"@en`).join(' ');
    const rows = await sparql(
      `SELECT ?title ?item ?img ?coord WHERE { VALUES ?title { ${values} } ?article schema:about ?item; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?title. ?item wdt:P18 ?img. OPTIONAL { ?item wdt:P625 ?coord } }`,
    );
    for (const r of rows) {
      const key = `wiki:${r.title.value}`;
      const m = r.coord?.value.match(/Point\(([-\d.e]+) ([-\d.e]+)\)/i);
      const coord = m ? { lat: Number(m[2]), lng: Number(m[1]) } : null;
      if (!images.has(key)) images.set(key, { file: fileNameFromCommonsUrl(r.img.value), qid: qidOf(r), coord });
    }
  }
  return images;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

/** Warns about hotspots whose coordinates are far from their Wikidata item (typos, namesakes). */
async function checkHotspotCoordinates(allHotspots) {
  const hotspots = allHotspots.filter((h) => h.wiki);
  const coords = new Map();
  for (let i = 0; i < hotspots.length; i += 50) {
    const values = hotspots
      .slice(i, i + 50)
      .map((h) => `"${h.wiki.replace(/"/g, '\\"')}"@en`)
      .join(' ');
    const rows = await sparql(
      `SELECT ?title ?coord WHERE { VALUES ?title { ${values} } ?article schema:about ?item; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?title. ?item wdt:P625 ?coord. }`,
    );
    for (const r of rows) {
      const m = r.coord.value.match(/Point\(([-\d.e]+) ([-\d.e]+)\)/i);
      if (m && !coords.has(r.title.value)) coords.set(r.title.value, { lat: Number(m[2]), lng: Number(m[1]) });
    }
  }
  let warnings = 0;
  for (const h of hotspots) {
    const c = coords.get(h.wiki);
    if (!c) {
      console.warn(`  ! ${h.name} (${h.country_code}): no Wikidata coordinates for "${h.wiki}"`);
      warnings += 1;
    } else if (distanceKm(c, h) > COORD_WARN_KM) {
      console.warn(`  ! ${h.name} (${h.country_code}): ${distanceKm(c, h).toFixed(1)} km from Wikidata (${c.lat}, ${c.lng})`);
      warnings += 1;
    }
  }
  console.log(`Hotspot coordinates: ${hotspots.length - warnings}/${hotspots.length} match Wikidata`);
}

async function main() {
  const loaded = await loadGeoNames(HOTSPOTS_ONLY ? 0 : MIN_POPULATION);
  const { countries } = loaded;
  const rows = DROP_NEIGHBOURHOODS && !HOTSPOTS_ONLY ? await dropNeighbourhoods(loaded.rows) : loaded.rows;
  rows.sort((a, b) => b.population - a.population);

  // Drop boroughs/suburbs that GeoNames lists as separate places (e.g. Brooklyn next to New York):
  // anything inside the crawl area of a bigger city is already covered by that city's ranking.
  const kept = [];
  if (!HOTSPOTS_ONLY) {
    const nameKeys = new Set();
    const suburbKm = (k) => Math.max(DEDUPE_KM, 0.8 * crawlRadiusKm(k.radius_population ?? k.population));
    const minDistanceKm = (k, row) => (KEEP_SUBURBS && !row.unverified ? DEDUPE_KM : suburbKm(k));
    for (const row of rows) {
      const key = `${row.name.toLowerCase()}|${row.country_code}`;
      if (nameKeys.has(key) && !KEEP_NAMESAKES) continue;
      if (kept.some((k) => distanceKm(k, row) < minDistanceKm(k, row))) continue;
      const isDistrict = (k) =>
        k.municipality_code === row.municipality_code && distanceKm(k, row) < 0.8 * crawlRadiusKm(k.population);
      if (MERGE_DISTRICTS && row.municipality_code && kept.some(isDistrict)) continue;
      kept.push(row);
      nameKeys.add(key);
    }
    if (KEEP_NAMESAKES) {
      const counts = new Map();
      for (const k of kept) {
        const key = `${k.name.toLowerCase()}|${k.country_code}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      const namesakes = kept.filter((k) => counts.get(`${k.name.toLowerCase()}|${k.country_code}`) > 1);
      const regionLabel = namesakeName;
      const labelCounts = new Map();
      for (const k of namesakes) labelCounts.set(regionLabel(k), (labelCounts.get(regionLabel(k)) ?? 0) + 1);
      for (const k of namesakes) {
        const label = regionLabel(k);
        // Namesakes in one region get their province or municipality instead ("Madalena (Lajes do Pico)").
        const local = k.admin2_name && k.admin2_name !== k.name && !/^[A-Z]{2,3}$/.test(k.admin1_code);
        // A capital named like its region stays "Évora", not "Évora (Évora)".
        if (k.region === k.name && labelCounts.get(label) === 1) continue;
        k.name = labelCounts.get(label) > 1 && local ? `${k.name} (${k.admin2_name})` : label;
      }
      // Namesakes that still collide; rows are sorted by population, so the bigger one stays.
      const seen = new Set();
      for (let i = 0; i < kept.length; i += 1) {
        const key = `${kept[i].name.toLowerCase()}|${kept[i].country_code}`;
        if (seen.has(key)) kept.splice(i--, 1);
        else seen.add(key);
      }
    }
    console.log(`GeoNames: ${rows.length} places >= ${MIN_POPULATION}, ${kept.length} after removing duplicates and suburbs`);
  }

  const hotspots = JSON.parse(readFileSync(path.join(root, 'scripts/data/nomad-hotspots.json'), 'utf8')).filter(
    (h) => !COUNTRY || h.country_code === COUNTRY,
  );
  await checkHotspotCoordinates(hotspots);

  // In hotspots-only mode every GeoNames place is a merge candidate, so existing cities keep their GeoNames id.
  const candidates = HOTSPOTS_ONLY ? rows : kept;
  let added = 0;
  // Hotspots named like a GeoNames place come first, so their GeoNames id is never lent to a neighbour.
  const unmatched = [];
  for (const h of hotspots) {
    const byName = candidates.find(
      (k) =>
        k.country_code === h.country_code &&
        k.name.toLowerCase() === h.name.toLowerCase() &&
        distanceKm(k, h) < SAME_NAME_KM,
    );
    if (!byName) {
      unmatched.push(h);
      continue;
    }
    byName.is_hotspot = true;
    byName.wiki = h.wiki;
    if (h.radius_km) byName.radius_km = h.radius_km;
    byName.timezone ??= h.timezone ?? null;
    if (!kept.includes(byName)) kept.push(byName);
  }
  const claimedIds = new Set(kept.filter((k) => k.is_hotspot && k.geonames_id).map((k) => k.geonames_id));
  for (const h of unmatched) {
    // A GeoNames place right next to the hotspot (usually the same town under another spelling) only
    // lends its id, so an existing city row is found again; name and centre stay the hotspot's. Every id
    // is lent at most once because geonames_id is unique.
    const nearby = candidates
      .filter(
        (k) =>
          k.country_code === h.country_code &&
          !claimedIds.has(k.geonames_id) &&
          // Among villages, a town 2 km away (Quarteira next to Vilamoura) is a place of its own.
          distanceKm(k, h) < (KEEP_SUBURBS ? Math.min(DEDUPE_KM, HOTSPOT_MERGE_KM) : HOTSPOT_MERGE_KM),
      )
      .sort((a, b) => distanceKm(a, h) - distanceKm(b, h))[0];
    if (nearby) {
      console.log(`  ${h.name} (${h.country_code}) uses GeoNames id of "${nearby.name}"`);
      claimedIds.add(nearby.geonames_id);
      if (kept.includes(nearby)) kept.splice(kept.indexOf(nearby), 1);
    }
    const country = countries.get(h.country_code);
    kept.push({
      geonames_id: nearby?.geonames_id ?? null,
      name: h.name,
      country_code: h.country_code,
      country_name: country?.name ?? h.country_code,
      continent: country?.continent ?? null,
      region: h.region ?? nearby?.region ?? null,
      lat: h.lat,
      lng: h.lng,
      population: h.population,
      timezone: h.timezone ?? nearby?.timezone ?? null,
      is_hotspot: true,
      wiki: h.wiki,
      radius_km: h.radius_km,
    });
    added += 1;
  }
  console.log(`Hotspots: ${hotspots.length} (${added} added, ${hotspots.length - added} matched by name)`);

  const slugs = new Set();
  for (const c of kept) {
    let slug = slugify(c.name) || `city-${c.geonames_id}`;
    if (slugs.has(slug)) slug = `${slug}-${c.country_code.toLowerCase()}`;
    if (slugs.has(slug)) slug = `${slug}-${c.geonames_id ?? slugs.size}`;
    slugs.add(slug);
    c.slug = slug;
    c.crawl_radius_km = c.radius_km ?? crawlRadiusKm(c.radius_population ?? c.population);
    c.zoom = zoomFor(c.crawl_radius_km);
  }

  const images = await findImages(kept);
  const info = await commonsInfo(
    [...images.values()].map((i) => i.file),
    { progress: true },
  );
  const covers = new Map();
  const collages = [];
  for (const c of kept) {
    // Hotspots borrow GeoNames ids of nearby places, so their own Wikipedia article picks the photo.
    let wikiImage = c.wiki ? images.get(`wiki:${c.wiki}`) : undefined;
    // A non-hotspot only has its own name to look up, which can be a namesake elsewhere (Villahermosa, MX).
    if (wikiImage && !c.is_hotspot && !(wikiImage.coord && distanceKm(wikiImage.coord, c) < SAME_NAME_KM)) {
      wikiImage = undefined;
    }
    const gnImage = images.get(`gn:${c.geonames_id}`);
    const image = c.is_hotspot ? (wikiImage ?? gnImage) : (gnImage ?? wikiImage);
    const cover = image ? info.get(image.file) : undefined;
    if (cover) covers.set(c, cover);
    if (isCollage(cover)) {
      collages.push({ key: c, label: `${c.name} (${c.country_code})`, name: c.name, qid: image.qid, wiki: c.is_hotspot ? c.wiki : undefined });
    }
  }
  // A collage without a usable single photo stays as the cover.
  console.log(`Collage covers: ${collages.length}, looking for single photos`);
  const replacements = await replaceCollages(collages);
  for (const [c, cover] of replacements) covers.set(c, cover);
  for (const [c, cover] of covers) Object.assign(c, coverFields(cover));
  console.log(`Covers: ${covers.size}/${kept.length} (${replacements.size} collages replaced)`);

  const out = kept.map(
    ({
      wiki: _w,
      radius_km: _r,
      admin1_code: _a1,
      admin2_name: _a2,
      municipality_code: _m,
      feature_code: _f,
      unverified: _u,
      radius_population: _p,
      ...c
    }) => c,
  );
  const suffix = `${HOTSPOTS_ONLY ? '.hotspots' : ''}${COUNTRY ? `.${COUNTRY.toLowerCase()}` : ''}`;
  const outFile = path.join(root, `scripts/data/cities${suffix}.generated.json`);
  writeFileSync(outFile, JSON.stringify(out, null, 1));
  console.log(`Wrote ${out.length} cities to ${path.relative(root, outFile)}`);
  if (dryRun) return;

  if (!SUPABASE_URL || !CRAWLER_SECRET) {
    throw new Error('Set CRAWLER_SECRET (and SUPABASE_URL or EXPO_PUBLIC_SUPABASE_URL in .env) to import.');
  }
  for (let i = 0; i < out.length; i += 200) {
    const batch = out.slice(i, i + 200);
    const res = await fetch(`${SUPABASE_URL}/functions/v1/import-cities`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-crawler-secret': CRAWLER_SECRET },
      body: JSON.stringify({ cities: batch }),
    });
    const body = await res.text();
    if (!res.ok) throw new Error(`Import failed (${res.status}): ${body}`);
    console.log(`Imported ${Math.min(i + 200, out.length)}/${out.length}: ${body}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
