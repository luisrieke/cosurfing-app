import type { HoursFlag, HoursSource, HoursStatus, LaptopHours, LaptopSource, WeeklyHours } from './hours';

export type CityStatus = 'active' | 'waitlist';
export type PlaceCategory = 'coworking' | 'cafe' | 'library' | 'coliving' | 'active' | 'hotel';
/** Kind of library: a university or college library, or a study space on a campus. Null for public libraries and other categories. */
export type PlaceSubtype = 'academic_library' | 'study_space';

/** What the signed-in user left at a place: photos only, a review, or a review plus photos. */
export type MyPlaceContribution = 'photoOnly' | 'reviewed' | 'photos';
export type SeasonValue = 'year_round' | 'seasonal' | 'unknown';
export type PlaceStatus = 'draft' | 'published' | 'needs_review' | 'archived';
export type PlaceReviewReason = 'website_parked' | 'website_dead' | 'reported_closed';
export type WifiValue = 'yes' | 'no' | 'unknown';
export type WifiCommunityValue = 'yes' | 'unreliable' | 'no';
export type PowerValue = 'plenty' | 'some' | 'none' | 'unknown';
export type FocusValue = 'great' | 'okay' | 'poor' | 'unknown';
export type CallsValue = 'yes' | 'limited' | 'no' | 'unknown';
export type InternetFeeValue = 'no' | 'signup' | 'customers' | 'yes' | 'unknown';
export type YesNoUnknown = 'yes' | 'no' | 'unknown';
/** How easy it is to get in: for everyone, after registering, or members only. */
export type PlaceAccess = 'open' | 'registration' | 'on_request' | 'application' | 'members' | 'unknown';
export type Continent = 'AF' | 'AS' | 'EU' | 'NA' | 'SA' | 'OC' | 'AN';
export type CrawlStatus = 'pending' | 'running' | 'done' | 'failed';
export type WebCrawlStatus = 'pending' | 'running' | 'done' | 'failed' | 'blocked' | 'skipped' | 'parked' | 'dead';

export interface City {
  id: string;
  slug: string;
  name: string;
  country_code: string;
  country_name: string;
  lat: number;
  lng: number;
  zoom: number;
  status: CityStatus;
  created_at: string;
  geonames_id: number | null;
  population: number | null;
  continent: Continent | null;
  region: string | null;
  timezone: string | null;
  is_hotspot: boolean;
  cover_url: string | null;
  cover_thumb_url: string | null;
  cover_attribution: string | null;
  cover_source_url: string | null;
  crawl_status: CrawlStatus;
  crawled_at: string | null;
  crawl_error: string | null;
  crawl_radius_km: number;
  place_count: number;
  coworking_count: number;
  cafe_count: number;
  library_count: number;
  /** Not part of place_count: colivings are listed on their own tab. */
  coliving_count: number;
  /** Climbing and bouldering gyms (and other sports venues) with a place to work. */
  active_count: number;
  /** Hotels and hostels whose lobby or common areas welcome laptop work. */
  hotel_count: number;
  review_count: number;
  speed_test_count: number;
  median_download_mbps: number | null;
  top_score: number | null;
  city_score: number | null;
}

/** One fact read from the venue's own website, with the sentence it came from. */
export interface WebFact<T = unknown> {
  value: T;
  snippet: string | null;
  url: string;
}

export interface WebFacts {
  day_pass?: WebFact<DayPassValue>;
  week_pass?: WebFact<DayPassValue>;
  month_pass?: WebFact<DayPassValue>;
  advertised_mbps?: WebFact<number>;
  phone_booths?: WebFact<true>;
  meeting_rooms?: WebFact<true>;
  /** Price of one hour in a meeting room. */
  meeting_room_hour?: WebFact<{ amount: number; currency: string }>;
  open_24_7?: WebFact<true>;
  wifi_mentioned?: WebFact<true>;
  laptops?: WebFact<'welcome' | 'not_allowed'>;
  opening_hours?: WebFact<string>;
  price_range?: WebFact<string>;
  description?: WebFact<string>;
  _checked?: WebFact<string>;
}

/** Hard facts members can add or correct (see place_facts). */
export type FactKey =
  | 'access'
  | 'open_24_7'
  | 'meeting_rooms'
  | 'meeting_room_hour'
  | 'meeting_room_details'
  | 'phone_booths'
  | 'wifi'
  | 'laptops'
  | 'opening_hours'
  | 'laptop_hours'
  | 'price_range'
  | 'day_pass'
  | 'week_pass'
  | 'month_pass'
  | 'internet_fee'
  | 'power_outlets'
  | 'focus'
  | 'calls'
  | 'outdoor_seating'
  | 'wheelchair';

/** A pass price. For day_pass an amount of 0 means access is free and no day pass is needed. */
export interface DayPassValue {
  amount: number;
  currency: string;
  /** Optional comment, e.g. which desk the price is for. */
  note?: string;
}

/**
 * Booleans for yes/no facts (wifi also 'unreliable'), 1–4 for price_range, 'welcome' | 'not_allowed'
 * for laptops, a weekly schedule for opening_hours (free text from older app versions), a weekly
 * laptop policy for laptop_hours, and the place column values for internet_fee, power_outlets, focus,
 * calls and wheelchair (outdoor_seating is a boolean).
 */
export type FactValue = boolean | number | string | DayPassValue | WeeklyHours | LaptopHours;

export type FactInput = Partial<Record<FactKey, FactValue>>;

/** Row of `get_place_facts`. */
export interface PlaceFactEntry {
  key: FactKey;
  value: FactValue;
  pending_value: FactValue | null;
  status: 'pending' | 'approved' | 'rejected';
  pending_delete: boolean;
  /** `null` for visitors without an account. */
  author_name: string | null;
  is_own: boolean;
  updated_at: string;
}

export type MenuKind = 'menu' | 'hours';

/** Row of `get_place_menus`: a member's photo of the menu, price list or opening hours sign. */
export interface PlaceMenu {
  id: string;
  path: string;
  kind: MenuKind;
  /** `null` for visitors without an account. */
  author_name: string | null;
  is_own: boolean;
  created_at: string;
  status: 'pending' | 'approved' | 'rejected';
}

export interface MenuPriceItem {
  section: string | null;
  name: string;
  price: number;
  note: string | null;
}

/** Row of `get_place_about`: the About text about the place, in both languages once `ready`. */
export interface PlaceAbout {
  status: 'ready' | 'pending' | 'unusable' | 'none';
  de: string | null;
  en: string | null;
}

/** Row of `place_menu_prices`: the prices read from one menu photo. */
export interface MenuPrices {
  menu_id: string;
  currency: string;
  items: MenuPriceItem[];
  read_at: string;
}

/** Row of `get_place_wifi_notes`; content and author are `null` for visitors without an account. */
export interface PlaceWifiNote {
  id: string;
  body: string | null;
  photo_path: string | null;
  /** Signed URL of the photo, filled in client-side for members. */
  photo_url: string | null;
  has_photo: boolean;
  is_locked: boolean;
  author_name: string | null;
  is_own: boolean;
  created_at: string;
}

export type OfferKind = 'deal' | 'referral';

/** Row of `get_place_offers`; link, code and author are `null` for visitors without an account. */
export interface PlaceOffer {
  id: string;
  kind: OfferKind;
  title: string;
  details: string | null;
  url: string | null;
  code: string | null;
  /** The offer has a link or code that is hidden until the visitor signs up. */
  is_locked: boolean;
  expires_on: string | null;
  author_name: string | null;
  is_own: boolean;
  created_at: string;
  status: 'pending' | 'approved' | 'rejected';
}

export type VenueOfferUnit = 'hour' | 'day' | 'week' | 'month' | 'night';

/** An offer from the venue itself (day pass, membership, stay …), managed by its owners. */
export interface VenueOffer {
  id: string;
  place_id: string;
  title: string;
  description: string | null;
  price_cents: number | null;
  currency: string;
  price_unit: VenueOfferUnit | null;
  booking_url: string | null;
  sort_order: number;
}

/** Each part is on a 0–10 scale; `score` is the weighted total (see compute_place_score). */
export interface ScoreBreakdown {
  score: number;
  reviews: number;
  wifi: number;
  facts: number;
  completeness: number;
  category: number;
}

export type PlaceContactField = 'phone' | 'email' | 'instagram' | 'facebook' | 'whatsapp' | 'tiktok';

/**
 * Contact details from OSM and the venue's website (place_contacts, signed-in users only).
 * instagram and tiktok are handles, whatsapp is digits only, facebook is a full URL.
 */
export type PlaceContacts = Record<PlaceContactField, string | null> & {
  place_id: string;
  sources: Partial<Record<PlaceContactField, { source: 'osm' | 'website' | 'listing' | 'admin'; url?: string }>>;
  updated_at: string;
};

export interface Place {
  id: string;
  city_id: string;
  slug: string;
  name: string;
  category: PlaceCategory;
  status: PlaceStatus;
  description: string | null;
  address: string | null;
  lat: number;
  lng: number;
  website: string | null;
  /** Original opening hours text (OSM, website or typed); the fallback when `hours` is unknown. */
  opening_hours: string | null;
  price_level: number | null;
  day_pass_price_cents: number | null;
  wifi: WifiValue;
  power_outlets: PowerValue;
  focus: FocusValue;
  calls: CallsValue;
  laptop_rules: string | null;
  /** Weekly schedule in the place's local time; null = unknown. See src/lib/hours.ts. */
  hours: WeeklyHours | null;
  hours_source: HoursSource | null;
  hours_status: HoursStatus | null;
  /** Why the text needs review (parser reason code). */
  hours_note: string | null;
  hours_flags: HoursFlag[];
  laptop_hours: LaptopHours | null;
  laptop_source: LaptopSource | null;
  /** At least two members reported that you cannot work here (see place_reports kind 'no_work'). */
  no_work_flag?: NoWorkReason | null;
  /** Confirmed reason when work is forbidden (laptop hours "none" every day from the venue or the team). */
  no_work_reason?: NoWorkReason | null;
  /** Members with an open "permanently closed / does not exist" report; the place page warns from 1. */
  closed_report_count?: number;
  last_verified_at: string | null;
  is_example: boolean;
  review_count: number;
  rating_avg: number | null;
  created_at: string;
  updated_at: string;
  /** discovery: found and verified by the discovery pipeline (get_place_evidence has its sources). */
  source: 'osm' | 'user' | 'admin' | 'discovery';
  osm_type: 'node' | 'way' | 'relation' | null;
  osm_id: number | null;
  osm_tags: Record<string, string> | null;
  osm_seen_at: string | null;
  name_local: string | null;
  phone: string | null;
  internet_fee: InternetFeeValue;
  outdoor_seating: YesNoUnknown;
  wheelchair: 'yes' | 'limited' | 'no' | 'unknown';
  web_facts: WebFacts;
  web_crawl_status: WebCrawlStatus;
  web_crawled_at: string | null;
  locked_fields: string[];
  review_reason: PlaceReviewReason | null;
  /** Website that was removed because it was parked or dead. */
  flagged_website: string | null;
  website_status: 'ok' | 'parked' | 'dead' | null;
  website_fail_count: number;
  download_median_mbps: number | null;
  upload_median_mbps: number | null;
  ping_median_ms: number | null;
  speed_test_count: number;
  last_speed_test_at: string | null;
  mobile_download_median_mbps: number | null;
  mobile_upload_median_mbps: number | null;
  mobile_ping_median_ms: number | null;
  mobile_speed_test_count: number;
  /** Combined member answer to the `wifi` fact; lowers the score when 'unreliable'. */
  wifi_community: WifiCommunityValue | null;
  text_review_count: number;
  work_score: number;
  score_breakdown: ScoreBreakdown | null;
  season: SeasonValue;
  season_note: string | null;
  /** Whether people who do not stay, climb or hold a membership there can work there (colivings, active spaces, hotels). */
  non_guest_work: YesNoUnknown;
  non_guest_note: string | null;
  min_stay: string | null;
  access: PlaceAccess;
  access_note: string | null;
  subtype: PlaceSubtype | null;
  /** The address comes from registers or press, not from the place itself: the page warns visitors. */
  address_unconfirmed: boolean;
  /** Only opens for retreats: grey on the map while no retreat is planned there soon. */
  retreats_only: boolean;
  /** Set when the address was derived from OSM around the pin; null when the place itself carries it. */
  address_source: 'osm_building' | 'osm_nearby' | null;
}

/** Row of `list_cities`. */
export interface CityListItem {
  id: string;
  slug: string;
  name: string;
  country_code: string;
  country_name: string;
  region: string | null;
  continent: Continent | null;
  population: number | null;
  is_hotspot: boolean;
  cover_url: string | null;
  cover_thumb_url: string | null;
  cover_attribution: string | null;
  crawl_status: CrawlStatus;
  place_count: number;
  coworking_count: number;
  cafe_count: number;
  library_count: number;
  review_count: number;
  speed_test_count: number;
  median_download_mbps: number | null;
  top_score: number | null;
  city_score: number | null;
  total_count: number;
  /** Set when a search found the city under another name (another language, an old spelling, a district): "Cologne" for Köln. */
  matched_name?: string | null;
}

export type CitySort = 'score' | 'name' | 'places' | 'wifi' | 'reviews' | 'population';
export type RankingSort = 'score' | 'rating' | 'wifi' | 'reviews' | 'name';

/** Row of `get_city_ranking`. */
export interface RankedPlace {
  id: string;
  slug: string;
  name: string;
  name_local: string | null;
  category: PlaceCategory;
  address: string | null;
  lat: number;
  lng: number;
  website: string | null;
  opening_hours: string | null;
  price_level: number | null;
  day_pass_price_cents: number | null;
  wifi: WifiValue;
  power_outlets: PowerValue;
  calls: CallsValue;
  focus: FocusValue;
  internet_fee: InternetFeeValue;
  outdoor_seating: YesNoUnknown;
  web_day_pass: WebFact<{ amount: number; currency: string }> | null;
  download_median_mbps: number | null;
  upload_median_mbps: number | null;
  speed_test_count: number;
  rating_avg: number | null;
  review_count: number;
  text_review_count: number;
  work_score: number;
  score_rank: number;
  cover_preview_url: string | null;
  cover_full_url: string | null;
  total_count: number;
  hours: WeeklyHours | null;
  hours_status: HoursStatus | null;
  laptop_hours: LaptopHours | null;
  laptop_source: LaptopSource | null;
}

/** Row of `get_global_ranking`: a ranked place with the city it is in. */
export interface GlobalRankedPlace extends RankedPlace {
  city_name: string;
  city_slug: string;
  country_name: string;
  city_timezone: string | null;
}

export interface RankingFilters {
  category: PlaceCategory | 'all';
  sort: RankingSort;
  wifi: boolean;
  power: boolean;
  calls: boolean;
  /** Open right now in the city's local time. */
  openNow: boolean;
  /** Open right now and laptops explicitly welcome now. */
  workNow: boolean;
  /** Only places with at least one visible review. */
  reviewed: boolean;
  q: string;
}

export const defaultRankingFilters: RankingFilters = {
  category: 'all',
  sort: 'score',
  wifi: false,
  power: false,
  calls: false,
  openNow: false,
  workNow: false,
  reviewed: false,
  q: '',
};

/** Detail averages; only readable with an account. */
export interface PlaceRatingStats {
  place_id: string;
  wifi_avg: number | null;
  power_avg: number | null;
  quiet_avg: number | null;
  comfort_avg: number | null;
  value_avg: number | null;
  staff_avg: number | null;
  welcome_avg: number | null;
  calls_ok_count: number;
  calls_answers: number;
}

export type NetworkType = 'wifi' | 'cellular' | 'unknown';

export type SpeedTestVerification = 'verified' | 'too_far' | 'low_accuracy' | 'no_location' | 'cellular';

/** What a test measured: the venue's Wi‑Fi or the member's own mobile data (hotspot). */
export type SpeedTestKind = 'wifi' | 'mobile';

export interface SpeedTest {
  id: string;
  download_mbps: number;
  upload_mbps: number | null;
  ping_ms: number | null;
  on_site: boolean;
  created_at: string;
  is_own: boolean;
  author_name: string | null;
  note: string | null;
  kind: SpeedTestKind;
  carrier: string | null;
}

export interface CityContributor {
  rank: number;
  user_id: string;
  display_name: string | null;
  avatar_path: string | null;
  points: number;
  points_pending: number;
  is_guide: boolean;
  city_reviews: number;
}

export interface PlaceToRate {
  id: string;
  slug: string;
  name: string;
  category: PlaceCategory;
  address: string | null;
  work_score: number;
  review_count: number;
}

export interface PlacePhoto {
  id: string;
  place_id: string;
  sort_order: number;
  preview_url: string;
  preview_path: string;
  full_path: string;
  full_url: string | null;
  /** Admin-only; null for everyone else. */
  stars: number | null;
  /** Videos only: the gallery shows the poster (full/preview) with a play button. */
  video_path: string | null;
  video_url: string | null;
}

export interface PlaceReview {
  id: string;
  place_id: string;
  user_id: string | null;
  rating: number;
  body: string | null;
  author_name: string | null;
  author_points: number | null;
  /** Set for signed-in viewers so the name can open a profile. */
  author_id: string | null;
  author_avatar_path: string | null;
  author_points_pending: number | null;
  author_is_guide: boolean;
  /** The author's edit of an already live review, visible to them and admins. */
  edit_status: 'pending' | 'rejected' | null;
  wifi_rating: number | null;
  power_rating: number | null;
  quiet_rating: number | null;
  comfort_rating: number | null;
  value_rating: number | null;
  staff_rating: number | null;
  welcome_rating: number | null;
  calls_ok: boolean | null;
  visited_at: string | null;
  /** True when the review has text, also for locked reviews (text itself is then null). */
  has_body: boolean;
  created_at: string;
  updated_at: string;
  /** Visitor without an account: author and detail ratings are hidden too. */
  is_locked: boolean;
  /** The review has text the caller has not unlocked yet. */
  body_locked: boolean;
  is_own: boolean;
  status: 'visible' | 'hidden' | 'pending' | 'rejected';
  /** Written in the Early Contributors coffee program; must be labelled as incentivized. */
  coffee_program: boolean;
  /** The first review that went live on this place. */
  is_first: boolean;
}

export interface ReviewUnlockQuota {
  daily_limit: number;
  used_today: number;
  remaining: number;
  /** Plus and admins read every review without using unlocks. */
  unlimited: boolean;
}

export interface ReviewInput {
  rating: number;
  body: string;
  wifi_rating: number | null;
  power_rating: number | null;
  quiet_rating: number | null;
  comfort_rating: number | null;
  value_rating: number | null;
  staff_rating: number | null;
  welcome_rating: number | null;
  calls_ok: boolean | null;
}

/** Where a review was started, to see which prompts lead to reviews. */
export type ReviewSource = 'form' | 'quick' | 'welcome' | 'email_prompt' | 'email_live' | 'venue' | 'invite';

const REVIEW_SOURCES: readonly string[] = ['form', 'quick', 'welcome', 'email_prompt', 'email_live', 'venue', 'invite'];

export function isReviewSource(value: unknown): value is ReviewSource {
  return typeof value === 'string' && REVIEW_SOURCES.includes(value);
}

export interface Profile {
  id: string;
  display_name: string | null;
  created_at: string;
  points: number;
  /** Points inside `points` that are not confirmed yet. */
  points_pending: number;
  /** Earned or manually granted Local Guide. */
  is_guide: boolean;
  review_count: number;
  speed_test_count: number;
  home_city_id: string | null;
  city_ids: string[];
  avatar_path: string | null;
  onboarded_at: string | null;
  /** Opted in to "How was X?" and the monthly impact email. */
  email_nudges: boolean;
  bio: string | null;
  relationship_status: RelationshipStatus | null;
  links: ProfileLinks;
}

export type RelationshipStatus = 'single' | 'relationship' | 'engaged' | 'married' | 'open' | 'complicated';

export type ProfileLinkKey = 'instagram' | 'tiktok' | 'youtube' | 'linkedin' | 'x' | 'website';

/** Handles or URLs as the member typed them; see src/lib/social.ts for turning them into links. */
export type ProfileLinks = Partial<Record<ProfileLinkKey, string>>;

export interface PublicProfile {
  id: string;
  display_name: string;
  avatar_path: string | null;
  points: number;
  points_pending: number;
  is_guide: boolean;
  review_count: number;
  photo_count: number;
  /** Only true for admins, and only when auto-publish was turned off. */
  guide_revoked: boolean;
  first_review_count: number;
  bio: string | null;
  relationship_status: RelationshipStatus | null;
  links: ProfileLinks;
  home_city_name: string | null;
  home_city_slug: string | null;
  joined_at: string | null;
  /** Likes on all of the member's approved photos. */
  like_count: number;
  trip_count: number;
  /** Countries of trips that already started. */
  country_count: number;
  collection_count: number;
}

/** A travel a member made, plans or joined; only returned to signed-in visitors. */
export interface ProfileTrip {
  id: string;
  /** Who created the trip; only they edit its details. */
  user_id: string;
  owner_name: string;
  owner_avatar_path: string | null;
  name: string;
  region: string | null;
  country_code: string | null;
  country_name: string | null;
  lat: number | null;
  lng: number | null;
  /** The nearest Cosurfing city, when there is one within ~40 km. */
  city_slug: string | null;
  starts_on: string;
  ends_on: string | null;
  note: string | null;
  photos: TripPhoto[];
  /** Where they stay or work on the trip, e.g. a coliving. */
  places: TripPlace[];
  /** Who runs what they join there, e.g. a pop-up organizer. */
  organizers: TripOrganizer[];
  /** The owner first, then members who joined, then pending invites (only shown to people on the trip). */
  members: TripMember[];
}

export interface TripMember {
  id: string;
  name: string;
  avatar_path: string | null;
  status: 'owner' | 'accepted' | 'invited';
}

/** A pending invite of the viewer onto someone's trip. */
export interface TripInvite {
  id: string;
  name: string;
  region: string | null;
  country_code: string | null;
  country_name: string | null;
  starts_on: string;
  ends_on: string | null;
  note: string | null;
  user_id: string;
  owner_name: string;
  owner_avatar_path: string | null;
  invited_by: string | null;
  invited_by_name: string;
  invited_by_avatar_path: string | null;
  invited_at: string;
}

/** An invite sent to an email address that nobody joined with yet. */
export interface TripEmailInvite {
  id: string;
  email: string;
  invited_by: string | null;
  created_at: string;
}

/** The trip behind a join link (/trip/join/<token>). */
export interface TripJoinPreview {
  trip_id: string;
  name: string;
  region: string | null;
  country_code: string | null;
  country_name: string | null;
  starts_on: string;
  ends_on: string | null;
  note: string | null;
  owner_id: string;
  owner_name: string;
  owner_avatar_path: string | null;
  /** Who sent the email invite; the owner for the trip's shared link. */
  inviter_name: string;
  inviter_avatar_path: string | null;
  /** The owner and everyone who joined. */
  member_count: number;
  via: 'link' | 'email';
  /** Null when signed out or not on the trip. */
  viewer_status: 'owner' | 'accepted' | 'invited' | null;
  /** A personal email invite someone else already joined with. */
  used: boolean;
}

export interface ReviewInvitee {
  id: string;
  display_name: string;
  avatar_path: string | null;
  /** The viewer follows them or they follow the viewer. */
  connected: boolean;
  /** 'reviewed': they reviewed the place; 'invited': the viewer already asked them. */
  status: 'reviewed' | 'invited' | null;
}

export type ReviewInviteResult =
  | 'invited'
  | 'already_invited'
  | 'already_reviewed'
  | 'invalid_user'
  | 'place_limit'
  | 'rate_limited'
  | 'recipient_limit';

export interface TripInvitee {
  id: string;
  display_name: string;
  avatar_path: string | null;
  /** The viewer follows them or they follow the viewer. */
  connected: boolean;
}

export interface TripPlace {
  id: string;
  slug: string;
  name: string;
  category: PlaceCategory;
}

export interface TripOrganizer {
  id: string;
  slug: string;
  name: string;
  logo_url: string | null;
}

/** A single trip with its owner and members, for the trip page. */
export type TripDetail = ProfileTrip;

/** Paths in the private trip-photos bucket. */
export interface TripPhoto {
  id: string;
  path: string;
  thumb_path: string;
  /** Missing on older responses (get_trip). */
  created_at?: string;
  /** Who added it; on shared trips every member adds photos. */
  user_id?: string;
}

export interface TripInput {
  name: string;
  region: string | null;
  country_code: string | null;
  country_name: string | null;
  lat: number | null;
  lng: number | null;
  starts_on: string;
  ends_on: string | null;
  note: string | null;
}

/** A collection as listed on its owner's profile. */
export interface UserCollection {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  place_count: number;
  hidden: boolean;
  updated_at: string;
  cover_preview_path: string | null;
  /** Signed URL of the cover's full photo; null when the viewer may not see it. */
  cover_full_url: string | null;
}

export interface ProfilePlace {
  id: string;
  slug: string;
  name: string;
  category: PlaceCategory;
  lat: number;
  lng: number;
  rating: number | null;
  review_status: 'visible' | 'pending' | 'rejected' | null;
}

export interface ProfileReviewRow {
  id: string;
  place_id: string;
  place_slug: string;
  place_name: string;
  place_category: PlaceCategory;
  rating: number;
  body: string | null;
  has_body: boolean;
  created_at: string;
  status: 'visible' | 'hidden' | 'pending' | 'rejected';
  edit_status: 'pending' | 'rejected' | null;
  is_own: boolean;
  body_locked: boolean;
  is_first: boolean;
}

export interface ProfilePhotoRow {
  id: string;
  place_id: string;
  place_slug: string;
  place_name: string;
  city_name: string | null;
  preview_path: string;
  full_path: string;
  status: string;
  created_at: string;
  like_count: number;
  /** The signed-in visitor liked this photo. */
  liked: boolean;
}

/** A photo from one of the member's trips, shown in the profile Photos grid next to place photos. */
export interface ProfileTripPhoto {
  id: string;
  trip_id: string;
  trip_label: string;
  trip_dates: string;
  path: string;
  thumb_path: string;
  created_at: string;
}

export type ProfileGridPhoto = ({ kind: 'place' } & ProfilePhotoRow) | ({ kind: 'trip' } & ProfileTripPhoto);

export interface PendingContribution {
  kind: 'review' | 'photo' | 'suggestion' | 'fact' | 'menu' | 'offer';
  id: string | null;
  place_id: string | null;
  user_id: string;
  author_name: string;
  avatar_path: string | null;
  place_name: string;
  place_slug: string | null;
  created_at: string;
  summary: string;
  fact_key: string | null;
  image_path: string | null;
}

export interface Favorite {
  user_id: string;
  place_id: string;
  created_at: string;
}

export interface PlaceSuggestion {
  id: string;
  user_id: string;
  city_id: string | null;
  city_text: string | null;
  name: string;
  category: PlaceCategory;
  address: string | null;
  website: string | null;
  notes: string | null;
  status: 'pending' | 'approved' | 'rejected';
  place_id: string | null;
  created_at: string;
  lat: number | null;
  lng: number | null;
  location_accuracy_m: number | null;
  photos: { path: string }[];
  /** Menu / price-list and opening hours photos; attached as place_menus when the suggestion is published. */
  menus: { path: string; kind?: MenuKind }[];
  research_status: 'pending' | 'running' | 'done' | 'no_match' | 'failed' | null;
  research: SuggestionResearch | null;
  details: SuggestionDetails;
}

/** Place fields the suggester filled in; copied onto empty place fields on publish (clean_suggestion_details). */
export interface SuggestionDetails {
  name_local?: string;
  phone?: string;
  hours?: WeeklyHours;
  access?: PlaceAccess;
  access_note?: string;
  wifi?: WifiValue;
  internet_fee?: InternetFeeValue;
  power_outlets?: PowerValue;
  focus?: FocusValue;
  calls?: CallsValue;
  outdoor_seating?: YesNoUnknown;
  wheelchair?: Place['wheelchair'];
  price_level?: number;
  day_pass_price_cents?: number;
  laptop_rules?: string;
  non_guest_work?: YesNoUnknown;
  non_guest_note?: string;
  season?: SeasonValue;
  season_note?: string;
  min_stay?: string;
}

/** What research-places found in OpenStreetMap / Nominatim for a suggestion. */
export interface SuggestionResearch {
  matched?: boolean;
  osm_type?: string;
  osm_id?: number;
  osm_name?: string;
  distance_m?: number | null;
  lat?: number;
  lng?: number;
  address?: string;
  address_source?: 'osm' | 'reverse';
  /** Set when lat/lng are only the point of the street address, not a matched venue. */
  point_source?: 'address';
  website?: string | null;
  opening_hours?: string | null;
  phone?: string | null;
  error?: string;
}

export type PlaceReportKind = 'other' | 'closed' | 'no_work' | 'name' | 'address' | 'location' | 'hours' | 'contact';

/** Why you cannot work at a place. 'unsuitable' is any other reason. See NO_WORK_REASONS. */
export type NoWorkReason = 'not_allowed' | 'no_seating' | 'too_crowded' | 'too_loud' | 'no_wifi_power' | 'bar' | 'restaurant' | 'bakery' | 'unsuitable';

export interface PlaceReport {
  id: string;
  place_id: string;
  user_id: string;
  body: string;
  kind: PlaceReportKind;
  /** Set for kind 'no_work' only. */
  reason?: NoWorkReason | null;
  /** Where the reporter moved the pin to; kind 'location' only. */
  lat?: number | null;
  lng?: number | null;
  /** The name the reporter typed in; kind 'name' only. */
  name?: string | null;
  status: 'open' | 'resolved';
  created_at: string;
}

export type ReportTargetType = 'review' | 'photo' | 'menu' | 'offer' | 'wifi_note' | 'profile' | 'retreat_review' | 'collection' | 'comment';
export type ContentReportReason = 'illegal' | 'personal_data' | 'copyright' | 'spam' | 'offensive' | 'inaccurate' | 'other';
export type ModerationReason = 'rules' | 'illegal' | 'personal_data' | 'copyright' | 'spam' | 'offensive' | 'inaccurate' | 'duplicate';

export interface ContentReport {
  id: string;
  target_type: ReportTargetType;
  target_id: string;
  reason: ContentReportReason;
  body: string;
  status: 'open' | 'removed' | 'kept';
  decision_reason: ModerationReason | null;
  decision_note: string | null;
  decided_at: string | null;
  created_at: string;
  reporter_is_user: boolean;
  place_name: string | null;
  place_slug: string | null;
  author_id: string | null;
  author_name: string | null;
  content_text: string | null;
  content_image: string | null;
  content_exists: boolean;
}

export interface WaitlistEntry {
  id: string;
  city_id: string;
  email: string;
  first_name: string | null;
  status: 'pending' | 'verified' | 'left';
  verified_at: string | null;
  ambassador_email_status: 'not_sent' | 'sent' | 'failed';
  ambassador_email_error: string | null;
  ambassador_email_sent_at: string | null;
  created_at: string;
}

export interface LatLng {
  lat: number;
  lng: number;
}

export interface MapCity {
  slug: string;
  name: string;
  lat: number;
  lng: number;
  zoom: number;
  /** Every category except coliving. */
  place_count: number;
  coworking_count: number;
  cafe_count: number;
  library_count: number;
  coliving_count: number;
  active_count: number;
  hotel_count: number;
}

export interface MapPlace {
  id: string;
  slug: string;
  name: string;
  category: PlaceCategory;
  lat: number;
  lng: number;
  address: string | null;
  work_score: number;
  review_count: number;
  rating_avg: number | null;
  city: { slug: string; name: string } | null;
  timezone: string | null;
  hours: WeeklyHours | null;
  hours_status: HoursStatus | null;
  laptop_hours: LaptopHours | null;
  laptop_source: LaptopSource | null;
  no_work_reason?: NoWorkReason | null;
}

/** Row of `get_place_cards`: a place in a list (map sidebar, saved places). */
export interface PlaceCard {
  id: string;
  slug: string;
  name: string;
  category: PlaceCategory;
  address: string | null;
  lat: number;
  lng: number;
  work_score: number;
  review_count: number;
  rating_avg: number | null;
  wifi: WifiValue;
  internet_fee: InternetFeeValue;
  power_outlets: PowerValue;
  calls: CallsValue;
  outdoor_seating: YesNoUnknown;
  download_median_mbps: number | null;
  city: { slug: string; name: string } | null;
  timezone: string | null;
  hours: WeeklyHours | null;
  laptop_hours: LaptopHours | null;
  laptop_source: LaptopSource | null;
  no_work_reason: NoWorkReason | null;
  cover_preview_url: string | null;
  cover_full_url: string | null;
}

/** Row of `search_places`. */
export interface PlaceSearchResult {
  id: string;
  slug: string;
  name: string;
  category: PlaceCategory;
  address: string | null;
  lat: number;
  lng: number;
  work_score: number;
  review_count: number;
  city_slug: string;
  city_name: string;
  country_name: string;
}

export type SearchAreaKind = 'island' | 'region' | 'country' | 'district';

/**
 * Row of `search_areas`: an island, region or country, with the box its cities span. A district is a
 * neighbourhood found in OpenStreetMap (`searchDistricts`), with the box it covers and its city.
 */
export interface SearchArea {
  key: string;
  /** Page slug: /country/<slug> for countries, /area/<slug> otherwise. */
  slug: string | null;
  kind: SearchAreaKind;
  name: string;
  country_code: string;
  country_name: string;
  /** Districts only: the city the neighbourhood belongs to. */
  city_name?: string | null;
  city_count: number;
  place_count: number;
  south: number;
  north: number;
  west: number;
  east: number;
}

/** A country page (`get_country`): totals over its live cities, its regions and the box they span. */
export interface Country {
  country_code: string;
  name: string;
  slug: string;
  continent: string | null;
  city_count: number;
  live_city_count: number;
  population: number | null;
  place_count: number;
  coworking_count: number;
  cafe_count: number;
  library_count: number;
  coliving_count: number;
  active_count: number;
  hotel_count: number;
  review_count: number;
  speed_test_count: number;
  median_download_mbps: number | null;
  crawling_count: number;
  cover_url: string | null;
  cover_thumb_url: string | null;
  cover_attribution: string | null;
  regions: CountryRegion[];
  south: number | null;
  north: number | null;
  west: number | null;
  east: number | null;
}

/** An area page (`get_area`): an island, travel region or province, in the shape of a country page. */
export interface Area extends Country {
  kind: 'island' | 'region';
  country_name: string;
  country_slug: string;
}

/** Row of `list_areas`. */
export interface AreaLink {
  slug: string;
  kind: 'island' | 'region';
  name: string;
  country_code: string;
  country_name: string;
  city_count: number;
  place_count: number;
}

export interface CountryRegion {
  name: string;
  city_count: number;
  place_count: number;
}

/** A town on a country page. */
export interface CountryCity {
  id: string;
  slug: string;
  name: string;
  region: string | null;
  population: number | null;
  is_hotspot: boolean;
  place_count: number;
  coworking_count: number;
  cafe_count: number;
  review_count: number;
  city_score: number | null;
  cover_url: string | null;
  cover_thumb_url: string | null;
}

export interface CitySearchResult {
  name: string;
  countryCode: string;
  countryName: string;
  lat: number;
  lng: number;
  /** Region / state, used only to disambiguate in the UI. */
  region?: string;
}

export type DiscoveryConfidence = 'none' | 'low' | 'medium' | 'high';
export type DiscoveryStatus = 'new' | 'needs_review' | 'published' | 'insufficient' | 'unverifiable' | 'rejected' | 'duplicate' | 'no_city';
export type DiscoverySourceKind = 'osm' | 'website' | 'review' | 'manual';

/** Where the discovery pipeline read that a place is good for work (get_place_evidence). */
export interface PlaceEvidenceItem {
  signal: string;
  label: string;
  kind: 'work' | 'amenity' | 'access' | 'penalty' | 'blocker';
  source_kind: DiscoverySourceKind;
  url: string;
}

export interface PlaceEvidence {
  confidence: DiscoveryConfidence;
  score: number;
  verified_at: string | null;
  source: 'osm' | 'curated';
  /** Published from the OpenStreetMap listing alone: there was no website to read. */
  listing?: boolean;
  /** Details the sources do not confirm yet. */
  unverified: string[];
  evidence: PlaceEvidenceItem[];
}

export interface DiscoveryCandidate {
  id: string;
  category: PlaceCategory | 'campus';
  kind: string | null;
  name: string;
  address: string | null;
  website: string | null;
  status: DiscoveryStatus;
  status_reason: string | null;
  confidence: DiscoveryConfidence;
  evidence_score: number;
  source: 'osm' | 'curated';
  verified_at: string | null;
  last_error: string | null;
  place_id: string | null;
  place_slug: string | null;
  city_name: string | null;
  facts: Record<string, unknown>;
  evidence: { signal: string; source_kind: DiscoverySourceKind; url: string; snippet: string | null }[];
}

export interface DiscoveryOverview {
  settings: { auto_publish: boolean; [key: string]: unknown } | null;
  /** Counts by category, then status. */
  candidates: Record<string, Record<string, number>>;
  tiles: Record<string, Record<string, number>>;
}

/** Row of `get_my_collections_for_place`: the save sheet's choices. */
export interface CollectionChoice {
  id: string;
  slug: string;
  title: string;
  place_count: number;
  has_place: boolean;
}

export interface CollectionPlace {
  id: string;
  slug: string;
  name: string;
  category: PlaceCategory;
  subtype: PlaceSubtype | null;
  address: string | null;
  lat: number;
  lng: number;
  city_name: string;
  city_slug: string;
  country_name: string;
  work_score: number;
  rating_avg: number | null;
  review_count: number;
  download_median_mbps: number | null;
  cover_preview_path: string | null;
  /** Signed URL of the cover's full photo; null when the viewer may not see it. */
  cover_full_url: string | null;
  /** The place's five best photos, best first. `full_path` is null when the viewer may not see it (cafés need Plus) and needs signing (`signedPhotoUrls`). */
  photos: { preview_path: string; full_path: string | null }[];
  note: string | null;
  added_at: string;
}

/** Result of `get_collection`: one collection page. */
export interface Collection {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  place_count: number;
  hidden: boolean;
  created_at: string;
  updated_at: string;
  owner: { id: string; display_name: string; avatar_path: string | null };
  places: CollectionPlace[];
}
