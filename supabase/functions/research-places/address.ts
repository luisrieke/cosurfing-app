// Finds the point of a street address among OSM objects, for suggestions without a GPS fix whose venue is not
// in OpenStreetMap by name. Strict on purpose: the same street name exists in many towns, and a suggestion
// without a point waits for an admin, which is better than a pin in the wrong town.

export interface ParsedAddress {
  /** Normalised with `streetKey`. */
  street: string;
  /** House numbers to look for, as written and, for ranges like "14-16", each end. */
  numbers: string[];
  /** Everything after the street, squashed, to look for the postcode in. */
  rest: string;
  hasPostcode: boolean;
}

export interface AddressPoint {
  street: string;
  postcode?: string;
  city?: string;
  lat: number;
  lng: number;
}

const NUMBER = String.raw`\d{1,4}\s?[a-zA-Z]?(?:\s?[-–/]\s?\d{1,4}\s?[a-zA-Z]?)?`;
const NUMBER_LAST = new RegExp(String.raw`^(.*\p{L}.*?)\s+(${NUMBER})$`, 'u');
const NUMBER_FIRST = new RegExp(String.raw`^(${NUMBER})\s+(.*\p{L}.*)$`, 'u');
/** Objects this close together are the same address: the building, its entrance and the shops in it. */
const SAME_ADDRESS_M = 120;

function squash(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

/** "Brunswiker Str." and "Brunswiker Straße" get the same key. */
export function streetKey(street: string): string {
  const words = street
    .trim()
    .replace(/str\.?$/i, 'strasse')
    .replace(/pl\.?$/i, 'platz')
    .replace(/^(bd|blvd|boul)\.?\s/i, 'boulevard ')
    .replace(/^(av|ave)\.?\s/i, 'avenue ')
    .replace(/^c\.\s?/i, 'calle ');
  return squash(words);
}

export function parseAddress(address: string | null): ParsedAddress | null {
  const segments = (address ?? '').split(/[,\n]/).map((s) => s.trim());
  for (const [i, segment] of segments.slice(0, 2).entries()) {
    const last = segment.match(NUMBER_LAST);
    const first = last ? null : segment.match(NUMBER_FIRST);
    const street = last?.[1] ?? first?.[2];
    const number = (last?.[2] ?? first?.[1])?.replace(/\s/g, '').replace('–', '-');
    if (!street || !number) continue;
    const rest = segments.filter((_, j) => j !== i).join(' ');
    const numbers = new Set([number, number.toLowerCase(), number.toUpperCase()]);
    for (const part of number.split(/[-/]/)) if (/^\d/.test(part)) numbers.add(part);
    return { street: streetKey(street), numbers: [...numbers], rest: squash(rest), hasPostcode: /\d{4}/.test(rest) };
  }
  return null;
}

interface Point {
  lat: number;
  lng: number;
}

function distanceM(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const x = (b.lng - a.lng) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.sqrt(x * x + y * y) * 6_371_000;
}

/** The point of the address, or null when nothing fits or the matches lie in different places. */
export function pickAddressPoint(parsed: ParsedAddress, cityName: string | null, points: AddressPoint[]): AddressPoint | null {
  const city = squash(cityName ?? '');
  const hits = points.filter((p) => {
    if (streetKey(p.street) !== parsed.street) return false;
    // With a postcode in the address it has to be the same one; a street name alone proves nothing.
    if (parsed.hasPostcode) return !!p.postcode && p.postcode.length >= 4 && parsed.rest.includes(squash(p.postcode));
    return city !== '' && squash(p.city ?? '') === city;
  });
  const first = hits[0];
  if (!first || hits.some((p) => distanceM(first, p) > SAME_ADDRESS_M)) return null;
  return first;
}

/** A name match this far from the suggestion's address is another branch. */
const SAME_VENUE_M = 300;

/**
 * The name match to trust when the member sent no position. `ranked` is sorted by score, best first. With the
 * point of the address: the best match next to it. Without: the best match, unless an equally good one lies elsewhere.
 */
export function pickWithoutGps<T extends Point & { score: number }>(ranked: T[], point: Point | null): T | undefined {
  if (point) return ranked.find((c) => distanceM(c, point) <= SAME_VENUE_M);
  const best = ranked[0];
  if (!best) return undefined;
  return ranked.some((c) => c.score === best.score && distanceM(c, best) > SAME_VENUE_M) ? undefined : best;
}
