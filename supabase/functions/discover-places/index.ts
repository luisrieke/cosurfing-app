// Finds candidates for the discovery pipeline in OpenStreetMap, one map tile at a time:
//   active: climbing and bouldering gyms (sport=climbing/bouldering on a sports or fitness centre;
//           crags, via ferratas and rope parks are left out)
//   hotel:  hotels and hostels with a website (the website is where the evidence comes from)
//   campus: university and college libraries (on a campus, run by a university or named so) and
//           campus study spaces (study rooms, learning commons, study hubs, reading rooms)
// Tiles come from public.discovery_tiles (seed_discovery_tiles); a tile with more results than
// tile_split_at is split into four instead of being imported. Candidates go to
// upsert_discovery_candidates; verify-places then reads their websites.
// Primary source is QLever (OSM planet SPARQL), Overpass is the fallback.
// Called every 3 minutes by pg_cron (public.invoke_crawler) while tiles are queued.
// Deployed with verify_jwt = false; callers send the crawler secret.
//
// Data: © OpenStreetMap contributors, ODbL 1.0.

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { json, USER_AGENT } from '../_shared/web.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
// Edge requests are cut off at 150 s; a tile may start until START_BUDGET_MS and take up to ~60 s.
const START_BUDGET_MS = 60_000;
const QLEVER_ENDPOINT = 'https://qlever.dev/api/osm-planet';
const OVERPASS_ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const KEY_PREFIX = 'https://www.openstreetmap.org/wiki/Key:';
const UPSERT_CHUNK = 400;

type Category = 'active' | 'hotel' | 'campus';

interface Tile {
  tile_id: number;
  category: Category;
  south: number;
  west: number;
  north: number;
  east: number;
  depth: number;
}

interface OsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

// Exact values are much faster on QLever than a substring filter over every sport tag.
const CLIMBING_SPORTS = [
  'climbing', 'bouldering', 'bouldern', 'climbing;bouldering', 'bouldering;climbing', 'climbing;bouldern',
  'climbing;fitness', 'fitness;climbing', 'climbing;yoga', 'yoga;climbing', 'climbing;multi', 'multi;climbing',
];
const VENUE_LEISURE = ['sports_centre', 'fitness_centre', 'sports_hall'];
const KEPT_TAG =
  /^(name(:en)?|leisure|sport|tourism|stars|access|indoor|fee|website|contact:(website|phone)|url|phone|opening_hours|addr:.*|internet_access(:fee)?|brand|operator|operator:type|wheelchair|amenity|library(:type)?|level|capacity)$/;

// Libraries that belong to a university or college. "institut" alone also names cultural institutes
// (Goethe-Institut, Institut français), so it only counts inside a campus.
const ACADEMIC_NAME =
  'univers|hochschul|college|polytechn|fakult|faculty|facult[eé]|campus|universidad|universit|uniwersytet|egyetem|yliopisto|universitet|universitat|大学|大學|대학|đại học|học viện|جامعة|университет';
const ACADEMIC_NAME_RE = new RegExp(ACADEMIC_NAME, 'i');
// Study spaces named inside a campus. Child study centres, toilets, print corners and language
// schools are not places to work.
const STUDY_NAME =
  'learning (commons|cent(er|re)|hub|grid)|study (hub|space|cent(er|re)|commons|hall|room|area|lounge)|24.?h(ou)?r? study|information commons|lernzentrum|selbstlernzentrum|lernwelt|lernraum|lernr[aä]ume|lesesaal|reading room|salle de lecture|salle d.?[ée]tude|sala de (estudio|lectura)|aula studio|sala studio|studieruimte|studiecentrum|leesz|czytelnia|열람실|자습실|自習室|自习室|閲覧室|阅览室';
const STUDY_EXCLUDE_RE =
  /(early|child|kinder|nursery|daycare|day care|toilet|restroom|wc\b|print|druck|language|sprach|adult|sbdc|guitar|music|driving|aviation|wheelchair|ivf|sleep)/i;
const STUDY_AMENITIES = ['study_room', 'study_hub', 'study_space', 'study', 'learning'];

async function fetchWithTimeout(url: string, init: RequestInit, ms: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function tileCenter(t: Tile): { lat: number; lng: number; radiusKm: number } {
  const lat = (t.south + t.north) / 2;
  const lng = (t.west + t.east) / 2;
  const dLat = ((t.north - t.south) / 2) * 111;
  const dLng = ((t.east - t.west) / 2) * 111 * Math.max(Math.cos((lat * Math.PI) / 180), 0.05);
  return { lat, lng, radiusKm: Math.ceil(Math.sqrt(dLat * dLat + dLng * dLng)) + 1 };
}

function qleverQuery(t: Tile): string {
  if (t.category === 'campus') return qleverCampusQuery(t);
  const { lat, lng, radiusKm } = tileCenter(t);
  const match =
    t.category === 'active'
      ? `VALUES ?s { ${CLIMBING_SPORTS.map((s) => `"${s}"`).join(' ')} }
    ?osm osmkey:sport ?s .
    ?osm osmkey:leisure ?l . FILTER(?l IN (${VENUE_LEISURE.map((l) => `"${l}"`).join(', ')}))`
      : `VALUES ?t { "hotel" "hostel" }
    ?osm osmkey:tourism ?t .
    { ?osm osmkey:website ?w } UNION { ?osm osmkey:contact:website ?w }`;
  return `PREFIX osmkey: <${KEY_PREFIX}>
PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX geof: <http://www.opengis.net/def/function/geosparql/>
SELECT ?osm ?wkt ?key ?val WHERE {
  {
    ${match}
    ?osm osmkey:name ?n .
    ?osm geo:hasGeometry/geo:asWKT ?wkt .
    FILTER(geof:distance(?wkt, "POINT(${lng} ${lat})"^^geo:wktLiteral) < ${radiusKm})
  }
  ?osm ?key ?val .
  FILTER(STRSTARTS(STR(?key), "${KEY_PREFIX}"))
  FILTER(REGEX(STRAFTER(STR(?key), "${KEY_PREFIX}"), "${KEPT_TAG.source.replace(/\\/g, '\\\\')}"))
}`;
}

const TAG_FILTER = `?osm ?key ?val .
  FILTER(STRSTARTS(STR(?key), "${KEY_PREFIX}"))
  FILTER(REGEX(STRAFTER(STR(?key), "${KEY_PREFIX}"), "${KEPT_TAG.source.replace(/\\/g, '\\\\')}"))`;

// Campus tiles, main query: libraries run by or named after a university, and tagged study rooms.
// ?why says which rule matched.
function qleverCampusQuery(t: Tile): string {
  const { lat, lng, radiusKm } = tileCenter(t);
  return `PREFIX osmkey: <${KEY_PREFIX}>
PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX geof: <http://www.opengis.net/def/function/geosparql/>
SELECT ?osm ?wkt ?key ?val ?why WHERE {
  {
    {
      ?osm osmkey:amenity "library" . ?osm osmkey:operator:type ?ot . FILTER(?ot IN ("university", "college", "academic"))
      BIND("academic_library" AS ?why)
    } UNION {
      ?osm osmkey:amenity "library" . ?osm osmkey:library ?lt . FILTER(?lt IN ("academic", "university", "research", "college"))
      BIND("academic_library" AS ?why)
    } UNION {
      ?osm osmkey:amenity "library" . ?osm osmkey:name ?nn . FILTER(REGEX(?nn, "${ACADEMIC_NAME}", "i"))
      BIND("academic_library" AS ?why)
    } UNION {
      VALUES ?sa { ${STUDY_AMENITIES.map((a) => `"${a}"`).join(' ')} } ?osm osmkey:amenity ?sa .
      BIND("study_space" AS ?why)
    }
    ?osm osmkey:name ?n .
    ?osm geo:hasGeometry/geo:asWKT ?wkt .
    FILTER(geof:distance(?wkt, "POINT(${lng} ${lat})"^^geo:wktLiteral) < ${radiusKm})
  }
  ${TAG_FILTER}
}`;
}

// Campus tiles, second query: any library, and named study spaces, that lie inside a university or
// college area. The index has no precomputed containment, so QLever joins the geometries
// (spatialSearch). Slow on dense tiles: the caller treats it as optional.
function qleverCampusContainedQuery(t: Tile): string {
  const { lat, lng, radiusKm } = tileCenter(t);
  return `PREFIX osmkey: <${KEY_PREFIX}>
PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX geof: <http://www.opengis.net/def/function/geosparql/>
PREFIX spatialSearch: <https://qlever.cs.uni-freiburg.de/spatialSearch/>
SELECT ?osm ?wkt ?key ?val ?why ?uni WHERE {
  {
    {
      { ?osm osmkey:amenity "library" . BIND("campus_library" AS ?why) }
      UNION
      { ?osm osmkey:name ?sn . FILTER(REGEX(?sn, "${STUDY_NAME}", "i")) BIND("study_space" AS ?why) }
      ?osm osmkey:name ?n .
      ?osm geo:hasGeometry/geo:asWKT ?wkt .
      FILTER(geof:distance(?wkt, "POINT(${lng} ${lat})"^^geo:wktLiteral) < ${radiusKm})
    }
    SERVICE spatialSearch: {
      _:config spatialSearch:algorithm spatialSearch:libspatialjoin ;
               spatialSearch:left ?wkt ;
               spatialSearch:right ?uwkt ;
               spatialSearch:payload spatialSearch:all ;
               spatialSearch:joinType spatialSearch:within .
      {
        ?campus osmkey:amenity ?u . FILTER(?u IN ("university", "college"))
        ?campus geo:hasGeometry/geo:asWKT ?uwkt .
        OPTIONAL { ?campus osmkey:name ?uni }
        FILTER(geof:distance(?uwkt, "POINT(${lng} ${lat})"^^geo:wktLiteral) < ${radiusKm + 20})
      }
    }
  }
  ${TAG_FILTER}
}`;
}

/** Centroid of a WKT geometry: points as-is, otherwise the mean of all vertices (good enough for a pin). */
function wktCenter(wkt: string): { lat: number; lon: number } | null {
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
  return n ? { lon: sx / n, lat: sy / n } : null;
}

async function fetchQlever(t: Tile): Promise<OsmElement[]> {
  if (t.category !== 'campus') return await runQlever(qleverQuery(t), 50_000);
  // Both campus queries run side by side. The containment join is a bonus: if it fails or runs out
  // of time, the tile still counts as done with what the tag and name rules found.
  const [main, contained] = await Promise.allSettled([
    runQlever(qleverCampusQuery(t), 50_000),
    runQlever(qleverCampusContainedQuery(t), 45_000),
  ]);
  if (main.status === 'rejected') throw main.reason;
  if (contained.status === 'rejected') {
    console.warn('campus containment query failed', String(contained.reason));
    return main.value;
  }
  const byId = new Map(main.value.map((el) => [`${el.type}/${el.id}`, el]));
  for (const el of contained.value) {
    const seen = byId.get(`${el.type}/${el.id}`);
    if (!seen) {
      byId.set(`${el.type}/${el.id}`, el);
      continue;
    }
    if (el.tags?._campus && !seen.tags?._campus) seen.tags!._campus = el.tags._campus;
    if (el.tags?._why === 'campus_library' && seen.tags?._why === 'study_space') seen.tags!._why = 'campus_library';
  }
  return [...byId.values()];
}

async function runQlever(query: string, timeoutMs: number): Promise<OsmElement[]> {
  const res = await fetchWithTimeout(
    QLEVER_ENDPOINT,
    {
      method: 'POST',
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/sparql-results+json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: `query=${encodeURIComponent(query)}`,
    },
    timeoutMs,
  );
  if (!res.ok) throw new Error(`qlever: ${res.status}`);
  const body = (await res.json()) as {
    results?: {
      bindings?: {
        osm: { value: string };
        wkt: { value: string };
        key: { value: string };
        val: { value: string };
        why?: { value: string };
        uni?: { value: string };
      }[];
    };
  };
  const bindings = body.results?.bindings;
  if (!bindings) throw new Error('qlever: malformed response');
  const byId = new Map<string, OsmElement>();
  for (const b of bindings) {
    let el = byId.get(b.osm.value);
    if (!el) {
      const m = b.osm.value.match(/\/(node|way|relation)\/(\d+)$/);
      if (!m) continue;
      const center = wktCenter(b.wkt.value);
      if (!center) continue;
      el = { type: m[1] as OsmElement['type'], id: Number(m[2]), center, tags: {} };
      byId.set(b.osm.value, el);
    }
    el.tags![b.key.value.slice(KEY_PREFIX.length)] = b.val.value;
    // Campus tiles: which rule matched (a library rule wins over a study-space name) and the campus.
    if (b.why && (el.tags!._why === undefined || el.tags!._why === 'study_space')) el.tags!._why = b.why.value;
    if (b.uni && !el.tags!._campus) el.tags!._campus = b.uni.value;
  }
  return [...byId.values()];
}

function overpassQuery(t: Tile): string {
  const bbox = `(${t.south},${t.west},${t.north},${t.east})`;
  if (t.category === 'campus') {
    // No containment on the fallback: libraries tagged or named as academic, and tagged study rooms.
    return `[out:json][timeout:50];
(
  nwr["amenity"="library"]["operator:type"~"^(university|college|academic)$"]["name"]${bbox};
  nwr["amenity"="library"]["library"~"^(academic|university|research|college)$"]["name"]${bbox};
  nwr["amenity"="library"]["name"~"${ACADEMIC_NAME}",i]${bbox};
  nwr["amenity"~"^(${STUDY_AMENITIES.join('|')})$"]["name"]${bbox};
);
out center tags;`;
  }
  const body =
    t.category === 'active'
      ? `nwr["sport"~"(^|;)(climbing|bouldering|bouldern)(;|$)"]["leisure"~"^(${VENUE_LEISURE.join('|')})$"]["name"]${bbox};`
      : `nwr["tourism"~"^(hotel|hostel)$"]["website"]["name"]${bbox};\n  nwr["tourism"~"^(hotel|hostel)$"]["contact:website"]["name"]${bbox};`;
  return `[out:json][timeout:50];\n(\n  ${body}\n);\nout center tags;`;
}

async function fetchOverpass(t: Tile): Promise<OsmElement[]> {
  let lastError = 'overpass: no endpoint reachable';
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const res = await fetchWithTimeout(
        endpoint,
        {
          method: 'POST',
          headers: { 'User-Agent': USER_AGENT, 'Content-Type': 'application/x-www-form-urlencoded' },
          body: `data=${encodeURIComponent(overpassQuery(t))}`,
        },
        55_000,
      );
      if (!res.ok) {
        lastError = `${endpoint}: ${res.status}`;
        continue;
      }
      const body = (await res.json()) as { elements?: OsmElement[]; remark?: string };
      if (body.remark && /runtime error|timed out|out of memory/i.test(body.remark)) {
        lastError = `${endpoint}: ${body.remark}`;
        continue;
      }
      return body.elements ?? [];
    } catch (e) {
      lastError = `${endpoint}: ${e instanceof Error ? e.message : String(e)}`;
    }
  }
  throw new Error(lastError);
}

async function fetchElements(t: Tile): Promise<{ elements: OsmElement[]; source: string }> {
  try {
    return { elements: await fetchQlever(t), source: 'qlever' };
  } catch (e) {
    const qleverError = e instanceof Error ? e.message : String(e);
    try {
      return { elements: await fetchOverpass(t), source: 'overpass' };
    } catch (e2) {
      throw new Error(`${qleverError}; ${e2 instanceof Error ? e2.message : String(e2)}`);
    }
  }
}

// ---------------------------------------------------------------------------
// Mapping
// ---------------------------------------------------------------------------

function cleanUrl(value: string | undefined): string | null {
  if (!value) return null;
  const first = value.split(';')[0]!.trim();
  if (!first) return null;
  const url = /^https?:\/\//i.test(first) ? first : `https://${first}`;
  try {
    const u = new URL(url);
    return ['http:', 'https:'].includes(u.protocol) ? u.toString() : null;
  } catch {
    return null;
  }
}

function address(t: Record<string, string>): string | null {
  if (t['addr:full']) return t['addr:full'];
  const streetName = t['addr:street'] ?? t['addr:place'];
  if (!streetName) return null;
  const street = [streetName, t['addr:housenumber']].filter(Boolean).join(' ');
  const city = [t['addr:postcode'], t['addr:city']].filter(Boolean).join(' ');
  return [street, city].filter(Boolean).join(', ');
}

const NON_LATIN = /[^\p{Script=Latin}\p{N}\p{P}\p{S}\s]/u;

function mapElement(el: OsmElement, t: Tile) {
  const tags = el.tags ?? {};
  const lat = el.lat ?? el.center?.lat;
  const lng = el.lon ?? el.center?.lon;
  const rawName = (tags.name ?? '').trim();
  if (!rawName || lat === undefined || lng === undefined) return null;
  // Tiles are searched by radius; keep only what lies inside this tile so neighbours do not overlap.
  if (lat < t.south || lat >= t.north || lng < t.west || lng >= t.east) return null;
  if (tags.access === 'private' || tags.access === 'no') return null;

  let kind: string;
  if (t.category === 'active') {
    const sports = (tags.sport ?? '').split(';').map((s) => s.trim());
    if (!sports.some((s) => s === 'climbing' || s === 'bouldering' || s === 'bouldern')) return null;
    if (!VENUE_LEISURE.includes(tags.leisure ?? '')) return null;
    if (tags.indoor === 'no') return null;
    kind = sports.includes('bouldering') || sports.includes('bouldern') || /boulder|bloc/i.test(rawName) ? 'bouldering_gym' : 'climbing_gym';
  } else if (t.category === 'campus') {
    if (['students', 'university', 'employees', 'military'].includes(tags.access ?? '')) return null;
    const why = tags._why;
    if (tags.amenity === 'library') {
      // Overpass rows carry no rule; anything it returns is academic by tag or name.
      if (why === 'study_space' && !ACADEMIC_NAME_RE.test(rawName)) {
        kind = 'study_space';
      } else {
        kind = 'academic_library';
      }
      if ((tags.library ?? tags['library:type']) === 'Little_Free_Library' || /little free library|bookcrossing|book ?box|bücherschrank|bücherzelle/i.test(rawName)) return null;
    } else if (STUDY_AMENITIES.includes(tags.amenity ?? '') || why === 'study_space') {
      if (STUDY_EXCLUDE_RE.test(rawName)) return null;
      kind = 'study_space';
    } else {
      return null;
    }
  } else {
    if (tags.tourism !== 'hotel' && tags.tourism !== 'hostel') return null;
    kind = tags.tourism;
  }

  const en = tags['name:en']?.trim();
  const name = NON_LATIN.test(rawName) && en ? en : rawName;
  const kept: Record<string, string> = {};
  for (const [k, v] of Object.entries(tags)) if (KEPT_TAG.test(k)) kept[k] = v.slice(0, 300);
  if (tags._campus) kept.campus = tags._campus.slice(0, 200);

  return {
    osm_type: el.type,
    osm_id: el.id,
    name: name.slice(0, 120),
    kind,
    lat,
    lng,
    address: address(tags),
    website: cleanUrl(tags.website ?? tags['contact:website'] ?? tags.url),
    phone: (tags.phone ?? tags['contact:phone'] ?? '').split(';')[0]!.trim() || null,
    opening_hours: tags.opening_hours?.slice(0, 300) ?? null,
    country_code: tags['addr:country']?.slice(0, 2).toUpperCase() ?? null,
    tags: kept,
  };
}

// ---------------------------------------------------------------------------
// Job loop
// ---------------------------------------------------------------------------

async function discoverTile(sb: SupabaseClient, t: Tile, splitAt: number) {
  const t0 = Date.now();
  try {
    const { elements, source } = await fetchElements(t);
    const items = [];
    const seen = new Set<string>();
    for (const el of elements) {
      const item = mapElement(el, t);
      if (!item) continue;
      const key = `${item.osm_type}/${item.osm_id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      items.push(item);
    }
    if (items.length > splitAt && t.depth < 8) {
      const stats = { source, found: items.length, split: true, ms: Date.now() - t0 };
      await sb.rpc('finish_discovery_tile', { p_tile_id: t.tile_id, p_ok: true, p_error: null, p_stats: stats, p_split: true });
      return { tile: t.tile_id, ok: true, ...stats };
    }
    const totals = { inserted: 0, updated: 0, merged: 0 };
    for (let i = 0; i < items.length; i += UPSERT_CHUNK) {
      const { data, error } = await sb.rpc('upsert_discovery_candidates', {
        p_category: t.category,
        p_items: items.slice(i, i + UPSERT_CHUNK),
      });
      if (error) throw new Error(error.message);
      const r = data as typeof totals;
      totals.inserted += r.inserted;
      totals.updated += r.updated;
      totals.merged += r.merged;
    }
    const stats = { source, osm_elements: elements.length, found: items.length, ...totals, ms: Date.now() - t0 };
    await sb.rpc('finish_discovery_tile', { p_tile_id: t.tile_id, p_ok: true, p_error: null, p_stats: stats, p_split: false });
    return { tile: t.tile_id, ok: true, ...stats };
  } catch (e) {
    const message = (e instanceof Error ? e.message : String(e)).slice(0, 500);
    await sb.rpc('finish_discovery_tile', { p_tile_id: t.tile_id, p_ok: false, p_error: message, p_stats: null, p_split: false });
    return { tile: t.tile_id, ok: false, error: message };
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const sb = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const secret = req.headers.get('x-crawler-secret') ?? '';
  const { data: ok } = await sb.rpc('check_crawler_secret', { p_secret: secret });
  if (!secret || ok !== true) return json({ error: 'unauthorized' }, 401);

  const { data: settings } = await sb.from('discovery_settings').select('tile_split_at').maybeSingle();
  const splitAt = (settings as { tile_split_at: number } | null)?.tile_split_at ?? 1500;

  const started = Date.now();
  const results = [];
  while (Date.now() - started < START_BUDGET_MS) {
    const { data, error } = await sb.rpc('claim_discovery_tile');
    if (error) return json({ error: error.message, results }, 500);
    const tile = (data as Tile[] | null)?.[0];
    if (!tile) break;
    results.push(await discoverTile(sb, tile, splitAt));
  }
  return json({ ok: true, processed: results.length, ms: Date.now() - started, results });
});
