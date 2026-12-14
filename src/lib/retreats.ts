/**
 * Retreats: time-limited events for remote workers (coworking and coliving retreats, surf-and-work
 * weeks, nomad camps). They sit on the map next to places but only from now until they end.
 * Pure helpers only, so they can be unit tested without the app runtime.
 */

export interface Retreat {
  id: string;
  name: string;
  organizer: string | null;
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

export type RetreatInput = Omit<Retreat, 'id' | 'created_at'>;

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
  if (!input.name.trim()) return 'Give the retreat a name.';
  if (!input.location_name.trim()) return 'Say where it takes place, e.g. "Ericeira, Portugal".';
  if (!Number.isFinite(input.lat) || input.lat < -90 || input.lat > 90) return 'Latitude must be between -90 and 90.';
  if (!Number.isFinite(input.lng) || input.lng < -180 || input.lng > 180) return 'Longitude must be between -180 and 180.';
  const start = parseIsoDate(input.starts_on);
  const end = parseIsoDate(input.ends_on);
  if (start === null) return 'Start date must look like 2027-01-12.';
  if (end === null) return 'End date must look like 2027-01-19.';
  if (end < start) return 'The end date is before the start date.';
  if (end - start > 120) return 'A retreat can last at most 120 days.';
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
