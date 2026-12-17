/**
 * Social profile helpers: profile links, relationship status, travels and their dates. Pure
 * functions only (type imports aside), so they can be unit tested without the app runtime.
 */
import type { ProfileLinkKey, ProfileLinks, ProfileTrip, RelationshipStatus } from './types';

export const PROFILE_LINK_KEYS: ProfileLinkKey[] = ['instagram', 'tiktok', 'youtube', 'linkedin', 'x', 'website'];

const LINK_BASE: Record<Exclude<ProfileLinkKey, 'website'>, string> = {
  instagram: 'https://instagram.com/',
  tiktok: 'https://www.tiktok.com/@',
  youtube: 'https://www.youtube.com/@',
  linkedin: 'https://www.linkedin.com/in/',
  x: 'https://x.com/',
};

const LINK_HOSTS: Record<Exclude<ProfileLinkKey, 'website'>, RegExp> = {
  instagram: /(^|\.)instagram\.com$/,
  tiktok: /(^|\.)tiktok\.com$/,
  youtube: /(^|\.)(youtube\.com|youtu\.be)$/,
  linkedin: /(^|\.)linkedin\.com$/,
  x: /(^|\.)(x\.com|twitter\.com)$/,
};

function parseUrl(value: string): URL | null {
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (!url.hostname.includes('.')) return null;
    return url;
  } catch {
    return null;
  }
}

/**
 * The link a profile button opens, from whatever the member typed: a handle ("@jocelyn"), a bare
 * domain ("instagram.com/jocelyn") or a full URL. Returns null for values that are no usable link,
 * and for URLs on another site than the network's (so an "Instagram" button never opens elsewhere).
 */
export function profileLinkUrl(key: ProfileLinkKey, raw: string | null | undefined): string | null {
  const value = (raw ?? '').trim();
  if (!value) return null;
  if (key === 'website') {
    const url = parseUrl(value);
    return url ? url.toString() : null;
  }
  // "@jocelyn.nyc" and "jocelyn.nyc" are handles; "instagram.com/jocelyn" and full URLs are links.
  const parsed = value.startsWith('@') ? null : parseUrl(value);
  const looksLikeUrl =
    parsed !== null && (value.includes('/') || LINK_HOSTS[key].test(parsed.hostname.toLowerCase()));
  if (looksLikeUrl) {
    const url = parsed;
    if (!LINK_HOSTS[key].test(url.hostname.toLowerCase())) return null;
    url.protocol = 'https:';
    return url.toString();
  }
  const handle = value.replace(/^@+/, '');
  if (!/^[A-Za-z0-9._-]{1,100}$/.test(handle)) return null;
  return LINK_BASE[key] + handle;
}

/** A short label for a link button: the handle for networks, the host for a website. */
export function profileLinkLabel(key: ProfileLinkKey, raw: string): string {
  const url = profileLinkUrl(key, raw);
  if (!url) return raw.trim();
  const parsed = new URL(url);
  if (key === 'website') return parsed.hostname.replace(/^www\./, '') + parsed.pathname.replace(/\/$/, '');
  const parts = parsed.pathname.split('/').filter(Boolean);
  const last = key === 'linkedin' ? (parts[1] ?? parts[0]) : parts[0];
  return last ? `@${last.replace(/^@/, '')}` : parsed.hostname;
}

/** Links worth showing, in a fixed order, with their target URL. */
export function visibleProfileLinks(links: ProfileLinks | null | undefined): { key: ProfileLinkKey; url: string; label: string }[] {
  if (!links) return [];
  return PROFILE_LINK_KEYS.flatMap((key) => {
    const raw = links[key];
    const url = profileLinkUrl(key, raw);
    return raw && url ? [{ key, url, label: profileLinkLabel(key, raw) }] : [];
  });
}

/** Trims every value and drops empty ones, ready to save. */
export function cleanProfileLinks(links: ProfileLinks): ProfileLinks {
  const out: ProfileLinks = {};
  for (const key of PROFILE_LINK_KEYS) {
    const v = links[key]?.trim();
    if (v) out[key] = v;
  }
  return out;
}

export const RELATIONSHIP_STATUSES: RelationshipStatus[] = ['single', 'relationship', 'engaged', 'married', 'open', 'complicated'];

// ---------------------------------------------------------------------------
// Travels
// ---------------------------------------------------------------------------

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The viewer's calendar day as YYYY-MM-DD. */
export function todayIso(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Reads a date typed into the trip form: "2027-03-14", "2027-3-4", "14.03.2027", "14/03/2027" or
 * just a month ("2027-03", "03/2027"). A month-only start is its 1st, a month-only end its last
 * day. Returns YYYY-MM-DD or null.
 */
export function parseTripDate(raw: string, edge: 'start' | 'end' = 'start'): string | null {
  const v = raw.trim();
  if (!v) return null;
  let y: number;
  let m: number;
  let d: number | null;
  let match: RegExpExecArray | null;
  if ((match = /^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/.exec(v))) {
    [y, m, d] = [Number(match[1]), Number(match[2]), match[3] ? Number(match[3]) : null];
  } else if ((match = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(v))) {
    [y, m, d] = [Number(match[3]), Number(match[2]), Number(match[1])];
  } else if ((match = /^(\d{1,2})[./](\d{4})$/.exec(v))) {
    [y, m, d] = [Number(match[2]), Number(match[1]), null];
  } else {
    return null;
  }
  if (m < 1 || m > 12 || y < 1950 || y > 2100) return null;
  const last = daysInMonth(y, m);
  const day = d ?? (edge === 'start' ? 1 : last);
  if (day < 1 || day > last) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** "14–20 Mar 2027", "28 Mar – 2 Apr 2027", "from 14 Mar 2027" (no end yet). */
export function formatTripDates(startsOn: string, endsOn: string | null): string {
  const s = ISO_DATE.exec(startsOn);
  if (!s) return '';
  const [sy, sm, sd] = [s[1], MONTHS[Number(s[2]) - 1], Number(s[3])];
  const e = endsOn ? ISO_DATE.exec(endsOn) : null;
  if (!e) return `from ${sd} ${sm} ${sy}`;
  const [ey, em, ed] = [e[1], MONTHS[Number(e[2]) - 1], Number(e[3])];
  if (startsOn === endsOn) return `${sd} ${sm} ${sy}`;
  if (sy !== ey) return `${sd} ${sm} ${sy} – ${ed} ${em} ${ey}`;
  if (sm !== em) return `${sd} ${sm} – ${ed} ${em} ${ey}`;
  return `${sd}–${ed} ${em} ${ey}`;
}

/**
 * Splits travels into where the member is now, upcoming plans (soonest first) and past travels
 * (latest first). A trip without an end date counts as "now" from its start on.
 */
export function splitTrips<T extends Pick<ProfileTrip, 'starts_on' | 'ends_on'>>(
  trips: T[],
  today: string,
): { now: T[]; upcoming: T[]; past: T[] } {
  const now: T[] = [];
  const upcoming: T[] = [];
  const past: T[] = [];
  for (const t of trips) {
    if (t.starts_on > today) upcoming.push(t);
    else if (t.ends_on === null || t.ends_on >= today) now.push(t);
    else past.push(t);
  }
  upcoming.sort((a, b) => a.starts_on.localeCompare(b.starts_on));
  now.sort((a, b) => b.starts_on.localeCompare(a.starts_on));
  past.sort((a, b) => b.starts_on.localeCompare(a.starts_on));
  return { now, upcoming, past };
}

/** The flag emoji of an ISO 3166-1 alpha-2 code, or an empty string. */
export function flagEmoji(countryCode: string | null | undefined): string {
  const code = (countryCode ?? '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return '';
  return String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

/** "Lisbon, Portugal"; leaves out the country when the name already is it. */
export function tripPlace(trip: Pick<ProfileTrip, 'name' | 'country_name'>): string {
  if (!trip.country_name || trip.country_name === trip.name) return trip.name;
  return `${trip.name}, ${trip.country_name}`;
}

/** Compact counts for the profile header: 950, 1.2K, 12K, 1.4M. */
export function compactCount(n: number): string {
  if (n < 1000) return String(n);
  if (n < 10_000) return `${(Math.floor(n / 100) / 10).toString()}K`;
  if (n < 1_000_000) return `${Math.floor(n / 1000)}K`;
  return `${(Math.floor(n / 100_000) / 10).toString()}M`;
}
