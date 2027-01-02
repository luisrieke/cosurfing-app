/**
 * Facts read from screenshots of a place's details (its website, a map app, a listing) to fill in the suggest form.
 * Only facts are taken over (name, address, phone, website, opening hours, a few yes/no details);
 * the screenshot itself is never stored, and photos, reviews, ratings and descriptions are ignored.
 *
 * Shared by netlify/functions/read-place-screenshot.mts and the app. No runtime imports besides
 * hours.ts, so it runs under `node --test`.
 */
import { DAY_KEYS, DAY_MINUTES, type DayKey, dayError, emptyWeek, makeInterval, sortIntervals, type WeeklyHours } from './hours.ts';

export const MAX_SCREENSHOTS = 3;
/** Longest side the app scales screenshots down to; larger images are scaled down by the model anyway. */
export const SCREENSHOT_MAX_SIDE = 1568;
/** Per image, base64 characters (about 1.1 MB of JPEG), so three stay below Netlify's 6 MB request limit. */
export const MAX_SCREENSHOT_BASE64 = 1_500_000;

export const SCREENSHOT_CATEGORIES = ['coworking', 'cafe', 'library', 'coliving', 'active', 'hotel'] as const;
export type ScreenshotCategory = (typeof SCREENSHOT_CATEGORIES)[number];

export interface PlaceReading {
  name?: string;
  nameLocal?: string;
  category?: ScreenshotCategory;
  address?: string;
  city?: string;
  countryCode?: string;
  country?: string;
  phone?: string;
  website?: string;
  hours?: WeeklyHours;
  priceLevel?: 1 | 2 | 3;
  wheelchair?: 'yes' | 'limited' | 'no';
  outdoorSeating?: 'yes' | 'no';
}

function text(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const v = value.replace(/\s+/g, ' ').trim();
  return v && v.length <= max ? v : undefined;
}

function oneOf<T extends string>(value: unknown, options: readonly T[]): T | undefined {
  return typeof value === 'string' && (options as readonly string[]).includes(value) ? (value as T) : undefined;
}

function clock(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (min > 59 || h > 24 || (h === 24 && min > 0)) return null;
  return h * 60 + min;
}

/** One day's ranges ("08:00-18:00", "20:00-02:00", "00:00-24:00"); null when any is not a valid time. */
function readDay(value: unknown): [number, number][] | null {
  if (!Array.isArray(value)) return [];
  const out: [number, number][] = [];
  for (const r of value) {
    const m = typeof r === 'string' ? /^(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})$/.exec(r.trim()) : null;
    if (!m) return null;
    const start = clock(m[1]!);
    const end = clock(m[2]!);
    if (start === null || end === null || start >= DAY_MINUTES) return null;
    out.push(end === DAY_MINUTES ? [start, DAY_MINUTES] : makeInterval(start, end));
  }
  const sorted = sortIntervals(out);
  return dayError(sorted) ? null : sorted;
}

/** The weekly hours, or undefined unless the whole week was shown and every range is valid. */
export function readHours(input: Record<string, unknown>): WeeklyHours | undefined {
  if (input.hours_shown !== true) return undefined;
  const week = emptyWeek();
  for (const d of DAY_KEYS) {
    const day = readDay(input[d]);
    if (!day) return undefined;
    week[d as DayKey] = day;
  }
  return DAY_KEYS.some((d) => week[d].length > 0) ? week : undefined;
}

/** Phone numbers as shown, limited to the characters a phone number has. */
function readPhone(value: unknown): string | undefined {
  const v = text(value, 40);
  if (!v || !/^\+?[\d\s()./-]{5,}$/.test(v)) return undefined;
  return (v.match(/\d/g)?.length ?? 0) >= 5 ? v : undefined;
}

/** A bare domain or URL, without anything that could not be part of one. */
function readWebsite(value: unknown): string | undefined {
  const v = text(value, 200)?.replace(/\s/g, '');
  if (!v || !/^(https?:\/\/)?[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?([/?#][^\s<>"']*)?$/i.test(v)) return undefined;
  // Google's own links (g.page, maps, the booking button) are not the venue's website.
  if (/^(https?:\/\/)?([a-z0-9-]+\.)*(google\.[a-z.]+|goo\.gl|g\.page|g\.co)([/:?#]|$)/i.test(v)) return undefined;
  return v;
}

/** Validates the model's save_place call. Anything not shown or not valid is left out. */
export function parsePlaceReading(input: Record<string, unknown>): PlaceReading | null {
  if (input.is_place_listing !== true) return null;
  const out: PlaceReading = {};
  const name = text(input.name, 120);
  if (name) out.name = name;
  const nameLocal = text(input.name_local, 120);
  if (nameLocal && nameLocal !== name) out.nameLocal = nameLocal;
  const category = oneOf(input.category, SCREENSHOT_CATEGORIES);
  if (category) out.category = category;
  const address = text(input.address, 200);
  if (address) out.address = address;
  const city = text(input.city, 80);
  if (city) out.city = city;
  const cc = typeof input.country_code === 'string' ? input.country_code.trim().toUpperCase() : '';
  if (/^[A-Z]{2}$/.test(cc)) out.countryCode = cc;
  const country = text(input.country, 80);
  if (country) out.country = country;
  const phone = readPhone(input.phone);
  if (phone) out.phone = phone;
  const website = readWebsite(input.website);
  if (website) out.website = website;
  const hours = readHours(input);
  if (hours) out.hours = hours;
  if (input.price_level === 1 || input.price_level === 2 || input.price_level === 3) out.priceLevel = input.price_level;
  const wheelchair = oneOf(input.wheelchair, ['yes', 'limited', 'no'] as const);
  if (wheelchair) out.wheelchair = wheelchair;
  const outdoor = oneOf(input.outdoor_seating, ['yes', 'no'] as const);
  if (outdoor) out.outdoorSeating = outdoor;
  return Object.keys(out).length > 0 ? out : null;
}
