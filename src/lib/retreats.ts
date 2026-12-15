/**
 * Retreats: time-limited events for remote workers (coworking and coliving retreats, surf-and-work
 * weeks, nomad camps). A retreat can belong to a lasting place (the coliving it happens in); all
 * dates in one spot share a single pin. Pure helpers only, so they can be unit tested without the
 * app runtime.
 */

import type { PlaceCategory } from './types';

export interface RetreatOrganizerRef {
  id: string;
  slug: string;
  name: string;
}

export interface RetreatOrganizer extends RetreatOrganizerRef {
  website: string | null;
  description: string | null;
  email: string | null;
  phone: string | null;
  /** Office or postal address, not one of their places. */
  address: string | null;
  /** Handle without the @. */
  instagram: string | null;
  /** Page path after facebook.com/. */
  facebook: string | null;
  /** Company path after linkedin.com/company/. */
  linkedin: string | null;
  /** Site path under public/organizers/ or a URL on a host allowed in netlify.toml `remote_images`. */
  logo_url: string | null;
}

/** A place that hosts retreats, as the map needs it. */
export interface RetreatPlace {
  id: string;
  slug: string;
  name: string;
  category: PlaceCategory;
  lat: number;
  lng: number;
  retreats_only: boolean;
}

export interface Retreat {
  id: string;
  /** URL key of the retreat page, /retreat/<slug>; set by the database from the name. */
  slug: string;
  /** The lasting place it happens in; null for a spot that is not a place on the map. */
  place_id: string | null;
  place?: RetreatPlace | null;
  name: string;
  /** Legacy display name, kept in sync with `organizer_ref` for older app builds. */
  organizer: string | null;
  organizer_id: string | null;
  organizer_ref: RetreatOrganizerRef | null;
  description: string | null;
  location_name: string;
  lat: number;
  lng: number;
  /** ISO date (YYYY-MM-DD), first day. */
  starts_on: string;
  /** ISO date (YYYY-MM-DD), last day, inclusive. */
  ends_on: string;
  url: string | null;
  source_url: string | null;
  price_note: string | null;
  published: boolean;
  created_at: string;
}

export type RetreatInput = Omit<Retreat, 'id' | 'slug' | 'created_at' | 'organizer_ref' | 'place'>;

/** A retreat starting within this many days (24 months) makes its spot "active"; otherwise the pin is grey. */
export const RETREAT_SOON_DAYS = 730;

/** One pin on the map: a place or a coordinate, with every retreat still to come there. */
export interface RetreatSpot {
  /** The place's id when the spot is a place, so the place pin and the retreat pin are one. */
  id: string;
  place: RetreatPlace | null;
  name: string;
  lat: number;
  lng: number;
  /** Retreats not ended yet, soonest first. Empty for a retreats-only place with nothing planned. */
  retreats: Retreat[];
  /** A retreat is on now or starts within RETREAT_SOON_DAYS. */
  active: boolean;
}

export const RETREAT_SPOT_PREFIX = 'retreat:';

/** Retreats without a place that start this close (about 10 m) to each other share a pin. */
function coordinateKey(lat: number, lng: number): string {
  return `${RETREAT_SPOT_PREFIX}${lat.toFixed(4)},${lng.toFixed(4)}`;
}

export function retreatIsSoon(retreat: Pick<Retreat, 'starts_on' | 'ends_on'>, today: string, soonDays = RETREAT_SOON_DAYS): boolean {
  const phase = retreatPhase(retreat, today);
  return phase.kind === 'ongoing' || (phase.kind === 'upcoming' && phase.days <= soonDays);
}

/**
 * Groups retreats into map spots: one per place, and one per coordinate for retreats without a
 * place. Retreats-only places stay as spots even with nothing planned, so they never vanish.
 */
export function retreatSpots(retreats: Retreat[], retreatsOnlyPlaces: RetreatPlace[], today: string, soonDays = RETREAT_SOON_DAYS): RetreatSpot[] {
  const spots = new Map<string, RetreatSpot>();
  const spotFor = (place: RetreatPlace | null, fallback: Retreat | null): RetreatSpot => {
    const id = place ? place.id : coordinateKey(fallback!.lat, fallback!.lng);
    let spot = spots.get(id);
    if (!spot) {
      spot = {
        id,
        place,
        name: place?.name ?? fallback!.name,
        lat: place?.lat ?? fallback!.lat,
        lng: place?.lng ?? fallback!.lng,
        retreats: [],
        active: false,
      };
      spots.set(id, spot);
    }
    return spot;
  };
  for (const place of retreatsOnlyPlaces) spotFor(place, null);
  for (const r of currentRetreats(retreats, today)) {
    const place = r.place ?? (r.place_id ? (retreatsOnlyPlaces.find((p) => p.id === r.place_id) ?? null) : null);
    const spot = spotFor(place, r);
    spot.retreats.push(r);
    if (retreatIsSoon(r, today, soonDays)) spot.active = true;
  }
  return [...spots.values()].sort((a, b) => (a.retreats[0]?.starts_on ?? '9999').localeCompare(b.retreats[0]?.starts_on ?? '9999'));
}

export type RetreatPhase = { kind: 'upcoming'; days: number } | { kind: 'ongoing'; daysLeft: number } | { kind: 'ended' };

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Parses YYYY-MM-DD strictly (no rollover: 2027-02-30 is rejected). Returns a UTC day number. */
export function parseIsoDate(value: string): number | null {
  const m = ISO_DATE.exec(value.trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = Date.UTC(y, mo - 1, d);
  const date = new Date(t);
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return Math.round(t / 86_400_000);
}

/** Today's date in the viewer's own time zone, as YYYY-MM-DD. */
export function localIsoDate(now: Date): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Where a retreat stands on the viewer's calendar day `today` (YYYY-MM-DD). */
export function retreatPhase(retreat: Pick<Retreat, 'starts_on' | 'ends_on'>, today: string): RetreatPhase {
  const t = parseIsoDate(today);
  const start = parseIsoDate(retreat.starts_on);
  const end = parseIsoDate(retreat.ends_on);
  if (t === null || start === null || end === null || t > end) return { kind: 'ended' };
  if (t < start) return { kind: 'upcoming', days: start - t };
  return { kind: 'ongoing', daysLeft: end - t };
}

/** Retreats still to come or running, soonest first. Ended ones drop out by themselves. */
export function currentRetreats<T extends Pick<Retreat, 'starts_on' | 'ends_on'>>(retreats: T[], today: string): T[] {
  return retreats
    .filter((r) => retreatPhase(r, today).kind !== 'ended')
    .sort((a, b) => a.starts_on.localeCompare(b.starts_on) || a.ends_on.localeCompare(b.ends_on));
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "12–19 Jan 2027", "28 Jan – 3 Feb 2027", "28 Dec 2026 – 3 Jan 2027", "5 Mar 2027". */
export function formatRetreatDates(startsOn: string, endsOn: string): string {
  const s = ISO_DATE.exec(startsOn);
  const e = ISO_DATE.exec(endsOn);
  if (!s || !e) return '';
  const [sy, sm, sd] = [s[1], MONTHS[Number(s[2]) - 1], Number(s[3])];
  const [ey, em, ed] = [e[1], MONTHS[Number(e[2]) - 1], Number(e[3])];
  if (startsOn === endsOn) return `${sd} ${sm} ${sy}`;
  if (sy !== ey) return `${sd} ${sm} ${sy} – ${ed} ${em} ${ey}`;
  if (sm !== em) return `${sd} ${sm} – ${ed} ${em} ${ey}`;
  return `${sd}–${ed} ${em} ${ey}`;
}

/** Checks an admin's form; returns an error message or null. */
export function retreatInputError(input: Pick<RetreatInput, 'name' | 'location_name' | 'lat' | 'lng' | 'starts_on' | 'ends_on' | 'url' | 'source_url'>): string | null {
  if (!input.name.trim()) return 'Give the pop-up a name.';
  if (!input.location_name.trim()) return 'Say where it takes place, e.g. "Ericeira, Portugal".';
  if (!Number.isFinite(input.lat) || input.lat < -90 || input.lat > 90) return 'Latitude must be between -90 and 90.';
  if (!Number.isFinite(input.lng) || input.lng < -180 || input.lng > 180) return 'Longitude must be between -180 and 180.';
  const start = parseIsoDate(input.starts_on);
  const end = parseIsoDate(input.ends_on);
  if (start === null) return 'Start date must look like 2027-01-12.';
  if (end === null) return 'End date must look like 2027-01-19.';
  if (end < start) return 'The end date is before the start date.';
  if (end - start > 120) return 'A pop-up can last at most 120 days.';
  for (const url of [input.url, input.source_url]) {
    if (url && !/^https?:\/\//i.test(url)) return 'Links must start with https://';
  }
  return null;
}

/** Reads "38.9637, -9.4174" or a Google Maps link containing "@38.96,-9.41" into coordinates. */
export function parseLatLng(value: string): { lat: number; lng: number } | null {
  const m = /(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)/.exec(value);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

export function retreatHref(slug: string): `/retreat/${string}` {
  return `/retreat/${slug}`;
}

/** Reviews of this edition open on its first day; before that only earlier editions can be rated. */
export function canReviewThisEdition(retreat: Pick<Retreat, 'starts_on'>, today: string): boolean {
  const start = parseIsoDate(retreat.starts_on);
  const t = parseIsoDate(today);
  return start !== null && t !== null && t >= start;
}

// ---------------------------------------------------------------------------------------------
// Reviews

export type RetreatAttended = 'this' | 'earlier';

export const RETREAT_RATING_KEYS = [
  'community_rating',
  'organization_rating',
  'workspace_rating',
  'accommodation_rating',
  'value_rating',
] as const;
export type RetreatRatingKey = (typeof RETREAT_RATING_KEYS)[number];

/**
 * Row of `get_retreat_reviews` / `get_place_retreat_reviews`; texts, detail ratings and authors are
 * `null` for visitors without an account. Editions at the same place share their reviews, so a row
 * can belong to another edition than the page it is shown on.
 */
export interface RetreatReview extends Record<RetreatRatingKey, number | null> {
  id: string;
  retreat_id: string;
  retreat_name: string;
  retreat_slug: string;
  retreat_starts_on: string;
  retreat_ends_on: string;
  rating: number;
  attended: RetreatAttended;
  body: string | null;
  has_body: boolean;
  author_id: string | null;
  author_name: string | null;
  author_avatar_path: string | null;
  author_points: number | null;
  author_points_pending: number | null;
  author_is_guide: boolean;
  is_locked: boolean;
  is_own: boolean;
  status: 'visible' | 'pending' | 'hidden' | 'rejected';
  created_at: string;
  updated_at: string;
}

export interface RetreatReviewInput extends Record<RetreatRatingKey, number | null> {
  attended: RetreatAttended;
  rating: number;
  body: string;
}

/** Average of the visible reviews, rounded to one decimal; null without any. */
export function retreatRatingAverage(reviews: Pick<RetreatReview, 'rating' | 'status'>[]): number | null {
  const visible = reviews.filter((r) => r.status === 'visible');
  if (visible.length === 0) return null;
  return Math.round((visible.reduce((sum, r) => sum + r.rating, 0) / visible.length) * 10) / 10;
}

/**
 * Place reviews and pop-up reviews of the same place as one rating, weighted by review count.
 * Null while neither has a review.
 */
export function combineRatings(
  ...parts: { rating_avg: number | null; review_count: number }[]
): { rating_avg: number; review_count: number } | null {
  let sum = 0;
  let count = 0;
  for (const p of parts) {
    if (p.rating_avg === null || p.review_count <= 0) continue;
    sum += Number(p.rating_avg) * p.review_count;
    count += p.review_count;
  }
  return count > 0 ? { rating_avg: sum / count, review_count: count } : null;
}

/** Averages of the detail ratings members gave, keyed like the columns; keys nobody rated are left out. */
export function retreatDetailRatings(reviews: Pick<RetreatReview, RetreatRatingKey | 'status'>[]): Partial<Record<RetreatRatingKey, { avg: number; count: number }>> {
  const out: Partial<Record<RetreatRatingKey, { avg: number; count: number }>> = {};
  for (const key of RETREAT_RATING_KEYS) {
    const values = reviews.filter((r) => r.status === 'visible').map((r) => r[key]).filter((v): v is number => typeof v === 'number');
    if (values.length > 0) out[key] = { avg: Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10, count: values.length };
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Details members add (keys match the retreat_details check constraint)

export const RETREAT_DETAIL_CHOICES = {
  accommodation: ['private_room', 'shared_room', 'not_included'],
  workspace: ['dedicated', 'shared', 'none'],
  wifi: ['fast', 'ok', 'slow'],
  meals: ['all', 'some', 'none'],
} as const;
export type RetreatChoiceKey = keyof typeof RETREAT_DETAIL_CHOICES;
export const RETREAT_CHOICE_KEYS = Object.keys(RETREAT_DETAIL_CHOICES) as RetreatChoiceKey[];

export interface RetreatPrice {
  amount: number;
  currency: string;
}

export interface RetreatDetailValues {
  accommodation?: (typeof RETREAT_DETAIL_CHOICES.accommodation)[number];
  workspace?: (typeof RETREAT_DETAIL_CHOICES.workspace)[number];
  wifi?: (typeof RETREAT_DETAIL_CHOICES.wifi)[number];
  meals?: (typeof RETREAT_DETAIL_CHOICES.meals)[number];
  group_size?: number;
  price?: RetreatPrice;
}
export type RetreatDetailKey = keyof RetreatDetailValues;
export const RETREAT_DETAIL_KEYS: RetreatDetailKey[] = [...RETREAT_CHOICE_KEYS, 'group_size', 'price'];

/** Row of `get_retreat_details`; `author_name` is `null` for visitors without an account. */
export interface RetreatDetailEntry {
  key: RetreatDetailKey;
  value: unknown;
  author_name: string | null;
  is_own: boolean;
  updated_at: string;
}

export type RetreatDetailSummary =
  | { key: RetreatChoiceKey; value: string; agreeing: number; total: number }
  | { key: 'group_size'; value: number; agreeing: number; total: number }
  | { key: 'price'; value: RetreatPrice; agreeing: number; total: number };

function isPrice(v: unknown): v is RetreatPrice {
  return typeof v === 'object' && v !== null && typeof (v as RetreatPrice).amount === 'number' && typeof (v as RetreatPrice).currency === 'string';
}

/** Most frequent value; ties go to the most recent answer (entries come newest first). */
function majority<T>(values: T[]): { value: T; count: number } {
  const counts = new Map<T, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best = values[0] as T;
  for (const v of values) if (counts.get(v)! > counts.get(best)!) best = v;
  return { value: best, count: counts.get(best)! };
}

/**
 * One line per detail: the majority answer for choices, the rounded average for the group size and
 * the average price in the currency most members used (other currencies are left out of the average).
 */
export function summarizeRetreatDetails(entries: RetreatDetailEntry[]): RetreatDetailSummary[] {
  const out: RetreatDetailSummary[] = [];
  for (const key of RETREAT_DETAIL_KEYS) {
    const rows = entries.filter((e) => e.key === key);
    if (rows.length === 0) continue;
    if (key === 'group_size') {
      const sizes = rows.map((r) => r.value).filter((v): v is number => typeof v === 'number');
      if (sizes.length === 0) continue;
      out.push({ key, value: Math.round(sizes.reduce((a, b) => a + b, 0) / sizes.length), agreeing: sizes.length, total: sizes.length });
    } else if (key === 'price') {
      const prices = rows.map((r) => r.value).filter(isPrice);
      if (prices.length === 0) continue;
      const currency = majority(prices.map((p) => p.currency)).value;
      const same = prices.filter((p) => p.currency === currency);
      const amount = Math.round(same.reduce((a, p) => a + p.amount, 0) / same.length);
      out.push({ key, value: { amount, currency }, agreeing: same.length, total: prices.length });
    } else {
      const allowed: readonly string[] = RETREAT_DETAIL_CHOICES[key];
      const values = rows.map((r) => r.value).filter((v): v is string => typeof v === 'string' && allowed.includes(v));
      if (values.length === 0) continue;
      const top = majority(values);
      out.push({ key, value: top.value, agreeing: top.count, total: values.length });
    }
  }
  return out;
}

/** The caller's own answers, ready to prefill the form. */
export function ownRetreatDetails(entries: RetreatDetailEntry[]): RetreatDetailValues {
  const out: Record<string, unknown> = {};
  for (const e of entries) if (e.is_own && RETREAT_DETAIL_KEYS.includes(e.key)) out[e.key] = e.value;
  return out as RetreatDetailValues;
}

/** Reads "40" into a group size; null for anything outside 2–2000 or not a whole number. */
export function parseGroupSize(value: string): number | null {
  const t = value.trim();
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return n >= 2 && n <= 2000 ? n : null;
}

/** Reads "1,450", "1450.50" or "1450,50" into a price amount; null for anything outside 0–100000. */
export function parsePriceAmount(value: string): number | null {
  const compact = value.trim().replace(/\s/g, '');
  const t = /^\d+,\d{1,2}$/.test(compact) ? compact.replace(',', '.') : compact.replace(/[,'’]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const n = Number(t);
  return n <= 100_000 ? n : null;
}

/**
 * One rating for everything an organizer runs: the average over all reviews of its places, so a
 * house with 20 reviews counts more than one with 1. Null while none of them has a review.
 */
export function organizerRating(places: { rating_avg: number | null; review_count: number }[]): { avg: number; count: number; rated: number } | null {
  let sum = 0;
  let count = 0;
  let rated = 0;
  for (const p of places) {
    if (p.rating_avg === null || p.review_count <= 0) continue;
    sum += Number(p.rating_avg) * p.review_count;
    count += p.review_count;
    rated += 1;
  }
  return count > 0 ? { avg: sum / count, count, rated } : null;
}

export interface PopUpRating {
  retreat_id: string;
  place_id: string | null;
  rating_avg: number;
  review_count: number;
}

/**
 * Pop-up ratings an organizer's place list does not cover yet: pop-ups without a place, or at a
 * place that is not one of `placeIds` (those already include the pop-ups held there).
 */
export function popUpRatingsOutside(ratings: PopUpRating[], placeIds: string[]): PopUpRating[] {
  const covered = new Set(placeIds);
  return ratings.filter((r) => r.place_id === null || !covered.has(r.place_id));
}

/** The rating a pop-up's page shows: shared by every edition at its place, else its own. */
export function popUpRating(
  retreat: Pick<Retreat, 'id' | 'place_id'>,
  ratings: PopUpRating[],
): { rating_avg: number; review_count: number } | null {
  return combineRatings(
    ...ratings.filter((r) => (retreat.place_id !== null ? r.place_id === retreat.place_id : r.retreat_id === retreat.id)),
  );
}

/** "Casa Basilico" -> "casa-basilico"; accents are dropped. */
export function organizerSlug(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/, '');
}

interface Spot {
  lat: number;
  lng: number;
}

const METERS_PER_DEGREE = 111_320;
/** Pins closer than this on the ground stand for the same spot (a retreat in a coliving, two editions in one house). */
export const SAME_SPOT_METERS = 500;
/** Pins are 36px wide; this keeps a gap between neighbours so both stay tappable. */
export const RETREAT_PIN_GAP_PX = 40;
/**
 * Zoom used to turn the 40px pin gap into meters on the main map. Must stay fixed while the user
 * zooms: a live zoom makes the geographic offset change at every whole level, so the needle jumps
 * (Matera: cafés ~40–150 m away flip the pin between fanned-out and true coords).
 */
export const RETREAT_PIN_SPREAD_ZOOM = 14;

function metersBetween(a: Spot, b: Spot): number {
  const dy = (a.lat - b.lat) * METERS_PER_DEGREE;
  const dx = (a.lng - b.lng) * METERS_PER_DEGREE * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
  return Math.hypot(dx, dy);
}

function moveBy(from: Spot, meters: number, angle: number): Spot {
  return {
    lat: from.lat + (meters * Math.sin(angle)) / METERS_PER_DEGREE,
    lng: from.lng + (meters * Math.cos(angle)) / (METERS_PER_DEGREE * Math.cos((from.lat * Math.PI) / 180)),
  };
}

/** First free spot on rings around `center`, starting north-east and going counter-clockwise. */
function fanOut(center: Spot, gap: number, free: (s: Spot) => boolean): Spot | null {
  for (let ring = 1; ring <= 4; ring++) {
    const steps = 6 * ring;
    for (let i = 0; i < steps; i++) {
      const candidate = moveBy(center, ring * gap, Math.PI / 4 + (2 * Math.PI * i) / steps);
      if (free(candidate)) return candidate;
    }
  }
  return null;
}

/**
 * Where to draw each retreat pin so it never sits on top of a place pin or another retreat at the
 * same spot. Pins that share a spot are fanned out around it, `gapPx` apart at the given map zoom.
 * Pass a fixed zoom (`RETREAT_PIN_SPREAD_ZOOM` on the main map) — not the live camera zoom — or the
 * pin jumps each time the whole zoom level changes. Pins at different spots keep their true
 * position. Returns positions keyed by retreat id.
 */
export function spreadRetreatPins<T extends Spot & { id: string }>(
  retreats: T[],
  places: Spot[],
  zoom: number,
  gapPx = RETREAT_PIN_GAP_PX,
): Map<string, Spot> {
  const scale = 2 ** Math.floor(zoom);
  const placed: { at: Spot; shown: Spot }[] = places.map((p) => ({ at: p, shown: p }));
  const out = new Map<string, Spot>();
  for (const r of retreats) {
    const gap = (gapPx * 78_271.517 * Math.cos((r.lat * Math.PI) / 180)) / scale;
    const neighbours = placed.filter((p) => metersBetween(p.at, r) < SAME_SPOT_METERS);
    const free = (s: Spot) => neighbours.every((p) => metersBetween(p.shown, s) >= gap * 0.999);
    const shown = free(r) ? { lat: r.lat, lng: r.lng } : (fanOut(r, gap, free) ?? { lat: r.lat, lng: r.lng });
    placed.push({ at: r, shown });
    out.set(r.id, shown);
  }
  return out;
}
