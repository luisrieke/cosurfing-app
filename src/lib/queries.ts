import type { ActivityCounts, ActivityEvent } from './activity';
import type { CheckIn, CheckInInput, ProfileCheckIn } from './checkIns';
import { searchDistrictCandidates } from './citySearch';
import type { WeeklyHours } from './hours';
import type { PointsBreakdownEntry, PointsHistoryEntry } from './points';
import type { ScratchPoint } from './scratchMap';
import { CITY_COVER_BUCKET, cityCoverFileUrl, previewUrl, signedPhotoUrls, signedWifiUrls } from './storage';
import {
  combineRatings,
  organizerSlug,
  type PopUpRating,
  type Retreat,
  type RetreatDetailEntry,
  type RetreatDetailValues,
  type RetreatInput,
  type RetreatOrganizer,
  type RetreatOrganizerRef,
  type RetreatPlace,
  type RetreatReview,
  type RetreatReviewInput,
} from './retreats';
import { collectionsChanged } from './collectionsChanged';
import { pickStars, type ReviewStars } from './reviewStars';
import { strings } from './strings';
import { requireSupabase } from './supabase';
import { TERMS_VERSION } from './terms';
import type {
  Area,
  Collection,
  CollectionChoice,
  CollectionPlace,
  AreaLink,
  City,
  CityContributor,
  ContentReport,
  ContentReportReason,
  ModerationReason,
  ReportTargetType,
  CityListItem,
  CitySort,
  Continent,
  Country,
  CountryCity,
  DiscoveryCandidate,
  DiscoveryOverview,
  DiscoveryStatus,
  FactInput,
  FactKey,
  FactValue,
  GlobalRankedPlace,
  LatLng,
  MapCity,
  MapPlace,
  PlaceCard,
  MyPlaceContribution,
  NetworkType,
  NoWorkReason,
  Place,
  PlaceContacts,
  PlaceEvidence,
  PlaceFactEntry,
  MenuPrices,
  PlaceAbout,
  PlaceMenu,
  PlaceOffer,
  PlaceStatus,
  PlaceCategory,
  PlacePhoto,
  PlaceRatingStats,
  PlaceReport,
  PlaceReportKind,
  PlaceReview,
  PlaceSearchResult,
  PlaceSuggestion,
  PlaceToRate,
  PlaceWifiNote,
  VenueOffer,
  Profile,
  ProfilePhotoRow,
  ProfilePlace,
  ProfileReviewRow,
  ProfileLinks,
  ProfileTrip,
  PublicProfile,
  RelationshipStatus,
  TripDetail,
  TripEmailInvite,
  TripInput,
  TripInvite,
  TripInvitee,
  TripJoinPreview,
  TripOrganizer,
  UserCollection,
  PendingContribution,
  RankedPlace,
  RankingFilters,
  ReviewInput,
  ReviewInvitee,
  ReviewInviteResult,
  ReviewSource,
  ReviewUnlockQuota,
  SearchArea,
  SeasonValue,
  SpeedTest,
  SpeedTestKind,
  SpeedTestVerification,
  SuggestionDetails,
  WaitlistEntry,
} from './types';

function throwIf(error: { message: string } | null): void {
  if (error) throw new Error(error.message);
}

export interface Page<T> {
  items: T[];
  total: number;
}

// ---------------------------------------------------------------------------
// Rankings (public RPCs; gating happens in the database)
// ---------------------------------------------------------------------------

export async function listCities(input: {
  q?: string;
  continent?: Continent | null;
  sort?: CitySort;
  limit?: number;
  offset?: number;
}): Promise<Page<CityListItem>> {
  const { data, error } = await requireSupabase().rpc('list_cities', {
    p_q: input.q?.trim() || null,
    p_continent: input.continent ?? null,
    p_sort: input.sort ?? 'score',
    p_limit: input.limit ?? 48,
    p_offset: input.offset ?? 0,
  });
  throwIf(error);
  const items = (data ?? []) as CityListItem[];
  return { items, total: items.length ? Number(items[0]!.total_count) : 0 };
}

type RankedRow = Omit<RankedPlace, 'cover_preview_url' | 'cover_full_url'> & {
  cover_preview_path: string | null;
  cover_full_path: string | null;
};

export async function getCityRanking(
  cityId: string,
  filters: RankingFilters,
  limit = 30,
  offset = 0,
): Promise<Page<RankedPlace>> {
  const { data, error } = await requireSupabase().rpc('get_city_ranking', {
    p_city_id: cityId,
    p_category: filters.category === 'all' ? null : filters.category,
    p_sort: filters.sort,
    p_wifi: filters.wifi,
    p_power: filters.power,
    p_calls: filters.calls,
    ...(filters.reviewed ? { p_reviewed: true } : null),
    p_q: filters.q.trim() || null,
    p_limit: limit,
    p_offset: offset,
    // Only sent when on, so the call also works against a database without the hours migration.
    ...(filters.openNow ? { p_open_now: true } : null),
    ...(filters.workNow ? { p_work_now: true } : null),
  });
  throwIf(error);
  const rows = (data ?? []) as RankedRow[];
  const signed = await signedPhotoUrls(rows.map((r) => r.cover_full_path).filter((p): p is string => Boolean(p)));
  const items = rows.map(({ cover_preview_path, cover_full_path, ...r }) => ({
    ...r,
    score_rank: Number(r.score_rank),
    total_count: Number(r.total_count),
    cover_preview_url: cover_preview_path ? previewUrl(cover_preview_path) : null,
    cover_full_url: cover_full_path ? (signed.get(cover_full_path) ?? null) : null,
  }));
  return { items, total: items.length ? items[0]!.total_count : 0 };
}

/** Top places of one category across all cities; the list stops at the top 100. */
export async function getGlobalRanking(
  category: PlaceCategory,
  continent: Continent | null,
  limit = 30,
  offset = 0,
): Promise<Page<GlobalRankedPlace>> {
  const { data, error } = await requireSupabase().rpc('get_global_ranking', {
    p_category: category,
    p_continent: continent,
    p_limit: limit,
    p_offset: offset,
  });
  throwIf(error);
  const rows = (data ?? []) as (Omit<GlobalRankedPlace, 'cover_preview_url' | 'cover_full_url'> & {
    cover_preview_path: string | null;
    cover_full_path: string | null;
  })[];
  const signed = await signedPhotoUrls(rows.map((r) => r.cover_full_path).filter((p): p is string => Boolean(p)));
  const items = rows.map(({ cover_preview_path, cover_full_path, ...r }) => ({
    ...r,
    score_rank: Number(r.score_rank),
    total_count: Number(r.total_count),
    cover_preview_url: cover_preview_path ? previewUrl(cover_preview_path) : null,
    cover_full_url: cover_full_path ? (signed.get(cover_full_path) ?? null) : null,
  }));
  return { items, total: items.length ? items[0]!.total_count : 0 };
}

/** A country by slug ("sri-lanka") or ISO code; null when no live city has that country. */
export async function getCountry(slug: string): Promise<Country | null> {
  const { data, error } = await requireSupabase().rpc('get_country', { p_slug: slug });
  throwIf(error);
  return (data ?? null) as Country | null;
}

type RankingRow = Omit<GlobalRankedPlace, 'cover_preview_url' | 'cover_full_url'> & {
  cover_preview_path: string | null;
  cover_full_path: string | null;
};

async function rankingPage(rows: RankingRow[]): Promise<Page<GlobalRankedPlace>> {
  const signed = await signedPhotoUrls(rows.map((r) => r.cover_full_path).filter((p): p is string => Boolean(p)));
  const items = rows.map(({ cover_preview_path, cover_full_path, ...r }) => ({
    ...r,
    score_rank: Number(r.score_rank),
    total_count: Number(r.total_count),
    cover_preview_url: cover_preview_path ? previewUrl(cover_preview_path) : null,
    cover_full_url: cover_full_path ? (signed.get(cover_full_path) ?? null) : null,
  }));
  return { items, total: items.length ? items[0]!.total_count : 0 };
}

/** The best places in one country, optionally of one category and one province; the list stops at the top 500. */
export async function getCountryRanking(
  countryCode: string,
  category: PlaceCategory | null,
  region: string | null,
  limit = 30,
  offset = 0,
): Promise<Page<GlobalRankedPlace>> {
  const { data, error } = await requireSupabase().rpc('get_country_ranking', {
    p_country: countryCode,
    p_category: category,
    p_region: region,
    p_limit: limit,
    p_offset: offset,
  });
  throwIf(error);
  return rankingPage((data ?? []) as RankingRow[]);
}

/** An island, travel region or province by slug ("bali", "southern-province-sri-lanka"); null when unknown. */
export async function getArea(slug: string): Promise<Area | null> {
  const { data, error } = await requireSupabase().rpc('get_area', { p_slug: slug });
  throwIf(error);
  return (data ?? null) as Area | null;
}

/** The best places of one area, same rules as getCountryRanking. */
export async function getAreaRanking(
  slug: string,
  category: PlaceCategory | null,
  region: string | null,
  limit = 30,
  offset = 0,
): Promise<Page<GlobalRankedPlace>> {
  const { data, error } = await requireSupabase().rpc('get_area_ranking', {
    p_area: slug,
    p_category: category,
    p_region: region,
    p_limit: limit,
    p_offset: offset,
  });
  throwIf(error);
  return rankingPage((data ?? []) as RankingRow[]);
}

/** Every live town of an area, the ones with most places first. */
export async function getAreaCities(slug: string): Promise<CountryCity[]> {
  const { data, error } = await requireSupabase().rpc('get_area_cities', { p_slug: slug });
  throwIf(error);
  return (data ?? []) as CountryCity[];
}

/** Islands, travel regions and provinces of a country, most places first. Empty before the area migration. */
export async function listCountryAreas(countryCode: string): Promise<AreaLink[]> {
  const { data, error } = await requireSupabase().rpc('list_areas', { p_country: countryCode });
  if (error?.code === 'PGRST202') return [];
  throwIf(error);
  return (data ?? []) as AreaLink[];
}

/** Every live town of a country, the ones with most places first. */
export async function getCountryCities(countryCode: string): Promise<CountryCity[]> {
  const { data, error } = await requireSupabase()
    .from('cities')
    .select('id, slug, name, region, population, is_hotspot, place_count, coworking_count, cafe_count, review_count, city_score, cover_url, cover_thumb_url')
    .eq('status', 'active')
    .eq('country_code', countryCode)
    .order('place_count', { ascending: false })
    .order('population', { ascending: false, nullsFirst: false })
    .limit(1000);
  throwIf(error);
  return (data ?? []) as CountryCity[];
}

export async function getCityContributors(cityId: string, limit = 5): Promise<CityContributor[]> {
  const { data, error } = await requireSupabase().rpc('get_city_contributors', { p_city_id: cityId, p_limit: limit });
  throwIf(error);
  return ((data ?? []) as CityContributor[]).map((c) => ({
    ...c,
    city_reviews: Number(c.city_reviews),
    points: Number(c.points),
    points_pending: Number(c.points_pending ?? 0),
    is_guide: Boolean(c.is_guide),
  }));
}

export async function requestCityCrawl(cityId: string): Promise<void> {
  const { error } = await requireSupabase().rpc('request_city_crawl', { p_city_id: cityId });
  throwIf(error);
}

/** Detail averages. Row-level security returns nothing for visitors without an account. */
export async function getPlaceRatingStats(placeId: string): Promise<PlaceRatingStats | null> {
  const { data, error } = await requireSupabase()
    .from('place_rating_stats')
    .select('*')
    .eq('place_id', placeId)
    .maybeSingle();
  throwIf(error);
  return (data as PlaceRatingStats | null) ?? null;
}

/** Individual speed tests; empty for visitors without an account. */
export async function getPlaceSpeedTests(placeId: string): Promise<SpeedTest[]> {
  const { data, error } = await requireSupabase().rpc('get_place_speed_tests', { p_place_id: placeId });
  throwIf(error);
  return (data ?? []) as SpeedTest[];
}

/** Saves a test; the server checks the location and network and decides whether it counts. */
export async function saveSpeedTest(input: {
  placeId: string;
  downloadMbps: number;
  uploadMbps: number | null;
  pingMs: number | null;
  lat: number | null;
  lng: number | null;
  accuracyM: number | null;
  networkType: NetworkType;
  note: string | null;
  kind: SpeedTestKind;
  carrier: string | null;
}): Promise<{ verification: SpeedTestVerification; distanceM: number | null }> {
  const { data, error } = await requireSupabase().rpc('submit_speed_test', {
    p_place_id: input.placeId,
    p_download_mbps: input.downloadMbps,
    p_upload_mbps: input.uploadMbps,
    p_ping_ms: input.pingMs === null ? null : Math.round(input.pingMs),
    p_lat: input.lat,
    p_lng: input.lng,
    p_accuracy_m: input.accuracyM,
    p_network_type: input.networkType,
    p_note: input.note,
    p_kind: input.kind,
    p_carrier: input.carrier,
  });
  if (error?.message.includes('speed_test_rate_limited')) throw new Error('speed_test_rate_limited');
  throwIf(error);
  const row = (data as { verification: SpeedTestVerification; distance_m: number | null }[] | null)?.[0];
  return { verification: row?.verification ?? 'no_location', distanceM: row?.distance_m ?? null };
}

/** Deletes one of the member's own tests; the place medians and profile points are recomputed by trigger. */
export async function deleteSpeedTest(testId: string): Promise<void> {
  const { error } = await requireSupabase().from('speed_tests').delete().eq('id', testId);
  throwIf(error);
}

/** Position of a place in its city's "best for work" ranking. */
export async function getPlaceRank(placeId: string): Promise<number> {
  const { data, error } = await requireSupabase().rpc('get_place_rank', { p_place_id: placeId });
  throwIf(error);
  return Number(data);
}

export async function getPlacesToRate(cityId: string, limit = 6): Promise<PlaceToRate[]> {
  const { data, error } = await requireSupabase().rpc('get_places_to_rate', { p_city_id: cityId, p_limit: limit });
  throwIf(error);
  return (data ?? []) as PlaceToRate[];
}

// ---------------------------------------------------------------------------
// Cities
// ---------------------------------------------------------------------------

export async function getCityById(id: string): Promise<City | null> {
  const { data, error } = await requireSupabase().from('cities').select('*').eq('id', id).maybeSingle();
  throwIf(error);
  return (data as City | null) ?? null;
}

export async function getCitiesByIds(ids: string[]): Promise<City[]> {
  if (ids.length === 0) return [];
  const { data, error } = await requireSupabase().from('cities').select('*').in('id', ids);
  throwIf(error);
  const byId = new Map(((data ?? []) as City[]).map((c) => [c.id, c]));
  return ids.map((id) => byId.get(id)).filter((c): c is City => Boolean(c));
}

export async function getActiveCities(): Promise<City[]> {
  const { data, error } = await requireSupabase()
    .from('cities')
    .select('*')
    .eq('status', 'active')
    .order('name');
  throwIf(error);
  return (data ?? []) as City[];
}

export async function getAllCities(): Promise<City[]> {
  const { data, error } = await requireSupabase().from('cities').select('*').order('name');
  throwIf(error);
  return (data ?? []) as City[];
}

export async function getCityBySlug(slug: string): Promise<City | null> {
  const { data, error } = await requireSupabase()
    .from('cities')
    .select('*')
    .eq('slug', slug)
    .maybeSingle();
  throwIf(error);
  return (data as City | null) ?? null;
}

export async function findCityByNameAndCountry(name: string, countryCode: string): Promise<City | null> {
  const { data, error } = await requireSupabase()
    .from('cities')
    .select('*')
    .ilike('name', name.trim())
    .eq('country_code', countryCode.toUpperCase())
    .maybeSingle();
  throwIf(error);
  return (data as City | null) ?? null;
}

// ---------------------------------------------------------------------------
// Places
// ---------------------------------------------------------------------------

export async function getPlaceBySlug(slug: string): Promise<(Place & { city: City }) | null> {
  const { data, error } = await requireSupabase()
    .from('places')
    .select('*, city:cities(*)')
    .eq('slug', slug)
    .maybeSingle();
  throwIf(error);
  return (data as (Place & { city: City }) | null) ?? null;
}

/** Published places anywhere whose name, city or address matches every word of the query. */
export async function searchPlaces(q: string, limit = 8): Promise<PlaceSearchResult[]> {
  const term = q.trim();
  if (term.length < 2) return [];
  const { data, error } = await requireSupabase().rpc('search_places', { p_q: term, p_limit: limit });
  throwIf(error);
  return ((data ?? []) as PlaceSearchResult[]).map((p) => ({ ...p, work_score: Number(p.work_score) }));
}

/** Islands, regions and countries matching the search, for "Sicily", "Mallorca", "Malta". */
export async function searchAreas(q: string, limit = 3): Promise<SearchArea[]> {
  const term = q.trim();
  if (term.length < 2) return [];
  const { data, error } = await requireSupabase().rpc('search_areas', { p_q: term, p_limit: limit });
  // PGRST202: the RPC does not exist yet (database without the area search migration).
  if (error?.code === 'PGRST202') return [];
  throwIf(error);
  return (data ?? []) as SearchArea[];
}

/**
 * Neighbourhoods matching the search ("Montmartre", "Le Marais", "Kreuzberg") that have published
 * places, with the number of places in the box each one covers.
 */
export async function searchDistricts(q: string, limit = 3): Promise<SearchArea[]> {
  const candidates = await searchDistrictCandidates(q);
  if (candidates.length === 0) return [];
  const { data, error } = await requireSupabase().rpc('count_places_in_boxes', {
    p_boxes: candidates.map(({ south, north, west, east }) => ({ south, north, west, east })),
  });
  // PGRST202: the RPC does not exist yet (database without the district search migration).
  if (error?.code === 'PGRST202') return [];
  throwIf(error);
  const counts = new Map(((data ?? []) as { idx: number; place_count: number }[]).map((r) => [r.idx, r.place_count]));
  return candidates
    .map(
      (c, i): SearchArea => ({
        key: `district:${c.countryCode}:${c.cityName}:${c.name}`,
        // Neighbourhoods have no area page.
        slug: null,
        kind: 'district',
        name: c.name,
        country_code: c.countryCode,
        country_name: c.countryName,
        city_name: c.cityName,
        city_count: 1,
        place_count: counts.get(i) ?? 0,
        south: c.south,
        north: c.north,
        west: c.west,
        east: c.east,
      }),
    )
    .filter((d) => d.place_count > 0)
    .slice(0, limit);
}

/** Every live city that has places, for the zoomed-out map overview (paged: the API caps rows at 1,000). */
export async function getMapCities(): Promise<MapCity[]> {
  const pageSize = 1000;
  const all: MapCity[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await requireSupabase()
      .from('cities')
      .select(
        'slug, name, lat, lng, zoom, place_count, coworking_count, cafe_count, library_count, coliving_count, active_count, hotel_count',
      )
      .eq('status', 'active')
      .or('place_count.gt.0,coliving_count.gt.0')
      .order('id')
      .range(from, from + pageSize - 1);
    throwIf(error);
    const rows = (data ?? []) as MapCity[];
    all.push(...rows);
    if (rows.length < pageSize) return all;
  }
}

type MapPlaceRow = Omit<MapPlace, 'city'> & { city_slug: string | null; city_name: string | null };

/**
 * Published places of the given categories inside a map area, best work score first. "Open now" and
 * "Work here now" use each place's local time, as in the city ranking. A view that crosses the
 * antimeridian has west > east; the longitude filter is skipped there.
 */
export async function getPlacesInBounds(
  bounds: { north: number; south: number; east: number; west: number },
  categories: PlaceCategory[],
  limit = 300,
  options: { openNow?: boolean; workNow?: boolean; reviewed?: boolean } = {},
): Promise<MapPlace[]> {
  const openNow = Boolean(options.openNow);
  const workNow = Boolean(options.workNow);
  const reviewed = Boolean(options.reviewed);
  if (categories.length === 0) return [];
  const { data, error } = await requireSupabase().rpc('get_places_in_bounds', {
    p_south: bounds.south,
    p_north: bounds.north,
    p_west: bounds.west,
    p_east: bounds.east,
    p_categories: categories,
    p_limit: limit,
    p_open_now: openNow,
    p_work_now: workNow,
    p_reviewed: reviewed,
  });
  // PGRST202: the RPC does not exist yet (database without the hours migration).
  if (error?.code === 'PGRST202' && !openNow && !workNow) return getPlacesInBoundsLegacy(bounds, categories, limit, reviewed);
  throwIf(error);
  return ((data ?? []) as MapPlaceRow[]).map(({ city_slug, city_name, ...p }) => ({
    ...p,
    work_score: Number(p.work_score),
    city: city_slug && city_name ? { slug: city_slug, name: city_name } : null,
  }));
}

async function getPlacesInBoundsLegacy(
  bounds: { north: number; south: number; east: number; west: number },
  categories: PlaceCategory[],
  limit: number,
  reviewed: boolean,
): Promise<MapPlace[]> {
  let query = requireSupabase()
    .from('places')
    .select('id, slug, name, category, lat, lng, address, work_score, review_count, rating_avg, city:cities(slug, name)')
    .eq('status', 'published')
    .in('category', categories)
    .gte('lat', bounds.south)
    .lte('lat', bounds.north);
  if (reviewed) query = query.gt('review_count', 0);
  if (bounds.west <= bounds.east) query = query.gte('lng', bounds.west).lte('lng', bounds.east);
  const { data, error } = await query.order('work_score', { ascending: false }).limit(limit);
  throwIf(error);
  return ((data ?? []) as unknown as Omit<MapPlace, 'timezone' | 'hours' | 'hours_status' | 'laptop_hours' | 'laptop_source'>[]).map(
    (p) => ({
      ...p,
      work_score: Number(p.work_score),
      timezone: null,
      hours: null,
      hours_status: null,
      laptop_hours: null,
      laptop_source: null,
    }),
  );
}

/** Reads opening hours text with the same parser the database uses (admins). */
export async function parseOpeningHoursText(
  text: string,
): Promise<{ ok: true; hours: WeeklyHours; flags: string[] } | { ok: false; reason: string }> {
  const { data, error } = await requireSupabase().rpc('parse_opening_hours', { p_text: text });
  throwIf(error);
  return (data as { ok: true; hours: WeeklyHours; flags: string[] } | { ok: false; reason: string } | null) ?? {
    ok: false,
    reason: 'no_times',
  };
}

/** The first approved photo of a place, as the ranking shows it: a public preview plus a signed full-size URL when readable. */
export async function getPlaceCover(placeId: string): Promise<{ preview_url: string; full_url: string | null } | null> {
  const { data, error } = await requireSupabase().rpc('get_place_photos', { p_place_id: placeId });
  throwIf(error);
  const first = ((data ?? []) as { preview_path: string; full_path: string | null }[])[0];
  if (!first) return null;
  const signed = first.full_path ? await signedPhotoUrls([first.full_path]) : new Map<string, string>();
  return { preview_url: previewUrl(first.preview_path), full_url: first.full_path ? (signed.get(first.full_path) ?? null) : null };
}

export async function getPlaceById(id: string): Promise<Place | null> {
  const { data, error } = await requireSupabase().from('places').select('*').eq('id', id).maybeSingle();
  throwIf(error);
  return (data as Place | null) ?? null;
}

/** Signed-in users only (RLS); anonymous callers get an error. */
export async function getPlaceContacts(placeId: string): Promise<PlaceContacts | null> {
  const { data, error } = await requireSupabase().from('place_contacts').select('*').eq('place_id', placeId).maybeSingle();
  throwIf(error);
  return (data as PlaceContacts | null) ?? null;
}

export async function getPlacePhotos(placeId: string): Promise<PlacePhoto[]> {
  const { data, error } = await requireSupabase().rpc('get_place_photos', { p_place_id: placeId });
  throwIf(error);
  const rows = (data ?? []) as { id: string; sort_order: number; preview_path: string; full_path: string; stars: number | null; video_path?: string | null }[];
  const signed = await signedPhotoUrls(rows.flatMap((r) => (r.video_path ? [r.full_path, r.video_path] : [r.full_path])));
  return rows.map((r) => ({
    id: r.id,
    place_id: placeId,
    sort_order: r.sort_order,
    preview_url: previewUrl(r.preview_path),
    preview_path: r.preview_path,
    full_path: r.full_path,
    full_url: signed.get(r.full_path) ?? null,
    stars: r.stars ?? null,
    video_path: r.video_path ?? null,
    video_url: r.video_path ? (signed.get(r.video_path) ?? null) : null,
  }));
}

/** Admin only: adds one star to a photo and returns the new count. */
export async function adminStarPhoto(id: string): Promise<number> {
  const { data, error } = await requireSupabase().rpc('star_place_photo', { p_photo_id: id });
  throwIf(error);
  return (data as number | null) ?? 0;
}

export async function getPlaceReviews(placeId: string): Promise<PlaceReview[]> {
  const { data, error } = await requireSupabase().rpc('get_place_reviews', { p_place_id: placeId });
  throwIf(error);
  return (data ?? []) as PlaceReview[];
}

export class UnlockLimitError extends Error {
  constructor() {
    super('unlock_limit_reached');
    this.name = 'UnlockLimitError';
  }
}

/** Signed-in users only; `null` for visitors. */
export async function getReviewUnlockQuota(): Promise<ReviewUnlockQuota | null> {
  const { data, error } = await requireSupabase().rpc('get_review_unlock_quota');
  throwIf(error);
  return ((data ?? []) as ReviewUnlockQuota[])[0] ?? null;
}

/** Uses one of today's free unlocks (no-op for Plus, own and already unlocked reviews). */
export async function unlockReview(reviewId: string): Promise<ReviewUnlockQuota> {
  const { data, error } = await requireSupabase().rpc('unlock_review', { p_review_id: reviewId });
  if (error?.message.includes('unlock_limit_reached')) throw new UnlockLimitError();
  throwIf(error);
  return ((data ?? []) as ReviewUnlockQuota[])[0]!;
}

/** Adds one to the place's anonymous daily view count (shown to reviewers in their monthly email). */
export async function trackPlaceView(placeId: string): Promise<void> {
  await requireSupabase().rpc('track_place_view', { p_place_id: placeId });
}

/** Facts members added to a place; author names stay hidden from visitors without an account. */
export async function getPlaceFacts(placeId: string): Promise<PlaceFactEntry[]> {
  const { data, error } = await requireSupabase().rpc('get_place_facts', { p_place_id: placeId });
  throwIf(error);
  return (data ?? []) as PlaceFactEntry[];
}

/** Sources the discovery pipeline found for a published place; null for places it did not add. */
export async function getPlaceEvidence(placeId: string): Promise<PlaceEvidence | null> {
  const { data, error } = await requireSupabase().rpc('get_place_evidence', { p_place_id: placeId });
  throwIf(error);
  return (data ?? null) as PlaceEvidence | null;
}

/** Offers that have not expired; links and codes are only returned to signed-in users. */
export async function getPlaceOffers(placeId: string): Promise<PlaceOffer[]> {
  const { data, error } = await requireSupabase().rpc('get_place_offers', { p_place_id: placeId });
  throwIf(error);
  return (data ?? []) as PlaceOffer[];
}

/** Menu photos, newest first; author names stay hidden from visitors without an account. */
export async function getPlaceMenus(placeId: string): Promise<PlaceMenu[]> {
  const { data, error } = await requireSupabase().rpc('get_place_menus', { p_place_id: placeId });
  throwIf(error);
  return (data ?? []) as PlaceMenu[];
}

/** About text in German and English. The first call for a place has it written, so it can be `pending`. */
export async function getPlaceAbout(placeId: string): Promise<PlaceAbout | null> {
  const { data, error } = await requireSupabase().rpc('get_place_about', { p_place: placeId });
  throwIf(error);
  return ((data ?? []) as PlaceAbout[])[0] ?? null;
}

/** Prices read from the place's menu photos, newest photo first. */
export async function getMenuPrices(placeId: string): Promise<MenuPrices[]> {
  const { data, error } = await requireSupabase().rpc('place_menu_prices', { p_place: placeId });
  throwIf(error);
  return (data ?? []) as MenuPrices[];
}

/** Wi-Fi notes, newest first; content stays hidden from visitors without an account. */
export async function getPlaceWifiNotes(placeId: string): Promise<PlaceWifiNote[]> {
  const { data, error } = await requireSupabase().rpc('get_place_wifi_notes', { p_place_id: placeId });
  throwIf(error);
  const notes = (data ?? []) as Omit<PlaceWifiNote, 'photo_url'>[];
  const urls = await signedWifiUrls(notes.flatMap((n) => (n.photo_path ? [n.photo_path] : [])));
  return notes.map((n) => ({ ...n, photo_url: n.photo_path ? (urls.get(n.photo_path) ?? null) : null }));
}

// ---------------------------------------------------------------------------
// Profile, favorites, reviews, suggestions, reports (signed-in users)
// ---------------------------------------------------------------------------

export async function getProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await requireSupabase().from('profiles').select('*').eq('id', userId).maybeSingle();
  throwIf(error);
  return (data as Profile | null) ?? null;
}

export async function getPublicProfile(userId: string): Promise<PublicProfile | null> {
  const { data, error } = await requireSupabase().rpc('get_public_profile', { p_user: userId });
  throwIf(error);
  const row = ((data ?? []) as PublicProfile[])[0];
  if (!row) return null;
  return {
    ...row,
    points: Number(row.points),
    points_pending: Number(row.points_pending),
    review_count: Number(row.review_count),
    photo_count: Number(row.photo_count),
    is_guide: Boolean(row.is_guide),
    guide_revoked: Boolean(row.guide_revoked),
    first_review_count: Number(row.first_review_count ?? 0),
    links: row.links && typeof row.links === 'object' ? row.links : {},
    like_count: Number(row.like_count ?? 0),
    trip_count: Number(row.trip_count ?? 0),
    country_count: Number(row.country_count ?? 0),
    collection_count: Number(row.collection_count ?? 0),
  };
}

function withMembers<T extends ProfileTrip>(trip: T): T {
  return { ...trip, members: trip.members ?? [] };
}

/** A member's travels, including trips they joined; empty for visitors without an account. */
export async function getProfileTrips(userId: string): Promise<ProfileTrip[]> {
  const { data, error } = await requireSupabase().rpc('get_profile_trips', { p_user: userId });
  throwIf(error);
  return ((data ?? []) as ProfileTrip[]).map(withMembers);
}

/**
 * Scratch map points (see src/lib/scratchMap.ts): where one member was active, or with no member,
 * where anyone was. Everything else stays a grey blind spot.
 */
export async function getScratchPoints(userId: string | null): Promise<ScratchPoint[]> {
  const { data, error } = await requireSupabase().rpc('get_scratch_points', { p_user: userId });
  throwIf(error);
  return ((data ?? []) as { lat: number | string; lng: number | string }[])
    .map((p) => ({ lat: Number(p.lat), lng: Number(p.lng) }))
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
}

/** Null when the trip does not exist or the visitor has no account. */
export async function getTrip(tripId: string): Promise<TripDetail | null> {
  const { data, error } = await requireSupabase().rpc('get_trip', { p_trip: tripId });
  throwIf(error);
  const row = ((data ?? []) as TripDetail[])[0];
  return row ? withMembers(row) : null;
}

/** Invites a member onto a trip you are on; they see it in their activity and Travels tab. */
export async function inviteToTrip(tripId: string, userId: string): Promise<void> {
  const { error } = await requireSupabase().rpc('invite_to_trip', { p_trip: tripId, p_user: userId });
  throwIf(error);
}

/** Accepting makes the trip yours too; declining drops the invite. */
export async function respondToTripInvite(tripId: string, accept: boolean): Promise<void> {
  const { error } = await requireSupabase().rpc('respond_to_trip_invite', { p_trip: tripId, p_accept: accept });
  throwIf(error);
}

/**
 * Leave a trip (your own id), remove a member (as the owner) or take back an invite you sent.
 * The member's photos of the trip go too; returns their files so the caller can delete them.
 */
export async function removeTripMember(tripId: string, userId: string): Promise<{ path: string; thumb_path: string }[]> {
  const { data, error } = await requireSupabase().rpc('remove_trip_member', { p_trip: tripId, p_user: userId });
  throwIf(error);
  return Array.isArray(data) ? (data as { path: string; thumb_path: string }[]) : [];
}

/** Invites someone by email address; they get a personal link to join, with or without an account. */
export async function inviteToTripByEmail(tripId: string, email: string): Promise<void> {
  const { error } = await requireSupabase().rpc('invite_to_trip_by_email', { p_trip: tripId, p_email: email });
  throwIf(error);
}

/** Pending email invites of a trip; only the owner and whoever sent them see them. */
export async function getTripEmailInvites(tripId: string): Promise<TripEmailInvite[]> {
  const { data, error } = await requireSupabase().rpc('get_trip_email_invites', { p_trip: tripId });
  throwIf(error);
  return (data ?? []) as TripEmailInvite[];
}

export async function cancelTripEmailInvite(inviteId: string): Promise<void> {
  const { error } = await requireSupabase().rpc('cancel_trip_email_invite', { p_invite: inviteId });
  throwIf(error);
}

/** The token of the trip's join link; `reset` (owner only) replaces it so the old link stops working. */
export async function getTripInviteLink(tripId: string, reset = false): Promise<string> {
  const { data, error } = await requireSupabase().rpc('get_trip_invite_link', { p_trip: tripId, p_reset: reset });
  throwIf(error);
  return data as string;
}

/** The trip behind a join link; null when the link is not valid (anymore). Works signed out. */
export async function getTripJoinPreview(token: string): Promise<TripJoinPreview | null> {
  const { data, error } = await requireSupabase().rpc('get_trip_invite', { p_token: token });
  throwIf(error);
  return ((data ?? []) as TripJoinPreview[])[0] ?? null;
}

/** Joins the trip behind a join link and returns its id. */
export async function joinTrip(token: string): Promise<string> {
  const { data, error } = await requireSupabase().rpc('join_trip', { p_token: token });
  throwIf(error);
  return data as string;
}

export async function getMyTripInvites(): Promise<TripInvite[]> {
  const { data, error } = await requireSupabase().rpc('get_my_trip_invites');
  throwIf(error);
  return (data ?? []) as TripInvite[];
}

/** Members to invite onto a trip: your connections without a query, name matches (connections first) with one. */
export async function searchTripInvitees(tripId: string, q: string, limit = 20): Promise<TripInvitee[]> {
  const { data, error } = await requireSupabase().rpc('search_trip_invitees', { p_trip: tripId, p_q: q, p_limit: limit });
  throwIf(error);
  return (data ?? []) as TripInvitee[];
}

/**
 * Members to ask for a review of a place you reviewed: your connections without a search term,
 * members by name with one. Fails with `not_reviewed` when you have no live or pending review.
 */
export async function searchReviewInvitees(placeId: string, q: string, limit = 30): Promise<ReviewInvitee[]> {
  const { data, error } = await requireSupabase().rpc('search_review_invitees', { p_place: placeId, p_q: q, p_limit: limit });
  throwIf(error);
  return (data ?? []) as ReviewInvitee[];
}

/** Emails each member a request to review the place; one result per member (see invite_to_review). */
export async function inviteToReview(placeId: string, userIds: string[]): Promise<{ user_id: string; result: ReviewInviteResult }[]> {
  const { data, error } = await requireSupabase().rpc('invite_to_review', { p_place: placeId, p_users: userIds });
  throwIf(error);
  return (data ?? []) as { user_id: string; result: ReviewInviteResult }[];
}

/** Returns the trip's id (the new one when creating). */
export async function saveTrip(userId: string, input: TripInput, tripId?: string): Promise<string> {
  const sb = requireSupabase();
  if (tripId) {
    const { error } = await sb.from('trips').update(input).eq('id', tripId);
    throwIf(error);
    return tripId;
  }
  const { data, error } = await sb.from('trips').insert({ ...input, user_id: userId }).select('id').single();
  throwIf(error);
  return (data as { id: string }).id;
}

/** Replaces the places and organizers of one of your trips (up to 10 each, in this order). */
export async function setTripLinks(tripId: string, placeIds: string[], organizerIds: string[]): Promise<void> {
  const { error } = await requireSupabase().rpc('set_trip_links', { p_trip: tripId, p_places: placeIds, p_organizers: organizerIds });
  throwIf(error);
}

/** Organizers whose name contains the query, for tagging a trip. */
export async function searchOrganizers(q: string, limit = 5): Promise<TripOrganizer[]> {
  const term = q.trim();
  if (term.length < 2) return [];
  const { data, error } = await requireSupabase()
    .from('retreat_organizers')
    .select('id, slug, name, logo_url')
    .ilike('name', `%${term.replace(/[\\%_]/g, '\\$&')}%`)
    .order('name')
    .limit(limit);
  throwIf(error);
  return (data ?? []) as TripOrganizer[];
}

export async function deleteTrip(tripId: string): Promise<void> {
  const { error } = await requireSupabase().from('trips').delete().eq('id', tripId);
  throwIf(error);
}

export async function setPhotoLike(photoId: string, liked: boolean): Promise<{ liked: boolean; like_count: number }> {
  const { data, error } = await requireSupabase().rpc('set_photo_like', { p_photo: photoId, p_liked: liked });
  throwIf(error);
  const row = ((data ?? []) as { liked: boolean; like_count: number }[])[0];
  return { liked: Boolean(row?.liked), like_count: Number(row?.like_count ?? 0) };
}

/** Public collections of a member (plus hidden ones for the owner), newest first. */
export async function getUserCollections(userId: string): Promise<UserCollection[]> {
  const { data, error } = await requireSupabase().rpc('get_user_collections', { p_user: userId });
  throwIf(error);
  const rows = (data ?? []) as (Omit<UserCollection, 'cover_full_url'> & { cover_full_path?: string | null })[];
  const signed = await signedPhotoUrls(rows.map((r) => r.cover_full_path).filter((p): p is string => Boolean(p)));
  return rows.map(({ cover_full_path, ...c }) => ({
    ...c,
    place_count: Number(c.place_count),
    cover_full_url: cover_full_path ? (signed.get(cover_full_path) ?? null) : null,
  }));
}

export async function getProfilePlaces(userId: string): Promise<ProfilePlace[]> {
  const { data, error } = await requireSupabase().rpc('get_profile_places', { p_user: userId });
  throwIf(error);
  return (data ?? []) as ProfilePlace[];
}

export async function getProfileReviews(userId: string): Promise<ProfileReviewRow[]> {
  const { data, error } = await requireSupabase().rpc('get_profile_reviews', { p_user: userId });
  throwIf(error);
  return (data ?? []) as ProfileReviewRow[];
}

export async function getProfilePhotos(userId: string): Promise<ProfilePhotoRow[]> {
  const { data, error } = await requireSupabase().rpc('get_profile_photos', { p_user: userId });
  throwIf(error);
  return ((data ?? []) as ProfilePhotoRow[]).map((p) => ({
    ...p,
    like_count: Number(p.like_count ?? 0),
    liked: Boolean(p.liked),
  }));
}

// ---------------------------------------------------------------------------
// Community feed (/feed): one post per member, place (or retreat) and day
// ---------------------------------------------------------------------------

export interface FeedPhoto {
  id: string;
  preview_path: string;
  full_path: string;
  width: number | null;
  height: number | null;
}

export interface FeedReview {
  id: string;
  rating: number;
  body: string | null;
  has_body: boolean;
  is_first: boolean;
}

export interface FeedSpeedTest {
  id: string;
  download_mbps: number | null;
  upload_mbps: number | null;
  ping_ms: number | null;
  kind: 'wifi' | 'mobile' | null;
  on_site: boolean;
}

export interface FeedPost {
  /** `${author}:${place or retreat}:${day}`; also the list key for usePaged. */
  id: string;
  posted_at: string;
  /** Signed-out viewers get anonymous posts without review texts or speed tests. */
  is_locked: boolean;
  author_id: string | null;
  author_name: string | null;
  author_avatar_path: string | null;
  author_points: number | null;
  author_points_pending: number | null;
  author_is_guide: boolean;
  place_slug: string | null;
  place_name: string | null;
  place_category: string | null;
  city_name: string | null;
  country_name: string | null;
  retreat_slug: string | null;
  retreat_name: string | null;
  retreat_location: string | null;
  photos: FeedPhoto[];
  review: FeedReview | null;
  speed_tests: FeedSpeedTest[];
  /** The viewer follows the author. */
  author_followed: boolean;
  like_count: number;
  liked: boolean;
  repost_count: number;
  /** The viewer reposted the post. */
  reposted: boolean;
  /** In the "following" timeline: the member whose repost put the post there (latest one). */
  reposted_by_id: string | null;
  reposted_by_name: string | null;
  reposted_at: string | null;
  /**
   * 'trip_join': in the "following" timeline, the author joined the trip of trip_owner_id (key
   * `trip_join:${trip}:${member}`). It has no place, photos, likes, reposts or comments.
   */
  kind: 'post' | 'trip_join';
  trip_id: string | null;
  trip_name: string | null;
  trip_country_code: string | null;
  trip_country_name: string | null;
  trip_starts_on: string | null;
  trip_ends_on: string | null;
  trip_owner_id: string | null;
  trip_owner_name: string | null;
  trip_owner_avatar_path: string | null;
}

/** 'all': everyone's posts. 'following': the viewer's timeline (people they follow, plus their own posts). */
export type FeedScope = 'all' | 'following';

type FeedRow = Omit<FeedPost, 'id'> & { post_key: string; total_count: number | string };

function feedPost({ post_key, total_count: _total, ...row }: FeedRow): FeedPost {
  return {
    ...row,
    id: post_key,
    author_points: row.author_points === null ? null : Number(row.author_points),
    author_points_pending: row.author_points_pending === null ? null : Number(row.author_points_pending),
    photos: row.photos ?? [],
    author_followed: Boolean(row.author_followed),
    like_count: Number(row.like_count ?? 0),
    liked: Boolean(row.liked),
    repost_count: Number(row.repost_count ?? 0),
    reposted: Boolean(row.reposted),
    reposted_by_id: row.reposted_by_id ?? null,
    reposted_by_name: row.reposted_by_name ?? null,
    reposted_at: row.reposted_at ?? null,
    kind: row.kind === 'trip_join' ? 'trip_join' : 'post',
    trip_id: row.trip_id ?? null,
    trip_name: row.trip_name ?? null,
    trip_country_code: row.trip_country_code ?? null,
    trip_country_name: row.trip_country_name ?? null,
    trip_starts_on: row.trip_starts_on ?? null,
    trip_ends_on: row.trip_ends_on ?? null,
    trip_owner_id: row.trip_owner_id ?? null,
    trip_owner_name: row.trip_owner_name ?? null,
    trip_owner_avatar_path: row.trip_owner_avatar_path ?? null,
    speed_tests: (row.speed_tests ?? []).map((t) => ({
      ...t,
      download_mbps: t.download_mbps === null ? null : Number(t.download_mbps),
      upload_mbps: t.upload_mbps === null ? null : Number(t.upload_mbps),
    })),
  };
}

export async function getFeed(offset: number, limit: number, scope: FeedScope = 'all'): Promise<Page<FeedPost>> {
  const { data, error } = await requireSupabase().rpc('get_feed', { p_offset: offset, p_limit: limit, p_scope: scope });
  throwIf(error);
  const rows = (data ?? []) as FeedRow[];
  return {
    total: rows[0] ? Number(rows[0].total_count) : offset,
    items: rows.map(feedPost),
  };
}

/** One feed post by key, for its shareable page; null when it is gone or hidden. */
export async function getFeedPost(postKey: string): Promise<FeedPost | null> {
  const { data, error } = await requireSupabase().rpc('get_feed_post', { p_post: postKey });
  throwIf(error);
  const row = ((data ?? []) as FeedRow[])[0];
  return row ? feedPost(row) : null;
}

export interface PostComment {
  id: string;
  user_id: string;
  display_name: string;
  avatar_path: string | null;
  points: number;
  points_pending: number;
  is_guide: boolean;
  body: string;
  /** 'pending' only for the viewer's own comments while the filter or a person checks them. */
  status: 'visible' | 'pending';
  created_at: string;
  /** The viewer wrote the comment or the post. */
  can_delete: boolean;
}

/** Comments under a post, oldest first; empty for visitors without an account. */
export async function getPostComments(postKey: string): Promise<PostComment[]> {
  const { data, error } = await requireSupabase().rpc('get_post_comments', { p_post: postKey });
  throwIf(error);
  return ((data ?? []) as PostComment[]).map((c) => ({ ...c, points: Number(c.points ?? 0), points_pending: Number(c.points_pending ?? 0) }));
}

/** Returns the new comment's id. It stays pending until the filter (or a person) has checked it. */
export async function addPostComment(postKey: string, body: string): Promise<string> {
  const { data, error } = await requireSupabase().rpc('add_post_comment', { p_post: postKey, p_body: body });
  throwIf(error);
  return data as string;
}

export async function deletePostComment(commentId: string): Promise<void> {
  const { error } = await requireSupabase().rpc('delete_post_comment', { p_comment: commentId });
  throwIf(error);
}

/** Visible comment counts by post key; posts without comments are missing. */
export async function getPostCommentCounts(postKeys: string[]): Promise<Map<string, number>> {
  if (postKeys.length === 0) return new Map();
  const { data, error } = await requireSupabase().rpc('get_post_comment_counts', { p_posts: postKeys });
  throwIf(error);
  return new Map(((data ?? []) as { post_key: string; comment_count: number }[]).map((r) => [r.post_key, Number(r.comment_count)]));
}

export interface PendingComment {
  id: string;
  post_key: string;
  user_id: string;
  display_name: string;
  body: string;
  ai_label: string | null;
  ai_reason: string | null;
  ai_checked_at: string | null;
  created_at: string;
  place_name: string | null;
  retreat_name: string | null;
}

export async function adminGetPendingComments(): Promise<PendingComment[]> {
  const { data, error } = await requireSupabase().rpc('admin_get_pending_comments');
  throwIf(error);
  return (data ?? []) as PendingComment[];
}

export async function adminDecideComment(commentId: string, decision: 'approve' | 'reject', reason: ModerationReason = 'rules'): Promise<void> {
  const { error } = await requireSupabase().rpc('admin_decide_comment', { p_comment: commentId, p_decision: decision, p_reason: reason });
  throwIf(error);
}

export async function setPostRepost(postKey: string, reposted: boolean): Promise<{ reposted: boolean; repost_count: number }> {
  const { data, error } = await requireSupabase().rpc('set_post_repost', { p_post: postKey, p_reposted: reposted });
  throwIf(error);
  const row = ((data ?? []) as { reposted: boolean; repost_count: number }[])[0];
  return { reposted: Boolean(row?.reposted), repost_count: Number(row?.repost_count ?? 0) };
}

/** Likes or unlikes a feed post (by its key); returns the new state. */
export async function setPostLike(postKey: string, liked: boolean): Promise<{ liked: boolean; like_count: number }> {
  const { data, error } = await requireSupabase().rpc('set_post_like', { p_post: postKey, p_liked: liked });
  throwIf(error);
  const row = ((data ?? []) as { liked: boolean; like_count: number }[])[0];
  return { liked: Boolean(row?.liked), like_count: Number(row?.like_count ?? 0) };
}

/** Who liked a feed post, newest first; signed-in visitors only. */
export async function getPostLikers(postKey: string): Promise<FollowMember[]> {
  const { data, error } = await requireSupabase().rpc('get_post_likers', { p_post: postKey });
  throwIf(error);
  return ((data ?? []) as FollowMember[]).map((m) => ({
    ...m,
    points: Number(m.points ?? 0),
    points_pending: Number(m.points_pending ?? 0),
  }));
}

// ---------------------------------------------------------------------------
// Activity: likes on your posts and photos, new followers
// ---------------------------------------------------------------------------

export async function getActivity(limit = 150): Promise<ActivityEvent[]> {
  const { data, error } = await requireSupabase().rpc('get_activity', { p_limit: limit });
  throwIf(error);
  return (data ?? []) as ActivityEvent[];
}

/** Likes, new followers and trip invites or joins since the activity was last opened. */
export async function getActivityCounts(): Promise<ActivityCounts> {
  const { data, error } = await requireSupabase().rpc('get_activity_counts');
  throwIf(error);
  const row = ((data ?? []) as ActivityCounts[])[0];
  return { likes: Number(row?.likes ?? 0), follows: Number(row?.follows ?? 0), trips: Number(row?.trips ?? 0) };
}

export async function markActivitySeen(): Promise<void> {
  const { error } = await requireSupabase().rpc('mark_activity_seen');
  throwIf(error);
}

// ---------------------------------------------------------------------------
// Following friends
// ---------------------------------------------------------------------------

export interface FollowInfo {
  follower_count: number;
  following_count: number;
  is_following: boolean;
  follows_you: boolean;
}

export interface FollowMember {
  id: string;
  display_name: string;
  avatar_path: string | null;
  points: number;
  points_pending: number;
  is_guide: boolean;
  is_following: boolean;
}

export interface FollowSuggestion extends Omit<FollowMember, 'is_following'> {
  reason: 'follows_you' | 'friends' | 'active';
  /** For 'friends': how many people the viewer follows follow this member. */
  mutual_count: number;
}

export async function getFollowInfo(userId: string): Promise<FollowInfo> {
  const { data, error } = await requireSupabase().rpc('get_follow_info', { p_user: userId });
  throwIf(error);
  const row = ((data ?? []) as FollowInfo[])[0];
  return {
    follower_count: Number(row?.follower_count ?? 0),
    following_count: Number(row?.following_count ?? 0),
    is_following: Boolean(row?.is_following),
    follows_you: Boolean(row?.follows_you),
  };
}

/** Follows or unfollows a member; returns the new state and their follower count. */
export async function setFollow(userId: string, follow: boolean): Promise<{ following: boolean; follower_count: number }> {
  const { data, error } = await requireSupabase().rpc('set_follow', { p_user: userId, p_follow: follow });
  throwIf(error);
  const row = ((data ?? []) as { following: boolean; follower_count: number }[])[0];
  return { following: Boolean(row?.following), follower_count: Number(row?.follower_count ?? 0) };
}

/** A profile's followers or the members it follows; signed-in visitors only. */
export async function getFollows(userId: string, kind: 'followers' | 'following'): Promise<FollowMember[]> {
  const { data, error } = await requireSupabase().rpc('get_follows', { p_user: userId, p_kind: kind });
  throwIf(error);
  return ((data ?? []) as FollowMember[]).map((m) => ({
    ...m,
    points: Number(m.points ?? 0),
    points_pending: Number(m.points_pending ?? 0),
  }));
}

export async function getFollowSuggestions(limit = 12): Promise<FollowSuggestion[]> {
  const { data, error } = await requireSupabase().rpc('get_follow_suggestions', { p_limit: limit });
  throwIf(error);
  return ((data ?? []) as FollowSuggestion[]).map((m) => ({
    ...m,
    points: Number(m.points ?? 0),
    points_pending: Number(m.points_pending ?? 0),
    mutual_count: Number(m.mutual_count ?? 0),
  }));
}

export async function getPendingContributions(): Promise<PendingContribution[]> {
  const { data, error } = await requireSupabase().rpc('get_pending_contributions');
  throwIf(error);
  return (data ?? []) as PendingContribution[];
}

/** Signed full-resolution URLs (and, for videos, the video URL) for photos in the moderation queue, keyed by photo id. */
export async function getPendingPhotoUrls(photoIds: string[]): Promise<Map<string, { image: string | null; video: string | null }>> {
  const urls = new Map<string, { image: string | null; video: string | null }>();
  if (photoIds.length === 0) return urls;
  const { data, error } = await requireSupabase().from('place_photos').select('id, full_path, video_path').in('id', photoIds);
  throwIf(error);
  const rows = (data ?? []) as { id: string; full_path: string; video_path: string | null }[];
  const signed = await signedPhotoUrls(rows.flatMap((r) => (r.video_path ? [r.full_path, r.video_path] : [r.full_path])));
  for (const row of rows) {
    urls.set(row.id, { image: signed.get(row.full_path) ?? null, video: row.video_path ? (signed.get(row.video_path) ?? null) : null });
  }
  return urls;
}

export async function moderateContribution(input: {
  kind: PendingContribution['kind'];
  decision: 'approve' | 'reject';
  id?: string | null;
  placeId?: string | null;
  userId?: string | null;
  key?: string | null;
  reason?: ModerationReason;
}): Promise<void> {
  const { error } = await requireSupabase().rpc('moderate_contribution_with_reason', {
    p_reason: input.reason ?? 'rules',
    p_kind: input.kind,
    p_decision: input.decision,
    p_id: input.id ?? null,
    p_place_id: input.placeId ?? null,
    p_user_id: input.userId ?? null,
    p_key: input.key ?? null,
  });
  throwIf(error);
}

export async function updateDisplayName(userId: string, displayName: string): Promise<void> {
  const { error } = await requireSupabase()
    .from('profiles')
    .update({ display_name: displayName.trim() || null })
    .eq('id', userId);
  throwIf(error);
}

export async function getFavoriteIds(userId: string): Promise<Set<string>> {
  const { data, error } = await requireSupabase().from('favorites').select('place_id').eq('user_id', userId);
  throwIf(error);
  return new Set((data ?? []).map((r) => r.place_id as string));
}

export async function getFavoritePlaces(userId: string): Promise<Place[]> {
  const { data, error } = await requireSupabase()
    .from('favorites')
    .select('created_at, place:places(*)')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  throwIf(error);
  return (data ?? [])
    .map((r) => r.place as unknown as Place | null)
    .filter((p): p is Place => Boolean(p) && p!.status === 'published');
}

/** Saved place ids, most recently saved first. */
export async function getFavoriteIdsOrdered(userId: string): Promise<string[]> {
  const { data, error } = await requireSupabase()
    .from('favorites')
    .select('place_id')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  throwIf(error);
  return (data ?? []).map((r) => r.place_id as string);
}

type PlaceCardRow = Omit<PlaceCard, 'city' | 'cover_preview_url' | 'cover_full_url'> & {
  city_slug: string | null;
  city_name: string | null;
  cover_preview_path: string | null;
  cover_full_path: string | null;
};

/** List cards for these places, in the same order; unpublished places are left out. */
export async function getPlaceCards(ids: string[]): Promise<PlaceCard[]> {
  if (ids.length === 0) return [];
  const sb = requireSupabase();
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 100) chunks.push(ids.slice(i, i + 100));
  const results = await Promise.all(chunks.map((chunk) => sb.rpc('get_place_cards', { p_place_ids: chunk })));
  const rows: PlaceCardRow[] = [];
  for (const { data, error } of results) {
    throwIf(error);
    rows.push(...((data ?? []) as PlaceCardRow[]));
  }
  const signed = await signedPhotoUrls(rows.map((r) => r.cover_full_path).filter((p): p is string => Boolean(p)));
  return rows.map(({ city_slug, city_name, cover_preview_path, cover_full_path, ...r }) => ({
    ...r,
    work_score: Number(r.work_score),
    download_median_mbps: r.download_median_mbps === null ? null : Number(r.download_median_mbps),
    city: city_slug && city_name ? { slug: city_slug, name: city_name } : null,
    cover_preview_url: cover_preview_path ? previewUrl(cover_preview_path) : null,
    cover_full_url: cover_full_path ? (signed.get(cover_full_path) ?? null) : null,
  }));
}

export async function setFavorite(userId: string, placeId: string, on: boolean): Promise<void> {
  const sb = requireSupabase();
  if (on) {
    const { error } = await sb.from('favorites').upsert({ user_id: userId, place_id: placeId });
    throwIf(error);
  } else {
    const { error } = await sb.from('favorites').delete().eq('user_id', userId).eq('place_id', placeId);
    throwIf(error);
  }
}

// ---------------------------------------------------------------------------
// Personal keys for the MCP server (supabase/functions/mcp)
// ---------------------------------------------------------------------------

export interface McpKey {
  id: string;
  name: string;
  /** Last four characters of the key. */
  hint: string;
  created_at: string;
  last_used_at: string | null;
}

export async function getMcpKeys(): Promise<McpKey[]> {
  const { data, error } = await requireSupabase()
    .from('mcp_keys')
    .select('id, name, hint, created_at, last_used_at')
    .order('created_at', { ascending: false });
  throwIf(error);
  return (data ?? []) as McpKey[];
}

/** Returns the key itself; only its hash is stored, so it cannot be read again. */
export async function createMcpKey(name: string): Promise<string> {
  const { data, error } = await requireSupabase().rpc('create_mcp_key', { p_name: name });
  throwIf(error);
  return data as string;
}

export async function deleteMcpKey(id: string): Promise<void> {
  const { error } = await requireSupabase().from('mcp_keys').delete().eq('id', id);
  throwIf(error);
}

// ---------------------------------------------------------------------------
// Collections: public lists of places (/collections/<slug>)
// ---------------------------------------------------------------------------

export function collectionHref(slug: string) {
  return `/collections/${slug}` as const;
}

/** Turns the database's collection errors into copy members can act on. */
function collectionError(error: { message: string } | null): void {
  if (!error) return;
  if (error.message.includes('too_many_collections')) throw new Error(strings.collections.tooMany);
  if (error.message.includes('collection_full')) throw new Error(strings.collections.full);
  if (error.message.includes('rate_limited')) throw new Error(strings.collections.rateLimited);
  throwIf(error);
}

export async function getCollection(slug: string): Promise<Collection | null> {
  const { data, error } = await requireSupabase().rpc('get_collection', { p_slug: slug });
  throwIf(error);
  type Row = Omit<Collection, 'places'> & { places: (Omit<CollectionPlace, 'cover_full_url'> & { cover_full_path?: string | null })[] };
  const row = data as Row | null;
  if (!row) return null;
  const signed = await signedPhotoUrls(row.places.map((p) => p.cover_full_path).filter((p): p is string => Boolean(p)));
  return {
    ...row,
    places: row.places.map(({ cover_full_path, ...p }) => ({
      ...p,
      cover_full_url: cover_full_path ? (signed.get(cover_full_path) ?? null) : null,
      photos: p.photos ?? [],
    })),
  };
}

export async function getMyCollectionsForPlace(placeId: string): Promise<CollectionChoice[]> {
  const { data, error } = await requireSupabase().rpc('get_my_collections_for_place', { p_place: placeId });
  throwIf(error);
  return (data ?? []) as CollectionChoice[];
}

export async function createCollection(
  userId: string,
  input: { title: string; description?: string | null },
): Promise<{ id: string; slug: string }> {
  const { data, error } = await requireSupabase()
    .from('collections')
    .insert({ user_id: userId, title: input.title.trim(), description: input.description?.trim() || null })
    .select('id, slug')
    .single();
  collectionError(error);
  collectionsChanged();
  return data as { id: string; slug: string };
}

export async function updateCollection(id: string, input: { title: string; description: string | null }): Promise<void> {
  const { error } = await requireSupabase()
    .from('collections')
    .update({ title: input.title.trim(), description: input.description?.trim() || null })
    .eq('id', id);
  collectionError(error);
  collectionsChanged();
}

export async function deleteCollection(id: string): Promise<void> {
  const { error } = await requireSupabase().from('collections').delete().eq('id', id);
  throwIf(error);
  collectionsChanged();
}

export async function setCollectionPlace(collectionId: string, placeId: string, on: boolean): Promise<void> {
  const sb = requireSupabase();
  if (on) {
    const { error } = await sb
      .from('collection_places')
      .upsert({ collection_id: collectionId, place_id: placeId }, { onConflict: 'collection_id,place_id', ignoreDuplicates: true });
    collectionError(error);
  } else {
    const { error } = await sb.from('collection_places').delete().eq('collection_id', collectionId).eq('place_id', placeId);
    throwIf(error);
  }
  collectionsChanged();
}

export async function setCollectionPlaceNote(collectionId: string, placeId: string, note: string): Promise<void> {
  const { error } = await requireSupabase()
    .from('collection_places')
    .update({ note: note.trim() || null })
    .eq('collection_id', collectionId)
    .eq('place_id', placeId);
  throwIf(error);
}

/** `source` only sticks on the first save; the database keeps the original on later edits. */
export async function upsertReview(userId: string, placeId: string, input: ReviewInput, source?: ReviewSource): Promise<void> {
  const body = input.body.trim();
  const { error } = await requireSupabase()
    .from('reviews')
    .upsert(
      {
        user_id: userId,
        place_id: placeId,
        rating: input.rating,
        body: body || null,
        wifi_rating: input.wifi_rating,
        power_rating: input.power_rating,
        quiet_rating: input.quiet_rating,
        comfort_rating: input.comfort_rating,
        value_rating: input.value_rating,
        staff_rating: input.staff_rating,
        welcome_rating: input.welcome_rating,
        calls_ok: input.calls_ok,
        rights_accepted_at: new Date().toISOString(),
        terms_version: TERMS_VERSION,
        source: source ?? null,
      },
      { onConflict: 'place_id,user_id' },
    );
  throwIf(error);
}

/**
 * Saves only the stars of the user's review, so a text still being typed on the form is never sent.
 * Creates the review when there is none yet (needs an overall rating).
 */
export async function saveReviewStars(userId: string, placeId: string, stars: ReviewStars, source: ReviewSource): Promise<void> {
  const mine = await getMyReview(userId, placeId);
  if (!mine) {
    await upsertReview(userId, placeId, { ...stars, body: '', calls_ok: null }, source);
    return;
  }
  // Text and calls go along as last saved: a pending edit copies every field, so leaving them out would
  // swap an edit still waiting for its check back to the live text.
  const { error } = await requireSupabase()
    .from('reviews')
    .update({
      ...pickStars(stars),
      body: mine.body.trim() || null,
      calls_ok: mine.calls_ok,
      rights_accepted_at: new Date().toISOString(),
      terms_version: TERMS_VERSION,
    })
    .eq('user_id', userId)
    .eq('place_id', placeId);
  throwIf(error);
}

export async function getMyReview(userId: string, placeId: string): Promise<(ReviewInput & { id: string }) | null> {
  const { data, error } = await requireSupabase()
    .from('reviews')
    .select(
      'id, rating, body, wifi_rating, power_rating, quiet_rating, comfort_rating, value_rating, staff_rating, welcome_rating, calls_ok, edit_status, pending_rating, pending_body, pending_wifi_rating, pending_power_rating, pending_quiet_rating, pending_comfort_rating, pending_value_rating, pending_staff_rating, pending_welcome_rating, pending_calls_ok',
    )
    .eq('user_id', userId)
    .eq('place_id', placeId)
    .maybeSingle();
  throwIf(error);
  if (!data) return null;
  const row = data as ReviewInput & {
    id: string;
    edit_status: string | null;
    pending_rating: number | null;
    pending_body: string | null;
    pending_wifi_rating: number | null;
    pending_power_rating: number | null;
    pending_quiet_rating: number | null;
    pending_comfort_rating: number | null;
    pending_value_rating: number | null;
    pending_staff_rating: number | null;
    pending_welcome_rating: number | null;
    pending_calls_ok: boolean | null;
  };
  const pending = row.edit_status === 'pending' && row.pending_rating != null;
  return {
    id: row.id,
    rating: pending ? row.pending_rating! : row.rating,
    body: (pending ? row.pending_body : row.body) ?? '',
    wifi_rating: pending ? row.pending_wifi_rating : row.wifi_rating,
    power_rating: pending ? row.pending_power_rating : row.power_rating,
    quiet_rating: pending ? row.pending_quiet_rating : row.quiet_rating,
    comfort_rating: pending ? row.pending_comfort_rating : row.comfort_rating,
    value_rating: pending ? row.pending_value_rating : row.value_rating,
    staff_rating: pending ? row.pending_staff_rating : row.staff_rating,
    welcome_rating: pending ? row.pending_welcome_rating : row.welcome_rating,
    calls_ok: pending ? row.pending_calls_ok : row.calls_ok,
  };
}

export async function getMyFacts(userId: string, placeId: string): Promise<FactInput> {
  const { data, error } = await requireSupabase()
    .from('place_facts')
    .select('key, value, pending_value, status, pending_delete')
    .eq('user_id', userId)
    .eq('place_id', placeId);
  throwIf(error);
  const facts: FactInput = {};
  for (const row of (data ?? []) as {
    key: string;
    value: unknown;
    pending_value: unknown | null;
    pending_delete: boolean;
  }[]) {
    if (row.pending_delete) continue;
    facts[row.key as keyof FactInput] = (row.pending_value ?? row.value) as FactInput[keyof FactInput];
  }
  return facts;
}

/** Sets one of the user's facts for a place, or removes it with `null`; the other facts stay. */
export async function savePlaceFact(placeId: string, key: FactKey, value: FactValue | null): Promise<void> {
  const { error } = await requireSupabase().rpc('save_place_fact', { p_place_id: placeId, p_key: key, p_value: value });
  throwIf(error);
}

/** Members delete their own offers, admins any. */
export async function deleteOffer(offerId: string): Promise<void> {
  const { error } = await requireSupabase().from('place_offers').delete().eq('id', offerId);
  throwIf(error);
}

export async function updateProfile(
  userId: string,
  patch: {
    display_name?: string | null;
    home_city_id?: string | null;
    city_ids?: string[];
    avatar_path?: string | null;
    onboarded_at?: string | null;
    email_nudges?: boolean;
    bio?: string | null;
    relationship_status?: RelationshipStatus | null;
    links?: ProfileLinks;
  },
): Promise<void> {
  const { error } = await requireSupabase().from('profiles').update(patch).eq('id', userId);
  throwIf(error);
}

/** Email types a member can turn off one by one; 'all' is off while every email is paused. */
export type EmailPreferenceKind = 'all' | 'new_follower' | 'trip_invite' | 'review_invite' | 'review_live' | 'visit_prompt' | 'impact_digest';

export async function getEmailPreferences(): Promise<Record<EmailPreferenceKind, boolean>> {
  const { data, error } = await requireSupabase().rpc('get_email_preferences');
  throwIf(error);
  const prefs: Record<EmailPreferenceKind, boolean> = {
    all: true,
    new_follower: true,
    trip_invite: true,
    review_invite: true,
    review_live: true,
    visit_prompt: false,
    impact_digest: false,
  };
  for (const row of (data ?? []) as { kind: EmailPreferenceKind; enabled: boolean }[]) prefs[row.kind] = Boolean(row.enabled);
  return prefs;
}

export async function setEmailPreference(kind: EmailPreferenceKind, enabled: boolean): Promise<void> {
  const { error } = await requireSupabase().rpc('set_email_preference', { p_kind: kind, p_enabled: enabled });
  throwIf(error);
}

export async function deleteReview(userId: string, placeId: string): Promise<void> {
  const { error } = await requireSupabase().from('reviews').delete().eq('user_id', userId).eq('place_id', placeId);
  throwIf(error);
}

export async function getMyReviews(userId: string): Promise<(PlaceReview & { place: Place })[]> {
  const { data, error } = await requireSupabase()
    .from('reviews')
    .select('*, place:places(*)')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false });
  throwIf(error);
  return (data ?? []) as unknown as (PlaceReview & { place: Place })[];
}

/**
 * Places the user contributed to: `'reviewed'` for a review, `'photos'` for a review plus photos
 * (not rejected), `'photoOnly'` for photos without a review yet.
 */
export async function getMyReviewedPlaces(userId: string): Promise<Map<string, MyPlaceContribution>> {
  const sb = requireSupabase();
  const [reviews, photos] = await Promise.all([
    sb.from('reviews').select('place_id').eq('user_id', userId),
    sb.from('place_photos').select('place_id').eq('uploaded_by', userId).neq('status', 'rejected'),
  ]);
  throwIf(reviews.error);
  throwIf(photos.error);
  const withPhotos = new Set((photos.data ?? []).map((r) => r.place_id as string));
  const result = new Map<string, MyPlaceContribution>();
  for (const r of reviews.data ?? []) {
    const placeId = r.place_id as string;
    result.set(placeId, withPhotos.has(placeId) ? 'photos' : 'reviewed');
  }
  for (const placeId of withPhotos) {
    if (!result.has(placeId)) result.set(placeId, 'photoOnly');
  }
  return result;
}

export async function createSuggestion(input: {
  userId: string;
  cityId: string | null;
  cityText: string | null;
  name: string;
  category: PlaceCategory;
  address: string | null;
  website: string | null;
  notes: string | null;
  position: { lat: number; lng: number; accuracy: number | null } | null;
  details: SuggestionDetails;
}): Promise<{ suggestionId: string; placeId: string | null; placeSlug: string | null }> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('place_suggestions')
    .insert({
      user_id: input.userId,
      city_id: input.cityId,
      city_text: input.cityText,
      name: input.name.trim(),
      category: input.category,
      address: input.address,
      website: input.website,
      notes: input.notes,
      lat: input.position?.lat ?? null,
      lng: input.position?.lng ?? null,
      location_accuracy_m: input.position?.accuracy ?? null,
      details: input.details,
    })
    .select('id')
    .single();
  throwIf(error);
  const suggestionId = data!.id as string;
  const { data: row, error: rowError } = await sb
    .from('place_suggestions')
    .select('place_id')
    .eq('id', suggestionId)
    .single();
  throwIf(rowError);
  if (!row?.place_id) return { suggestionId, placeId: null, placeSlug: null };
  const { data: place, error: placeError } = await sb.from('places').select('slug').eq('id', row.place_id).maybeSingle();
  throwIf(placeError);
  return { suggestionId, placeId: row.place_id as string, placeSlug: (place?.slug as string | undefined) ?? null };
}

/** The Cosurfing city within 60 km of a GPS position, if there is one. */
export async function nearestCityForPoint(lat: number, lng: number): Promise<{ id: string; label: string } | null> {
  const { data, error } = await requireSupabase().rpc('nearest_city_for_point', { p_lat: lat, p_lng: lng });
  throwIf(error);
  const row = (data as { id: string; name: string; country_name: string }[] | null)?.[0];
  return row ? { id: row.id, label: `${row.name}, ${row.country_name}` } : null;
}

export async function createReport(
  userId: string,
  placeId: string,
  body: string,
  kind: PlaceReport['kind'] = 'other',
  reason: PlaceReport['reason'] = null,
  position: LatLng | null = null,
): Promise<void> {
  const { error } = await requireSupabase()
    .from('place_reports')
    .insert({
      user_id: userId,
      place_id: placeId,
      body: body.trim(),
      kind,
      ...(kind === 'no_work' ? { reason } : {}),
      ...(kind === 'location' && position ? { lat: position.lat, lng: position.lng } : {}),
    });
  if (error?.code === '23505') return;
  throwIf(error);
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export async function adminSearchPlaces(input: {
  q: string;
  status: PlaceStatus | 'all';
  /** Only places whose opening hours text needs a person to look at it. */
  hoursReview?: boolean;
  limit?: number;
}): Promise<Page<Place & { city: Pick<City, 'id' | 'name' | 'slug'> }>> {
  let query = requireSupabase()
    .from('places')
    .select('*, city:cities(id, name, slug)', { count: 'exact' })
    .order('updated_at', { ascending: false })
    .limit(input.limit ?? 50);
  const term = input.q.trim().replace(/[%_,()]/g, '');
  if (term) query = query.ilike('name', `%${term}%`);
  if (input.status !== 'all') query = query.eq('status', input.status);
  if (input.hoursReview) query = query.eq('hours_status', 'needs_review');
  const { data, error, count } = await query;
  throwIf(error);
  return { items: (data ?? []) as (Place & { city: Pick<City, 'id' | 'name' | 'slug'> })[], total: count ?? 0 };
}

export async function adminCountExamplePlaces(): Promise<number> {
  const { count, error } = await requireSupabase()
    .from('places')
    .select('id', { count: 'exact', head: true })
    .eq('is_example', true);
  throwIf(error);
  return count ?? 0;
}

export async function adminGetPlace(id: string): Promise<Place | null> {
  const { data, error } = await requireSupabase().from('places').select('*').eq('id', id).maybeSingle();
  throwIf(error);
  return (data as Place | null) ?? null;
}

export const PLACE_INPUT_FIELDS = [
  'city_id',
  'slug',
  'name',
  'name_local',
  'category',
  'status',
  'description',
  'address',
  'lat',
  'lng',
  'website',
  'phone',
  'opening_hours',
  'hours',
  'hours_source',
  'hours_status',
  'laptop_hours',
  'laptop_source',
  'no_work_reason',
  'price_level',
  'day_pass_price_cents',
  'wifi',
  'internet_fee',
  'power_outlets',
  'focus',
  'calls',
  'outdoor_seating',
  'wheelchair',
  'laptop_rules',
  'last_verified_at',
  'is_example',
  'locked_fields',
  'season',
  'season_note',
  'non_guest_work',
  'non_guest_note',
  'min_stay',
  'access',
  'access_note',
  'address_unconfirmed',
  'retreats_only',
] as const;

/** Fields an admin can edit. Scores, counters and crawler state are maintained by the database. */
export type PlaceInput = Pick<Place, (typeof PLACE_INPUT_FIELDS)[number]>;

export function toPlaceInput(place: Place): PlaceInput {
  const out = {} as Record<string, unknown>;
  for (const k of PLACE_INPUT_FIELDS) out[k] = place[k];
  return out as PlaceInput;
}

/** `skip` leaves columns as they are on update (e.g. hours the database derives itself). */
export async function adminSavePlace(id: string | null, input: PlaceInput, skip: readonly (keyof PlaceInput)[] = []): Promise<string> {
  const sb = requireSupabase();
  if (id) {
    const patch: Partial<PlaceInput> = { ...input };
    for (const k of skip) delete patch[k];
    const { error } = await sb.from('places').update(patch).eq('id', id);
    throwIf(error);
    return id;
  }
  const { data, error } = await sb.from('places').insert(input).select('id').single();
  throwIf(error);
  return data!.id as string;
}

export async function adminDeletePlace(id: string): Promise<void> {
  const { error } = await requireSupabase().from('places').delete().eq('id', id);
  throwIf(error);
}

export async function adminDeleteExamplePlaces(): Promise<number> {
  const { data, error } = await requireSupabase().from('places').delete().eq('is_example', true).select('id');
  throwIf(error);
  return data?.length ?? 0;
}

export async function adminGetPhotoRows(placeId: string) {
  const { data, error } = await requireSupabase()
    .from('place_photos')
    .select('*')
    .eq('place_id', placeId)
    .order('sort_order');
  throwIf(error);
  return (data ?? []) as { id: string; place_id: string; sort_order: number; full_path: string; preview_path: string }[];
}

export async function adminGetSuggestions(): Promise<
  (PlaceSuggestion & { city: City | null; place: { id: string; slug: string } | null })[]
> {
  const { data, error } = await requireSupabase()
    .from('place_suggestions')
    .select('*, city:cities(*), place:places(id, slug)')
    .order('created_at', { ascending: false });
  throwIf(error);
  return (data ?? []) as (PlaceSuggestion & { city: City | null; place: { id: string; slug: string } | null })[];
}

export async function adminGetSuggestionCityText(id: string): Promise<string | null> {
  const { data, error } = await requireSupabase().from('place_suggestions').select('city_text').eq('id', id).maybeSingle();
  throwIf(error);
  return (data as { city_text: string | null } | null)?.city_text ?? null;
}

export async function adminSetSuggestionCity(id: string, cityId: string): Promise<void> {
  const { error } = await requireSupabase().from('place_suggestions').update({ city_id: cityId }).eq('id', id);
  throwIf(error);
}

export async function adminSetSuggestionStatus(id: string, status: 'rejected' | 'pending'): Promise<void> {
  const { error } = await requireSupabase().from('place_suggestions').update({ status }).eq('id', id);
  throwIf(error);
}

export async function adminApproveSuggestion(id: string, slug: string, lat: number, lng: number): Promise<string> {
  const { data, error } = await requireSupabase().rpc('approve_suggestion', {
    p_id: id,
    p_slug: slug,
    p_lat: lat,
    p_lng: lng,
  });
  throwIf(error);
  return data as string;
}

export async function adminGetReports(): Promise<(PlaceReport & { place: Place | null })[]> {
  const { data, error } = await requireSupabase()
    .from('place_reports')
    .select('*, place:places(*)')
    .order('created_at', { ascending: false });
  throwIf(error);
  return (data ?? []) as (PlaceReport & { place: Place | null })[];
}

/** Moves the place's pin to where a "pin on the map" correction put it, locks it, and resolves the correction. */
export async function adminApplyReportPin(report: Pick<PlaceReport, 'id' | 'place_id'> & LatLng): Promise<void> {
  const sb = requireSupabase();
  const { data: place, error: placeError } = await sb.from('places').select('locked_fields').eq('id', report.place_id).single();
  throwIf(placeError);
  const locked = [...new Set([...((place?.locked_fields as string[] | null) ?? []), 'lat', 'lng'])];
  const { error } = await sb
    .from('places')
    .update({ lat: report.lat, lng: report.lng, locked_fields: locked })
    .eq('id', report.place_id);
  throwIf(error);
  const { error: statusError } = await sb.from('place_reports').update({ status: 'resolved' }).eq('id', report.id);
  throwIf(statusError);
}

export interface PendingPhoto {
  id: string;
  place_id: string;
  full_path: string;
  preview_path: string;
  video_path: string | null;
  created_at: string;
  rights_accepted_at: string | null;
  place: Pick<Place, 'id' | 'name' | 'slug'> | null;
  uploader: { display_name: string | null } | null;
}

export async function adminGetPendingPhotos(): Promise<PendingPhoto[]> {
  const { data, error } = await requireSupabase()
    .from('place_photos')
    .select('id, place_id, full_path, preview_path, video_path, created_at, rights_accepted_at, place:places(id, name, slug), uploader:profiles(display_name)')
    .eq('status', 'pending')
    .order('created_at', { ascending: true })
    .limit(100);
  throwIf(error);
  return (data ?? []) as unknown as PendingPhoto[];
}

export async function adminApprovePhoto(id: string): Promise<void> {
  const { error } = await requireSupabase().rpc('approve_place_photo', { p_photo_id: id });
  throwIf(error);
}

export interface PendingCityCover {
  id: string;
  city_id: string;
  full_path: string;
  thumb_path: string;
  created_at: string;
  city: Pick<City, 'id' | 'name' | 'slug' | 'country_name' | 'cover_thumb_url'> | null;
  uploader: { display_name: string | null } | null;
}

export async function adminGetPendingCityCovers(): Promise<PendingCityCover[]> {
  const { data, error } = await requireSupabase()
    .from('city_cover_submissions')
    .select('id, city_id, full_path, thumb_path, created_at, city:cities(id, name, slug, country_name, cover_thumb_url), uploader:profiles(display_name)')
    .eq('status', 'pending')
    .order('created_at', { ascending: true })
    .limit(100);
  throwIf(error);
  return (data ?? []) as unknown as PendingCityCover[];
}

export async function approveCityCover(submission: { id: string; full_path: string; thumb_path: string }): Promise<void> {
  const { error } = await requireSupabase().rpc('approve_city_cover', {
    p_submission_id: submission.id,
    p_cover_url: cityCoverFileUrl(submission.full_path),
    p_thumb_url: cityCoverFileUrl(submission.thumb_path),
  });
  throwIf(error);
}

/** Rejected covers are deleted together with their files. */
export async function rejectCityCover(submission: { id: string; full_path: string; thumb_path: string }): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.from('city_cover_submissions').delete().eq('id', submission.id);
  throwIf(error);
  await sb.storage.from(CITY_COVER_BUCKET).remove([submission.full_path, submission.thumb_path]);
}

export type PlaceFlagReport = Pick<PlaceReport, 'id' | 'kind' | 'reason' | 'body' | 'created_at'>;

export type PlaceToVerify = Place & {
  city: Pick<City, 'id' | 'name' | 'slug'> | null;
  reports: PlaceFlagReport[];
};

const FLAG_KINDS: PlaceReportKind[] = ['closed', 'no_work'];

/** Places with open closed / can't-work reports, plus places hidden for review. Oldest report first. */
export async function adminGetPlacesToVerify(): Promise<PlaceToVerify[]> {
  const sb = requireSupabase();
  const [flags, hidden] = await Promise.all([
    sb
      .from('place_reports')
      .select('id, kind, reason, body, created_at, place:places!inner(*, city:cities(id, name, slug))')
      .in('kind', FLAG_KINDS)
      .eq('status', 'open')
      .order('created_at')
      .limit(500),
    sb
      .from('places')
      .select('*, city:cities(id, name, slug), reports:place_reports(id, kind, reason, body, created_at)')
      .eq('status', 'needs_review')
      .in('reports.kind', FLAG_KINDS)
      .eq('reports.status', 'open')
      .limit(200),
  ]);
  throwIf(flags.error);
  throwIf(hidden.error);
  const byId = new Map<string, PlaceToVerify>();
  for (const { place, ...report } of (flags.data ?? []) as unknown as (PlaceFlagReport & { place: Omit<PlaceToVerify, 'reports'> })[]) {
    const entry = byId.get(place.id) ?? { ...place, reports: [] };
    entry.reports.push(report);
    byId.set(place.id, entry);
  }
  for (const p of (hidden.data ?? []) as PlaceToVerify[]) if (!byId.has(p.id)) byId.set(p.id, p);
  const firstReport = (p: PlaceToVerify) => p.reports.reduce((min, r) => (r.created_at < min ? r.created_at : min), p.updated_at);
  return [...byId.values()].sort((a, b) => firstReport(a).localeCompare(firstReport(b)));
}

export type OutreachStage = 'to_contact' | 'emailed' | 'replied' | 'confirmed' | 'no_response';

export const OUTREACH_STAGES: OutreachStage[] = ['to_contact', 'emailed', 'replied', 'confirmed', 'no_response'];

export interface OutreachPlace {
  id: string;
  slug: string;
  name: string;
  address: string | null;
  website: string | null;
  city: { name: string } | null;
  stage: OutreachStage;
}

export interface OutreachPage {
  /** Places per stage among those matching the search, regardless of the stage filter. */
  counts: Partial<Record<OutreachStage, number>>;
  items: OutreachPlace[];
}

// Published places with their outreach stage. A place without a row has not been contacted yet.
export async function adminGetOutreach(opts: {
  stage: OutreachStage | null;
  search: string;
  offset: number;
  limit: number;
}): Promise<OutreachPage> {
  const { data, error } = await requireSupabase().rpc('admin_outreach', {
    p_stage: opts.stage,
    p_search: opts.search || null,
    p_limit: opts.limit,
    p_offset: opts.offset,
  });
  throwIf(error);
  return data as OutreachPage;
}

export async function adminSetOutreachStage(placeId: string, stage: OutreachStage): Promise<void> {
  const { error } = await requireSupabase().from('place_outreach').upsert({ place_id: placeId, stage }, { onConflict: 'place_id' });
  throwIf(error);
}

export type AdminTaskCategory = 'needs_desktop' | 'manual';

export interface AdminTask {
  id: string;
  category: AdminTaskCategory;
  title: string;
  description: string | null;
  prompt: string;
  status: 'open' | 'done';
  created_at: string;
  completed_at: string | null;
  copied_at: string | null;
}

export async function adminGetTasks(): Promise<AdminTask[]> {
  const { data, error } = await requireSupabase()
    .from('admin_tasks')
    .select('id, category, title, description, prompt, status, created_at, completed_at, copied_at')
    .order('created_at', { ascending: false })
    .limit(200);
  throwIf(error);
  return (data ?? []) as AdminTask[];
}

export async function adminSetTaskStatus(id: string, status: AdminTask['status']): Promise<void> {
  const { error } = await requireSupabase()
    .from('admin_tasks')
    .update({ status, completed_at: status === 'done' ? new Date().toISOString() : null })
    .eq('id', id);
  throwIf(error);
}

export type PlaceChangeKind = 'review' | 'fact' | 'photo' | 'menu' | 'hours' | 'offer' | 'suggestion';

export interface PlaceChangeTask {
  id: string;
  place_id: string;
  place_name: string;
  place_slug: string;
  place_website: string | null;
  city_name: string | null;
  user_id: string;
  author_name: string;
  author_avatar_path: string | null;
  author_email: string | null;
  status: 'open' | 'done';
  kind_counts: Partial<Record<PlaceChangeKind, number>>;
  fact_keys: string[];
  thanked_at: string | null;
  reached_out_at: string | null;
  created_at: string;
  last_change_at: string;
  completed_at: string | null;
  previous_count: number;
  previous_reached_out_at: string | null;
}

export async function adminGetPlaceChangeTasks(): Promise<PlaceChangeTask[]> {
  const { data, error } = await requireSupabase().rpc('admin_get_place_change_tasks');
  throwIf(error);
  return (data ?? []) as PlaceChangeTask[];
}

export async function adminUpdatePlaceChangeTask(
  id: string,
  patch: Partial<Pick<PlaceChangeTask, 'status' | 'thanked_at' | 'reached_out_at'>>,
): Promise<void> {
  const { error } = await requireSupabase().from('place_change_tasks').update(patch).eq('id', id);
  throwIf(error);
}

export async function adminMarkTaskCopied(id: string, copiedAt: string): Promise<void> {
  const { error } = await requireSupabase().from('admin_tasks').update({ copied_at: copiedAt }).eq('id', id);
  throwIf(error);
}

export type PlaceReviewDecision = 'exists' | 'closed' | 'work_ok' | 'no_work';

export async function adminReviewPlace(
  placeId: string,
  decision: PlaceReviewDecision,
  website?: string,
  reason?: NoWorkReason,
): Promise<void> {
  const { error } = await requireSupabase().rpc('review_place', {
    p_place_id: placeId,
    p_decision: decision,
    p_website: website?.trim() || null,
    p_reason: reason ?? null,
  });
  throwIf(error);
}

export async function adminSetReportStatus(id: string, status: 'open' | 'resolved'): Promise<void> {
  const { error } = await requireSupabase().from('place_reports').update({ status }).eq('id', id);
  throwIf(error);
}

export interface AdminReview {
  id: string;
  place_id: string;
  user_id: string;
  rating: number;
  body: string;
  status: 'visible' | 'hidden';
  created_at: string;
  place: Place | null;
}

export async function adminGetReviews(): Promise<AdminReview[]> {
  const { data, error } = await requireSupabase()
    .from('reviews')
    .select('*, place:places(*)')
    .order('created_at', { ascending: false })
    .limit(200);
  throwIf(error);
  return (data ?? []) as AdminReview[];
}

export async function adminSetReviewStatus(id: string, status: 'visible' | 'hidden', reason: ModerationReason = 'rules'): Promise<void> {
  const { error } = await requireSupabase().rpc('admin_set_review_status', { p_id: id, p_status: status, p_reason: reason });
  throwIf(error);
}

export async function submitContentReport(input: {
  targetType: ReportTargetType;
  targetId: string;
  reason: ContentReportReason;
  body: string;
  email?: string | null;
}): Promise<void> {
  const { error } = await requireSupabase().rpc('submit_content_report', {
    p_target_type: input.targetType,
    p_target_id: input.targetId,
    p_reason: input.reason,
    p_body: input.body.trim(),
    p_email: input.email?.trim() || null,
  });
  throwIf(error);
}

export async function adminGetContentReports(): Promise<ContentReport[]> {
  const { data, error } = await requireSupabase().rpc('admin_get_content_reports');
  throwIf(error);
  return (data ?? []) as ContentReport[];
}

export async function adminDecideContentReport(id: string, decision: 'remove' | 'keep', reason: ModerationReason, note?: string): Promise<void> {
  const { error } = await requireSupabase().rpc('admin_decide_content_report', {
    p_report_id: id,
    p_decision: decision,
    p_reason: reason,
    p_note: note?.trim() || null,
  });
  throwIf(error);
}

export async function adminSearchCities(q: string, limit = 60): Promise<City[]> {
  let query = requireSupabase().from('cities').select('*');
  const term = q.trim();
  if (term) query = query.ilike('name', `%${term.replace(/[%_]/g, '')}%`);
  const { data, error } = await query.order('population', { ascending: false, nullsFirst: false }).limit(limit);
  throwIf(error);
  return (data ?? []) as City[];
}

export async function adminGetCrawlOverview(): Promise<{ status: string; count: number }[]> {
  const sb = requireSupabase();
  const statuses = ['pending', 'running', 'done', 'failed'] as const;
  const results = await Promise.all(
    statuses.map((s) => sb.from('cities').select('id', { count: 'exact', head: true }).eq('crawl_status', s)),
  );
  return statuses.map((status, i) => {
    throwIf(results[i]!.error);
    return { status, count: results[i]!.count ?? 0 };
  });
}

export async function adminRequeueCity(cityId: string): Promise<void> {
  const { error } = await requireSupabase().rpc('admin_requeue_city', { p_city_id: cityId });
  throwIf(error);
}

export async function adminRequeueEnrich(cityId: string): Promise<number> {
  const { data, error } = await requireSupabase().rpc('admin_requeue_enrich', { p_city_id: cityId });
  throwIf(error);
  return Number(data ?? 0);
}

export interface AdminSpeedTest {
  id: string;
  place_id: string;
  user_id: string;
  download_mbps: number;
  upload_mbps: number | null;
  ping_ms: number | null;
  on_site: boolean;
  distance_m: number | null;
  lat: number | null;
  lng: number | null;
  accuracy_m: number | null;
  network_type: NetworkType;
  verification: SpeedTestVerification | null;
  ip_hash: string | null;
  note: string | null;
  kind: SpeedTestKind;
  carrier: string | null;
  status: 'visible' | 'hidden';
  created_at: string;
  place: Pick<Place, 'id' | 'name' | 'slug'> | null;
}

export async function adminGetSpeedTests(): Promise<AdminSpeedTest[]> {
  const { data, error } = await requireSupabase()
    .from('speed_tests')
    .select('*, place:places(id, name, slug)')
    .order('created_at', { ascending: false })
    .limit(200);
  throwIf(error);
  return (data ?? []) as AdminSpeedTest[];
}

export async function adminSetSpeedTestStatus(id: string, status: 'visible' | 'hidden'): Promise<void> {
  const { error } = await requireSupabase().from('speed_tests').update({ status }).eq('id', id);
  throwIf(error);
}

export async function adminSetCityStatus(id: string, status: 'active' | 'waitlist'): Promise<void> {
  const { error } = await requireSupabase().from('cities').update({ status }).eq('id', id);
  throwIf(error);
}

export async function adminUpdatePhotoOrder(ids: string[]): Promise<void> {
  const sb = requireSupabase();
  await Promise.all(
    ids.map((id, index) => sb.from('place_photos').update({ sort_order: index }).eq('id', id).then(({ error }) => throwIf(error))),
  );
}

// ---------------------------------------------------------------------------
// Venue owners
// ---------------------------------------------------------------------------

export interface OwnedPlace {
  id: string;
  slug: string;
  name: string;
  category: PlaceCategory;
  status: PlaceStatus;
  city_name: string | null;
}

export type OwnerInviteState = 'valid' | 'accepted' | 'used' | 'expired';

export interface OwnerInviteInfo {
  place_id: string;
  place_name: string;
  place_slug: string;
  city_name: string | null;
  state: OwnerInviteState;
}

/** Fields owners may change; the database rejects anything else. */
export const OWNER_FIELDS = [
  'description',
  'website',
  'phone',
  'access',
  'access_note',
  'day_pass_price_cents',
  'wifi',
  'power_outlets',
  'calls',
  'laptop_rules',
  'hours',
  'laptop_hours',
  'non_guest_work',
  'non_guest_note',
  'season',
  'season_note',
  'min_stay',
] as const satisfies readonly (keyof Place)[];

export type OwnerPatch = Partial<Pick<Place, (typeof OWNER_FIELDS)[number]>>;

export interface OwnerPhoto {
  id: string;
  sort_order: number;
  preview_path: string;
  full_path: string;
  own: boolean;
  /** Set for videos; full_path / preview_path are then the poster frame. */
  video_path: string | null;
}

export async function getMyOwnedPlaces(): Promise<OwnedPlace[]> {
  const { data, error } = await requireSupabase().rpc('get_my_owned_places');
  throwIf(error);
  return (data ?? []) as OwnedPlace[];
}

export async function getOwnerInvite(token: string): Promise<OwnerInviteInfo | null> {
  const { data, error } = await requireSupabase().rpc('get_place_owner_invite', { p_token: token });
  throwIf(error);
  return ((data ?? []) as OwnerInviteInfo[])[0] ?? null;
}

export async function acceptOwnerInvite(token: string): Promise<string> {
  const { data, error } = await requireSupabase().rpc('accept_place_owner_invite', { p_token: token });
  throwIf(error);
  return data as string;
}

export async function ownerGetPlace(id: string): Promise<(Place & { city: City | null }) | null> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('owner_get_place', { p_place_id: id });
  throwIf(error);
  const place = ((data ?? []) as Place[])[0];
  if (!place) return null;
  const { data: city } = await sb.from('cities').select('*').eq('id', place.city_id).maybeSingle();
  return { ...place, city: (city as City | null) ?? null };
}

export async function ownerUpdatePlace(id: string, patch: OwnerPatch): Promise<void> {
  const { error } = await requireSupabase().rpc('owner_update_place', { p_place_id: id, p_patch: patch });
  throwIf(error);
}

export async function ownerGetPhotos(placeId: string): Promise<OwnerPhoto[]> {
  const { data, error } = await requireSupabase().rpc('owner_get_place_photos', { p_place_id: placeId });
  throwIf(error);
  return (data ?? []) as OwnerPhoto[];
}

export async function ownerHidePhoto(photoId: string): Promise<void> {
  const { error } = await requireSupabase().rpc('owner_hide_place_photo', { p_photo_id: photoId });
  throwIf(error);
}

export async function ownerReorderPhotos(placeId: string, ids: string[]): Promise<void> {
  const { error } = await requireSupabase().rpc('owner_reorder_place_photos', { p_place_id: placeId, p_ids: ids });
  throwIf(error);
}

export type VenueOfferInput = Pick<VenueOffer, 'title' | 'description' | 'price_cents' | 'currency' | 'price_unit' | 'booking_url'>;

export async function getVenueOffers(placeId: string): Promise<VenueOffer[]> {
  const { data, error } = await requireSupabase()
    .from('place_venue_offers')
    .select('id, place_id, title, description, price_cents, currency, price_unit, booking_url, sort_order')
    .eq('place_id', placeId)
    .order('sort_order')
    .order('created_at');
  throwIf(error);
  return (data ?? []) as VenueOffer[];
}

export async function saveVenueOffer(placeId: string, id: string | null, input: VenueOfferInput, sortOrder: number): Promise<void> {
  const sb = requireSupabase();
  const { error } = id
    ? await sb.from('place_venue_offers').update(input).eq('id', id)
    : await sb.from('place_venue_offers').insert({ ...input, place_id: placeId, sort_order: sortOrder });
  throwIf(error);
}

export async function deleteVenueOffer(id: string): Promise<void> {
  const { error } = await requireSupabase().from('place_venue_offers').delete().eq('id', id);
  throwIf(error);
}

export async function reorderVenueOffers(ids: string[]): Promise<void> {
  const sb = requireSupabase();
  await Promise.all(
    ids.map((id, index) => sb.from('place_venue_offers').update({ sort_order: index }).eq('id', id).then(({ error }) => throwIf(error))),
  );
}

export interface AdminPlaceOwner {
  place_id: string;
  place_name: string;
  place_slug: string;
  user_id: string;
  email: string | null;
  display_name: string | null;
  created_at: string;
}

export interface AdminOwnerInvite {
  id: string;
  place_id: string;
  token: string;
  sent_to: string | null;
  created_at: string;
  expires_at: string;
  accepted_at: string | null;
}

export interface AdminOwnerChange {
  id: string;
  place_id: string;
  place_name: string;
  place_slug: string;
  email: string | null;
  changes: Record<string, { from: unknown; to: unknown }>;
  created_at: string;
}

export async function adminGetPlaceOwners(placeId?: string): Promise<AdminPlaceOwner[]> {
  const { data, error } = await requireSupabase().rpc('admin_get_place_owners', { p_place_id: placeId ?? null });
  throwIf(error);
  return (data ?? []) as AdminPlaceOwner[];
}

export interface AdminLocalGuide {
  user_id: string;
  email: string | null;
  display_name: string | null;
  points: number;
  points_pending: number;
  manual: boolean;
  since: string;
}

export async function adminGetLocalGuides(): Promise<AdminLocalGuide[]> {
  const { data, error } = await requireSupabase().rpc('admin_get_local_guides');
  throwIf(error);
  return (data ?? []) as AdminLocalGuide[];
}

export interface AdminMember {
  user_id: string;
  email: string | null;
  display_name: string | null;
  avatar_path: string | null;
  city_name: string | null;
  joined_at: string;
  last_sign_in_at: string | null;
  points: number;
  points_pending: number;
  reviews: number;
  photos: number;
  guide: 'manual' | 'earned' | null;
  guide_since: string | null;
  guide_revoked: boolean;
  welcome_status: 'sent' | 'queued' | 'failed' | null;
  welcome_at: string | null;
  welcome_error: string | null;
}

export async function adminGetMembers(limit = 200): Promise<AdminMember[]> {
  const { data, error } = await requireSupabase().rpc('admin_get_members', { p_limit: limit });
  throwIf(error);
  return (data ?? []) as AdminMember[];
}

export async function adminSetLocalGuide(userId: string, message: string): Promise<void> {
  const { error } = await requireSupabase().rpc('admin_set_local_guide', { p_user: userId, p_message: message });
  throwIf(error);
}

export async function adminRemoveLocalGuide(userId: string): Promise<void> {
  const { error } = await requireSupabase().rpc('admin_remove_local_guide', { p_user: userId });
  throwIf(error);
}

export async function adminRemovePlaceOwner(placeId: string, userId: string): Promise<void> {
  const { error } = await requireSupabase().from('place_owners').delete().eq('place_id', placeId).eq('user_id', userId);
  throwIf(error);
}

export async function adminGetOwnerInvites(placeId: string): Promise<AdminOwnerInvite[]> {
  const { data, error } = await requireSupabase()
    .from('place_owner_invites')
    .select('id, place_id, token, sent_to, created_at, expires_at, accepted_at')
    .eq('place_id', placeId)
    .order('created_at', { ascending: false });
  throwIf(error);
  return (data ?? []) as AdminOwnerInvite[];
}

export async function adminGetAllOwnerInvites(): Promise<(AdminOwnerInvite & { place: { name: string; slug: string } | null })[]> {
  const { data, error } = await requireSupabase()
    .from('place_owner_invites')
    .select('id, place_id, token, sent_to, created_at, expires_at, accepted_at, place:places(name, slug)')
    .order('created_at', { ascending: false })
    .limit(200);
  throwIf(error);
  return (data ?? []) as unknown as (AdminOwnerInvite & { place: { name: string; slug: string } | null })[];
}

export async function adminCreateOwnerInvite(placeId: string, sentTo: string | null): Promise<AdminOwnerInvite> {
  const { data, error } = await requireSupabase()
    .from('place_owner_invites')
    .insert({ place_id: placeId, sent_to: sentTo?.trim() || null })
    .select('id, place_id, token, sent_to, created_at, expires_at, accepted_at')
    .single();
  throwIf(error);
  return data as AdminOwnerInvite;
}

export async function adminDeleteOwnerInvite(id: string): Promise<void> {
  const { error } = await requireSupabase().from('place_owner_invites').delete().eq('id', id);
  throwIf(error);
}

export async function adminGetOwnerChanges(limit = 50): Promise<AdminOwnerChange[]> {
  const { data, error } = await requireSupabase().rpc('admin_get_owner_changes', { p_limit: limit });
  throwIf(error);
  return (data ?? []) as AdminOwnerChange[];
}

export interface WaitlistCitySummary {
  city: City;
  verified: number;
  pending: number;
  left: number;
  failedEmails: number;
}

export async function adminGetWaitlistSummary(): Promise<WaitlistCitySummary[]> {
  const sb = requireSupabase();
  const [citiesRes, entriesRes] = await Promise.all([
    sb.from('cities').select('*').order('name'),
    sb.from('city_waitlist_entries').select('city_id, status, ambassador_email_status'),
  ]);
  throwIf(citiesRes.error);
  throwIf(entriesRes.error);
  const byCity = new Map<string, WaitlistCitySummary>();
  for (const city of (citiesRes.data ?? []) as City[]) {
    byCity.set(city.id, { city, verified: 0, pending: 0, left: 0, failedEmails: 0 });
  }
  for (const e of (entriesRes.data ?? []) as { city_id: string; status: string; ambassador_email_status: string }[]) {
    const s = byCity.get(e.city_id);
    if (!s) continue;
    if (e.status === 'verified') s.verified += 1;
    else if (e.status === 'pending') s.pending += 1;
    else if (e.status === 'left') s.left += 1;
    if (e.ambassador_email_status === 'failed') s.failedEmails += 1;
  }
  return [...byCity.values()].sort((a, b) => b.verified - a.verified || a.city.name.localeCompare(b.city.name));
}

export async function adminGetWaitlistEntries(cityId: string): Promise<WaitlistEntry[]> {
  const { data, error } = await requireSupabase()
    .from('city_waitlist_entries')
    .select(
      'id, city_id, email, first_name, status, verified_at, ambassador_email_status, ambassador_email_error, ambassador_email_sent_at, created_at',
    )
    .eq('city_id', cityId)
    .order('created_at', { ascending: false });
  throwIf(error);
  return (data ?? []) as WaitlistEntry[];
}

export interface ReviewMetrics {
  days: number;
  reviewers: number;
  repeat_reviewers: number;
  reviews: number;
  nudges_opt_in: number;
  by_source: { source: string; count: number }[];
  emails: { kind: string; sent: number; reviews: number }[];
}

export async function adminGetReviewMetrics(days = 30): Promise<ReviewMetrics> {
  const { data, error } = await requireSupabase().rpc('admin_review_metrics', { p_days: days });
  throwIf(error);
  return data as ReviewMetrics;
}

export async function adminGetCounts(): Promise<{
  suggestions: number;
  reports: number;
  drafts: number;
  toVerify: number;
  pendingPhotos: number;
  pendingCityCovers: number;
  contributions: number;
  outreachOpen: number;
  openTasks: number;
  openChanges: number;
  openChecks: number;
}> {
  const sb = requireSupabase();
  const [s, r, cr, d, v, f, p, cc, c, pub, done, t, ch, pc] = await Promise.all([
    sb.from('place_suggestions').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
    sb.from('place_reports').select('id', { count: 'exact', head: true }).eq('status', 'open').not('kind', 'in', `(${FLAG_KINDS.join(',')})`),
    sb.from('content_reports').select('id', { count: 'exact', head: true }).eq('status', 'open'),
    sb.from('places').select('id', { count: 'exact', head: true }).eq('status', 'draft'),
    sb.from('places').select('id', { count: 'exact', head: true }).eq('status', 'needs_review'),
    sb
      .from('place_reports')
      .select('place_id, place:places!inner(status)')
      .in('kind', FLAG_KINDS)
      .eq('status', 'open')
      .neq('place.status', 'needs_review')
      .limit(1000),
    sb.from('place_photos').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
    sb.from('city_cover_submissions').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
    sb.rpc('pending_contribution_count'),
    sb.from('places').select('id', { count: 'exact', head: true }).eq('status', 'published'),
    sb.from('place_outreach').select('place_id, place:places!inner(status)', { count: 'exact', head: true }).eq('stage', 'confirmed').eq('place.status', 'published'),
    sb.from('admin_tasks').select('id', { count: 'exact', head: true }).eq('status', 'open'),
    sb.from('place_change_tasks').select('id', { count: 'exact', head: true }).eq('status', 'open'),
    sb.rpc('admin_place_check_open_count'),
  ]);
  for (const res of [s, r, cr, d, v, f, p, cc, pub, done, t, ch]) throwIf(res.error);
  throwIf(c.error);
  throwIf(pc.error);
  return {
    suggestions: s.count ?? 0,
    reports: (r.count ?? 0) + (cr.count ?? 0),
    drafts: d.count ?? 0,
    toVerify: (v.count ?? 0) + new Set((f.data ?? []).map((x) => x.place_id)).size,
    pendingPhotos: p.count ?? 0,
    pendingCityCovers: cc.count ?? 0,
    contributions: Number(c.data ?? 0),
    outreachOpen: Math.max(0, (pub.count ?? 0) - (done.count ?? 0)),
    openTasks: t.count ?? 0,
    openChanges: ch.count ?? 0,
    openChecks: Number(pc.data ?? 0),
  };
}

export type PlaceCheckChangeState = 'applied' | 'open' | 'accepted' | 'dismissed' | 'undone';

export interface PlaceCheckChange {
  field: string;
  from: string | null;
  to: string;
  kind: 'fill' | 'correct';
  auto: boolean;
  confidence: 'high' | 'medium' | 'low';
  sources: string[];
  urls: string[];
  state: PlaceCheckChangeState;
}

export interface PlaceCheck {
  id: string;
  place_id: string;
  place_name: string;
  place_slug: string;
  place_status: string;
  city_name: string | null;
  reason: 'new' | 'admin';
  status: 'pending' | 'running' | 'done' | 'failed';
  due_at: string;
  checked_at: string | null;
  attempts: number;
  error: string | null;
  summary: string | null;
  found_status: 'open' | 'temporarily_closed' | 'permanently_closed' | 'unknown' | null;
  changes: PlaceCheckChange[];
  confirmed: string[];
  evidence: {
    osm_match?: string | null;
    osm_candidates?: number;
    osm_error?: string;
    google_maps?: { uri: string; title: string }[] | 'unavailable';
    web?: { uri: string; title: string }[];
    read?: string[];
  } | null;
  model: string | null;
  open_count: number;
}

export async function adminGetPlaceChecks(): Promise<PlaceCheck[]> {
  const { data, error } = await requireSupabase().rpc('admin_get_place_checks', { p_limit: 150 });
  throwIf(error);
  return (data ?? []) as PlaceCheck[];
}

export async function adminDecidePlaceCheckChange(checkId: string, index: number, decision: 'accept' | 'dismiss' | 'undo'): Promise<PlaceCheckChangeState> {
  const { data, error } = await requireSupabase().rpc('admin_decide_place_check_change', { p_check: checkId, p_index: index, p_decision: decision });
  throwIf(error);
  return data as PlaceCheckChangeState;
}

export async function adminQueuePlaceCheck(placeId: string): Promise<void> {
  const { error } = await requireSupabase().rpc('admin_queue_place_check', { p_place: placeId });
  throwIf(error);
}

export async function adminDiscoveryOverview(): Promise<DiscoveryOverview> {
  const { data, error } = await requireSupabase().rpc('admin_discovery_overview');
  throwIf(error);
  return data as DiscoveryOverview;
}

export async function adminListDiscovery(status: DiscoveryStatus | null, category: PlaceCategory | 'campus' | null, limit = 50, offset = 0): Promise<DiscoveryCandidate[]> {
  const { data, error } = await requireSupabase().rpc('admin_list_discovery', {
    p_status: status,
    p_category: category,
    p_limit: limit,
    p_offset: offset,
  });
  throwIf(error);
  return (data ?? []) as DiscoveryCandidate[];
}

export async function adminDiscoveryDecide(id: string, action: 'approve' | 'reject' | 'requeue', note?: string): Promise<void> {
  const { error } = await requireSupabase().rpc('admin_discovery_decide', { p_id: id, p_action: action, p_note: note ?? null });
  throwIf(error);
}

/** Queues map tiles to scan: 'world' covers the globe, 'cities' only the Cosurfing cities. Returns the tiles added. */
export async function adminSeedDiscovery(category: 'active' | 'hotel' | 'campus', mode: 'world' | 'cities'): Promise<number> {
  const { data, error } = await requireSupabase().rpc('admin_seed_discovery', { p_category: category, p_mode: mode });
  throwIf(error);
  return (data ?? 0) as number;
}

export async function adminSetDiscoveryAutoPublish(on: boolean): Promise<void> {
  const { error } = await requireSupabase().rpc('admin_set_discovery_auto_publish', { p_on: on });
  throwIf(error);
}

// ---------------------------------------------------------------------------------------------
// Retreats (time-limited events on the map)

const RETREAT_PLACE_COLUMNS = 'id, slug, name, category, lat, lng, retreats_only';
const RETREAT_COLUMNS = `id, slug, place_id, name, organizer, organizer_id, organizer_ref:retreat_organizers(id, slug, name), description, location_name, lat, lng, starts_on, ends_on, url, source_url, price_note, published, created_at, place:places(${RETREAT_PLACE_COLUMNS})`;

export interface OrganizerPlace {
  id: string;
  slug: string;
  name: string;
  category: PlaceCategory;
  lat: number;
  lng: number;
  address: string | null;
  rating_avg: number | null;
  review_count: number;
  city_name: string | null;
  season: SeasonValue | null;
}

/** Published retreats that have not ended on the viewer's calendar day `today` (YYYY-MM-DD). */
export async function getCurrentRetreats(today: string): Promise<Retreat[]> {
  const { data, error } = await requireSupabase()
    .from('retreats')
    .select(RETREAT_COLUMNS)
    .eq('published', true)
    .gte('ends_on', today)
    .order('starts_on')
    .limit(1000);
  throwIf(error);
  return (data ?? []) as unknown as Retreat[];
}

/** Published places that only open for retreats; they stay on the map between retreats. */
export async function getRetreatsOnlyPlaces(): Promise<RetreatPlace[]> {
  const { data, error } = await requireSupabase()
    .from('places')
    .select(RETREAT_PLACE_COLUMNS)
    .eq('retreats_only', true)
    .eq('status', 'published')
    .limit(1000);
  throwIf(error);
  return (data ?? []) as RetreatPlace[];
}

/** Retreats at one place that have not ended yet, soonest first. */
export async function getPlaceRetreats(placeId: string, today: string): Promise<Retreat[]> {
  const { data, error } = await requireSupabase()
    .from('retreats')
    .select(RETREAT_COLUMNS)
    .eq('place_id', placeId)
    .eq('published', true)
    .gte('ends_on', today)
    .order('starts_on')
    .limit(50);
  throwIf(error);
  return (data ?? []) as unknown as Retreat[];
}

/** A published place by slug, for linking a retreat to it. */
export async function adminFindRetreatPlace(slug: string): Promise<RetreatPlace | null> {
  const { data, error } = await requireSupabase().from('places').select(RETREAT_PLACE_COLUMNS).eq('slug', slug).maybeSingle();
  throwIf(error);
  return (data as RetreatPlace | null) ?? null;
}

export async function adminSetRetreatsOnly(placeId: string, on: boolean): Promise<void> {
  const { error } = await requireSupabase().from('places').update({ retreats_only: on }).eq('id', placeId);
  throwIf(error);
}

/** A published retreat, past ones included (admins also get unpublished ones). */
export async function getRetreatBySlug(slug: string): Promise<Retreat | null> {
  const { data, error } = await requireSupabase().from('retreats').select(RETREAT_COLUMNS).eq('slug', slug).maybeSingle();
  throwIf(error);
  return (data ?? null) as Retreat | null;
}

/**
 * Visible reviews plus the caller's own, of this pop-up and every other edition at its place;
 * texts and names stay hidden from visitors without an account.
 */
export async function getRetreatReviews(retreatId: string): Promise<RetreatReview[]> {
  const { data, error } = await requireSupabase().rpc('get_retreat_reviews', { p_retreat_id: retreatId });
  throwIf(error);
  return (data ?? []) as RetreatReview[];
}

/** Reviews of every pop-up held at a place, past editions included. */
export async function getPlaceRetreatReviews(placeId: string): Promise<RetreatReview[]> {
  const { data, error } = await requireSupabase().rpc('get_place_retreat_reviews', { p_place_id: placeId });
  throwIf(error);
  return (data ?? []) as RetreatReview[];
}

/** Average and count of visible pop-up reviews per place; places without any are left out. */
export async function getPlaceRetreatRatings(placeIds: string[]): Promise<Map<string, { rating_avg: number; review_count: number }>> {
  const out = new Map<string, { rating_avg: number; review_count: number }>();
  if (placeIds.length === 0) return out;
  const { data, error } = await requireSupabase().rpc('get_place_retreat_ratings', { p_place_ids: placeIds });
  throwIf(error);
  for (const row of (data ?? []) as { place_id: string; rating_avg: number | string; review_count: number }[]) {
    out.set(row.place_id, { rating_avg: Number(row.rating_avg), review_count: Number(row.review_count) });
  }
  return out;
}

export async function upsertRetreatReview(userId: string, retreatId: string, input: RetreatReviewInput): Promise<void> {
  const body = input.body.trim();
  const { error } = await requireSupabase()
    .from('retreat_reviews')
    .upsert(
      {
        retreat_id: retreatId,
        user_id: userId,
        attended: input.attended,
        rating: input.rating,
        body: body || null,
        community_rating: input.community_rating,
        organization_rating: input.organization_rating,
        workspace_rating: input.workspace_rating,
        accommodation_rating: input.accommodation_rating,
        value_rating: input.value_rating,
        rights_accepted_at: new Date().toISOString(),
        terms_version: TERMS_VERSION,
      },
      { onConflict: 'retreat_id,user_id' },
    );
  throwIf(error);
}

export async function deleteRetreatReview(id: string): Promise<void> {
  const { error } = await requireSupabase().from('retreat_reviews').delete().eq('id', id);
  throwIf(error);
}

export async function getRetreatDetails(retreatId: string): Promise<RetreatDetailEntry[]> {
  const { data, error } = await requireSupabase().rpc('get_retreat_details', { p_retreat_id: retreatId });
  throwIf(error);
  return (data ?? []) as RetreatDetailEntry[];
}

/** Replaces the caller's details for the retreat; keys left out are removed. */
export async function saveRetreatDetails(retreatId: string, details: RetreatDetailValues): Promise<void> {
  const { error } = await requireSupabase().rpc('save_retreat_details', { p_retreat_id: retreatId, p_details: details });
  throwIf(error);
}

export interface AdminRetreatReview {
  id: string;
  retreat_id: string;
  retreat_name: string;
  retreat_slug: string;
  user_id: string;
  author_name: string;
  rating: number;
  attended: RetreatReview['attended'];
  body: string | null;
  status: RetreatReview['status'];
  created_at: string;
  updated_at: string;
}

/** Pending reviews first, then the newest. */
export async function adminGetRetreatReviews(): Promise<AdminRetreatReview[]> {
  const { data, error } = await requireSupabase().rpc('admin_get_retreat_reviews');
  throwIf(error);
  return (data ?? []) as AdminRetreatReview[];
}

export async function adminSetRetreatReviewStatus(id: string, status: 'visible' | 'hidden' | 'rejected'): Promise<void> {
  const { error } = await requireSupabase().from('retreat_reviews').update({ status }).eq('id', id);
  throwIf(error);
}

/** Every retreat, past ones included, newest start first. */
export async function adminGetRetreats(): Promise<Retreat[]> {
  const { data, error } = await requireSupabase().from('retreats').select(RETREAT_COLUMNS).order('starts_on', { ascending: false });
  throwIf(error);
  return (data ?? []) as unknown as Retreat[];
}

export async function getRetreatOrganizer(slug: string): Promise<RetreatOrganizer | null> {
  const { data, error } = await requireSupabase()
    .from('retreat_organizers')
    .select('id, slug, name, website, description, email, phone, address, instagram, facebook, linkedin, logo_url')
    .eq('slug', slug)
    .maybeSingle();
  throwIf(error);
  return (data ?? null) as RetreatOrganizer | null;
}

/** An organizer's retreats that have not ended on the viewer's day `today`, soonest first. */
export async function getOrganizerRetreats(organizerId: string, today: string): Promise<Retreat[]> {
  const { data, error } = await requireSupabase()
    .from('retreats')
    .select(RETREAT_COLUMNS)
    .eq('organizer_id', organizerId)
    .eq('published', true)
    .gte('ends_on', today)
    .order('starts_on');
  throwIf(error);
  return (data ?? []) as unknown as Retreat[];
}

/** An organizer's published retreats that ended before the viewer's day `today`, latest first. */
export async function getOrganizerPastRetreats(organizerId: string, today: string): Promise<Retreat[]> {
  const { data, error } = await requireSupabase()
    .from('retreats')
    .select(RETREAT_COLUMNS)
    .eq('organizer_id', organizerId)
    .eq('published', true)
    .lt('ends_on', today)
    .order('starts_on', { ascending: false })
    .limit(50);
  throwIf(error);
  return (data ?? []) as unknown as Retreat[];
}

/** Average and count of visible reviews per pop-up of an organizer; pop-ups without any are left out. */
export async function getOrganizerRetreatRatings(organizerId: string): Promise<PopUpRating[]> {
  const { data, error } = await requireSupabase().rpc('get_organizer_retreat_ratings', { p_organizer_id: organizerId });
  throwIf(error);
  return ((data ?? []) as { retreat_id: string; place_id: string | null; rating_avg: number | string; review_count: number }[]).map((r) => ({
    ...r,
    rating_avg: Number(r.rating_avg),
    review_count: Number(r.review_count),
  }));
}

/**
 * Places (colivings) the organizer runs. Their rating combines the place reviews with the reviews
 * of every pop-up held there.
 */
export async function getOrganizerPlaces(organizerId: string): Promise<OrganizerPlace[]> {
  const { data, error } = await requireSupabase()
    .from('retreat_organizer_places')
    .select('place:places(id, slug, name, category, season, status, lat, lng, address, rating_avg, review_count, city:cities(name))')
    .eq('organizer_id', organizerId);
  throwIf(error);
  type Row = Omit<OrganizerPlace, 'city_name'> & { status: string; city: { name: string } | null };
  const rows = (data ?? []) as unknown as { place: Row | null }[];
  const places = rows.map((r) => r.place).filter((p): p is Row => p !== null && p.status === 'published');
  const popUps = await getPlaceRetreatRatings(places.map((p) => p.id));
  return places
    .map(({ status: _status, city, ...p }) => {
      const own = { rating_avg: p.rating_avg === null ? null : Number(p.rating_avg), review_count: p.review_count };
      const popUp = popUps.get(p.id);
      const combined = popUp ? combineRatings(own, popUp) : null;
      return {
        ...p,
        rating_avg: combined?.rating_avg ?? own.rating_avg,
        review_count: combined?.review_count ?? own.review_count,
        city_name: city?.name ?? null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

type PlaceOrganizerRef = RetreatOrganizerRef & Pick<RetreatOrganizer, 'logo_url'>;

/** Organizers that run a place, with how many published places each of them runs. */
export async function getPlaceOrganizers(placeId: string): Promise<(PlaceOrganizerRef & { place_count: number })[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('retreat_organizer_places')
    .select('organizer:retreat_organizers(id, slug, name, logo_url)')
    .eq('place_id', placeId);
  throwIf(error);
  const organizers = ((data ?? []) as unknown as { organizer: PlaceOrganizerRef | null }[])
    .map((r) => r.organizer)
    .filter((o): o is PlaceOrganizerRef => o !== null);
  if (organizers.length === 0) return [];
  const { data: links, error: linksError } = await sb
    .from('retreat_organizer_places')
    .select('organizer_id, place:places!inner(status)')
    .in(
      'organizer_id',
      organizers.map((o) => o.id),
    )
    .eq('place.status', 'published');
  throwIf(linksError);
  const counts = new Map<string, number>();
  for (const l of (links ?? []) as { organizer_id: string }[]) counts.set(l.organizer_id, (counts.get(l.organizer_id) ?? 0) + 1);
  return organizers.map((o) => ({ ...o, place_count: counts.get(o.id) ?? 0 }));
}

/** Finds the organizer by name (case-insensitive) or creates it. */
export async function adminEnsureOrganizer(name: string): Promise<string> {
  const sb = requireSupabase();
  const trimmed = name.trim();
  const { data: found, error } = await sb.from('retreat_organizers').select('id').ilike('name', trimmed.replace(/[\\%_]/g, '\\$&')).maybeSingle();
  throwIf(error);
  if (found) return (found as { id: string }).id;
  const { data, error: insertError } = await sb
    .from('retreat_organizers')
    .insert({ name: trimmed, slug: organizerSlug(trimmed) || 'organizer' })
    .select('id')
    .single();
  throwIf(insertError);
  return (data as { id: string }).id;
}

export async function adminSaveRetreat(id: string | null, input: RetreatInput): Promise<void> {
  const sb = requireSupabase();
  const { error } = id ? await sb.from('retreats').update(input).eq('id', id) : await sb.from('retreats').insert(input);
  throwIf(error);
}

export async function adminDeleteRetreat(id: string): Promise<void> {
  const { error } = await requireSupabase().from('retreats').delete().eq('id', id);
  throwIf(error);
}

// ---------------------------------------------------------------------------
// Check-ins: who has been, is or will be at a place or a pop-up
// ---------------------------------------------------------------------------

export type CheckInTarget = { placeId: string } | { retreatId: string };

function targetColumns(target: CheckInTarget): { place_id: string | null; retreat_id: string | null } {
  return 'placeId' in target ? { place_id: target.placeId, retreat_id: null } : { place_id: null, retreat_id: target.retreatId };
}

export async function getCheckIns(target: CheckInTarget): Promise<CheckIn[]> {
  const cols = targetColumns(target);
  const { data, error } = await requireSupabase().rpc('get_check_ins', { p_place_id: cols.place_id, p_retreat_id: cols.retreat_id });
  throwIf(error);
  return (data ?? []) as CheckIn[];
}

export async function saveCheckIn(userId: string, target: CheckInTarget, input: CheckInInput, id?: string | null): Promise<void> {
  const sb = requireSupabase();
  const row = { starts_on: input.starts_on.trim(), ends_on: input.ends_on.trim(), note: input.note.trim() || null };
  const { error } = id
    ? await sb.from('check_ins').update(row).eq('id', id)
    : await sb.from('check_ins').insert({ ...row, ...targetColumns(target), user_id: userId });
  throwIf(error);
}

export async function deleteCheckIn(id: string): Promise<void> {
  const { error } = await requireSupabase().from('check_ins').delete().eq('id', id);
  throwIf(error);
}

export async function getProfileCheckIns(userId: string): Promise<ProfileCheckIn[]> {
  const { data, error } = await requireSupabase().rpc('get_profile_check_ins', { p_user: userId });
  throwIf(error);
  return (data ?? []) as ProfileCheckIn[];
}

export const POINTS_HISTORY_PAGE = 50;

/** The signed-in member's points, newest first. */
export async function getPointsHistory(offset = 0, limit = POINTS_HISTORY_PAGE): Promise<PointsHistoryEntry[]> {
  const { data, error } = await requireSupabase().rpc('get_points_history', { p_limit: limit, p_offset: offset });
  throwIf(error);
  return (data ?? []) as PointsHistoryEntry[];
}

/** The signed-in member's points per kind of contribution, largest first. */
export async function getPointsBreakdown(): Promise<PointsBreakdownEntry[]> {
  const { data, error } = await requireSupabase().rpc('get_points_breakdown');
  throwIf(error);
  return (data ?? []) as PointsBreakdownEntry[];
}
