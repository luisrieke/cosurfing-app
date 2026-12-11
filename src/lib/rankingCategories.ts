// No imports: netlify/edge-functions/seo.ts imports this file under Deno, so crawlers and the app
// get the same titles and descriptions.

/** Categories with their own ranking pages: /rankings/cafes and /lisbon/cafes. */
export type RankingSlug = 'cafes' | 'coworkings' | 'colivings' | 'active-spaces' | 'hotel-lobbies';
export type RankedCategory = 'cafe' | 'coworking' | 'coliving' | 'active' | 'hotel';

export const RANKING_SLUGS: RankingSlug[] = ['cafes', 'coworkings', 'colivings', 'active-spaces', 'hotel-lobbies'];

const CATEGORY_BY_SLUG: Record<RankingSlug, RankedCategory> = {
  cafes: 'cafe',
  coworkings: 'coworking',
  colivings: 'coliving',
  'active-spaces': 'active',
  'hotel-lobbies': 'hotel',
};

const SLUG_BY_CATEGORY: Record<RankedCategory, RankingSlug> = {
  cafe: 'cafes',
  coworking: 'coworkings',
  coliving: 'colivings',
  active: 'active-spaces',
  hotel: 'hotel-lobbies',
};

export function categoryFromSlug(slug: string | undefined): RankedCategory | null {
  return slug && (RANKING_SLUGS as string[]).includes(slug) ? CATEGORY_BY_SLUG[slug as RankingSlug] : null;
}

export function slugForCategory(category: string): RankingSlug | null {
  return (Object.keys(SLUG_BY_CATEGORY) as string[]).includes(category) ? SLUG_BY_CATEGORY[category as RankedCategory] : null;
}

export const CONTINENT_NAMES: Record<string, string> = {
  EU: 'Europe',
  AS: 'Asia',
  NA: 'North America',
  SA: 'South America',
  AF: 'Africa',
  OC: 'Oceania',
};

interface CategoryCopy {
  /** Tab and card label. */
  label: string;
  /** Plural noun inside sentences. */
  noun: string;
  /** "The best cafés to work from" + " in Lisbon" / " worldwide". */
  best: string;
  cardBody: string;
  intro: (where: string) => string;
}

export const RANKING_COPY: Record<RankedCategory, CategoryCopy> = {
  cafe: {
    label: 'Cafés to work from',
    noun: 'laptop-friendly cafés',
    best: 'The best cafés to work from',
    cardBody: 'Laptop-friendly cafés with Wi‑Fi, outlets and room to stay a while.',
    intro: (where) =>
      `The best laptop-friendly cafés ${where} for remote work, ranked by measured Wi‑Fi speed, power outlets, noise and reviews from people who work there.`,
  },
  coworking: {
    label: 'Coworking spaces',
    noun: 'coworking spaces',
    best: 'The best coworking spaces',
    cardBody: 'Desks, fast internet, meeting rooms and day passes for digital nomads.',
    intro: (where) =>
      `The best coworking spaces ${where} for digital nomads and remote workers, ranked by measured Wi‑Fi speed, day pass prices, quiet and reviews.`,
  },
  coliving: {
    label: 'Colivings',
    noun: 'colivings',
    best: 'The best colivings',
    cardBody: 'Live and work in one place, with a community of remote workers.',
    intro: (where) =>
      `The best colivings ${where} for remote workers: places to live and work with a community, ranked by workspace, Wi‑Fi and reviews.`,
  },
  active: {
    label: 'Active spaces',
    noun: 'active spaces',
    best: 'The best active spaces to work from',
    cardBody: 'Climbing gyms and sports venues with Wi‑Fi and desks, to work between sessions.',
    intro: (where) =>
      `The best active spaces ${where} for remote workers: bouldering and climbing gyms and sports venues with Wi‑Fi, outlets and seating to work between sessions, ranked by evidence, Wi‑Fi and reviews.`,
  },
  hotel: {
    label: 'Hotel lobbies',
    noun: 'hotel lobbies',
    best: 'The best hotel lobbies to work from',
    cardBody: 'Hotels and hostels with laptop-friendly lobbies, Wi‑Fi and outlets.',
    intro: (where) =>
      `The best hotel and hostel lobbies ${where} to work from with a laptop, ranked by Wi‑Fi, power outlets, whether non-guests are welcome and reviews.`,
  },
};

/** "worldwide", "in Europe" or "in Lisbon". */
export function rankingWhere(place: string | null): string {
  return place ? `in ${place}` : 'worldwide';
}

export function rankingTitle(category: RankedCategory, place: string | null, year: number): string {
  return `${RANKING_COPY[category].best} ${rankingWhere(place)} (${year})`;
}

export function rankingDescription(category: RankedCategory, place: string | null): string {
  return RANKING_COPY[category].intro(rankingWhere(place));
}

export const RANKINGS_HUB = {
  title: 'Rankings: the best places to work from, worldwide',
  description:
    'The best cafés to work from, coworking spaces, colivings, active spaces and hotel lobbies for digital nomads and remote workers, ranked by measured Wi‑Fi, power outlets and reviews.',
};

/** "Sri Lanka" -> "sri-lanka". Same rule as public.country_slug() in the database. */
export function countrySlug(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** /country/sri-lanka or /country/sri-lanka/coworkings. */
export function countryPath(slug: string, category: RankedCategory | null = null): string {
  return category ? `/country/${slug}/${SLUG_BY_CATEGORY[category]}` : `/country/${slug}`;
}

/** /area/bali or /area/bali/cafes: an island, travel region or province. */
export function areaPath(slug: string, category: RankedCategory | null = null): string {
  return category ? `/area/${slug}/${SLUG_BY_CATEGORY[category]}` : `/area/${slug}`;
}

/** Page of a search hit: /country/sri-lanka for a country, /area/... for an island or region. */
export function searchAreaPath(area: { kind: string; slug?: string | null; name: string; country_name: string }): string {
  if (area.kind === 'country') return countryPath(area.slug || countrySlug(area.name));
  // Provinces without a slug (older database) are named "<region>-<country>", as public.region_slug().
  return areaPath(area.slug || countrySlug(`${area.name} ${area.country_name}`));
}

export function countryTitle(country: string, category: RankedCategory | null, year: number): string {
  return category ? rankingTitle(category, country, year) : `The best places to work in ${country} (${year})`;
}

export function countryDescription(country: string, places: number, towns: number, category: RankedCategory | null): string {
  if (category) return rankingDescription(category, country);
  const count = places > 0 ? `${places.toLocaleString('en-US')} coworking spaces, laptop-friendly cafés and libraries` : 'Coworking spaces, laptop-friendly cafés and libraries';
  return `${count} in ${towns} ${towns === 1 ? 'town' : 'towns'} across ${country}, ranked for remote work by measured Wi‑Fi speed, power outlets and reviews from people who work there.`;
}
