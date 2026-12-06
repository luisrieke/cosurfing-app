// Looks up new place suggestions in OpenStreetMap so someone on site only has to type a name.
// With a GPS fix: named venues around the position (QLever, Overpass as fallback), matched by name; without one
// (or no match): a name search near the city (Photon, then QLever, then Nominatim). The match brings the OSM id (so the city
// crawler does not create a duplicate later), address, website, opening hours, phone and the
// tagged Wi‑Fi / seating / wheelchair facts. When the venue has no address tags, the position is
// reverse geocoded (nearest OSM address via QLever, then Photon / Nominatim), which the place page
// then shows as unconfirmed. Photon and Nominatim refuse many cloud IPs, so QLever comes first where it can.
// save_suggestion_research only fills empty, unlocked fields of the published place; a new
// website is queued for enrich-places, which reads the venue's own site.
// Started by an insert trigger on place_suggestions (pg_net) and every 2 minutes by pg_cron while
// suggestions are waiting. Deployed with verify_jwt = false; callers send the crawler secret.
//
// Data: © OpenStreetMap contributors, ODbL 1.0. Nominatim usage policy: max 1 request per second.

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { json, USER_AGENT } from '../_shared/web.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const START_BUDGET_MS = 60_000;
const QLEVER_ENDPOINT = 'https://qlever.dev/api/osm-planet';
const OVERPASS_ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const NOMINATIM = 'https://nominatim.openstreetmap.org';
const PHOTON = 'https://photon.komoot.io';
const MIN_NAME_SCORE = 0.6;

interface Suggestion {
  id: string;
  name: string;
  category: string;
  lat: number | null;
  lng: number | null;
  accuracy_m: number | null;
  address: string | null;
  website: string | null;
  city_name: string | null;
  country_code: string | null;
  city_lat: number | null;
  city_lng: number | null;
  city_text: string | null;
}

interface Candidate {
  osm_type: 'node' | 'way' | 'relation';
  osm_id: number;
  name: string;
  lat: number;
  lng: number;
  tags: Record<string, string>;
  source: 'osm' | 'osm_search' | 'photon' | 'nominatim';
}

type Research = Record<string, unknown>;

async function fetchWithTimeout(url: string, init: RequestInit, ms: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, headers: { 'User-Agent': USER_AGENT, ...(init.headers ?? {}) }, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

let lastNominatim = 0;
async function nominatim(path: string): Promise<unknown> {
  const wait = lastNominatim + 1100 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastNominatim = Date.now();
  const res = await fetchWithTimeout(`${NOMINATIM}${path}`, { headers: { 'Accept-Language': 'en' } }, 10_000);
  if (!res.ok) throw new Error(`nominatim: ${res.status} ${(await res.text().catch(() => '')).slice(0, 120)}`);
  return res.json();
}

// ---------------------------------------------------------------------------
// Name matching
// ---------------------------------------------------------------------------

const GENERIC = new Set([
  'cafe', 'coffee', 'kaffee', 'bar', 'restaurant', 'the', 'and', 'und', 'et', 'de', 'la', 'le', 'du', 'des', 'der', 'die', 'das',
  'coworking', 'space', 'library', 'bibliothek', 'stadtbibliothek', 'hotel', 'hostel', 'gmbh', 'co', 'shop', 'store',
]);

function tokens(s: string): string[] {
  return s
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length >= 2);
}

/** 0..1: how much of the shorter name the longer one contains; generic words like "café" do not count. */
export function nameScore(a: string, b: string): number {
  const squash = (s: string) => tokens(s).join('');
  const sa = squash(a);
  const sb = squash(b);
  if (!sa || !sb) return 0;
  if (sa === sb) return 1;
  const ta = new Set(tokens(a).filter((t) => !GENERIC.has(t)));
  const tb = new Set(tokens(b).filter((t) => !GENERIC.has(t)));
  if (ta.size && tb.size) {
    let common = 0;
    for (const t of ta) if (tb.has(t)) common++;
    const score = common / Math.min(ta.size, tb.size);
    if (score > 0) return score;
  }
  const shorter = sa.length <= sb.length ? sa : sb;
  const longer = shorter === sa ? sb : sa;
  return shorter.length >= 4 && longer.includes(shorter) ? 0.8 : 0;
}

function distanceM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = Math.PI / 180;
  const x = (lng2 - lng1) * rad * Math.cos(((lat1 + lat2) / 2) * rad);
  const y = (lat2 - lat1) * rad;
  return Math.sqrt(x * x + y * y) * 6_371_000;
}

// ---------------------------------------------------------------------------
// Sources
// ---------------------------------------------------------------------------

const POI_KEY = /^(amenity|shop|office|leisure|tourism|craft|club|healthcare)$/;
const KEY_PREFIX = 'https://www.openstreetmap.org/wiki/Key:';

/** Centroid of a WKT geometry: points as-is, otherwise the mean of all vertices. */
function wktCenter(wkt: string): { lat: number; lng: number } | null {
  const nums = wkt.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/gi);
  if (!nums || nums.length < 2) return null;
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (let i = 0; i + 1 < nums.length; i += 2) {
    sx += Number(nums[i]);
    sy += Number(nums[i + 1]);
    n++;
  }
  return n ? { lng: sx / n, lat: sy / n } : null;
}

async function qleverAround(lat: number, lng: number, radiusM: number): Promise<Candidate[]> {
  const query = `PREFIX osmkey: <${KEY_PREFIX}>
PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX geof: <http://www.opengis.net/def/function/geosparql/>
SELECT ?osm ?wkt ?key ?val WHERE {
  {
    { ?osm osmkey:amenity ?t } UNION { ?osm osmkey:shop ?t } UNION { ?osm osmkey:office ?t } UNION
    { ?osm osmkey:leisure ?t } UNION { ?osm osmkey:tourism ?t } UNION { ?osm osmkey:craft ?t }
    ?osm osmkey:name ?n .
    ?osm geo:hasGeometry/geo:asWKT ?wkt .
    FILTER(geof:distance(?wkt, "POINT(${lng} ${lat})"^^geo:wktLiteral) < ${radiusM / 1000})
  }
  ?osm ?key ?val .
  FILTER(STRSTARTS(STR(?key), "${KEY_PREFIX}"))
}`;
  const res = await fetchWithTimeout(
    QLEVER_ENDPOINT,
    {
      method: 'POST',
      headers: { Accept: 'application/sparql-results+json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `query=${encodeURIComponent(query)}`,
    },
    25_000,
  );
  if (!res.ok) throw new Error(`qlever: ${res.status}`);
  const body = (await res.json()) as {
    results?: { bindings?: { osm: { value: string }; wkt: { value: string }; key: { value: string }; val: { value: string } }[] };
  };
  const bindings = body.results?.bindings;
  if (!bindings) throw new Error('qlever: malformed response');
  const byId = new Map<string, Candidate>();
  for (const b of bindings) {
    let el = byId.get(b.osm.value);
    if (!el) {
      const m = b.osm.value.match(/\/(node|way|relation)\/(\d+)$/);
      const center = wktCenter(b.wkt.value);
      if (!m || !center) continue;
      el = { osm_type: m[1] as Candidate['osm_type'], osm_id: Number(m[2]), name: '', ...center, tags: {}, source: 'osm' };
      byId.set(b.osm.value, el);
    }
    el.tags[b.key.value.slice(KEY_PREFIX.length)] = b.val.value;
  }
  return [...byId.values()].flatMap((c) => (c.tags.name ? [{ ...c, name: c.tags.name }] : []));
}

async function qlever(query: string, timeoutMs = 25_000): Promise<Record<string, { value: string }>[]> {
  const res = await fetchWithTimeout(
    QLEVER_ENDPOINT,
    {
      method: 'POST',
      headers: { Accept: 'application/sparql-results+json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `query=${encodeURIComponent(query)}`,
    },
    timeoutMs,
  );
  if (!res.ok) throw new Error(`qlever: ${res.status}`);
  const bindings = ((await res.json()) as { results?: { bindings?: Record<string, { value: string }>[] } }).results?.bindings;
  if (!bindings) throw new Error('qlever: malformed response');
  return bindings;
}

const SPARQL_PREFIXES = `PREFIX osmkey: <${KEY_PREFIX}>
PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX geof: <http://www.opengis.net/def/function/geosparql/>`;

/** Nearest OSM object with a street address: reverse geocoding without Nominatim. */
async function qleverNearestAddress(lat: number, lng: number, fallbackTown: string | null): Promise<string | null> {
  const rows = await qlever(`${SPARQL_PREFIXES}
SELECT ?wkt ?street ?num ?pc ?city WHERE {
  ?osm osmkey:addr:street ?street .
  ?osm geo:hasGeometry/geo:asWKT ?wkt .
  FILTER(geof:distance(?wkt, "POINT(${lng} ${lat})"^^geo:wktLiteral) < 0.12)
  OPTIONAL { ?osm osmkey:addr:housenumber ?num }
  OPTIONAL { ?osm osmkey:addr:postcode ?pc }
  OPTIONAL { ?osm osmkey:addr:city ?city }
}`);
  const ranked = rows
    .flatMap((r) => {
      const c = wktCenter(r.wkt.value);
      return c ? [{ r, d: distanceM(lat, lng, c.lat, c.lng) }] : [];
    })
    .sort((a, b) => a.d - b.d);
  const nearest = ranked[0];
  if (!nearest) return null;
  // A house number a few metres further away beats a bare street name.
  const best = ranked.find((x) => x.r.num && x.d <= nearest.d + 40) ?? nearest;
  const r = best.r;
  return formatAddress(r.street?.value, r.num?.value, r.pc?.value, r.city?.value ?? fallbackTown ?? undefined);
}

/** Named venues near the city whose name contains the suggestion's most distinctive word. */
async function qleverNameSearch(s: Suggestion): Promise<Candidate[]> {
  const lat = s.lat ?? s.city_lat;
  const lng = s.lng ?? s.city_lng;
  if (lat === null || lng === null) return [];
  // The city's own name ("Café Saarbrücken" in Saarbrücken) would match half the city.
  const cityWords = new Set(tokens(`${s.city_name ?? ''} ${s.city_text ?? ''}`));
  const words = s.name
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 3 && !cityWords.has(tokens(w)[0] ?? ''))
    .sort((a, b) => b.length - a.length);
  const word = words.find((w) => !GENERIC.has(tokens(w)[0] ?? '')) ?? words[0];
  if (!word) return [];
  // Spatial filter before the name filter: QLever answers this in well under a second.
  const rows = await qlever(`${SPARQL_PREFIXES}
SELECT ?osm ?wkt ?n WHERE {
  ?osm osmkey:name ?n .
  ?osm geo:hasGeometry/geo:asWKT ?wkt .
  FILTER(geof:distance(?wkt, "POINT(${lng} ${lat})"^^geo:wktLiteral) < 15)
  FILTER(REGEX(?n, ${JSON.stringify(word)}, "i"))
}`);
  return rows.flatMap((r) => {
    const m = r.osm.value.match(/\/(node|way|relation)\/(\d+)$/);
    const c = wktCenter(r.wkt.value);
    if (!m || !c) return [];
    return [{ osm_type: m[1] as Candidate['osm_type'], osm_id: Number(m[2]), name: r.n.value, ...c, tags: { name: r.n.value }, source: 'osm_search' as const }];
  });
}

async function osmAround(lat: number, lng: number, radiusM: number): Promise<Candidate[]> {
  try {
    return await qleverAround(lat, lng, radiusM);
  } catch (e) {
    const qleverError = e instanceof Error ? e.message : String(e);
    try {
      return await overpassAround(lat, lng, radiusM);
    } catch (e2) {
      throw new Error(`${qleverError}; ${e2 instanceof Error ? e2.message : String(e2)}`);
    }
  }
}

async function overpassAround(lat: number, lng: number, radiusM: number): Promise<Candidate[]> {
  const query = `[out:json][timeout:20];
nwr(around:${radiusM},${lat},${lng})["name"];
out center tags 200;`;
  let lastError = 'overpass: no endpoint reachable';
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const res = await fetchWithTimeout(
        endpoint,
        { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `data=${encodeURIComponent(query)}` },
        25_000,
      );
      if (!res.ok) {
        lastError = `${endpoint}: ${res.status}`;
        continue;
      }
      const body = (await res.json()) as {
        elements?: { type: Candidate['osm_type']; id: number; lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> }[];
      };
      return (body.elements ?? []).flatMap((el) => {
        const t = el.tags ?? {};
        const la = el.lat ?? el.center?.lat;
        const lo = el.lon ?? el.center?.lon;
        if (!t.name || la === undefined || lo === undefined) return [];
        if (!Object.keys(t).some((k) => POI_KEY.test(k))) return [];
        return [{ osm_type: el.type, osm_id: el.id, name: t.name, lat: la, lng: lo, tags: t, source: 'osm' as const }];
      });
    } catch (e) {
      lastError = `${endpoint}: ${e instanceof Error ? e.message : String(e)}`;
    }
  }
  throw new Error(lastError);
}

interface NominatimPlace {
  osm_type?: string;
  osm_id?: number;
  lat?: string;
  lon?: string;
  name?: string;
  display_name?: string;
  address?: Record<string, string>;
  extratags?: Record<string, string> | null;
}

async function nominatimSearch(s: Suggestion): Promise<Candidate[]> {
  const where = s.city_name ?? s.city_text;
  const q = [s.name, s.address, where].filter(Boolean).join(', ');
  const params = new URLSearchParams({ q, format: 'jsonv2', addressdetails: '1', extratags: '1', limit: '5' });
  if (s.country_code) params.set('countrycodes', s.country_code.toLowerCase());
  if (s.city_lat !== null && s.city_lng !== null) {
    params.set('viewbox', `${s.city_lng - 0.4},${s.city_lat + 0.3},${s.city_lng + 0.4},${s.city_lat - 0.3}`);
    params.set('bounded', '1');
  }
  const rows = (await nominatim(`/search?${params}`)) as NominatimPlace[];
  return rows.flatMap((r) => {
    const type = r.osm_type as Candidate['osm_type'];
    if (!['node', 'way', 'relation'].includes(type) || !r.osm_id || !r.lat || !r.lon) return [];
    const name = r.name || r.display_name?.split(',')[0] || '';
    if (!name) return [];
    const tags: Record<string, string> = { ...(r.extratags ?? {}), name };
    const a = r.address ?? {};
    if (a.road) tags['addr:street'] = a.road;
    if (a.house_number) tags['addr:housenumber'] = a.house_number;
    if (a.postcode) tags['addr:postcode'] = a.postcode;
    const town = a.city ?? a.town ?? a.village ?? a.municipality;
    if (town) tags['addr:city'] = town;
    return [{ osm_type: type, osm_id: r.osm_id, name, lat: Number(r.lat), lng: Number(r.lon), tags, source: 'nominatim' as const }];
  });
}

async function nominatimReverse(lat: number, lng: number): Promise<string | null> {
  const params = new URLSearchParams({ lat: String(lat), lon: String(lng), format: 'jsonv2', addressdetails: '1', zoom: '18' });
  const r = (await nominatim(`/reverse?${params}`)) as NominatimPlace & { error?: string };
  if (r.error) throw new Error(`nominatim: ${r.error}`);
  const a = r.address ?? {};
  return formatAddress(a.road, a.house_number, a.postcode, a.city ?? a.town ?? a.village ?? a.municipality);
}

function formatAddress(road?: string, number?: string, postcode?: string, town?: string): string | null {
  if (!road) return null;
  const street = [road, number].filter(Boolean).join(' ');
  const place = [postcode, town].filter(Boolean).join(' ');
  return [street, place].filter(Boolean).join(', ');
}

// Photon (komoot): OSM search and reverse geocoding.
interface PhotonFeature {
  properties: Record<string, string | number | undefined>;
  geometry: { coordinates: [number, number] };
}

const PHOTON_TYPE: Record<string, Candidate['osm_type']> = { N: 'node', W: 'way', R: 'relation' };

async function photon(path: string): Promise<PhotonFeature[]> {
  const res = await fetchWithTimeout(`${PHOTON}${path}`, {}, 10_000);
  if (!res.ok) throw new Error(`photon: ${res.status}`);
  return ((await res.json()) as { features?: PhotonFeature[] }).features ?? [];
}

function photonAddress(p: PhotonFeature['properties']): string | null {
  const str = (k: string) => (typeof p[k] === 'string' ? (p[k] as string) : undefined);
  return formatAddress(str('street'), str('housenumber'), str('postcode'), str('city') ?? str('town') ?? str('village'));
}

async function photonSearch(s: Suggestion): Promise<Candidate[]> {
  const params = new URLSearchParams({ q: [s.name, s.address, s.city_name ?? s.city_text].filter(Boolean).join(' '), limit: '8' });
  const biasLat = s.lat ?? s.city_lat;
  const biasLng = s.lng ?? s.city_lng;
  if (biasLat !== null && biasLng !== null) {
    params.set('lat', String(biasLat));
    params.set('lon', String(biasLng));
  }
  const features = await photon(`/api?${params}`);
  return features.flatMap((f) => {
    const p = f.properties;
    const type = PHOTON_TYPE[String(p.osm_type)];
    const name = typeof p.name === 'string' ? p.name : '';
    if (!type || typeof p.osm_id !== 'number' || !name) return [];
    if (s.country_code && p.countrycode && String(p.countrycode).toUpperCase() !== s.country_code.toUpperCase()) return [];
    const [lng, lat] = f.geometry.coordinates;
    if (s.city_lat !== null && s.city_lng !== null && distanceM(s.city_lat, s.city_lng, lat, lng) > 40_000) return [];
    const tags: Record<string, string> = { name };
    if (typeof p.osm_key === 'string' && typeof p.osm_value === 'string') tags[p.osm_key] = p.osm_value;
    return [{ osm_type: type, osm_id: p.osm_id, name, lat, lng, tags, source: 'photon' as const }];
  });
}

/** The street address nearest to a point (or of the matched venue when Photon knows it by id). */
async function reverseAddress(lat: number, lng: number, osm: { type: string; id: number } | null, town: string | null): Promise<string | null> {
  const errors: string[] = [];
  try {
    const addr = await qleverNearestAddress(lat, lng, town);
    if (addr) return addr;
  } catch (e) {
    errors.push(e instanceof Error ? e.message : String(e));
  }
  try {
    const features = await photon(`/reverse?lat=${lat}&lon=${lng}&limit=5`);
    const own = osm ? features.find((f) => PHOTON_TYPE[String(f.properties.osm_type)] === osm.type && f.properties.osm_id === osm.id) : undefined;
    for (const f of own ? [own, ...features] : features) {
      const addr = photonAddress(f.properties);
      if (addr) return addr;
    }
  } catch (e) {
    errors.push(e instanceof Error ? e.message : String(e));
  }
  try {
    const addr = await nominatimReverse(lat, lng);
    if (addr) return addr;
  } catch (e) {
    errors.push(e instanceof Error ? e.message : String(e));
  }
  if (errors.length) throw new Error(errors.join('; '));
  return null;
}

// ---------------------------------------------------------------------------
// OSM tags -> Cosurfing facts (same rules as crawl-city)
// ---------------------------------------------------------------------------

const KEPT_TAG = /^(amenity|office|shop|name(:en)?|brand|operator|internet_access(:.*)?|opening_hours|website|contact:(website|phone|mobile|email|instagram|facebook)|phone|mobile|email|addr:.*|outdoor_seating|indoor_seating|wheelchair|cuisine|fee|capacity|socket(:.*)?|level|access)$/;

function cleanUrl(value: string | undefined): string | null {
  if (!value) return null;
  const first = value.split(';')[0]!.trim();
  if (!first) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(first) ? first : `https://${first}`);
    return ['http:', 'https:'].includes(u.protocol) ? u.toString() : null;
  } catch {
    return null;
  }
}

function osmAddress(t: Record<string, string>): string | null {
  if (t['addr:full']) return t['addr:full'];
  const road = t['addr:street'] ?? t['addr:place'];
  if (!road) return null;
  const street = [road, t['addr:housenumber']].filter(Boolean).join(' ');
  const town = [t['addr:postcode'], t['addr:city']].filter(Boolean).join(' ');
  return [street, town].filter(Boolean).join(', ');
}

function facts(c: Candidate): Research {
  const t = c.tags;
  const ia = t.internet_access;
  const kept: Record<string, string> = {};
  for (const [k, v] of Object.entries(t)) if (KEPT_TAG.test(k)) kept[k] = v.slice(0, 300);
  return {
    osm_type: c.osm_type,
    osm_id: c.osm_id,
    osm_name: c.name,
    osm_tags: kept,
    lat: c.lat,
    lng: c.lng,
    website: cleanUrl(t.website ?? t['contact:website'] ?? t.url),
    phone: (t.phone ?? t['contact:phone'] ?? '').split(';')[0]!.trim() || null,
    opening_hours: t.opening_hours?.slice(0, 300) ?? null,
    wifi: ia ? (['wlan', 'yes', 'wifi', 'public', 'customers'].includes(ia) ? 'yes' : ia === 'no' ? 'no' : null) : null,
    outdoor_seating: t.outdoor_seating === 'yes' || t.outdoor_seating === 'no' ? t.outdoor_seating : null,
    wheelchair: ['yes', 'limited', 'no'].includes(t.wheelchair ?? '') ? t.wheelchair : null,
  };
}

// ---------------------------------------------------------------------------
// One suggestion
// ---------------------------------------------------------------------------

export async function research(s: Suggestion): Promise<{ status: 'done' | 'no_match'; research: Research }> {
  const hasGps = s.lat !== null && s.lng !== null;
  let candidates: Candidate[] = [];
  let radius: number | null = null;
  const searchErrors: string[] = [];
  if (hasGps) {
    radius = Math.min(300, Math.max(80, Math.round((s.accuracy_m ?? 50) * 2)));
    candidates = await osmAround(s.lat!, s.lng!, radius);
  }
  if (!candidates.some((c) => nameScore(s.name, c.name) >= MIN_NAME_SCORE)) {
    const failed = (e: unknown) => {
      searchErrors.push(e instanceof Error ? e.message : String(e));
      return [] as Candidate[];
    };
    let found = await photonSearch(s).catch(failed);
    if (!found.some((c) => nameScore(s.name, c.name) >= MIN_NAME_SCORE)) found = await qleverNameSearch(s).catch(failed);
    if (!found.length) found = await nominatimSearch(s).catch(failed);
    // A search hit far from where the suggester stood is a different branch of the same chain.
    candidates.push(...(hasGps ? found.filter((c) => distanceM(s.lat!, s.lng!, c.lat, c.lng) <= 500) : found));
  }

  const ranked = candidates
    .map((c) => ({ c, score: nameScore(s.name, c.name), d: hasGps ? distanceM(s.lat!, s.lng!, c.lat, c.lng) : null }))
    .filter((x) => x.score >= MIN_NAME_SCORE)
    .sort((a, b) => b.score - a.score || (a.d ?? 0) - (b.d ?? 0));
  const best = ranked[0];
  // Search hits only carry name and type: read the element's full tags from OSM.
  if (best && (best.c.source === 'photon' || best.c.source === 'osm_search')) {
    const full = await osmAround(best.c.lat, best.c.lng, 40).catch(() => [] as Candidate[]);
    const same = full.find((c) => c.osm_type === best.c.osm_type && c.osm_id === best.c.osm_id);
    if (same) best.c.tags = { ...same.tags, ...best.c.tags };
  }

  const out: Research = { checked_at: new Date().toISOString(), search_radius_m: radius, candidates_seen: candidates.length };
  if (searchErrors.length && !best) out.search_errors = searchErrors.map((e) => e.slice(0, 200));
  if (best) {
    Object.assign(out, facts(best.c), {
      matched: true,
      source: best.c.source,
      name_score: Math.round(best.score * 100) / 100,
      distance_m: best.d === null ? null : Math.round(best.d),
    });
    const addr = osmAddress(best.c.tags);
    if (addr) {
      out.address = addr;
      out.address_source = 'osm';
    }
  } else {
    out.matched = false;
    out.nearby = candidates
      .map((c) => ({ name: c.name, osm: `${c.osm_type}/${c.osm_id}`, distance_m: hasGps ? Math.round(distanceM(s.lat!, s.lng!, c.lat, c.lng)) : null }))
      .sort((a, b) => (a.distance_m ?? 0) - (b.distance_m ?? 0))
      .slice(0, 8);
  }

  if (!out.address) {
    const lat = (out.lat as number | undefined) ?? s.lat;
    const lng = (out.lng as number | undefined) ?? s.lng;
    if (lat !== null && lng !== null) {
      const osm = best ? { type: best.c.osm_type, id: best.c.osm_id } : null;
      const addr = await reverseAddress(lat, lng, osm, s.city_name).catch((e) => {
        out.address_error = e instanceof Error ? e.message : String(e);
        return null;
      });
      if (addr) {
        out.address = addr;
        out.address_source = 'reverse';
      }
    }
  }

  return { status: best || out.address ? 'done' : 'no_match', research: out };
}

async function researchOne(sb: SupabaseClient, s: Suggestion) {
  try {
    const r = await research(s);
    const { error } = await sb.rpc('save_suggestion_research', { p_id: s.id, p_status: r.status, p_research: r.research });
    if (error) throw new Error(error.message);
    return { id: s.id, status: r.status, matched: r.research.matched === true };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await sb.rpc('save_suggestion_research', { p_id: s.id, p_status: 'pending', p_research: { error: message.slice(0, 300) } });
    return { id: s.id, status: 'error', error: message };
  }
}

if (import.meta.main) Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const sb = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const secret = req.headers.get('x-crawler-secret') ?? '';
  const { data: ok } = await sb.rpc('check_crawler_secret', { p_secret: secret });
  if (!secret || ok !== true) return json({ error: 'unauthorized' }, 401);

  const started = Date.now();
  const results: Awaited<ReturnType<typeof researchOne>>[] = [];
  while (Date.now() - started < START_BUDGET_MS) {
    const { data, error } = await sb.rpc('claim_suggestion_research', { p_limit: 3 });
    if (error) return json({ error: error.message, results }, 500);
    const batch = (data as Suggestion[] | null) ?? [];
    if (!batch.length) break;
    // Sequential: Nominatim allows one request per second.
    for (const s of batch) results.push(await researchOne(sb, s));
  }
  return json({ ok: true, processed: results.length, ms: Date.now() - started, results });
});
