/**
 * Check-ins: members say they stayed, are staying or will stay at a place or a pop-up for some dates.
 * Pure helpers only, so they can be unit tested without the app runtime.
 */

import { formatRetreatDates, parseIsoDate } from './retreats.ts';

export interface CheckIn {
  id: string;
  /** Null for visitors without an account: they see how many, not who. */
  user_id: string | null;
  display_name: string | null;
  avatar_path: string | null;
  /** ISO date (YYYY-MM-DD), first day. */
  starts_on: string;
  /** ISO date (YYYY-MM-DD), last day, inclusive. */
  ends_on: string;
  note: string | null;
  is_own: boolean;
  created_at: string;
}

export interface CheckInInput {
  starts_on: string;
  ends_on: string;
  note: string;
}

export interface ProfileCheckIn {
  id: string;
  kind: 'place' | 'retreat';
  slug: string;
  name: string;
  location: string | null;
  starts_on: string;
  ends_on: string;
}

/** Longest stay one check-in can cover (matches check_ins_length_check). */
export const CHECK_IN_MAX_DAYS = 366;
/** How far ahead a stay can start (matches check_ins_validate). */
export const CHECK_IN_MAX_AHEAD_DAYS = 730;

export type CheckInWhen = 'now' | 'upcoming' | 'past';

export function checkInWhen(c: Pick<CheckIn, 'starts_on' | 'ends_on'>, today: string): CheckInWhen {
  if (c.ends_on < today) return 'past';
  if (c.starts_on > today) return 'upcoming';
  return 'now';
}

export interface CheckInGroups<T> {
  now: T[];
  upcoming: T[];
  past: T[];
}

/** Splits check-ins by the viewer's day: here now (leaving soonest first), going (arriving soonest first), been (latest first). */
export function groupCheckIns<T extends Pick<CheckIn, 'starts_on' | 'ends_on'>>(items: T[], today: string): CheckInGroups<T> {
  const groups: CheckInGroups<T> = { now: [], upcoming: [], past: [] };
  for (const c of items) groups[checkInWhen(c, today)].push(c);
  groups.now.sort((a, b) => a.ends_on.localeCompare(b.ends_on));
  groups.upcoming.sort((a, b) => a.starts_on.localeCompare(b.starts_on) || a.ends_on.localeCompare(b.ends_on));
  groups.past.sort((a, b) => b.ends_on.localeCompare(a.ends_on));
  return groups;
}

/** Adds `days` to an ISO date; returns '' for an invalid date. */
export function addDays(iso: string, days: number): string {
  const n = parseIsoDate(iso);
  if (n === null) return '';
  return new Date((n + days) * 86_400_000).toISOString().slice(0, 10);
}

/** Checks the form; returns an error message or null. */
export function checkInInputError(input: Pick<CheckInInput, 'starts_on' | 'ends_on'>, today: string): string | null {
  const start = parseIsoDate(input.starts_on);
  const end = parseIsoDate(input.ends_on);
  if (start === null) return 'Enter the first day as YYYY-MM-DD.';
  if (end === null) return 'Enter the last day as YYYY-MM-DD.';
  if (end < start) return 'The last day comes before the first day.';
  if (end - start > CHECK_IN_MAX_DAYS) return 'One check-in can cover at most a year.';
  const t = parseIsoDate(today);
  if (t !== null && start - t > CHECK_IN_MAX_AHEAD_DAYS) return 'Plans can start at most two years ahead.';
  if (input.starts_on < '2000-01-01') return 'That is a bit too long ago.';
  return null;
}

export function formatCheckInDates(c: Pick<CheckIn, 'starts_on' | 'ends_on'>): string {
  return formatRetreatDates(c.starts_on, c.ends_on);
}

/** Distinct people in a list (signed-out visitors get no ids, so every row counts). */
export function countPeople(items: Pick<CheckIn, 'user_id' | 'id'>[]): number {
  return new Set(items.map((c) => c.user_id ?? c.id)).size;
}

/** Days of one month for a calendar grid, weeks starting on Monday; null pads the first and last week. */
export function monthGrid(year: number, month: number): (string | null)[] {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7;
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  const mm = String(month).padStart(2, '0');
  for (let d = 1; d <= days; d++) cells.push(`${year}-${mm}-${String(d).padStart(2, '0')}`);
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

/** Moves a (year, month) pair by `delta` months. */
export function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/**
 * Range picking by taps: the first tap sets a one-day stay and waits for the last day; the second tap
 * ends the range, or starts over when it lands before the first day.
 */
export function pickRangeDay(
  range: { starts_on: string; ends_on: string },
  picking: 'start' | 'end',
  day: string,
): { starts_on: string; ends_on: string; picking: 'start' | 'end' } {
  if (picking === 'start' || day < range.starts_on) return { starts_on: day, ends_on: day, picking: 'end' };
  return { starts_on: range.starts_on, ends_on: day, picking: 'start' };
}
