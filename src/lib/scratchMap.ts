/**
 * Scratch map: the map lies under a light grey veil (blind spots), and every 0.2° × 0.2° cell (about
 * 22 × 14 km in central Europe) where a member was active (a review, photo, speed test, check-in or a
 * past trip) is clear. The server returns the discovered cells (get_scratch_cells); this module turns
 * them into the share of the Earth a member has seen and into the veil polygon the map draws. Pure
 * functions only, so they can be unit tested.
 *
 * Cell ids match public.scratch_cell(): cell = y * 1800 + x, with x = floor((lng + 180) * 5) and
 * y = floor((lat + 90) * 5).
 */

/** Cells per degree of latitude and longitude. */
export const CELLS_PER_DEGREE = 5;
export const CELL_COLUMNS = 360 * CELLS_PER_DEGREE;
export const CELL_ROWS = 180 * CELLS_PER_DEGREE;

/** Mean Earth radius in km. */
const EARTH_RADIUS_KM = 6371.0088;
/** Land area of the Earth in km² (oceans can't be visited, so the share is of the land). */
export const EARTH_LAND_KM2 = 148_940_000;

/** The fog stops where the Web Mercator map ends. */
export const FOG_MAX_LAT = 85;

export function cellOf(lat: number, lng: number): number {
  const y = Math.min(CELL_ROWS - 1, Math.max(0, Math.floor((lat + 90) * CELLS_PER_DEGREE)));
  const x = Math.min(CELL_COLUMNS - 1, Math.max(0, Math.floor((lng + 180) * CELLS_PER_DEGREE)));
  return y * CELL_COLUMNS + x;
}

/** A place where a member was active (from get_scratch_points, rounded to about 100 m). */
export interface ScratchPoint {
  lat: number;
  lng: number;
}

/** The cells the points fall into, without duplicates: what "% of the Earth" is counted in. */
export function cellsOfPoints(points: readonly ScratchPoint[]): number[] {
  const cells = new Set<number>();
  for (const p of points) {
    if (Number.isFinite(p.lat) && Number.isFinite(p.lng)) cells.add(cellOf(p.lat, p.lng));
  }
  return [...cells].sort((a, b) => a - b);
}

/** GeoJSON points for the map's soft clearings. */
export function pointsGeoJson(points: readonly ScratchPoint[]): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: 'FeatureCollection',
    features: points.map((p) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } })),
  };
}

/** Earth's circumference at the equator in metres, for metres-to-pixels at a zoom level. */
const EARTH_CIRCUMFERENCE_M = 40_075_016.686;

/**
 * A clearing's radius in screen pixels per zoom level (Web Mercator, 512 px tiles), as interpolate stops:
 * `radiusM` metres at latitude `lat`, but never under `minPx` (so a visit still shows as a dot on the
 * world map) or over `maxPx` (the blur gets expensive, and the screen is clear by then anyway).
 */
export function clearingRadiusStops(radiusM: number, lat: number, minPx: number, maxPx: number): number[] {
  const stops: number[] = [];
  for (let z = 0; z <= 22; z++) {
    const metresPerPx = (EARTH_CIRCUMFERENCE_M * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** z);
    stops.push(z, Math.round(Math.min(maxPx, Math.max(minPx, radiusM / metresPerPx)) * 10) / 10);
  }
  return stops;
}

export function cellXY(cell: number): { x: number; y: number } {
  return { x: cell % CELL_COLUMNS, y: Math.floor(cell / CELL_COLUMNS) };
}

export function isValidCell(cell: number): boolean {
  return Number.isInteger(cell) && cell >= 0 && cell < CELL_COLUMNS * CELL_ROWS;
}

/** Surface area of one cell in km² (cells shrink towards the poles). */
export function cellAreaKm2(cell: number): number {
  const { y } = cellXY(cell);
  const south = ((y / CELLS_PER_DEGREE - 90) * Math.PI) / 180;
  const north = (((y + 1) / CELLS_PER_DEGREE - 90) * Math.PI) / 180;
  const width = Math.PI / 180 / CELLS_PER_DEGREE;
  return EARTH_RADIUS_KM * EARTH_RADIUS_KM * width * (Math.sin(north) - Math.sin(south));
}

export interface ScratchStats {
  cells: number;
  km2: number;
  /** Share of the Earth's land area, 0–100. */
  percent: number;
}

export function scratchStats(cells: readonly number[]): ScratchStats {
  const unique = new Set(cells.filter(isValidCell));
  let km2 = 0;
  for (const c of unique) km2 += cellAreaKm2(c);
  return { cells: unique.size, km2, percent: Math.min(100, (km2 / EARTH_LAND_KM2) * 100) };
}

/** "0%", "0.0053%", "0.42%", "3.1%", "27%": enough digits that a first trip already moves the number. */
export function formatPercent(percent: number): string {
  if (!(percent > 0)) return '0%';
  if (percent >= 10) return `${Math.round(percent)}%`;
  if (percent >= 1) return `${trim(percent.toFixed(1))}%`;
  if (percent >= 0.1) return `${trim(percent.toFixed(2))}%`;
  return `${trim(percent.toPrecision(2))}%`;
}

function trim(value: string): string {
  return value.includes('.') ? value.replace(/\.?0+$/, '') : value;
}

export type LngLat = [number, number];

/** One fog polygon: an outer ring (counter-clockwise) and the scratched-free holes in it (clockwise). */
export interface FogPolygon {
  outer: LngLat[];
  holes: LngLat[][];
}

// Vertices of the cell grid: vx 0..CELL_COLUMNS, vy 0..CELL_ROWS.
const VX = CELL_COLUMNS + 1;
const vkey = (vx: number, vy: number) => vy * VX + vx;

interface Edge {
  from: number;
  to: number;
  dx: number;
  dy: number;
  used: boolean;
}

/**
 * Traces the outlines of the discovered area. Every ring keeps the discovered cells on its right:
 * rings around discovered areas run clockwise (holes in the fog), rings around undiscovered enclaves
 * inside them run counter-clockwise (fog again). Coordinates are grid vertices.
 */
export function traceRings(cells: readonly number[]): { ring: [number, number][]; clockwise: boolean; inside: [number, number] }[] {
  const set = new Set(cells.filter(isValidCell));
  const has = (x: number, y: number) => x >= 0 && x < CELL_COLUMNS && y >= 0 && y < CELL_ROWS && set.has(y * CELL_COLUMNS + x);

  const edges: Edge[] = [];
  const out = new Map<number, Edge[]>();
  const add = (x1: number, y1: number, x2: number, y2: number) => {
    const e: Edge = { from: vkey(x1, y1), to: vkey(x2, y2), dx: x2 - x1, dy: y2 - y1, used: false };
    edges.push(e);
    const list = out.get(e.from);
    if (list) list.push(e);
    else out.set(e.from, [e]);
  };
  for (const c of set) {
    const { x, y } = cellXY(c);
    if (!has(x, y - 1)) add(x + 1, y, x, y); // south side, heading west
    if (!has(x, y + 1)) add(x, y + 1, x + 1, y + 1); // north side, heading east
    if (!has(x - 1, y)) add(x, y, x, y + 1); // west side, heading north
    if (!has(x + 1, y)) add(x + 1, y + 1, x + 1, y); // east side, heading south
  }

  const rings: { ring: [number, number][]; clockwise: boolean; inside: [number, number] }[] = [];
  for (const start of edges) {
    if (start.used) continue;
    const points: [number, number][] = [];
    let e: Edge = start;
    for (;;) {
      e.used = true;
      points.push([e.from % VX, Math.floor(e.from / VX)]);
      if (e.to === start.from) break;
      const next = (out.get(e.to) ?? []).filter((n) => !n.used);
      if (next.length === 0) break;
      // Where two discovered cells only touch at a corner, turn right to stay with the current cell.
      const rank = (n: Edge) => (n.dx === e.dy && n.dy === -e.dx ? 0 : n.dx === e.dx && n.dy === e.dy ? 1 : 2);
      e = next.reduce((best, n) => (rank(n) < rank(best) ? n : best));
    }
    const ring = dropCollinear(points);
    if (ring.length < 3) continue;
    const area = signedArea(ring);
    // The cell right of the first edge is discovered (clockwise ring) or, seen from inside an enclave,
    // the cell left of it is undiscovered: either way a point just inside the ring.
    const [ax, ay] = points[0]!;
    const [bx, by] = points[1] ?? points[0]!;
    const dx = Math.sign(bx - ax);
    const dy = Math.sign(by - ay);
    const side = area < 0 ? 1 : -1; // right of the edge for clockwise rings, left for counter-clockwise
    const inside: [number, number] = [ax + dx * 0.5 + side * dy * 0.5, ay + dy * 0.5 - side * dx * 0.5];
    rings.push({ ring, clockwise: area < 0, inside });
  }
  return rings;
}

function dropCollinear(points: [number, number][]): [number, number][] {
  const n = points.length;
  const result: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const prev = points[(i - 1 + n) % n]!;
    const cur = points[i]!;
    const next = points[(i + 1) % n]!;
    const cross = (cur[0] - prev[0]) * (next[1] - cur[1]) - (cur[1] - prev[1]) * (next[0] - cur[0]);
    if (cross !== 0) result.push(cur);
  }
  return result;
}

/** Shoelace area: positive for counter-clockwise rings (x east, y north). */
export function signedArea(ring: readonly (readonly [number, number])[]): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i]!;
    const [x2, y2] = ring[(i + 1) % ring.length]!;
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
}

function contains(ring: readonly (readonly [number, number])[], [px, py]: readonly [number, number]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const toLngLat = ([vx, vy]: readonly [number, number]): LngLat => [
  vx / CELLS_PER_DEGREE - 180,
  Math.max(-FOG_MAX_LAT, Math.min(FOG_MAX_LAT, vy / CELLS_PER_DEGREE - 90)),
];

const close = (ring: LngLat[]): LngLat[] => [...ring, ring[0]!];

/** The whole map, counter-clockwise, with extra points so no edge spans more than 90° of longitude. */
export function worldRing(): LngLat[] {
  const s = -FOG_MAX_LAT;
  const n = FOG_MAX_LAT;
  return [
    [-180, s],
    [-90, s],
    [0, s],
    [90, s],
    [180, s],
    [180, n],
    [90, n],
    [0, n],
    [-90, n],
    [-180, n],
  ];
}

/**
 * The fog as polygons: the whole world with every discovered area cut out, plus any undiscovered
 * enclaves inside discovered areas (each with their own holes). Rings are closed (first = last point).
 */
export function fogPolygons(cells: readonly number[]): FogPolygon[] {
  const rings = traceRings(cells);
  const outers = [
    { grid: null as [number, number][] | null, area: Infinity, polygon: { outer: close(worldRing()), holes: [] } as FogPolygon },
    ...rings
      .filter((r) => !r.clockwise)
      .map((r) => ({ grid: r.ring, area: Math.abs(signedArea(r.ring)), polygon: { outer: close(r.ring.map(toLngLat)), holes: [] } as FogPolygon })),
  ];
  for (const hole of rings.filter((r) => r.clockwise)) {
    // A hole belongs to the smallest fog area around it.
    let owner = outers[0]!;
    for (const o of outers) {
      if (o.grid && o.area < owner.area && contains(o.grid, hole.inside)) owner = o;
    }
    const lnglat = hole.ring.map(toLngLat);
    if (Math.abs(signedArea(lnglat)) === 0) continue; // entirely beyond the map's edge
    owner.polygon.holes.push(close(lnglat));
  }
  return outers.map((o) => o.polygon).filter((p) => Math.abs(signedArea(p.outer)) > 0);
}

/** GeoJSON for MapLibre: one MultiPolygon feature. */
export function fogGeoJson(cells: readonly number[]): GeoJSON.Feature<GeoJSON.MultiPolygon> {
  return {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'MultiPolygon',
      coordinates: fogPolygons(cells).map((p) => [p.outer, ...p.holes]),
    },
  };
}


/** The area the discovered cells cover, to frame a member's map; null without cells. */
export function cellsBounds(cells: readonly number[]): { north: number; south: number; east: number; west: number } | null {
  let north = -Infinity;
  let south = Infinity;
  let east = -Infinity;
  let west = Infinity;
  for (const c of cells) {
    if (!isValidCell(c)) continue;
    const { x, y } = cellXY(c);
    west = Math.min(west, x / CELLS_PER_DEGREE - 180);
    east = Math.max(east, (x + 1) / CELLS_PER_DEGREE - 180);
    south = Math.min(south, y / CELLS_PER_DEGREE - 90);
    north = Math.max(north, (y + 1) / CELLS_PER_DEGREE - 90);
  }
  return west === Infinity ? null : { north, south, east, west };
}
