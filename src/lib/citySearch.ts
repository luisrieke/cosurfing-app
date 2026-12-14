import type { CitySearchResult } from './types';

/**
 * City lookup through Photon (OpenStreetMap data, no API key, generous fair-use limits).
 * Results are limited to populated places so users can pick any city, town or village.
 */
const PHOTON_URL = 'https://photon.komoot.io/api/';

interface PhotonFeature {
  geometry: { coordinates: [number, number] };
  properties: {
    name?: string;
    country?: string;
    countrycode?: string;
    state?: string;
    county?: string;
    city?: string;
    /** [west, north, east, south]; only for features OpenStreetMap has as an area. */
    extent?: number[];
    osm_value?: string;
    osm_key?: string;
    type?: string;
  };
}

const allowedTypes = new Set(['city', 'town', 'village', 'municipality', 'borough', 'hamlet']);

export async function searchCities(query: string, signal?: AbortSignal): Promise<CitySearchResult[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const params = new URLSearchParams({ q, limit: '10', lang: 'en' });
  // Photon accepts repeated osm_tag params as an include filter.
  const url = `${PHOTON_URL}?${params.toString()}&osm_tag=place:city&osm_tag=place:town&osm_tag=place:village&osm_tag=place:municipality`;
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`City search failed (${res.status})`);
  const json = (await res.json()) as { features?: PhotonFeature[] };
  const seen = new Set<string>();
  const results: CitySearchResult[] = [];
  for (const f of json.features ?? []) {
    const p = f.properties;
    if (!p.name || !p.countrycode || !p.country) continue;
    if (p.osm_key === 'place' && p.osm_value && !allowedTypes.has(p.osm_value)) continue;
    const key = `${p.name.toLowerCase()}|${p.countrycode.toUpperCase()}|${p.state ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push({
      name: p.name,
      countryCode: p.countrycode.toUpperCase(),
      countryName: p.country,
      lat: f.geometry.coordinates[1],
      lng: f.geometry.coordinates[0],
      region: p.state,
    });
    if (results.length >= 6) break;
  }
  return results;
}

export interface DistrictCandidate {
  name: string;
  cityName: string;
  countryCode: string;
  countryName: string;
  south: number;
  north: number;
  west: number;
  east: number;
}

const districtPlaceTypes = new Set(['suburb', 'quarter', 'neighbourhood', 'borough', 'city_district']);
// Half the side of the box around a neighbourhood that OpenStreetMap only has as a point (about 1.3 km across).
const POINT_HALF_SPAN = 0.006;

/**
 * Neighbourhoods and city districts ("Montmartre", "11e Arrondissement", "Kreuzberg") from Photon, with
 * the box each one covers. Hamlets and villages are left out: those are towns, not parts of a city.
 */
export async function searchDistrictCandidates(query: string, signal?: AbortSignal): Promise<DistrictCandidate[]> {
  const q = query.trim();
  if (q.length < 3) return [];
  const params = new URLSearchParams({ q, limit: '10', lang: 'en' });
  const url = `${PHOTON_URL}?${params.toString()}&layer=district&layer=locality`;
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`District search failed (${res.status})`);
  const json = (await res.json()) as { features?: PhotonFeature[] };
  const seen = new Set<string>();
  const results: DistrictCandidate[] = [];
  for (const f of json.features ?? []) {
    const p = f.properties;
    if (!p.name || !p.city || !p.countrycode || !p.country) continue;
    const isPlace = p.osm_key === 'place' && p.osm_value !== undefined && districtPlaceTypes.has(p.osm_value);
    const isBoundary = p.osm_key === 'boundary' && p.osm_value === 'administrative';
    if (!isPlace && !isBoundary) continue;
    if (p.name.toLowerCase() === p.city.toLowerCase()) continue;
    const key = `${p.name.toLowerCase()}|${p.city.toLowerCase()}|${p.countrycode.toUpperCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const [lng, lat] = f.geometry.coordinates;
    const [west, north, east, south] = p.extent ?? [];
    const box =
      west !== undefined && north !== undefined && east !== undefined && south !== undefined
        ? { west, north, east, south }
        : {
            south: lat - POINT_HALF_SPAN,
            north: lat + POINT_HALF_SPAN,
            west: lng - POINT_HALF_SPAN / Math.cos((lat * Math.PI) / 180),
            east: lng + POINT_HALF_SPAN / Math.cos((lat * Math.PI) / 180),
          };
    results.push({
      name: p.name,
      cityName: p.city,
      countryCode: p.countrycode.toUpperCase(),
      countryName: p.country,
      ...box,
    });
  }
  return results;
}

/** Small, stable list for the manual fallback (ISO 3166-1 alpha-2). Extend freely. */
export const countries: { code: string; name: string }[] = [
  { code: 'AL', name: 'Albania' },
  { code: 'AR', name: 'Argentina' },
  { code: 'AT', name: 'Austria' },
  { code: 'AU', name: 'Australia' },
  { code: 'BE', name: 'Belgium' },
  { code: 'BG', name: 'Bulgaria' },
  { code: 'BR', name: 'Brazil' },
  { code: 'CA', name: 'Canada' },
  { code: 'CH', name: 'Switzerland' },
  { code: 'CL', name: 'Chile' },
  { code: 'CO', name: 'Colombia' },
  { code: 'CR', name: 'Costa Rica' },
  { code: 'CY', name: 'Cyprus' },
  { code: 'CZ', name: 'Czechia' },
  { code: 'DE', name: 'Germany' },
  { code: 'DK', name: 'Denmark' },
  { code: 'EE', name: 'Estonia' },
  { code: 'EG', name: 'Egypt' },
  { code: 'ES', name: 'Spain' },
  { code: 'FI', name: 'Finland' },
  { code: 'FR', name: 'France' },
  { code: 'GB', name: 'United Kingdom' },
  { code: 'GE', name: 'Georgia' },
  { code: 'GR', name: 'Greece' },
  { code: 'HR', name: 'Croatia' },
  { code: 'HU', name: 'Hungary' },
  { code: 'ID', name: 'Indonesia' },
  { code: 'IE', name: 'Ireland' },
  { code: 'IL', name: 'Israel' },
  { code: 'IN', name: 'India' },
  { code: 'IS', name: 'Iceland' },
  { code: 'IT', name: 'Italy' },
  { code: 'JP', name: 'Japan' },
  { code: 'KE', name: 'Kenya' },
  { code: 'KR', name: 'South Korea' },
  { code: 'LT', name: 'Lithuania' },
  { code: 'LU', name: 'Luxembourg' },
  { code: 'LV', name: 'Latvia' },
  { code: 'MA', name: 'Morocco' },
  { code: 'ME', name: 'Montenegro' },
  { code: 'MT', name: 'Malta' },
  { code: 'MX', name: 'Mexico' },
  { code: 'MY', name: 'Malaysia' },
  { code: 'NL', name: 'Netherlands' },
  { code: 'NO', name: 'Norway' },
  { code: 'NZ', name: 'New Zealand' },
  { code: 'PE', name: 'Peru' },
  { code: 'PH', name: 'Philippines' },
  { code: 'PL', name: 'Poland' },
  { code: 'PT', name: 'Portugal' },
  { code: 'RO', name: 'Romania' },
  { code: 'RS', name: 'Serbia' },
  { code: 'SE', name: 'Sweden' },
  { code: 'SG', name: 'Singapore' },
  { code: 'SI', name: 'Slovenia' },
  { code: 'SK', name: 'Slovakia' },
  { code: 'TH', name: 'Thailand' },
  { code: 'TR', name: 'Türkiye' },
  { code: 'TW', name: 'Taiwan' },
  { code: 'UA', name: 'Ukraine' },
  { code: 'US', name: 'United States' },
  { code: 'UY', name: 'Uruguay' },
  { code: 'VN', name: 'Vietnam' },
  { code: 'ZA', name: 'South Africa' },
];

export function countryName(code: string): string {
  return countries.find((c) => c.code === code.toUpperCase())?.name ?? code.toUpperCase();
}

/**
 * Street address nearest to a point, through Photon's reverse geocoder (OpenStreetMap data).
 * Returns e.g. "Fraunhoferstraße 13, 24118 Kiel", or null when no street is nearby.
 */
export async function reverseGeocodeAddress(lat: number, lng: number, signal?: AbortSignal): Promise<string | null> {
  const params = new URLSearchParams({ lat: String(lat), lon: String(lng), limit: '5', radius: '0.15' });
  const res = await fetch(`https://photon.komoot.io/reverse?${params.toString()}`, { signal });
  if (!res.ok) throw new Error(`Reverse geocoding failed (${res.status})`);
  const json = (await res.json()) as { features?: { properties: Record<string, unknown> }[] };
  const str = (p: Record<string, unknown>, k: string) => (typeof p[k] === 'string' && p[k] ? (p[k] as string) : undefined);
  const features = (json.features ?? []).map((f) => f.properties).filter((p) => str(p, 'street'));
  // A result with a house number beats a bare street name.
  const best = features.find((p) => str(p, 'housenumber')) ?? features[0];
  if (!best) return null;
  const street = [str(best, 'street'), str(best, 'housenumber')].filter(Boolean).join(' ');
  const town = str(best, 'city') ?? str(best, 'town') ?? str(best, 'village') ?? str(best, 'district');
  const place = [str(best, 'postcode'), town].filter(Boolean).join(' ');
  return [street, place].filter(Boolean).join(', ');
}
