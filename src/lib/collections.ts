// Shared by the app and netlify/edge-functions/seo.ts, so no imports from the app here.

/** Collections only get indexed (and listed in the sitemap) from this many places on. */
export const COLLECTION_INDEX_MIN_PLACES = 3;

/** "Paris" when every place is in one city, "France" when they share a country, else null. */
export function collectionWhere(places: { city_name: string; country_name: string }[]): string | null {
  if (places.length === 0) return null;
  const cities = new Set(places.map((p) => p.city_name));
  if (cities.size === 1) return places[0]!.city_name;
  const countries = new Set(places.map((p) => p.country_name));
  return countries.size === 1 ? places[0]!.country_name : null;
}

export function collectionSeoTitle(title: string, where: string | null): string {
  return where ? `${title} · places to work in ${where}` : `${title} · places to work`;
}

export function collectionSeoDescription(count: number, where: string | null, curator: string): string {
  const places = count === 1 ? '1 place' : `${count} places`;
  return `${places} to work from${where ? ` in ${where}` : ''}, picked by ${curator} on Cosurfing: Wi‑Fi speed, power outlets and reviews for each.`;
}
