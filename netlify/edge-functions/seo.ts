import type { Config, Context } from '@netlify/edge-functions';

import {
  areaPath,
  categoryFromSlug,
  countryDescription,
  countryPath,
  countryTitle,
  RANKING_COPY,
  RANKING_SLUGS,
  type RankedCategory,
  rankingDescription,
  RANKINGS_HUB,
  rankingTitle,
  rankingWhere,
  slugForCategory,
} from '../../src/lib/rankingCategories.ts';
import {
  COLLECTION_INDEX_MIN_PLACES,
  collectionSeoDescription,
  collectionSeoTitle,
  collectionWhere,
} from '../../src/lib/collections.ts';
import { firstName, inviterFromSegment, tokenFromSegment } from '../../src/lib/invites.ts';
import { postKeyFromSegment } from '../../src/lib/posts.ts';
import { formatTripDates, tripPlace } from '../../src/lib/social.ts';

// The site is a client-rendered SPA, so crawlers and link-preview bots (Google, Instagram, WhatsApp,
// iMessage, Slack, ...) first see the static index.html. This swaps its default title, description and
// image for the page behind the URL, adds a canonical link and JSON-LD, and puts the ranked list into
// #root as plain HTML. The app replaces that HTML with the same content when it starts.

const APP_ROUTES = new Set(['cities', 'map', 'welcome', 'suggest', 'terms', 'admin', 'account', 'auth', 'waitlist', 'place', 'rankings', 'u', 'country', 'area', 'retreat', 'organizers', 'collections', 'post', 'mcp']);
const LOOKUP_TIMEOUT_MS = 1500;
const LIST_SIZE = 30;

const STATIC_META: Record<string, Meta> = {
  'free-coffee': {
    title: 'Your next 3 coffees are on me ☕ · Cosurfing Early Contributors',
    description:
      'Cosurfing founder Luis is buying coffee for the first 50 contributors who share honest reviews, photos and new places to work from. Up to 3 coffees, €5 each, after a manual review.',
    image: null,
    imageAlt: '',
  },
  'free-coffee/terms': {
    title: 'Early Contributors program terms · Cosurfing',
    description: 'Terms of the Cosurfing Early Contributors coffee program: eligibility, rewards, review criteria and payout.',
    image: null,
    imageAlt: '',
  },
};

interface Meta {
  title: string;
  description: string;
  image: string | null;
  imageAlt: string;
  /** Plain HTML for #root. */
  body?: string;
  jsonLd?: unknown[];
  noindex?: boolean;
}

interface CityRow {
  id: string;
  slug: string;
  name: string;
  country_name: string;
  status: 'active' | 'waitlist';
  cover_url: string | null;
  place_count: number;
}

interface PlaceRow {
  name: string;
  category: string;
  description: string | null;
  city: { name: string; cover_url: string | null } | null;
  place_photos: { preview_path: string; full_path: string | null }[];
}

interface RankedRow {
  slug: string;
  name: string;
  category: string;
  address: string | null;
  work_score: number;
  review_count: number;
  download_median_mbps: number | null;
  city_name?: string;
  city_slug?: string;
  country_name?: string;
}

interface CityListRow {
  slug: string;
  name: string;
  country_name: string;
  place_count: number;
}

type Lookup = (api: Api, origin: string) => Promise<Meta | null>;

interface Api {
  rest<T>(query: string): Promise<T[]>;
  rpc<T>(fn: string, args: Record<string, unknown>): Promise<T>;
  /** Signed URL of a private storage object, signed as a signed-out visitor so storage RLS applies. */
  sign(bucket: string, path: string, expiresIn: number): Promise<string>;
}

export default async (req: Request, context: Context) => {
  const url = new URL(req.url);
  const segments = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  const lookup = route(segments);
  if (!lookup) return;

  const supabaseUrl = Netlify.env.get('EXPO_PUBLIC_SUPABASE_URL');
  const anonKey = Netlify.env.get('EXPO_PUBLIC_SUPABASE_ANON_KEY');
  if (!supabaseUrl || !anonKey) return;
  const api = supabaseApi(supabaseUrl, anonKey);

  const [response, meta] = await Promise.all([context.next(), lookup(api, url.origin).catch(() => null)]);
  if (!meta || !(response.headers.get('content-type') ?? '').includes('text/html')) return response;

  const html = injectMeta(await response.text(), meta, url);
  const headers = new Headers(response.headers);
  headers.delete('content-length');
  headers.set('Netlify-CDN-Cache-Control', 'public, durable, s-maxage=3600, stale-while-revalidate=86400');
  return new Response(html, { status: response.status, headers });
};

function route(segments: string[]): Lookup | null {
  const staticMeta = STATIC_META[segments.join('/')];
  if (staticMeta) return async () => staticMeta;
  const [first, second] = segments;
  if (!first || first.includes('.')) return null;
  if (segments.length === 1 && first === 'cities') return citiesMeta;
  if (segments.length === 1 && first === 'rankings') return rankingsHubMeta;
  if (segments.length === 2 && first === 'rankings') return (api, origin) => globalRankingMeta(api, origin, second!);
  if (segments.length === 2 && first === 'place') return (api) => placeMeta(api, second!);
  if (segments.length === 4 && first === 'place' && segments[2] === 'invite') return (api) => inviteMeta(api, second!, segments[3]!);
  if (segments.length === 3 && first === 'trip' && second === 'join') return (api) => tripJoinMeta(api, segments[2]!);
  if (segments.length === 2 && first === 'retreat') return (api, origin) => retreatMeta(api, origin, second!);
  if (segments.length === 2 && first === 'organizers') return (api, origin) => organizerMeta(api, origin, second!);
  if (segments.length === 2 && first === 'collections') return (api, origin) => collectionMeta(api, origin, second!);
  if (segments.length === 2 && first === 'post') return (api) => postMeta(api, second!);
  if (first === 'country' && segments.length === 2) return (api, origin) => countryMeta(api, origin, second!, null);
  if (first === 'country' && segments.length === 3) {
    const countryCategory = categoryFromSlug(segments[2]);
    return countryCategory ? (api, origin) => countryMeta(api, origin, second!, countryCategory) : null;
  }
  if (first === 'area' && segments.length === 2) return (api, origin) => areaMeta(api, origin, second!, null);
  if (first === 'area' && segments.length === 3) {
    const areaCategory = categoryFromSlug(segments[2]);
    return areaCategory ? (api, origin) => areaMeta(api, origin, second!, areaCategory) : null;
  }
  if (APP_ROUTES.has(first)) return null;
  if (segments.length === 1) return (api, origin) => cityMeta(api, origin, first, null);
  const category = categoryFromSlug(second);
  if (segments.length === 2 && category) return (api, origin) => cityMeta(api, origin, first, category);
  return null;
}

function supabaseApi(supabaseUrl: string, anonKey: string): Api {
  const headers = { apikey: anonKey, Authorization: `Bearer ${anonKey}` };
  return {
    async rest<T>(query: string) {
      const res = await fetch(`${supabaseUrl}/rest/v1/${query}`, { headers, signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) });
      if (!res.ok) throw new Error(`Supabase ${res.status}`);
      return (await res.json()) as T[];
    },
    async rpc<T>(fn: string, args: Record<string, unknown>) {
      const res = await fetch(`${supabaseUrl}/rest/v1/rpc/${fn}`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
        signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`Supabase ${res.status}`);
      return (await res.json()) as T;
    },
    async sign(bucket: string, path: string, expiresIn: number) {
      const res = await fetch(`${supabaseUrl}/storage/v1/object/sign/${bucket}/${objectPath(path)}`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ expiresIn }),
        signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`Supabase ${res.status}`);
      const { signedURL } = (await res.json()) as { signedURL: string };
      return `${supabaseUrl}/storage/v1${signedURL}`;
    },
  };
}

function objectPath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

// The Image CDN fetches the photo when a crawler first asks for it and keeps the result, but the
// page HTML (and with it this URL) can be served from the CDN cache for a day, and chat apps fetch
// previews again later, so the signature outlives both by far.
const SHARE_PHOTO_EXPIRES_IN = 30 * 24 * 3600;

/**
 * Link-preview image of a place photo: the 1600px full photo, so WhatsApp & co. get a sharp 1200x630
 * image instead of an upscaled 24px blur preview. Café full photos are for signed-in members
 * (get_place_cards, get_collection), so cafés, and any photo storage refuses to sign, keep the preview.
 */
async function sharePhotoUrl(
  api: Api,
  photo: { preview_path: string; full_path?: string | null } | undefined,
  category: string | null,
): Promise<string | null> {
  if (!photo) return null;
  const preview = `${Netlify.env.get('EXPO_PUBLIC_SUPABASE_URL')}/storage/v1/object/public/place-previews/${objectPath(photo.preview_path)}`;
  if (!photo.full_path || category === 'cafe') return preview;
  return api.sign('place-photos', photo.full_path, SHARE_PHOTO_EXPIRES_IN).catch(() => preview);
}

const year = () => new Date().getFullYear();

async function citiesMeta(api: Api, origin: string): Promise<Meta> {
  const cities = await api
    .rpc<CityListRow[]>('list_cities', { p_sort: 'score', p_limit: 100, p_offset: 0 })
    .catch(() => [] as CityListRow[]);
  const title = 'The best places to work, ranked in every big city';
  const description =
    'Coworking spaces, laptop-friendly cafés and libraries in 1,000+ cities, ranked by measured Wi‑Fi speed, power outlets and reviews from remote workers.';
  return {
    title: `Cosurfing · ${title}`,
    description,
    image: null,
    imageAlt: '',
    body: page(title, description, [
      globalRankingLinks(),
      `<h2>Cities</h2><ul>${cities
        .map((c) => `<li><a href="/${attr(c.slug)}">${esc(`Best places to work in ${c.name}`)}</a> · ${esc(c.country_name)} · ${c.place_count} places</li>`)
        .join('')}</ul>`,
    ]),
    jsonLd: [breadcrumbs(origin, [['Cities', '/cities']])],
  };
}

async function rankingsHubMeta(api: Api, origin: string): Promise<Meta> {
  const lists = await Promise.all(
    RANKING_SLUGS.map((slug) =>
      api.rpc<RankedRow[]>('get_global_ranking', { p_category: categoryFromSlug(slug), p_limit: 10, p_offset: 0 }).catch(() => []),
    ),
  );
  const sections = RANKING_SLUGS.map((slug, i) => {
    const category = categoryFromSlug(slug)!;
    return `<h2><a href="/rankings/${slug}">${esc(`${RANKING_COPY[category].best} ${rankingWhere(null)}`)}</a></h2>${placeList(lists[i]!, true)}`;
  });
  return {
    title: `${RANKINGS_HUB.title} · Cosurfing`,
    description: RANKINGS_HUB.description,
    image: null,
    imageAlt: '',
    body: page(RANKINGS_HUB.title, RANKINGS_HUB.description, sections),
    jsonLd: [breadcrumbs(origin, [['Rankings', '/rankings']])],
  };
}

async function globalRankingMeta(api: Api, origin: string, slug: string): Promise<Meta> {
  const category = categoryFromSlug(slug);
  if (!category) return notFound();
  const places = await api.rpc<RankedRow[]>('get_global_ranking', { p_category: category, p_limit: LIST_SIZE, p_offset: 0 });
  const title = rankingTitle(category, null, year());
  const description = rankingDescription(category, null);
  const cities = [...new Map(places.filter((p) => p.city_slug).map((p) => [p.city_slug!, p])).values()];
  return {
    title: `${title} · Cosurfing`,
    description,
    image: null,
    imageAlt: '',
    body: page(title, description, [
      categoryLinks(category, (s) => `/rankings/${s}`, null),
      placeList(places, true),
      cities.length
        ? `<h2>Rankings by city</h2><ul>${cities
            .map((p) => `<li><a href="/${attr(p.city_slug!)}/${slug}">${esc(`${RANKING_COPY[category].best} in ${p.city_name}`)}</a></li>`)
            .join('')}</ul>`
        : '',
    ]),
    jsonLd: [
      itemList(origin, title, places),
      breadcrumbs(origin, [
        ['Rankings', '/rankings'],
        [RANKING_COPY[category].label, `/rankings/${slug}`],
      ]),
    ],
  };
}

async function cityMeta(api: Api, origin: string, slug: string, category: RankedCategory | null): Promise<Meta | null> {
  const [city] = await api.rest<CityRow>(
    `cities?select=id,slug,name,country_name,status,cover_url,place_count&slug=eq.${encodeURIComponent(slug)}&limit=1`,
  );
  if (!city) return category ? notFound() : null;
  if (city.status !== 'active') {
    return {
      title: `Cosurfing in ${city.name} · Waiting list`,
      description: `Join the waiting list and be the first to know the best places to work in ${city.name}.`,
      image: city.cover_url,
      imageAlt: city.name,
      noindex: Boolean(category),
    };
  }
  const places = await api
    .rpc<RankedRow[]>('get_city_ranking', { p_city_id: city.id, p_category: category, p_limit: LIST_SIZE, p_offset: 0 })
    .catch(() => [] as RankedRow[]);
  const title = category ? rankingTitle(category, city.name, year()) : `Best places to work in ${city.name}`;
  const description = category
    ? rankingDescription(category, city.name)
    : `${city.place_count} coworking spaces, laptop-friendly cafés and libraries in ${city.name}, ranked by Wi‑Fi speed, power outlets and reviews.`;
  const categorySlug = category ? slugForCategory(category) : null;
  return {
    title: `${title} · Cosurfing`,
    description,
    image: city.cover_url,
    imageAlt: city.name,
    body: page(title, description, [
      categoryLinks(category, (s) => `/${city.slug}/${s}`, city.name),
      placeList(places, false),
      globalRankingLinks(),
    ]),
    jsonLd: [
      itemList(origin, title, places),
      breadcrumbs(origin, [
        ['Cities', '/cities'],
        [city.name, `/${city.slug}`],
        ...(category && categorySlug ? [[RANKING_COPY[category].label, `/${city.slug}/${categorySlug}`] as [string, string]] : []),
      ]),
    ],
  };
}

interface CountryRow {
  country_code: string;
  name: string;
  slug: string;
  live_city_count: number;
  place_count: number;
  cover_url: string | null;
}

async function countryMeta(api: Api, origin: string, slug: string, category: RankedCategory | null): Promise<Meta | null> {
  const country = await api.rpc<CountryRow | null>('get_country', { p_slug: slug });
  if (!country) return notFound();
  const [places, towns] = await Promise.all([
    api
      .rpc<RankedRow[]>('get_country_ranking', { p_country: country.country_code, p_category: category, p_limit: LIST_SIZE, p_offset: 0 })
      .catch(() => [] as RankedRow[]),
    api
      .rest<CityListRow>(
        `cities?select=slug,name,country_name,place_count&status=eq.active&country_code=eq.${encodeURIComponent(country.country_code)}` +
          '&place_count=gt.0&order=place_count.desc&limit=60',
      )
      .catch(() => [] as CityListRow[]),
  ]);
  const title = countryTitle(country.name, category, year());
  const description = countryDescription(country.name, country.place_count, country.live_city_count, category);
  const path = countryPath(country.slug, category);
  return {
    title: `${title} · Cosurfing`,
    description,
    image: country.cover_url,
    imageAlt: country.name,
    body: page(title, description, [
      categoryLinks(category, (s) => countryPath(country.slug, categoryFromSlug(s)), country.name),
      placeList(places, true),
      towns.length
        ? `<h2>${esc(`Towns in ${country.name}`)}</h2><ul>${towns
            .map((t) => `<li><a href="/${attr(t.slug)}">${esc(`Best places to work in ${t.name}`)}</a> · ${t.place_count} places</li>`)
            .join('')}</ul>`
        : '',
    ]),
    jsonLd: [
      itemList(origin, title, places),
      breadcrumbs(origin, [
        ['Cities', '/cities'],
        [country.name, countryPath(country.slug)],
        ...(category ? [[RANKING_COPY[category].label, path] as [string, string]] : []),
      ]),
    ],
  };
}

interface AreaRow extends CountryRow {
  kind: 'island' | 'region';
  country_name: string;
  country_slug: string;
}

async function areaMeta(api: Api, origin: string, slug: string, category: RankedCategory | null): Promise<Meta | null> {
  const area = await api.rpc<AreaRow | null>('get_area', { p_slug: slug });
  if (!area) return notFound();
  const [places, towns] = await Promise.all([
    api
      .rpc<RankedRow[]>('get_area_ranking', { p_area: area.slug, p_category: category, p_limit: LIST_SIZE, p_offset: 0 })
      .catch(() => [] as RankedRow[]),
    api.rpc<CityListRow[]>('get_area_cities', { p_slug: area.slug }).catch(() => [] as CityListRow[]),
  ]);
  // "Southern Province, Sri Lanka" reads better in a title than "Southern Province" alone.
  const where = `${area.name}, ${area.country_name}`;
  const title = countryTitle(where, category, year());
  const description = countryDescription(where, area.place_count, area.live_city_count, category);
  const path = areaPath(area.slug, category);
  const shownTowns = towns.filter((t) => t.place_count > 0).slice(0, 60);
  return {
    title: `${title} · Cosurfing`,
    description,
    image: area.cover_url,
    imageAlt: area.name,
    body: page(title, description, [
      categoryLinks(category, (s) => areaPath(area.slug, categoryFromSlug(s)), area.name),
      placeList(places, true),
      shownTowns.length
        ? `<h2>${esc(`Towns in ${area.name}`)}</h2><ul>${shownTowns
            .map((t) => `<li><a href="/${attr(t.slug)}">${esc(`Best places to work in ${t.name}`)}</a> · ${t.place_count} places</li>`)
            .join('')}</ul>`
        : '',
    ]),
    jsonLd: [
      itemList(origin, title, places),
      breadcrumbs(origin, [
        ['Cities', '/cities'],
        [area.country_name, countryPath(area.country_slug)],
        [area.name, areaPath(area.slug)],
        ...(category ? [[RANKING_COPY[category].label, path] as [string, string]] : []),
      ]),
    ],
  };
}

async function publishedPlace(api: Api, slug: string): Promise<PlaceRow | null> {
  const [place] = await api.rest<PlaceRow>(
    'places?select=name,category,description,city:cities(name,cover_url),place_photos(preview_path,full_path)' +
      `&slug=eq.${encodeURIComponent(slug)}&status=eq.published` +
      '&place_photos.status=eq.approved&place_photos.order=sort_order.asc&place_photos.limit=1&limit=1',
  );
  return place ?? null;
}

async function placeMeta(api: Api, slug: string): Promise<Meta | null> {
  const place = await publishedPlace(api, slug);
  if (!place) return null;
  return placeRowMeta(api, place);
}

async function placeRowMeta(api: Api, place: PlaceRow): Promise<Meta> {
  const cityName = place.city?.name ?? '';
  const photo = await sharePhotoUrl(api, place.place_photos[0], place.category);
  return {
    title: cityName ? `${place.name} · ${cityName} · Cosurfing` : `${place.name} · Cosurfing`,
    description:
      place.description ??
      `${place.name}${cityName ? ` in ${cityName}` : ''}: Wi‑Fi, power outlets, opening hours and reviews from remote workers.`,
    image: photo ?? place.city?.cover_url ?? null,
    imageAlt: place.name,
  };
}

// Link previews of invite links: "<name> invited you to review <place>" in the WhatsApp group.
async function inviteMeta(api: Api, slug: string, segment: string): Promise<Meta | null> {
  const inviterId = inviterFromSegment(segment);
  const [place, inviter] = await Promise.all([
    publishedPlace(api, slug),
    inviterId
      ? api.rpc<{ display_name: string | null }[]>('get_public_profile', { p_user: inviterId }).catch(() => [])
      : Promise.resolve([]),
  ]);
  if (!place) return notFound();
  const fullName = inviter[0]?.display_name?.trim();
  const name = fullName ? firstName(fullName) : null;
  return {
    ...(await placeRowMeta(api, place)),
    title: name ? `${name} invited you to review ${place.name}` : `You’re invited to review ${place.name}`,
    description: `Worked from ${place.name}? Add your rating on Cosurfing and help other remote workers find a good place to work. Takes a minute.`,
    noindex: true,
  };
}

// Link previews of trip invite links: "<name> invited you on a trip to <place>" in the group chat.
async function tripJoinMeta(api: Api, segment: string): Promise<Meta | null> {
  const token = tokenFromSegment(segment);
  if (!token) return notFound();
  type Row = { name: string; country_name: string | null; starts_on: string; ends_on: string | null; note: string | null; inviter_name: string; member_count: number };
  const [trip] = await api.rpc<Row[]>('get_trip_invite', { p_token: token }).catch(() => []);
  if (!trip) return notFound();
  const place = tripPlace(trip);
  const going = trip.member_count === 1 ? '1 person is going' : `${trip.member_count} people are going`;
  return {
    title: `${firstName(trip.inviter_name)} invited you on a trip to ${place}`,
    description: `${formatTripDates(trip.starts_on, trip.ends_on)} · ${going}. ${trip.note ? `${trip.note} · ` : ''}Join the trip on Cosurfing.`,
    image: null,
    imageAlt: '',
    noindex: true,
  };
}

interface RetreatRow {
  name: string;
  slug: string;
  organizer: string | null;
  description: string | null;
  location_name: string;
  lat: number;
  lng: number;
  starts_on: string;
  ends_on: string;
  url: string | null;
}

async function retreatMeta(api: Api, origin: string, slug: string): Promise<Meta | null> {
  const [retreat] = await api.rest<RetreatRow>(
    'retreats?select=name,slug,organizer,description,location_name,lat,lng,starts_on,ends_on,url' +
      `&slug=eq.${encodeURIComponent(slug)}&published=eq.true&limit=1`,
  );
  if (!retreat) return null;
  const dates = retreat.starts_on === retreat.ends_on ? retreat.starts_on : `${retreat.starts_on} – ${retreat.ends_on}`;
  const description =
    retreat.description ??
    `${retreat.name} in ${retreat.location_name}, ${dates}: a pop-up for remote workers. Dates, price, workspace, Wi‑Fi and reviews from people who went.`;
  return {
    title: `${retreat.name} · ${retreat.location_name} · Cosurfing`,
    description,
    image: null,
    imageAlt: retreat.name,
    body: `<h1>${esc(retreat.name)}</h1><p>${esc(`${dates} · ${retreat.location_name}`)}</p><p>${esc(description)}</p>`,
    jsonLd: [
      {
        '@context': 'https://schema.org',
        '@type': 'Event',
        name: retreat.name,
        description,
        startDate: retreat.starts_on,
        endDate: retreat.ends_on,
        eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
        eventStatus: 'https://schema.org/EventScheduled',
        url: `${origin}/retreat/${retreat.slug}`,
        location: {
          '@type': 'Place',
          name: retreat.location_name,
          address: retreat.location_name,
          geo: { '@type': 'GeoCoordinates', latitude: retreat.lat, longitude: retreat.lng },
        },
        ...(retreat.organizer ? { organizer: { '@type': 'Organization', name: retreat.organizer, ...(retreat.url ? { url: retreat.url } : {}) } } : {}),
      },
    ],
  };
}

interface OrganizerRow {
  slug: string;
  name: string;
  description: string | null;
  website: string | null;
  instagram: string | null;
  facebook: string | null;
  linkedin: string | null;
  logo_url: string | null;
  places: { place: { slug: string; name: string; category: string; status: string; city: { name: string } | null } | null }[];
  retreats: { slug: string; name: string; location_name: string; starts_on: string; ends_on: string }[];
}

const CATEGORY_NOUN: Record<string, string> = {
  cafe: 'café',
  coworking: 'coworking',
  coliving: 'coliving',
  active: 'active space',
  hotel: 'hotel lobby',
};

async function organizerMeta(api: Api, origin: string, slug: string): Promise<Meta | null> {
  const [org] = await api.rest<OrganizerRow>(
    'retreat_organizers?select=slug,name,description,website,instagram,facebook,linkedin,logo_url,' +
      'places:retreat_organizer_places(place:places(slug,name,category,status,city:cities(name))),' +
      'retreats(slug,name,location_name,starts_on,ends_on)' +
      `&slug=eq.${encodeURIComponent(slug)}&retreats.published=eq.true&retreats.order=starts_on.desc&limit=1`,
  );
  if (!org) return notFound();
  const today = new Date().toISOString().slice(0, 10);
  const places = org.places
    .map((p) => p.place)
    .filter((p): p is NonNullable<typeof p> => p !== null && p.status === 'published')
    .sort((a, b) => a.name.localeCompare(b.name));
  const upcoming = org.retreats.filter((r) => r.ends_on >= today).reverse();
  const past = org.retreats.filter((r) => r.ends_on < today);
  const cities = [...new Set(places.map((p) => p.city?.name).filter((c): c is string => Boolean(c)))];
  const kinds = [...new Set(places.map((p) => CATEGORY_NOUN[p.category] ?? p.category))];

  const what = [kinds.length > 0 ? `${kinds.join(' and ')} spaces` : null, org.retreats.length > 0 ? 'pop-ups for remote workers' : null]
    .filter(Boolean)
    .join(' and ');
  const where = cities.length > 0 ? ` in ${cities.slice(0, 3).join(', ')}` : '';
  const description =
    org.description ??
    `${org.name} runs ${what || 'places for remote workers'}${where}. Upcoming dates, places and reviews from remote workers on Cosurfing.`;
  const titleSuffix = upcoming.length > 0 ? 'Pop-ups, dates & reviews' : places.length > 0 ? 'Places & reviews' : 'Pop-ups & reviews';
  const dates = (r: { starts_on: string; ends_on: string }) => (r.starts_on === r.ends_on ? r.starts_on : `${r.starts_on} – ${r.ends_on}`);
  const retreatList = (list: typeof upcoming) =>
    `<ul>${list
      .map((r) => `<li><a href="/retreat/${attr(r.slug)}">${esc(r.name)}</a> · ${esc(`${dates(r)} · ${r.location_name}`)}</li>`)
      .join('')}</ul>`;
  const sections = [
    places.length > 0
      ? `<h2>Places</h2><ul>${places
          .map((p) => `<li><a href="/place/${attr(p.slug)}">${esc(p.name)}</a>${p.city ? ` · ${esc(p.city.name)}` : ''}</li>`)
          .join('')}</ul>`
      : '',
    upcoming.length > 0 ? `<h2>Upcoming pop-ups</h2>${retreatList(upcoming)}` : '',
    past.length > 0 ? `<h2>Past pop-ups</h2>${retreatList(past)}` : '',
    org.website ? `<p><a href="${attr(org.website)}" rel="nofollow noopener">${esc(org.website)}</a></p>` : '',
  ];
  const sameAs = [
    org.website,
    org.instagram ? `https://www.instagram.com/${org.instagram}/` : null,
    org.facebook ? `https://www.facebook.com/${org.facebook}` : null,
    org.linkedin ? `https://www.linkedin.com/company/${org.linkedin}/` : null,
  ].filter((x): x is string => Boolean(x));
  const logo = org.logo_url ? (org.logo_url.startsWith('/') ? `${origin}${org.logo_url}` : org.logo_url) : null;

  return {
    title: `${org.name} · ${titleSuffix} · Cosurfing`,
    description,
    // Logos are square; the 1200x630 link-preview crop would cut them, so previews keep the default image.
    image: null,
    imageAlt: org.name,
    body: page(org.name, description, sections),
    jsonLd: [
      {
        '@context': 'https://schema.org',
        '@type': 'Organization',
        name: org.name,
        description,
        url: `${origin}/organizers/${org.slug}`,
        ...(logo ? { logo } : {}),
        ...(sameAs.length > 0 ? { sameAs } : {}),
        ...(upcoming.length > 0
          ? {
              event: upcoming.map((r) => ({
                '@type': 'Event',
                name: r.name,
                startDate: r.starts_on,
                endDate: r.ends_on,
                url: `${origin}/retreat/${r.slug}`,
                eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
                location: { '@type': 'Place', name: r.location_name, address: r.location_name },
              })),
            }
          : {}),
      },
      breadcrumbs(origin, [[org.name, `/organizers/${org.slug}`]]),
    ],
  };
}

interface CollectionRow {
  slug: string;
  title: string;
  description: string | null;
  hidden: boolean;
  created_at: string;
  updated_at: string;
  owner: { id: string; display_name: string };
  places: {
    slug: string;
    name: string;
    category: string;
    address: string | null;
    lat: number;
    lng: number;
    city_name: string;
    city_slug: string;
    country_name: string;
    work_score: number;
    review_count: number;
    download_median_mbps: number | null;
    cover_preview_path: string | null;
    cover_full_path: string | null;
    note: string | null;
  }[];
}

async function collectionMeta(api: Api, origin: string, slug: string): Promise<Meta | null> {
  const collection = await api.rpc<CollectionRow | null>('get_collection', { p_slug: slug });
  if (!collection) return notFound();
  const { places } = collection;
  const where = collectionWhere(places);
  const h1 = collection.title;
  const title = collectionSeoTitle(collection.title, where);
  const description = collection.description ?? collectionSeoDescription(places.length, where, collection.owner.display_name);
  const url = `${origin}/collections/${collection.slug}`;
  const coverPlace = places.find((p) => p.cover_preview_path);
  const cover = coverPlace
    ? await sharePhotoUrl(api, { preview_path: coverPlace.cover_preview_path!, full_path: coverPlace.cover_full_path }, coverPlace.category)
    : null;
  const cities = [...new Map(places.map((p) => [p.city_slug, p])).values()];
  const items = places
    .map((p) => {
      const facts = [
        `${p.city_name}, ${p.country_name}`,
        Number(p.work_score) > 0 ? `Work score ${Number(p.work_score).toFixed(1)}/10` : null,
        p.download_median_mbps !== null ? `${Math.round(Number(p.download_median_mbps))} Mbps Wi‑Fi` : null,
        p.review_count > 0 ? `${p.review_count} ${p.review_count === 1 ? 'review' : 'reviews'}` : null,
      ].filter(Boolean) as string[];
      return `<li><a href="/place/${attr(p.slug)}">${esc(p.name)}</a> · ${esc(facts.join(' · '))}${p.note ? `<p>${esc(p.note)}</p>` : ''}</li>`;
    })
    .join('');
  return {
    title: `${title} · Cosurfing`,
    description,
    image: cover,
    imageAlt: collection.title,
    noindex: collection.hidden || places.length < COLLECTION_INDEX_MIN_PLACES,
    body: page(h1, description, [
      `<p>Curated by <a href="/u/${attr(collection.owner.id)}">${esc(collection.owner.display_name)}</a> · ${places.length} ${places.length === 1 ? 'place' : 'places'}</p>`,
      places.length ? `<ol>${items}</ol>` : '<p>No places in this collection yet.</p>',
      cities.length
        ? `<h2>More places to work</h2><ul>${cities
            .map((p) => `<li><a href="/${attr(p.city_slug)}">${esc(`Best places to work in ${p.city_name}`)}</a></li>`)
            .join('')}</ul>`
        : '',
    ]),
    jsonLd: [
      {
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        name: collection.title,
        description,
        url,
        datePublished: collection.created_at,
        dateModified: collection.updated_at,
        author: { '@type': 'Person', name: collection.owner.display_name, url: `${origin}/u/${collection.owner.id}` },
        mainEntity: {
          '@type': 'ItemList',
          name: collection.title,
          numberOfItems: places.length,
          itemListOrder: 'https://schema.org/ItemListUnordered',
          itemListElement: places.map((p, i) => ({
            '@type': 'ListItem',
            position: i + 1,
            url: `${origin}/place/${p.slug}`,
            name: p.name,
          })),
        },
      },
      breadcrumbs(origin, [
        [collection.owner.display_name, `/u/${collection.owner.id}`],
        [collection.title, `/collections/${collection.slug}`],
      ]),
    ],
  };
}

interface FeedPostRow {
  place_name: string | null;
  place_category: string | null;
  city_name: string | null;
  country_name: string | null;
  retreat_name: string | null;
  retreat_location: string | null;
  photos: { preview_path: string; full_path: string | null }[] | null;
  review: { rating: number } | null;
}

// Link previews of feed posts sent via WhatsApp & co. Crawlers are signed out, so
// get_feed_post returns the post anonymously (no author, no review text), which is all the preview shows.
async function postMeta(api: Api, segment: string): Promise<Meta | null> {
  const key = postKeyFromSegment(segment);
  if (!key) return notFound();
  const [post] = await api.rpc<FeedPostRow[]>('get_feed_post', { p_post: key });
  if (!post) return notFound();
  const name = post.place_name ?? post.retreat_name ?? 'A place to work';
  const where = post.place_name ? [post.city_name, post.country_name].filter(Boolean).join(', ') : (post.retreat_location ?? '');
  const photos = post.photos ?? [];
  const facts = [
    post.review ? `Rated ${post.review.rating}/5` : null,
    photos.length ? `${photos.length} ${photos.length === 1 ? 'photo' : 'photos'}` : null,
  ].filter(Boolean) as string[];
  const description = `${facts.length ? `${facts.join(' · ')} by a remote worker` : 'Shared by a remote worker'}${where ? ` · ${where}` : ''}. See it on Cosurfing.`;
  return {
    title: `${name} on Cosurfing`,
    description,
    image: await sharePhotoUrl(api, photos[0], post.place_category),
    imageAlt: name,
    noindex: true,
  };
}

function notFound(): Meta {
  return { title: 'Page not found · Cosurfing', description: 'This page does not exist on Cosurfing.', image: null, imageAlt: '', noindex: true };
}

function esc(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function attr(value: string): string {
  return esc(value).replace(/"/g, '&quot;');
}

function page(h1: string, intro: string, sections: string[]): string {
  return (
    '<main style="font-family:ui-sans-serif,-apple-system,BlinkMacSystemFont,sans-serif;color:#2A211A;background:#F4EFE6;max-width:960px;margin:0 auto;padding:24px 16px;line-height:1.5">' +
    '<nav><a href="/">Cosurfing</a> · <a href="/cities">Cities</a> · <a href="/rankings">Rankings</a></nav>' +
    `<h1>${esc(h1)}</h1><p>${esc(intro)}</p>${sections.join('')}</main>`
  );
}

function categoryLinks(active: RankedCategory | null, href: (slug: string) => string, city: string | null): string {
  return `<nav><ul>${RANKING_SLUGS.map((s) => {
    const c = categoryFromSlug(s)!;
    const label = `${RANKING_COPY[c].best} ${rankingWhere(city)}`;
    return `<li>${c === active ? `<strong>${esc(label)}</strong>` : `<a href="${attr(href(s))}">${esc(label)}</a>`}</li>`;
  }).join('')}</ul></nav>`;
}

function globalRankingLinks(): string {
  return categoryLinks(null, (s) => `/rankings/${s}`, null);
}

function placeList(places: RankedRow[], withCity: boolean): string {
  if (places.length === 0) return '<p>Nothing ranked here yet.</p>';
  return `<ol>${places
    .map((p) => {
      const facts = [
        withCity && p.city_name ? `${p.city_name}${p.country_name ? `, ${p.country_name}` : ''}` : p.address,
        `Work score ${Number(p.work_score).toFixed(1)}/10`,
        p.download_median_mbps !== null ? `${Math.round(Number(p.download_median_mbps))} Mbps Wi‑Fi` : null,
        p.review_count > 0 ? `${p.review_count} ${p.review_count === 1 ? 'review' : 'reviews'}` : null,
      ].filter(Boolean) as string[];
      return `<li><a href="/place/${attr(p.slug)}">${esc(p.name)}</a> · ${esc(facts.join(' · '))}</li>`;
    })
    .join('')}</ol>`;
}

function itemList(origin: string, name: string, places: RankedRow[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name,
    numberOfItems: places.length,
    itemListOrder: 'https://schema.org/ItemListOrderDescending',
    itemListElement: places.map((p, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      url: `${origin}/place/${p.slug}`,
      name: p.name,
    })),
  };
}

function breadcrumbs(origin: string, items: [string, string][]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [['Cosurfing', '/'] as [string, string], ...items].map(([name, path], i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name,
      item: `${origin}${path}`,
    })),
  };
}

function injectMeta(html: string, meta: Meta, url: URL): string {
  const description = meta.description.length > 300 ? `${meta.description.slice(0, 297)}…` : meta.description;
  const canonical = `${url.origin}${url.pathname.replace(/\/$/, '') || '/'}`;
  const tags: [string, string, string][] = [
    ['name', 'description', description],
    ['property', 'og:title', meta.title],
    ['property', 'og:description', description],
    ['property', 'og:url', canonical],
    ['name', 'twitter:title', meta.title],
    ['name', 'twitter:description', description],
  ];
  if (meta.image) {
    // Served from our own domain via the Image CDN: Wikimedia rejects Facebook's crawler, and
    // the crop matches the 1200x630 size declared in index.html.
    const image = `${url.origin}/.netlify/images?url=${encodeURIComponent(meta.image)}&w=1200&h=630&fit=cover&fm=jpg&q=80`;
    tags.push(
      ['property', 'og:image', image],
      ['property', 'og:image:alt', meta.imageAlt],
      ['name', 'twitter:image', image],
    );
  }

  let out = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${attr(meta.title)}</title>`);
  for (const [a, key, value] of tags) {
    out = out.replace(new RegExp(`<meta ${a}="${key}"[^>]*>`), `<meta ${a}="${key}" content="${attr(value)}" />`);
  }

  const head = [
    meta.noindex ? '<meta name="robots" content="noindex" />' : `<link rel="canonical" href="${attr(canonical)}" />`,
    ...(meta.jsonLd ?? []).map((d) => `<script type="application/ld+json">${JSON.stringify(d).replace(/</g, '\\u003c')}</script>`),
  ].join('\n    ');
  out = out.replace('</head>', `    ${head}\n  </head>`);
  if (meta.body) out = out.replace('<div id="root"></div>', `<div id="root">${meta.body}</div>`);
  return out;
}

export const config: Config = {
  path: ['/cities', '/rankings', '/rankings/:category', '/country/:country', '/country/:country/:category', '/:city', '/:city/:category', '/place/:slug', '/place/:slug/invite/:user', '/trip/join/:token', '/retreat/:slug', '/organizers/:slug', '/collections/:slug', '/post/:key', '/free-coffee/terms'],
  method: ['GET'],
  onError: 'bypass',
  cache: 'manual',
};
