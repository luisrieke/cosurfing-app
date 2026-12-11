#!/usr/bin/env node
/**
 * Loads the other names GeoNames (CC BY 4.0) knows for our cities into public.city_names, so the search
 * finds a city in any language and old spelling: "Cologne", "Colonia" and "Кёльн" for Köln, "Prag" for Praha.
 *
 *   SUPABASE_SERVICE_ROLE_KEY=... node scripts/import-city-aliases.mjs                     # every city with a geonames_id
 *   SUPABASE_SERVICE_ROLE_KEY=... node scripts/import-city-aliases.mjs --country TH         # one country
 *   SUPABASE_SERVICE_ROLE_KEY=... node scripts/import-city-aliases.mjs --min-population 50000
 *   SUPABASE_SERVICE_ROLE_KEY=... node scripts/import-city-aliases.mjs --sql out/            # write SQL files instead of inserting
 *
 * A name is only taken when the GeoNames entry really is our city: our city's name must be the GeoNames
 * name, its ASCII name or one of its alternate names, or start with the GeoNames name (namesakes such as
 * "Buchs SG"). Codes (IATA, postal), numbers, links and names shorter than 3 or longer than 40 characters
 * are dropped. The database computes each name's search key; rows that exist already are skipped, so
 * the script can run again at any time. SUPABASE_URL defaults to EXPO_PUBLIC_SUPABASE_URL from .env.
 */
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { USER_AGENT } from './lib/covers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const argValue = (name) => (args.indexOf(name) >= 0 ? args[args.indexOf(name) + 1] : null);
const COUNTRY = argValue('--country')?.toUpperCase() ?? null;
const MIN_POPULATION = Number(argValue('--min-population') ?? 0);
const SQL_DIR = argValue('--sql');
// Big cities carry hundreds of names; beyond this many per city the rest are rare transliterations.
const MAX_NAMES_PER_CITY = 80;
const BATCH = 1000;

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
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';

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

/** Close to public.search_key: folded, Koh → Ko, aspirated consonants and umlaut spellings merged, letters only. */
function searchKey(s) {
  return s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\bkoh\b/g, 'ko')
    .replace(/([kptcgbd])h/g, '$1')
    .replace(/ae/g, 'a')
    .replace(/oe/g, 'o')
    .replace(/ue/g, 'u')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .replace(/(.)\1+/gu, '$1');
}

function usableName(n) {
  const t = n.trim();
  if (t.length < 3 || t.length > 40) return false;
  if (/^[A-Z0-9]{2,4}$/.test(t)) return false; // IATA, ICAO and other codes
  if (/\d/.test(t) || /https?:|www\.|\.(com|org)/i.test(t)) return false;
  return true;
}

async function rest(pathAndQuery, init = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${pathAndQuery}`, {
    ...init,
    // apikey alone carries the role for both key formats (legacy service_role JWT and sb_secret_ keys).
    headers: { apikey: SERVICE_KEY, 'Content-Type': 'application/json', ...init.headers },
  });
  if (!res.ok) throw new Error(`${pathAndQuery}: ${res.status} ${await res.text()}`);
  return res;
}

async function loadOurCities() {
  const out = [];
  const filter = `geonames_id=not.is.null${COUNTRY ? `&country_code=eq.${COUNTRY}` : ''}`;
  for (let from = 0; ; from += BATCH) {
    const res = await rest(`cities?select=id,name,geonames_id&${filter}&order=id`, {
      headers: { Range: `${from}-${from + BATCH - 1}` },
    });
    const rows = await res.json();
    out.push(...rows);
    if (rows.length < BATCH) return out;
  }
}

function sqlString(s) {
  return `'${s.replace(/'/g, "''")}'`;
}

async function main() {
  if (!SUPABASE_URL || !SERVICE_KEY) {
    throw new Error('Set SUPABASE_SERVICE_ROLE_KEY (and SUPABASE_URL or EXPO_PUBLIC_SUPABASE_URL in .env).');
  }
  const ours = await loadOurCities();
  const byGeonamesId = new Map();
  for (const c of ours) {
    if (!byGeonamesId.has(c.geonames_id)) byGeonamesId.set(c.geonames_id, []);
    byGeonamesId.get(c.geonames_id).push(c);
  }
  console.log(`${ours.length} cities with a GeoNames id`);

  const zip = await download('https://download.geonames.org/export/dump/cities500.zip', 'cities500.zip');
  const text = execFileSync('unzip', ['-p', zip, 'cities500.txt'], { maxBuffer: 1 << 30 }).toString('utf8');

  const rows = [];
  let skipped = 0;
  for (const line of text.split('\n')) {
    if (!line) continue;
    const f = line.split('\t');
    const cities = byGeonamesId.get(Number(f[0]));
    if (!cities) continue;
    if (COUNTRY && f[8] !== COUNTRY) continue;
    if (Number(f[14] || 0) < MIN_POPULATION) continue;
    const names = [f[1], f[2], ...(f[3] ? f[3].split(',') : [])].filter(usableName);
    const keys = new Set(names.map(searchKey));
    const gnKey = searchKey(f[1]);
    for (const city of cities) {
      const own = searchKey(city.name);
      if (!keys.has(own) && !own.startsWith(gnKey)) {
        skipped += 1;
        continue;
      }
      const seen = new Set([own]);
      for (const name of names) {
        const k = searchKey(name);
        if (!k || seen.has(k)) continue;
        seen.add(k);
        rows.push({ city_id: city.id, name: name.trim(), key: '', source: 'geonames' });
        if (seen.size > MAX_NAMES_PER_CITY) break;
      }
    }
  }
  console.log(`${rows.length} names; ${skipped} cities skipped because the GeoNames entry did not match their name`);

  if (SQL_DIR) {
    mkdirSync(SQL_DIR, { recursive: true });
    for (let i = 0; i < rows.length; i += 5 * BATCH) {
      const values = rows
        .slice(i, i + 5 * BATCH)
        .map((r) => `(${sqlString(r.city_id)}::uuid, ${sqlString(r.name)}, '', 'geonames')`)
        .join(',\n');
      const file = path.join(SQL_DIR, `city-aliases-${String(i / (5 * BATCH)).padStart(4, '0')}.sql`);
      writeFileSync(
        file,
        `insert into public.city_names (city_id, name, key, source) values\n${values}\non conflict do nothing;\n`,
      );
    }
    console.log(`SQL written to ${SQL_DIR}`);
    return;
  }

  for (let i = 0; i < rows.length; i += BATCH) {
    await rest('city_names?on_conflict=city_id,key,source', {
      method: 'POST',
      headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
      body: JSON.stringify(rows.slice(i, i + BATCH)),
    });
    process.stdout.write(`\r${Math.min(i + BATCH, rows.length)} / ${rows.length}`);
  }
  console.log('\nDone.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
