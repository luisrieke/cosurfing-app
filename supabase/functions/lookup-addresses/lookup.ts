// Finds a street address for places whose OSM element carries none, with one Overpass request per batch:
// 1. the element's own current tags (OSM may have gained an address since the crawl),
// 2. an addressed building or site the point lies in, or an address point within AT_PIN_M ('osm_building'),
// 3. otherwise the nearest object with a house number within NEARBY_M ('osm_nearby', shown as "Near …").
// Also used by scripts/backfill-addresses.ts for the one-off backfill.
//
// Data: © OpenStreetMap contributors, ODbL 1.0.

export const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
const USER_AGENT = 'CosurfingBot/1.0 (+https://cosurfing.app; luis@cosurfing.app)';
const SEARCH_M = 40;
// An address point this close is the venue's own entrance in practice.
const AT_PIN_M = 10;
const NEARBY_M = 25;

export interface Target {
  id: string;
  lat: number;
  lng: number;
  osm_type: 'node' | 'way' | 'relation' | null;
  osm_id: number | null;
  country_code?: string | null;
}

export interface Found {
  id: string;
  address: string;
  /** null: the element's own tags. */
  source: 'osm_building' | 'osm_nearby' | null;
  distance_m: number;
}

type Point = [number, number]; // [lng, lat]

interface Element {
  type: 'node' | 'way' | 'relation' | 'area';
  id: number;
  lat?: number;
  lon?: number;
  tags?: Record<string, string>;
  geometry?: { lat: number; lon: number }[];
  members?: { type: string; role: string; geometry?: { lat: number; lon: number }[] }[];
}

export function overpassQuery(targets: Target[]): string {
  const own = (['node', 'way', 'relation'] as const)
    .map((type) => {
      const ids = targets.filter((t) => t.osm_type === type && t.osm_id).map((t) => t.osm_id);
      return ids.length ? `${type}(id:${ids.join(',')});` : '';
    })
    .join('');
  // A small box per place is far cheaper for Overpass than around/is_in; distances and whether the pin
  // lies inside a building are worked out from the returned geometry.
  const boxes = targets.map((t) => `nwr["addr:housenumber"](${box(t)});`).join('');
  return `[out:json][timeout:170];(${own});out tags;(${boxes});out tags geom qt;`;
}

function box(t: Target): string {
  const dy = SEARCH_M / 111_320;
  const dx = dy / Math.cos((t.lat * Math.PI) / 180);
  return [t.lat - dy, t.lng - dx, t.lat + dy, t.lng + dx].map((v) => v.toFixed(6)).join(',');
}

// Countries that write the house number before the street ("1161 Mission Street").
const NUMBER_FIRST = new Set(['US', 'CA', 'GB', 'IE', 'AU', 'NZ', 'FR', 'LU', 'MC', 'SG', 'MY', 'PH', 'ZA', 'IN', 'HK', 'IL']);

export function formatAddress(t: Record<string, string>, countryCode?: string | null): string | null {
  if (t['addr:full']) return t['addr:full'].slice(0, 200);
  // Several values are separated by ";" in OSM: one street, all its numbers.
  const road = (t['addr:street'] ?? t['addr:place'])?.split(';')[0]?.trim();
  if (!road) return null;
  const parts = [road, t['addr:housenumber']?.replace(/\s*;\s*/g, '/')];
  if (NUMBER_FIRST.has((countryCode ?? '').toUpperCase())) parts.reverse();
  const street = parts.filter(Boolean).join(' ');
  const town = [t['addr:postcode'], t['addr:city']].filter(Boolean).join(' ');
  return [street, town].filter(Boolean).join(', ').slice(0, 200);
}

function metres(lat0: number): { x: number; y: number } {
  const rad = Math.PI / 180;
  return { x: 6_371_000 * rad * Math.cos(lat0 * rad), y: 6_371_000 * rad };
}

function segmentDistance(p: Point, a: Point, b: Point, k: { x: number; y: number }): number {
  const ax = (a[0] - p[0]) * k.x, ay = (a[1] - p[1]) * k.y;
  const bx = (b[0] - p[0]) * k.x, by = (b[1] - p[1]) * k.y;
  const dx = bx - ax, dy = by - ay;
  const len = dx * dx + dy * dy;
  const s = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
  return Math.hypot(ax + s * dx, ay + s * dy);
}

function inRing(p: Point, ring: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!, [xj, yj] = ring[j]!;
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function rings(el: Element): { outer: Point[][]; inner: Point[][] } {
  const toPts = (g: { lat: number; lon: number }[]) => g.map((c) => [c.lon, c.lat] as Point);
  if (el.type === 'way' && el.geometry) return { outer: [toPts(el.geometry)], inner: [] };
  const outer: Point[][] = [];
  const inner: Point[][] = [];
  for (const m of el.members ?? []) {
    if (m.type !== 'way' || !m.geometry) continue;
    (m.role === 'inner' ? inner : outer).push(toPts(m.geometry));
  }
  return { outer, inner };
}

function closed(r: Point[]): boolean {
  return r.length >= 4 && r[0]![0] === r[r.length - 1]![0] && r[0]![1] === r[r.length - 1]![1];
}

function ringArea(r: Point[]): number {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j]![0] + r[i]![0]) * (r[j]![1] - r[i]![1]);
  return Math.abs(a / 2);
}

/** Distance in metres from p to the element (0 when p lies inside a closed outline) and the outline's area. */
function measure(p: Point, el: Element): { d: number; inside: boolean; area: number } | null {
  const k = metres(p[1]);
  if (el.type === 'node') {
    if (el.lat === undefined || el.lon === undefined) return null;
    return { d: Math.hypot((el.lon - p[0]) * k.x, (el.lat - p[1]) * k.y), inside: false, area: 0 };
  }
  const { outer, inner } = rings(el);
  if (!outer.length) return null;
  let d = Infinity;
  for (const r of [...outer, ...inner]) for (let i = 1; i < r.length; i++) d = Math.min(d, segmentDistance(p, r[i - 1]!, r[i]!, k));
  const hit = outer.find((r) => closed(r) && inRing(p, r));
  const inside = !!hit && !inner.some((r) => closed(r) && inRing(p, r));
  return { d: inside ? 0 : d, inside, area: hit ? ringArea(hit) : 0 };
}

/** Overpass answers with the places' own elements (tags only) first, then the addressed objects with geometry. */
function splitOverpass(elements: Element[]): { own: Map<string, Element>; candidates: Element[] } {
  const own = new Map<string, Element>();
  const candidates: Element[] = [];
  const seen = new Set<string>();
  for (const el of elements) {
    if (el.type === 'area') continue;
    const key = `${el.type}/${el.id}`;
    if (!el.geometry && !el.members && el.lat === undefined) own.set(key, el);
    else if (!seen.has(key)) {
      seen.add(key);
      candidates.push(el);
    }
  }
  return { own, candidates };
}

export function pickAddresses(targets: Target[], own: Map<string, Element>, candidates: Element[]): Found[] {
  const out: Found[] = [];
  for (const t of targets) {
    const self = t.osm_type && t.osm_id ? own.get(`${t.osm_type}/${t.osm_id}`) : undefined;
    const selfAddr = self?.tags ? formatAddress(self.tags, t.country_code) : null;
    if (selfAddr) {
      out.push({ id: t.id, address: selfAddr, source: null, distance_m: 0 });
      continue;
    }
    const p: Point = [t.lng, t.lat];
    let building: { addr: string; area: number } | null = null;
    let nearest: { addr: string; d: number } | null = null;
    for (const el of candidates) {
      if (t.osm_type === el.type && t.osm_id === el.id) continue;
      const tags = el.tags ?? {};
      if (!(tags['addr:street'] ?? tags['addr:place'])) continue;
      const m = measure(p, el);
      if (!m || m.d > SEARCH_M) continue;
      const addr = formatAddress(tags, t.country_code);
      if (!addr) continue;
      // The smallest addressed outline around the point: the building, not the campus around it.
      if (m.inside && tags['addr:housenumber'] && (!building || m.area < building.area)) building = { addr, area: m.area };
      if (tags['addr:housenumber'] && (!nearest || m.d < nearest.d)) nearest = { addr, d: m.d };
    }
    if (building) out.push({ id: t.id, address: building.addr, source: 'osm_building', distance_m: 0 });
    else if (nearest && nearest.d <= AT_PIN_M) {
      out.push({ id: t.id, address: nearest.addr, source: 'osm_building', distance_m: Math.round(nearest.d) });
    } else if (nearest && nearest.d <= NEARBY_M) {
      out.push({ id: t.id, address: nearest.addr, source: 'osm_nearby', distance_m: Math.round(nearest.d) });
    }
  }
  return out;
}

export async function lookupAddresses(targets: Target[], endpoint = OVERPASS_ENDPOINTS[0]!, timeoutMs = 180_000): Promise<Found[]> {
  if (!targets.length) return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': USER_AGENT },
      body: `data=${encodeURIComponent(overpassQuery(targets))}`,
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`${endpoint}: ${res.status} ${(await res.text().catch(() => '')).slice(0, 160)}`);
    const body = (await res.json()) as { elements?: Element[]; remark?: string };
    if (body.remark && /error|timed out|out of memory/i.test(body.remark)) throw new Error(`${endpoint}: ${body.remark.slice(0, 200)}`);
    const { own, candidates } = splitOverpass(body.elements ?? []);
    return pickAddresses(targets, own, candidates);
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// QLever (OSM planet SPARQL): slower per place, but it answers cloud IPs that Overpass refuses
// ---------------------------------------------------------------------------

const QLEVER_ENDPOINT = 'https://qlever.dev/api/osm-planet';
const KEY_PREFIX = 'https://www.openstreetmap.org/wiki/Key:';
const SPARQL_PREFIXES = `PREFIX osmkey: <${KEY_PREFIX}>
PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX geof: <http://www.opengis.net/def/function/geosparql/>`;
const ADDR_KEYS = ['addr:street', 'addr:place', 'addr:full', 'addr:housenumber', 'addr:postcode', 'addr:city'];

async function qlever(query: string, timeoutMs: number): Promise<Record<string, { value: string }>[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(QLEVER_ENDPOINT, {
      method: 'POST',
      headers: { Accept: 'application/sparql-results+json', 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': USER_AGENT },
      body: `query=${encodeURIComponent(query)}`,
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`qlever: ${res.status}`);
    const bindings = ((await res.json()) as { results?: { bindings?: Record<string, { value: string }>[] } }).results?.bindings;
    if (!bindings) throw new Error('qlever: malformed response');
    return bindings;
  } finally {
    clearTimeout(timer);
  }
}

function osmRef(iri: string): { type: Element['type']; id: number } | null {
  const m = iri.match(/\/(node|way|relation)\/(\d+)$/);
  return m ? { type: m[1] as Element['type'], id: Number(m[2]) } : null;
}

function wktCoords(ring: string): { lat: number; lon: number }[] {
  return ring
    .replace(/[()]/g, '')
    .split(',')
    .map((pair) => {
      const [x, y] = pair.trim().split(/\s+/).map(Number);
      return { lon: x!, lat: y! };
    });
}

/** WKT from osm2rdf as an Overpass-shaped element, so the same distance and containment rules apply. */
export function wktElement(type: Element['type'], id: number, wkt: string, tags: Record<string, string>): Element | null {
  const kind = wkt.match(/^\s*(\w+)/)?.[1]?.toUpperCase();
  if (kind === 'POINT') {
    const [c] = wktCoords(wkt.replace(/^\s*\w+/, ''));
    return c ? { type: 'node', id, lat: c.lat, lon: c.lon, tags } : null;
  }
  if (kind === 'LINESTRING') return { type: 'way', id, geometry: wktCoords(wkt.replace(/^\s*\w+/, '')), tags };
  if (kind === 'POLYGON' || kind === 'MULTIPOLYGON') {
    // Each "((...))" is one polygon: its first ring is the outline, the others are holes.
    const members = [...wkt.matchAll(/\(\(([\s\S]*?)\)\)/g)].flatMap((m) =>
      m[1]!.split(/\)\s*,\s*\(/).map((ring, i) => ({ type: 'way', role: i === 0 ? 'outer' : 'inner', geometry: wktCoords(ring) })),
    );
    return members.length ? { type: type === 'node' ? 'relation' : type, id, members, tags } : null;
  }
  return null;
}

async function qleverOwnTags(targets: Target[], timeoutMs: number): Promise<Map<string, Element>> {
  const refs = targets.filter((t) => t.osm_type && t.osm_id).map((t) => `<https://www.openstreetmap.org/${t.osm_type}/${t.osm_id}>`);
  const own = new Map<string, Element>();
  if (!refs.length) return own;
  const rows = await qlever(
    `${SPARQL_PREFIXES}
SELECT ?osm ?key ?val WHERE {
  VALUES ?osm { ${refs.join(' ')} }
  VALUES ?key { ${ADDR_KEYS.map((k) => `osmkey:${k}`).join(' ')} }
  ?osm ?key ?val .
}`,
    timeoutMs,
  );
  for (const r of rows) {
    const ref = osmRef(r.osm!.value);
    if (!ref) continue;
    const key = `${ref.type}/${ref.id}`;
    const el = own.get(key) ?? { ...ref, tags: {} };
    el.tags![r.key!.value.slice(KEY_PREFIX.length)] = r.val!.value;
    own.set(key, el);
  }
  return own;
}

async function qleverAround(t: Target, timeoutMs: number): Promise<Element[]> {
  const rows = await qlever(
    `${SPARQL_PREFIXES}
SELECT ?osm ?wkt ?street ?place ?num ?pc ?city WHERE {
  ?osm osmkey:addr:housenumber ?num .
  ?osm geo:hasGeometry/geo:asWKT ?wkt .
  FILTER(geof:distance(?wkt, "POINT(${t.lng} ${t.lat})"^^geo:wktLiteral) < ${SEARCH_M / 1000})
  OPTIONAL { ?osm osmkey:addr:street ?street }
  OPTIONAL { ?osm osmkey:addr:place ?place }
  OPTIONAL { ?osm osmkey:addr:postcode ?pc }
  OPTIONAL { ?osm osmkey:addr:city ?city }
}`,
    timeoutMs,
  );
  return rows.flatMap((r) => {
    const ref = osmRef(r.osm!.value);
    if (!ref) return [];
    const tags: Record<string, string> = { 'addr:housenumber': r.num!.value };
    if (r.street) tags['addr:street'] = r.street.value;
    if (r.place) tags['addr:place'] = r.place.value;
    if (r.pc) tags['addr:postcode'] = r.pc.value;
    if (r.city) tags['addr:city'] = r.city.value;
    const el = wktElement(ref.type, ref.id, r.wkt!.value, tags);
    return el ? [el] : [];
  });
}

/** Looks places up one by one until the deadline; `done` holds the places it actually checked. */
export async function lookupAddressesQlever(
  targets: Target[],
  deadline: number,
  concurrency = 2,
): Promise<{ found: Found[]; done: Set<string> }> {
  const found: Found[] = [];
  const done = new Set<string>();
  const own = await qleverOwnTags(targets, Math.max(5_000, Math.min(30_000, deadline - Date.now())));
  const queue = [...targets];
  async function worker() {
    while (queue.length && deadline - Date.now() > 15_000) {
      const t = queue.shift()!;
      const self = t.osm_type && t.osm_id ? own.get(`${t.osm_type}/${t.osm_id}`) : undefined;
      const selfOnly = new Map(self ? [[`${self.type}/${self.id}`, self]] : []);
      try {
        const candidates = self && formatAddress(self.tags ?? {}) ? [] : await qleverAround(t, Math.min(30_000, deadline - Date.now()));
        found.push(...pickAddresses([t], selfOnly, candidates));
        done.add(t.id);
      } catch {
        // Not marked done: the place is released for a later run.
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  return { found, done };
}
