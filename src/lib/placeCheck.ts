// Background check of a newly added place (netlify/functions/check-places.mts): what the research found per
// field, and which of it is written to the place right away and which waits for an admin in /admin/checks.
//
// A value is only written on its own when a source other than Google Maps backs it: Google Maps content may
// confirm or question a fact, but is not copied into the listing. Filling an empty field needs one such source
// with high confidence; replacing a value needs two agreeing sources, one of them the venue's own website or
// OpenStreetMap, and only for address, website and phone. Everything else becomes a proposal.

export type CheckSource = 'website' | 'google_maps' | 'osm' | 'web';
export type CheckConfidence = 'high' | 'medium' | 'low';
export type CheckField = 'name' | 'address' | 'website' | 'phone' | 'opening_hours' | 'wifi' | 'outdoor_seating' | 'wheelchair' | 'location';
export type PlaceStatusFinding = 'open' | 'temporarily_closed' | 'permanently_closed' | 'unknown';

export const CHECK_FIELDS: CheckField[] = ['name', 'address', 'website', 'phone', 'opening_hours', 'wifi', 'outdoor_seating', 'wheelchair', 'location'];
const SOURCES: CheckSource[] = ['website', 'google_maps', 'osm', 'web'];
const AUTO_CORRECT: CheckField[] = ['address', 'website', 'phone'];
const NEVER_AUTO: CheckField[] = ['name', 'location'];
/** Pins closer than this are the same place. */
const SAME_PIN_M = 75;

export interface Finding {
  value: string | null;
  sources: CheckSource[];
  urls: string[];
  confidence: CheckConfidence;
}

export interface CurrentPlace {
  name: string;
  address: string | null;
  address_unconfirmed: boolean | null;
  website: string | null;
  phone: string | null;
  opening_hours: string | null;
  hours_source: string | null;
  wifi: string | null;
  outdoor_seating: string | null;
  wheelchair: string | null;
  lat: number;
  lng: number;
  locked_fields: string[] | null;
}

export interface PlannedChange {
  field: CheckField | 'status';
  from: string | null;
  to: string;
  kind: 'fill' | 'correct';
  auto: boolean;
  confidence: CheckConfidence;
  sources: CheckSource[];
  urls: string[];
}

const ENUMS: Partial<Record<CheckField, string[]>> = {
  wifi: ['yes', 'no'],
  outdoor_seating: ['yes', 'no'],
  wheelchair: ['yes', 'limited', 'no'],
};

const squashSpace = (s: string) => s.replace(/\s+/g, ' ').trim();

export function cleanWebsite(value: string): string | null {
  const v = value.trim();
  if (!v || /\s/.test(v)) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
    if (!['http:', 'https:'].includes(u.protocol) || !u.hostname.includes('.')) return null;
    u.hash = '';
    // Tracking parameters from search results are not part of the venue's address.
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|gclid|fbclid|hl$)/i.test(k)) u.searchParams.delete(k);
    return u.toString();
  } catch {
    return null;
  }
}

function websiteKey(value: string): string {
  try {
    const u = new URL(value);
    return `${u.hostname.replace(/^www\./, '').toLowerCase()}${u.pathname.replace(/\/+$/, '')}${u.search}`;
  } catch {
    return value.toLowerCase();
  }
}

function phoneDigits(value: string): string {
  return value.replace(/[^\d]/g, '').replace(/^00/, '');
}

function looseKey(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/straße|strasse/g, 'str')
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

function hoursKey(value: string): string {
  return value.toLowerCase().replace(/[–—]/g, '-').replace(/\s+/g, '');
}

export function parseLocation(value: string): { lat: number; lng: number } | null {
  const m = value.match(/^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

export function distanceM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = Math.PI / 180;
  const x = (lng2 - lng1) * rad * Math.cos(((lat1 + lat2) / 2) * rad);
  const y = (lat2 - lat1) * rad;
  return Math.sqrt(x * x + y * y) * 6_371_000;
}

/** The value in the form the place stores it, or null when it is not a usable value for that field. */
export function cleanValue(field: CheckField, raw: unknown): string | null {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const v = squashSpace(String(raw));
  if (!v || /^(null|unknown|n\/a|none|-)$/i.test(v)) return null;
  switch (field) {
    case 'name':
      return v.length <= 120 && !/https?:\/\//i.test(v) ? v : null;
    case 'address':
      return v.length >= 5 && v.length <= 200 && !/https?:\/\/|www\./i.test(v) ? v : null;
    case 'website':
      return cleanWebsite(v);
    case 'phone': {
      const digits = phoneDigits(v).length;
      return /^[+\d][\d\s()./-]*$/.test(v) && digits >= 6 && digits <= 17 && v.length <= 40 ? v : null;
    }
    case 'opening_hours':
      return v.length <= 300 && !/https?:\/\//i.test(v) ? v : null;
    case 'location': {
      const p = parseLocation(v);
      return p ? `${p.lat.toFixed(6)},${p.lng.toFixed(6)}` : null;
    }
    default: {
      const allowed = ENUMS[field];
      const lower = v.toLowerCase();
      return allowed?.includes(lower) ? lower : null;
    }
  }
}

export function sameValue(field: CheckField, a: string, b: string): boolean {
  switch (field) {
    case 'name':
      return looseKey(a) === looseKey(b);
    case 'address': {
      // "Hauptstr. 5, Kiel" and "Hauptstraße 5, 24103 Kiel, Germany" are the same address: the first part
      // (street and number) decides, a postcode or country more or less does not.
      const ka = looseKey(a);
      const kb = looseKey(b);
      if (ka === kb) return true;
      const sa = looseKey(a.split(',')[0] ?? '');
      const sb = looseKey(b.split(',')[0] ?? '');
      return sa.length >= 5 && sa === sb && /\d/.test(sa);
    }
    case 'website':
      return websiteKey(a) === websiteKey(b);
    case 'phone': {
      // Same number with or without the country code.
      const da = phoneDigits(a);
      const db = phoneDigits(b);
      const n = Math.min(da.length, db.length, 9);
      return n >= 6 && da.slice(-n) === db.slice(-n);
    }
    case 'opening_hours':
      return hoursKey(a) === hoursKey(b);
    case 'location': {
      const pa = parseLocation(a);
      const pb = parseLocation(b);
      return Boolean(pa && pb && distanceM(pa.lat, pa.lng, pb.lat, pb.lng) <= SAME_PIN_M);
    }
    default:
      return a.toLowerCase() === b.toLowerCase();
  }
}

export function currentValue(place: CurrentPlace, field: CheckField): string | null {
  switch (field) {
    case 'location':
      return `${place.lat.toFixed(6)},${place.lng.toFixed(6)}`;
    case 'wifi':
    case 'outdoor_seating':
    case 'wheelchair': {
      const v = place[field];
      return v && v !== 'unknown' ? v : null;
    }
    default: {
      const v = place[field];
      return v && v.trim() ? v.trim() : null;
    }
  }
}

function isLocked(place: CurrentPlace, field: CheckField): boolean {
  const locked = place.locked_fields ?? [];
  if (field === 'location') return locked.includes('lat') || locked.includes('lng');
  return locked.includes(field);
}

export function cleanFinding(field: CheckField, raw: unknown): Finding | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const value = cleanValue(field, r.value);
  if (!value) return null;
  const sources = Array.isArray(r.sources) ? [...new Set(r.sources.filter((s): s is CheckSource => SOURCES.includes(s as CheckSource)))] : [];
  const urls = Array.isArray(r.urls)
    ? r.urls.flatMap((u) => {
        const clean = typeof u === 'string' ? cleanWebsite(u) : null;
        return clean ? [clean] : [];
      }).slice(0, 5)
    : [];
  const confidence: CheckConfidence = r.confidence === 'high' || r.confidence === 'medium' ? r.confidence : 'low';
  if (!sources.length) return null;
  return { value, sources, urls, confidence };
}

export function planChanges(
  place: CurrentPlace,
  findings: Partial<Record<CheckField, Finding>>,
  status?: { value: PlaceStatusFinding; confidence: CheckConfidence; sources: CheckSource[]; urls: string[] },
): { changes: PlannedChange[]; confirmed: CheckField[] } {
  const changes: PlannedChange[] = [];
  const confirmed: CheckField[] = [];
  for (const field of CHECK_FIELDS) {
    const f = findings[field];
    if (!f?.value || !f.sources.length) continue;
    const current = currentValue(place, field);
    if (current && sameValue(field, current, f.value)) {
      confirmed.push(field);
      continue;
    }
    if (isLocked(place, field)) continue;
    if (field === 'opening_hours' && (place.hours_source === 'team' || place.hours_source === 'venue')) continue;

    const independent = f.sources.some((s) => s !== 'google_maps');
    const anchored = f.sources.includes('website') || f.sources.includes('osm');
    // A reverse-geocoded address is a guess; a confirmed one replaces it like an empty field.
    const unconfirmedAddress = field === 'address' && place.address_unconfirmed === true;
    const fill = !current || unconfirmedAddress;
    const auto =
      f.confidence === 'high' &&
      !NEVER_AUTO.includes(field) &&
      (fill ? independent : AUTO_CORRECT.includes(field) && anchored && f.sources.length >= 2);
    changes.push({ field, from: current, to: f.value, kind: fill ? 'fill' : 'correct', auto, confidence: f.confidence, sources: f.sources, urls: f.urls });
  }
  if (status && status.value === 'permanently_closed' && status.confidence !== 'low' && status.sources.length) {
    changes.push({ field: 'status', from: 'open', to: 'closed', kind: 'correct', auto: false, confidence: status.confidence, sources: status.sources, urls: status.urls });
  }
  return { changes, confirmed };
}
