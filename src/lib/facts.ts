import { formatMoney } from './format';
import { isLaptopHours, isWeeklyHours } from './hours';
import { formatLaptopWeekSummary, formatWeekSummary } from './hoursText';
import { strings } from './strings';
import type { DayPassValue, FactKey, FactValue, PlaceAccess, PlaceCategory, PlaceFactEntry, WebFact, WebFacts } from './types';

/** Order of the facts list. Keep in sync with the place_facts check constraint. */
export const FACT_KEYS: FactKey[] = [
  'access',
  'opening_hours',
  'open_24_7',
  'day_pass',
  'week_pass',
  'month_pass',
  'price_range',
  'wifi',
  'internet_fee',
  'power_outlets',
  'focus',
  'calls',
  'meeting_rooms',
  'meeting_room_hour',
  'meeting_room_details',
  'phone_booths',
  'outdoor_seating',
  'wheelchair',
];

const ALL_CATEGORIES: PlaceCategory[] = ['coworking', 'cafe', 'library', 'coliving', 'active', 'hotel'];

const FACT_CATEGORIES: Record<FactKey, PlaceCategory[]> = {
  access: ['coworking', 'cafe', 'library', 'coliving', 'active', 'hotel'],
  opening_hours: ['coworking', 'cafe', 'library', 'active', 'hotel'],
  laptop_hours: [],
  open_24_7: ['coworking', 'library', 'hotel'],
  day_pass: ['coworking', 'active'],
  week_pass: ['coworking'],
  month_pass: ['coworking'],
  price_range: ['cafe', 'library', 'hotel'],
  wifi: ['coworking', 'cafe', 'library', 'coliving', 'active', 'hotel'],
  laptops: [],
  meeting_rooms: ['coworking', 'library', 'coliving', 'hotel'],
  meeting_room_hour: ['coworking', 'library', 'coliving', 'hotel'],
  meeting_room_details: ['coworking', 'library', 'coliving', 'hotel'],
  phone_booths: ['coworking', 'library', 'coliving', 'active', 'hotel'],
  internet_fee: ALL_CATEGORIES,
  power_outlets: ALL_CATEGORIES,
  focus: ALL_CATEGORIES,
  calls: ALL_CATEGORIES,
  outdoor_seating: ['coworking', 'cafe', 'library', 'active', 'hotel'],
  wheelchair: ALL_CATEGORIES,
};

/**
 * Facts answered with one of the values of the place column of the same name, in the order members
 * choose from. Keep in sync with place_fact_value_ok.
 */
export const CHOICE_FACT_VALUES = {
  internet_fee: ['no', 'signup', 'customers', 'yes'],
  power_outlets: ['plenty', 'some', 'none'],
  focus: ['great', 'okay', 'poor'],
  calls: ['yes', 'limited', 'no'],
  wheelchair: ['yes', 'limited', 'no'],
} as const;

export type ChoiceFactKey = keyof typeof CHOICE_FACT_VALUES;

export function isChoiceFactKey(key: FactKey): key is ChoiceFactKey {
  return key in CHOICE_FACT_VALUES;
}

export function choiceFactLabel(key: ChoiceFactKey, value: string): string {
  const s = strings.place;
  const labels: Record<ChoiceFactKey, Record<string, string>> = {
    internet_fee: { no: s.internetFee_no, signup: s.internetFee_signup, customers: s.internetFee_customers, yes: s.internetFee_yes },
    power_outlets: { plenty: s.power_plenty, some: s.power_some, none: s.power_none },
    focus: { great: s.focus_great, okay: s.focus_okay, poor: s.focus_poor },
    calls: { yes: s.calls_yes, limited: s.calls_limited, no: s.calls_no },
    wheelchair: { yes: strings.common.yes, limited: s.wheelchair_limited, no: strings.common.no },
  };
  return labels[key][value] ?? value;
}

/** What members say about a place column, if they said anything; otherwise what we have on the place. */
export function effectiveChoice<T extends string>(key: ChoiceFactKey, current: T, summaries: FactSummary[]): T {
  const v = communityFact(summaries, key)?.value;
  return typeof v === 'string' && (CHOICE_FACT_VALUES[key] as readonly string[]).includes(v) ? (v as T) : current;
}

/** Facts the review form asks about for this kind of place. */
export function factAppliesTo(key: FactKey, category: PlaceCategory): boolean {
  return FACT_CATEGORIES[key].includes(category);
}

export interface FactSource {
  /** Unique within a fact's sources. */
  id: string;
  from: 'web' | 'user';
  value: FactValue;
  author: string | null;
  isOwn: boolean;
  at: string | null;
  url: string | null;
}

export interface FactSummary {
  key: FactKey;
  /** Comment on a pass price: the newest member comment, otherwise the one from the website. */
  note: string | null;
  value: FactValue;
  display: string;
  /** How the value was combined: the mean for prices, the most common answer otherwise. */
  method: 'average' | 'majority';
  /** Sources that went into the average, or that agree with the majority answer. */
  agreeing: number;
  sources: FactSource[];
}

const PRICE_SYMBOLS = /^\s*([$€£¥₹])\1{0,3}\s*$/;

function priceLevel(value: string): { level: number; symbol: string } | null {
  const m = value.match(PRICE_SYMBOLS);
  return m ? { level: value.trim().length, symbol: m[1]! } : null;
}

/** Pass prices members enter; day_pass with an amount of 0 means free access, no pass needed. */
export const PASS_KEYS: FactKey[] = ['day_pass', 'week_pass', 'month_pass'];

function isDayPass(v: FactValue): v is DayPassValue {
  return typeof v === 'object' && v !== null && typeof (v as Partial<DayPassValue>).amount === 'number';
}

/** The comment on a pass price value, if any. */
export function passNote(v: FactValue): string | null {
  return isDayPass(v) && typeof v.note === 'string' && v.note.trim() ? v.note.trim() : null;
}

function webSource(key: FactKey, web: WebFacts): FactSource | null {
  if (key === 'laptop_hours' || key === 'meeting_room_details' || key === 'access' || key === 'outdoor_seating' || isChoiceFactKey(key)) {
    return null;
  }
  const f: WebFact | undefined = key === 'wifi' ? web.wifi_mentioned : web[key];
  if (!f) return null;
  let value = f.value as FactValue;
  if (key === 'price_range' && typeof value === 'string') value = priceLevel(value)?.level ?? value;
  return { id: 'web', from: 'web', value, author: null, isOwn: false, at: null, url: f.url };
}

/** Currency for day pass entries: the one on the venue website, otherwise euros. */
export function dayPassCurrency(web: WebFacts): string {
  return web.day_pass?.value.currency ?? 'EUR';
}

/** Currency for meeting room prices: the one on the venue website, otherwise the day pass currency. */
export function meetingRoomCurrency(web: WebFacts): string {
  return web.meeting_room_hour?.value.currency ?? dayPassCurrency(web);
}

/** How easy it is to get in: the order members choose from, easiest first. */
export const ACCESS_VALUES: Exclude<PlaceAccess, 'unknown'>[] = ['open', 'registration', 'on_request', 'application', 'members'];

export function accessLabel(access: PlaceAccess): string {
  const s = strings.place;
  switch (access) {
    case 'open':
      return s.access_open;
    case 'registration':
      return s.access_registration;
    case 'on_request':
      return s.access_on_request;
    case 'application':
      return s.access_application;
    case 'members':
      return s.access_members;
    default:
      return strings.common.unknown;
  }
}

/** What members say about access, if they said anything; otherwise what we have on the place. */
export function effectiveAccess(access: PlaceAccess, summaries: FactSummary[]): PlaceAccess {
  const member = summaries.find((f) => f.key === 'access' && f.sources.some((src) => src.from === 'user'));
  return member && ACCESS_VALUES.some((v) => v === member.value) ? (member.value as PlaceAccess) : access;
}

function priceSymbol(web: WebFacts): string {
  const raw = web.price_range?.value;
  return (raw && priceLevel(raw)?.symbol) || '€';
}

export function formatFactValue(key: FactKey, value: FactValue, web: WebFacts): string {
  const s = strings.place;
  if (typeof value === 'boolean') return value ? strings.common.yes : strings.common.no;
  if (key === 'wifi' && value === 'unreliable') return s.wifi_unreliable;
  if (key === 'access' && typeof value === 'string') return accessLabel(value as PlaceAccess);
  if (isChoiceFactKey(key) && typeof value === 'string') return choiceFactLabel(key, value);
  if (key === 'price_range' && typeof value === 'number') return priceSymbol(web).repeat(Math.min(4, Math.max(1, Math.round(value))));
  if (key === 'meeting_room_hour' && isDayPass(value)) {
    return value.amount === 0 ? s.meetingRoomFree : s.perHour(formatMoney(value.amount, value.currency));
  }
  if (isDayPass(value)) {
    return key === 'day_pass' && value.amount === 0 ? s.dayPassFree : formatMoney(value.amount, value.currency);
  }
  if (key === 'opening_hours' && isWeeklyHours(value)) return formatWeekSummary(value);
  if (key === 'laptop_hours' && isLaptopHours(value)) return formatLaptopWeekSummary(value);
  return String(value);
}

/** Facts answered with chips; opening hours, prices and details are typed. */
export function factChoices(key: FactKey, web: WebFacts): { value: FactValue; label: string }[] {
  const yesNo = [
    { value: true, label: strings.common.yes },
    { value: false, label: strings.common.no },
  ];
  switch (key) {
    case 'wifi':
      return [yesNo[0]!, { value: 'unreliable', label: strings.review.wifiUnreliable }, yesNo[1]!];
    case 'access':
      return ACCESS_VALUES.map((value) => ({ value, label: accessLabel(value) }));
    case 'laptops':
      return [
        { value: 'welcome', label: strings.place.laptopsWelcome },
        { value: 'not_allowed', label: strings.place.laptopsNotAllowed },
      ];
    case 'price_range':
      return [1, 2, 3, 4].map((level) => ({ value: level, label: formatFactValue('price_range', level, web) }));
    case 'internet_fee':
    case 'power_outlets':
    case 'focus':
    case 'calls':
    case 'wheelchair':
      return CHOICE_FACT_VALUES[key].map((value) => ({ value, label: choiceFactLabel(key, value) }));
    case 'opening_hours':
    case 'laptop_hours':
    case 'day_pass':
    case 'week_pass':
    case 'month_pass':
    case 'meeting_room_hour':
    case 'meeting_room_details':
      return [];
    default:
      return yesNo;
  }
}

function majority(sources: FactSource[]): { value: FactValue; count: number } {
  const groups = new Map<string, { value: FactValue; count: number; latest: number }>();
  for (const src of sources) {
    const id = JSON.stringify(src.value);
    const at = src.at ? new Date(src.at).getTime() : -Infinity;
    const g = groups.get(id);
    if (g) {
      g.count += 1;
      g.latest = Math.max(g.latest, at);
    } else {
      groups.set(id, { value: src.value, count: 1, latest: at });
    }
  }
  // Ties go to the answer confirmed most recently; the website counts as the oldest source.
  const best = [...groups.values()].sort((a, b) => b.count - a.count || b.latest - a.latest)[0]!;
  return { value: best.value, count: best.count };
}

function average(key: FactKey, sources: FactSource[], web: WebFacts): { value: FactValue; count: number } | null {
  if (key === 'price_range') {
    const levels = sources.map((s) => s.value).filter((v): v is number => typeof v === 'number');
    if (levels.length === 0) return null;
    return { value: levels.reduce((a, b) => a + b, 0) / levels.length, count: levels.length };
  }
  if (key === 'meeting_room_hour') {
    const currency = meetingRoomCurrency(web);
    const amounts = sources
      .map((s) => s.value)
      .filter((v): v is DayPassValue => isDayPass(v) && v.currency === currency)
      .map((v) => v.amount);
    if (amounts.length === 0) return null;
    const paid = amounts.filter((a) => a > 0);
    // Most say the rooms are free (included in the membership).
    if (amounts.length - paid.length > paid.length) {
      return { value: { amount: 0, currency }, count: amounts.length - paid.length };
    }
    const mean = paid.reduce((a, b) => a + b, 0) / paid.length;
    return { value: { amount: Math.round(mean * 100) / 100, currency }, count: paid.length };
  }
  if (PASS_KEYS.includes(key)) {
    const currency = dayPassCurrency(web);
    const amounts = sources
      .map((s) => s.value)
      .filter((v): v is DayPassValue => isDayPass(v) && v.currency === currency)
      .map((v) => v.amount);
    if (amounts.length === 0) return null;
    const paid = amounts.filter((a) => a > 0);
    // Most say the day pass is not needed: free access.
    if (key === 'day_pass' && amounts.length - paid.length > paid.length) {
      return { value: { amount: 0, currency }, count: amounts.length - paid.length };
    }
    if (paid.length === 0) return null;
    const mean = paid.reduce((a, b) => a + b, 0) / paid.length;
    return { value: { amount: Math.round(mean * 100) / 100, currency }, count: paid.length };
  }
  return null;
}

/** Combines the venue website with everything members entered, one summary per known fact. */
export function summarizeFacts(web: WebFacts, entries: PlaceFactEntry[]): FactSummary[] {
  const out: FactSummary[] = [];
  for (const key of FACT_KEYS) {
    const sources: FactSource[] = entries
      .filter((e) => e.key === key && (e.status == null || e.status === 'approved'))
      .map((e, i) => ({
        id: `user-${i}`,
        from: 'user' as const,
        value: e.value,
        author: e.author_name,
        isOwn: e.is_own,
        at: e.updated_at,
        url: null,
      }));
    const fromWeb = webSource(key, web);
    if (fromWeb) sources.push(fromWeb);
    if (sources.length === 0) continue;

    const avg = average(key, sources, web);
    const combined = avg ?? majority(sources);
    out.push({
      key,
      note: PASS_KEYS.includes(key) ? (sources.map((s) => passNote(s.value)).find(Boolean) ?? null) : null,
      value: combined.value,
      display: formatFactValue(key, combined.value, web),
      method: avg ? 'average' : 'majority',
      agreeing: combined.count,
      sources,
    });
  }
  return out;
}

/** The combined value of a fact, but only once a member confirmed or corrected it. */
export function communityFact(summaries: FactSummary[], key: FactKey): FactSummary | null {
  const s = summaries.find((f) => f.key === key);
  return s && s.sources.some((src) => src.from === 'user') ? s : null;
}

/** Who last gave the opening hours, and when; the name is null for visitors without an account. */
export function lastHoursUpdate(entries: PlaceFactEntry[]): { name: string | null; at: string } | null {
  const given = entries.filter((e) => e.key === 'opening_hours' && (e.status == null || e.status === 'approved'));
  const last = given.sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))[0];
  return last ? { name: last.author_name, at: last.updated_at } : null;
}
