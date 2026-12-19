import { Image } from 'expo-image';
import Head from 'expo-router/head';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Fragment, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { LaptopHoursEditor, type LaptopWeek, WeeklyHoursEditor } from '@/components/hours';
import { RequireAuth } from '@/components/RequireAuth';
import { RewardSummary } from '@/components/RewardSummary';
import { MenuGallery } from '@/components/place/PlaceSections';
import { Stars } from '@/components/Reviews';
import { ScoreBadge } from '@/components/ScoreBadge';
import { Button, CategoryBadge, Chip, EmptyState, Icon, Input, Notice, ProgressBar, Screen, Skeleton, Text, TopBar } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { mapWithConcurrency } from '@/lib/concurrency';
import {
  compactLaptopWeek,
  dayError,
  DAY_KEYS,
  defaultPreset,
  fullLaptopWeek,
  isLaptopHours,
  isWeeklyHours,
  normalizeWeek,
  presetHours,
  sameWeek,
  sortIntervals,
  weekError,
  workForbidden,
  type WeeklyHours,
} from '@/lib/hours';
import { noWorkNotice } from '@/lib/placeReports';
import {
  ACCESS_VALUES,
  accessLabel,
  CHOICE_FACT_VALUES,
  choiceFactLabel,
  FACT_KEYS,
  dayPassCurrency,
  factAppliesTo,
  formatFactValue,
  meetingRoomCurrency,
  summarizeFacts,
  type FactSummary,
} from '@/lib/facts';
import { FROM_MAP, placeHref, withFrom } from '@/lib/mapReturn';
import {
  MAX_MENU_PHOTOS_PER_UPLOAD,
  MAX_REVIEW_PHOTOS,
  MenuLimitError,
  REVIEW_PHOTO_UPLOADS_IN_PARALLEL,
  deletePlaceMenu,
  pickImages,
  uploadPlaceMenu,
  uploadPlacePhoto,
} from '@/lib/photoUpload';
import {
  deleteReview,
  getMyFacts,
  getMyReview,
  getPlaceBySlug,
  getPlaceFacts,
  getPlaceMenus,
  getPlacesToRate,
  parseOpeningHoursText,
  savePlaceFacts,
  upsertReview,
} from '@/lib/queries';
import { factsReward, POINTS, reviewReward } from '@/lib/points';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import {
  isReviewSource,
  type DayPassValue,
  type FactInput,
  type FactKey,
  type FactValue,
  type PlaceMenu,
  type ReviewInput,
  type ReviewSource,
  type WebFacts,
} from '@/lib/types';

type DetailKey = 'wifi_rating' | 'power_rating' | 'quiet_rating' | 'comfort_rating' | 'value_rating' | 'staff_rating' | 'welcome_rating';

const DETAILS: { key: DetailKey; label: string }[] = [
  { key: 'wifi_rating', label: strings.review.wifi },
  { key: 'power_rating', label: strings.review.power },
  { key: 'quiet_rating', label: strings.review.quiet },
  { key: 'comfort_rating', label: strings.review.comfort },
  { key: 'value_rating', label: strings.review.value },
  { key: 'staff_rating', label: strings.review.staff },
  { key: 'welcome_rating', label: strings.review.welcome },
];

const EMPTY: ReviewInput = {
  rating: 0,
  body: '',
  wifi_rating: null,
  power_rating: null,
  quiet_rating: null,
  comfort_rating: null,
  value_rating: null,
  staff_rating: null,
  welcome_rating: null,
  calls_ok: null,
};

/** Facts answered with chips; opening hours and the day pass price are typed. */
function factChoices(key: FactKey, web: WebFacts): { value: FactValue; label: string }[] {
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

interface FactDraft {
  choices: FactInput;
  /** Structured hours; null = no answer (yet). */
  hours: WeeklyHours | null;
  /** An earlier free-text answer, kept as is until it is converted or removed. */
  legacyHours: string | null;
  laptop: LaptopWeek | null;
  dayPass: string;
  /** Access is free, no day pass needed (saved as a day pass of 0). */
  dayFree: boolean;
  weekPass: string;
  monthPass: string;
  /** Optional comments on the pass prices. */
  dayNote: string;
  weekNote: string;
  monthNote: string;
  /** Price of one hour in a meeting room; 0 means free for members. */
  meetingHour: string;
  meetingDetails: string;
}

const amountText = (v: FactValue | undefined): string =>
  v && typeof v === 'object' && 'amount' in v ? String(v.amount) : '';

const PASS_DRAFT_FIELD = { day_pass: 'dayPass', week_pass: 'weekPass', month_pass: 'monthPass' } as const;
const PASS_NOTE_FIELD = { day_pass: 'dayNote', week_pass: 'weekNote', month_pass: 'monthNote' } as const;
/** Price facts: menu photos sit after the last of these on the review form. */
const PRICE_FACT_KEYS: FactKey[] = ['day_pass', 'week_pass', 'month_pass', 'price_range'];
const noteText = (v: FactValue | undefined): string => (v && typeof v === 'object' && 'note' in v && typeof v.note === 'string' ? v.note : '');
const isPassKey = (key: FactKey): key is keyof typeof PASS_DRAFT_FIELD => key in PASS_DRAFT_FIELD;

function passText(v: FactValue | undefined): string {
  return v && typeof v === 'object' && 'amount' in v && v.amount > 0 ? String(v.amount) : '';
}

function toDraft(input: FactInput): FactDraft {
  const { opening_hours, laptop_hours, day_pass, week_pass, month_pass, meeting_room_hour, meeting_room_details, ...choices } = input;
  return {
    choices,
    hours: isWeeklyHours(opening_hours) ? normalizeWeek(opening_hours) : null,
    legacyHours: typeof opening_hours === 'string' ? opening_hours : null,
    laptop: isLaptopHours(laptop_hours) ? fullLaptopWeek(laptop_hours) : null,
    dayPass: passText(day_pass),
    dayFree: Boolean(day_pass && typeof day_pass === 'object' && 'amount' in day_pass && day_pass.amount === 0),
    weekPass: passText(week_pass),
    monthPass: passText(month_pass),
    dayNote: noteText(day_pass),
    weekNote: noteText(week_pass),
    monthNote: noteText(month_pass),
    meetingHour: amountText(meeting_room_hour),
    meetingDetails: typeof meeting_room_details === 'string' ? meeting_room_details : '',
  };
}

const laptopKey = (w: LaptopWeek | null) => JSON.stringify(w ? compactLaptopWeek(w) : null);

/** The draft with the combined value of a fact copied in, or null if that value can't be taken over as is. */
function withConfirmedFact(draft: FactDraft, f: FactSummary, web: WebFacts): FactDraft | null {
  const v = f.value;
  switch (f.key) {
    case 'opening_hours':
      return isWeeklyHours(v) ? { ...draft, hours: normalizeWeek(v), legacyHours: null } : null;
    case 'laptop_hours':
      return isLaptopHours(v) ? { ...draft, laptop: fullLaptopWeek(v) } : null;
    case 'day_pass':
    case 'week_pass':
    case 'month_pass': {
      if (!v || typeof v !== 'object' || !('currency' in v) || v.currency !== dayPassCurrency(web)) return null;
      const withNote = { ...draft, [PASS_NOTE_FIELD[f.key]]: noteText(v) };
      if (f.key === 'day_pass') return v.amount === 0 ? { ...withNote, dayFree: true, dayPass: '' } : { ...withNote, dayFree: false, dayPass: String(v.amount) };
      return { ...withNote, [PASS_DRAFT_FIELD[f.key]]: String(v.amount) };
    }
    case 'meeting_room_hour':
      return v && typeof v === 'object' && 'currency' in v && v.currency === meetingRoomCurrency(web)
        ? { ...draft, meetingHour: String(v.amount) }
        : null;
    case 'meeting_room_details':
      return typeof v === 'string' ? { ...draft, meetingDetails: v } : null;
    case 'price_range':
      return typeof v === 'number'
        ? { ...draft, choices: { ...draft.choices, price_range: Math.min(4, Math.max(1, Math.round(v))) } }
        : null;
    default:
      return { ...draft, choices: { ...draft.choices, [f.key]: v } };
  }
}

function sameFactValue(a: FactDraft, b: FactDraft, key: FactKey): boolean {
  if (key === 'opening_hours') return sameWeek(a.hours, b.hours);
  if (key === 'laptop_hours') return laptopKey(a.laptop) === laptopKey(b.laptop);
  if (key === 'meeting_room_hour') {
    const amount = (d: FactDraft) => (d.meetingHour.trim() ? Number(d.meetingHour.trim().replace(',', '.')) : NaN);
    return amount(a) === amount(b);
  }
  if (key === 'meeting_room_details') return a.meetingDetails.trim() === b.meetingDetails.trim();
  if (isPassKey(key)) {
    const amount = (d: FactDraft) => {
      if (key === 'day_pass' && d.dayFree) return 0;
      const text = d[PASS_DRAFT_FIELD[key]].trim();
      return text ? Number(text.replace(',', '.')) : NaN;
    };
    const note = (d: FactDraft) => d[PASS_NOTE_FIELD[key]].trim();
    return amount(a) === amount(b) && note(a) === note(b);
  }
  return a.choices[key] === b.choices[key];
}

type ConfirmState = { next: FactDraft } | 'confirmed' | null;

type PhotoUpload = { status: 'queued' | 'uploading' | 'done' | 'failed'; error?: string };

/** The review and facts went through; only photos may still be uploading or need a retry. */
interface SavedReview {
  isNew: boolean;
  bodyText: string;
  first: boolean;
  newFacts: number;
}

const THUMB_GAP = spacing.sm;
/** Four columns on phones keep 25 photos to seven rows while the remove and retry targets stay tappable. */
const THUMB_MIN_COLUMNS = 4;
const THUMB_TARGET = 80;

function confirmState(draft: FactDraft, f: FactSummary | undefined, web: WebFacts): ConfirmState {
  const next = f ? withConfirmedFact(draft, f, web) : null;
  if (!f || !next) return null;
  return sameFactValue(draft, next, f.key) ? 'confirmed' : { next };
}

function PointsHint({ text }: { text: string }) {
  return (
    <View style={styles.pointsHint}>
      <Text variant="caption" style={styles.pointsHintText}>
        {text}
      </Text>
    </View>
  );
}

function CurrentValueRow({ text, state, onConfirm }: { text: string; state: ConfirmState; onConfirm: () => void }) {
  return (
    <View style={styles.currentRow}>
      <Text variant="caption" tone="muted" style={styles.shrink}>
        {text}
      </Text>
      {state === 'confirmed' ? (
        <View style={styles.confirmed}>
          <Icon name="check" size={13} color={colors.textMuted} />
          <Text variant="caption" tone="muted">
            {strings.review.factConfirmed}
          </Text>
        </View>
      ) : state ? (
        <Pressable
          onPress={onConfirm}
          accessibilityRole="button"
          hitSlop={6}
          style={({ pressed }) => [styles.confirmPill, pressed && styles.pressed]}
        >
          <Icon name="check" size={13} color={colors.accent} />
          <Text variant="caption" tone="accent">
            {strings.review.confirmFact}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export default function ReviewRoute() {
  const {
    slug,
    queue: queueParam,
    of,
    rating: ratingParam,
    src,
    from,
    more: moreParam,
  } = useLocalSearchParams<{ slug: string; queue?: string; of?: string; rating?: string; src?: string; from?: string; more?: string }>();
  const more = moreParam === '1';
  // Places the visitor picked on the "which places do you know?" screen, still to review after this one.
  const queue = (queueParam ?? '').split(',').filter(Boolean);
  const total = Math.max(queue.length + 1, Number(of) || 0);
  const rating = Number(ratingParam);
  const startRating = Number.isInteger(rating) && rating >= 1 && rating <= 5 ? rating : 0;
  const source = isReviewSource(src) ? src : queue.length > 0 || total > 1 ? 'quick' : 'form';
  const params = new URLSearchParams();
  if (queue.length > 0) {
    params.set('queue', queue.join(','));
    params.set('of', String(total));
  }
  if (startRating) params.set('rating', String(startRating));
  if (src) params.set('src', src);
  if (from === FROM_MAP) params.set('from', from);
  if (more) params.set('more', '1');
  const search = params.toString() ? `?${params.toString()}` : '';
  return (
    <RequireAuth title={strings.review.title} message={strings.place.signInToReview} redirect={`/place/${slug}/review${search}`}>
      <ReviewScreen
        key={`${slug}:${more ? 'more' : 'review'}`}
        slug={slug!}
        queue={queue}
        total={total}
        startRating={startRating}
        source={source}
        more={more}
      />
    </RequireAuth>
  );
}

function ReviewScreen({
  slug,
  queue,
  total,
  startRating,
  source,
  more,
}: {
  slug: string;
  queue: string[];
  total: number;
  startRating: number;
  source: ReviewSource;
  /** Second pass after the thank-you screen: only the detail ratings and facts. */
  more: boolean;
}) {
  const router = useRouter();
  const { from } = useLocalSearchParams<{ from?: string }>();
  const inQueue = total > 1;
  const position = total - queue.length;
  const nextSlug = queue[0] ?? null;
  const goNext = () => {
    if (!nextSlug) return;
    router.replace({
      pathname: '/place/[slug]/review',
      params: { slug: nextSlug, queue: queue.slice(1).join(','), of: String(total), src: source, ...(from === FROM_MAP ? { from } : {}) },
    });
  };
  const askMore = () => {
    router.replace({
      pathname: '/place/[slug]/review',
      params: {
        slug,
        ...(inQueue ? { queue: queue.join(','), of: String(total) } : {}),
        src: source,
        more: '1',
        ...(from === FROM_MAP ? { from } : {}),
      },
    });
  };
  const { user, profile, refresh, isAdmin, isLocalGuide } = useAuth();
  const photosGoLive = isAdmin || isLocalGuide;
  const placeQuery = useQuery(`place:${slug}`, () => getPlaceBySlug(slug));
  const place = placeQuery.data ?? null;
  const mineQuery = useQuery(`my-review:${place?.id}:${user?.id}`, () => getMyReview(user!.id, place!.id), Boolean(place && user));
  const own = mineQuery.data ?? null;
  // Without a saved review there is nothing to add to, so fall back to the full form.
  const focused = more && Boolean(own);

  const [form, setForm] = useState<ReviewInput>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{
    isNew: boolean;
    photosSent: number;
    photosFailed: number;
    photoFailReason: string | null;
    bodyText: string;
    first: boolean;
    newFacts: number;
  } | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [photos, setPhotos] = useState<string[]>([]);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [preparing, setPreparing] = useState<{ done: number; total: number } | null>(null);
  const [uploads, setUploads] = useState<Record<string, PhotoUpload>>({});
  const [batch, setBatch] = useState<{ total: number; finished: number } | null>(null);
  const [saved, setSaved] = useState<SavedReview | null>(null);
  const [gridWidth, setGridWidth] = useState(0);

  const myFactsQuery = useQuery(`my-facts:${place?.id}:${user?.id}`, () => getMyFacts(user!.id, place!.id), Boolean(place && user));
  const factsQuery = useQuery(`facts:${place?.id}`, () => getPlaceFacts(place!.id), Boolean(place));
  const [facts, setFacts] = useState<FactDraft>(() => toDraft({}));
  const [factError, setFactError] = useState<{ key: FactKey; message: string } | null>(null);
  const [factsHydrated, setFactsHydrated] = useState(false);
  const menusQuery = useQuery(`menus:${place?.id}:${user?.id}`, () => getPlaceMenus(place!.id), Boolean(place && user));
  const [hoursBusy, setHoursBusy] = useState<string | null>(null);
  const [hoursError, setHoursError] = useState<string | null>(null);
  const [hoursSaved, setHoursSaved] = useState(0);
  const [menuBusy, setMenuBusy] = useState<string | null>(null);
  const [menuError, setMenuError] = useState<string | null>(null);
  const [menuSaved, setMenuSaved] = useState(0);
  const [converting, setConverting] = useState(false);

  // Prefill from the existing review once it has loaded (state adjustment during render, no effect).
  if (!hydrated && mineQuery.data !== undefined) {
    if (own) setForm({ ...EMPTY, ...own, body: own.body ?? '' });
    else if (startRating) setForm({ ...EMPTY, rating: startRating });
    setHydrated(true);
  }
  if (!factsHydrated && myFactsQuery.data !== undefined) {
    setFacts(toDraft(myFactsQuery.data));
    setFactsHydrated(true);
  }

  const nextQuery = useQuery(
    `to-rate:${place?.city_id}`,
    () => getPlacesToRate(place!.city_id, 6),
    Boolean(place && done && !nextSlug),
  );
  const nextPlaceQuery = useQuery(`place:${nextSlug}`, () => getPlaceBySlug(nextSlug!), Boolean(nextSlug && done));

  const back = () => (router.canGoBack() ? router.back() : router.replace(placeHref(slug, from)));
  const set = <K extends keyof ReviewInput>(key: K, value: ReviewInput[K]) => setForm((f) => ({ ...f, [key]: value }));

  const pendingPhotos = photos.filter((uri) => uploads[uri]?.status !== 'done');
  const failedPhotos = photos.filter((uri) => uploads[uri]?.status === 'failed');
  const uploadedPhotos = photos.length - pendingPhotos.length;
  const uploading = batch !== null;

  const finish = async (info: SavedReview, sent: number, failed: string[], reasons: Record<string, PhotoUpload>) => {
    // The thank-you screen shows the new level, so wait for the fresh points.
    await refresh().catch(() => undefined);
    setDone({
      ...info,
      photosSent: sent,
      photosFailed: failed.length,
      photoFailReason: failed.map((uri) => reasons[uri]?.error).find(Boolean) ?? null,
    });
  };

  /** Uploads `uris` (a few at a time); goes on to the thank-you screen once every photo is through. */
  const uploadPhotos = async (info: SavedReview, uris: string[]) => {
    if (!user || !place) return;
    const rightsAcceptedAt = new Date().toISOString();
    const outcome: Record<string, PhotoUpload> = {};
    setUploads((u) => ({ ...u, ...Object.fromEntries(uris.map((uri) => [uri, { status: 'queued' } as PhotoUpload])) }));
    setBatch({ total: uris.length, finished: 0 });
    await mapWithConcurrency(uris, REVIEW_PHOTO_UPLOADS_IN_PARALLEL, async (uri) => {
      setUploads((u) => ({ ...u, [uri]: { status: 'uploading' } }));
      try {
        await uploadPlacePhoto(place.id, uri, 1000 + photos.indexOf(uri), { userId: user.id, rightsAcceptedAt });
        outcome[uri] = { status: 'done' };
      } catch (e) {
        // The review is already saved; the photo stays on the form with a retry.
        console.error('Photo upload failed', e);
        outcome[uri] = { status: 'failed', error: e instanceof Error ? e.message : strings.common.somethingWentWrong };
      }
      setUploads((u) => ({ ...u, [uri]: outcome[uri]! }));
      setBatch((b) => (b ? { ...b, finished: b.finished + 1 } : b));
    });
    setBatch(null);
    const left = photos.filter((uri) => (outcome[uri] ?? uploads[uri])?.status !== 'done');
    if (left.length === 0) await finish(info, photos.length, [], outcome);
  };

  const continueWithoutFailed = async () => {
    if (!saved) return;
    setBusy(true);
    try {
      await finish(saved, uploadedPhotos, pendingPhotos, uploads);
    } finally {
      setBusy(false);
    }
  };

  const retryPhoto = async (uri: string) => {
    if (!saved || uploading) return;
    setBusy(true);
    try {
      await uploadPhotos(saved, [uri]);
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    if (!user || !place) return;
    if (saved) {
      setBusy(true);
      try {
        if (pendingPhotos.length > 0) await uploadPhotos(saved, pendingPhotos);
        else await finish(saved, uploadedPhotos, [], uploads);
      } finally {
        setBusy(false);
      }
      return;
    }
    if (form.rating < 1) {
      setError(strings.review.pickRating);
      return;
    }
    const len = form.body.trim().length;
    if (len > 0 && len < 3) {
      setError(strings.review.minBody);
      return;
    }
    const factInput: FactInput = { ...facts.choices };
    const e = strings.hours.editor;
    if (facts.hours) {
      const bad = weekError(facts.hours);
      if (bad) {
        setFactError({ key: 'opening_hours', message: e.invalidDay(strings.hours.dayLong[bad.day], e.errors[bad.error] ?? '') });
        return;
      }
      factInput.opening_hours = normalizeWeek(facts.hours);
    } else if (facts.legacyHours) {
      factInput.opening_hours = facts.legacyHours;
    }
    if (facts.laptop) {
      const laptop = facts.laptop;
      const badDay = DAY_KEYS.find((d) => {
        const day = laptop[d];
        return day.mode === 'specific' && dayError(sortIntervals(day.ranges)) !== null;
      });
      if (badDay) {
        const day = laptop[badDay];
        const err = day.mode === 'specific' ? dayError(sortIntervals(day.ranges)) : null;
        setFactError({ key: 'laptop_hours', message: e.invalidDay(strings.hours.dayLong[badDay], err ? (e.errors[err] ?? '') : '') });
        return;
      }
      const compact = compactLaptopWeek(laptop);
      if (!compact) {
        setFactError({ key: 'laptop_hours', message: e.laptopEmpty });
        return;
      }
      factInput.laptop_hours = compact;
    }
    const currency = dayPassCurrency(place.web_facts ?? {});
    const withNote = (key: 'day_pass' | 'week_pass' | 'month_pass', amount: number): DayPassValue => {
      const note = facts[PASS_NOTE_FIELD[key]].trim();
      return note ? { amount, currency, note } : { amount, currency };
    };
    if (facts.dayFree) {
      factInput.day_pass = withNote('day_pass', 0);
    } else {
      const dayPass = facts.dayPass.trim().replace(',', '.');
      if (dayPass) {
        const amount = Number(dayPass);
        if (!Number.isFinite(amount) || amount < 0 || amount > 10_000) {
          setFactError({ key: 'day_pass', message: strings.review.invalidDayPass });
          return;
        }
        factInput.day_pass = withNote('day_pass', amount);
      }
    }
    for (const key of ['week_pass', 'month_pass'] as const) {
      const text = facts[PASS_DRAFT_FIELD[key]].trim().replace(',', '.');
      if (!text) continue;
      const amount = Number(text);
      if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000) {
        setFactError({ key, message: strings.review.invalidPass });
        return;
      }
      factInput[key] = withNote(key, amount);
    }
    const orphanNote = (['day_pass', 'week_pass', 'month_pass'] as const).find(
      (k) => facts[PASS_NOTE_FIELD[k]].trim() && factInput[k] === undefined,
    );
    if (orphanNote) {
      setFactError({ key: orphanNote, message: strings.review.passNoteNeedsPrice });
      return;
    }
    const meetingHour = facts.meetingHour.trim().replace(',', '.');
    if (meetingHour) {
      const amount = Number(meetingHour);
      if (!Number.isFinite(amount) || amount < 0 || amount > 10_000) {
        setFactError({ key: 'meeting_room_hour', message: strings.review.invalidMeetingRoomPrice });
        return;
      }
      factInput.meeting_room_hour = { amount, currency: meetingRoomCurrency(place.web_facts ?? {}) };
    }
    const meetingDetails = facts.meetingDetails.trim();
    if (meetingDetails) {
      if (meetingDetails.length < 3 || meetingDetails.length > 300) {
        setFactError({ key: 'meeting_room_details', message: strings.review.invalidMeetingRoomDetails });
        return;
      }
      factInput.meeting_room_details = meetingDetails;
    }
    setFactError(null);
    setPhotoError(null);
    setBusy(true);
    setError(null);
    try {
      const first = !own && place.review_count === 0;
      await upsertReview(user.id, place.id, form, source);
      // Only replace the stored facts once we know what they were, so a failed load never wipes them.
      if (factsHydrated) await savePlaceFacts(place.id, factInput);
      const before = myFactsQuery.data ?? {};
      const newFacts = factsHydrated
        ? (Object.keys(factInput) as FactKey[]).filter((k) => factInput[k] !== undefined && before[k] === undefined).length
        : 0;
      const info: SavedReview = { isNew: !own, bodyText: form.body, first, newFacts };
      setSaved(info);
      if (photos.length > 0) await uploadPhotos(info, photos);
      else await finish(info, 0, [], {});
    } catch (e) {
      setError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
    } finally {
      setBusy(false);
    }
  };

  const addPhotos = async () => {
    setPhotoError(null);
    try {
      const { uris, skipped } = await pickImages(
        MAX_REVIEW_PHOTOS - photos.length,
        (count) => setPreparing({ done: 0, total: count }),
        (done, total) => setPreparing({ done, total }),
      );
      if (uris.length > 0) setPhotos((p) => [...p, ...uris].slice(0, MAX_REVIEW_PHOTOS));
      if (skipped > 0) setPhotoError(strings.review.photosSkipped(MAX_REVIEW_PHOTOS, skipped));
    } catch (e) {
      setPhotoError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
    } finally {
      setPreparing(null);
    }
  };

  const uploadHours = async () => {
    if (!user || !place) return;
    setHoursError(null);
    setHoursSaved(0);
    let done = 0;
    try {
      const { uris, skipped } = await pickImages(MAX_MENU_PHOTOS_PER_UPLOAD, (count) => setHoursBusy(strings.review.hoursUploading(1, count)));
      if (uris.length === 0) return;
      if (skipped > 0) setHoursError(strings.photos.skipped(MAX_MENU_PHOTOS_PER_UPLOAD, skipped));
      for (const uri of uris) {
        setHoursBusy(strings.review.hoursUploading(done + 1, uris.length));
        await uploadPlaceMenu(place.id, user.id, uri, 'hours');
        done += 1;
      }
    } catch (e) {
      const message = e instanceof MenuLimitError ? strings.review.hoursLimit : e instanceof Error ? e.message : strings.common.somethingWentWrong;
      setHoursError(message);
    } finally {
      setHoursBusy(null);
      setHoursSaved(done);
      if (done > 0) void menusQuery.refetch(true);
    }
  };

  const uploadMenus = async () => {
    if (!user || !place) return;
    setMenuError(null);
    setMenuSaved(0);
    let done = 0;
    try {
      const { uris, skipped } = await pickImages(MAX_MENU_PHOTOS_PER_UPLOAD, (count) => setMenuBusy(strings.review.menuUploading(1, count)));
      if (uris.length === 0) return;
      if (skipped > 0) setMenuError(strings.photos.skipped(MAX_MENU_PHOTOS_PER_UPLOAD, skipped));
      for (const uri of uris) {
        setMenuBusy(strings.review.menuUploading(done + 1, uris.length));
        await uploadPlaceMenu(place.id, user.id, uri);
        done += 1;
      }
    } catch (e) {
      const message = e instanceof MenuLimitError ? strings.review.menuLimit : e instanceof Error ? e.message : strings.common.somethingWentWrong;
      setMenuError(message);
    } finally {
      setMenuBusy(null);
      setMenuSaved(done);
      if (done > 0) void menusQuery.refetch(true);
    }
  };

  const convertLegacyHours = async () => {
    if (!facts.legacyHours) return;
    setConverting(true);
    setFactError(null);
    try {
      const res = await parseOpeningHoursText(facts.legacyHours);
      if (res.ok) setFacts((f) => ({ ...f, hours: normalizeWeek(res.hours) }));
      else {
        const reason = strings.hours.reviewReasons[res.reason] ?? res.reason;
        setFactError({ key: 'opening_hours', message: strings.hours.editor.importFailed(reason) });
      }
    } catch (err) {
      setFactError({ key: 'opening_hours', message: err instanceof Error ? err.message : strings.common.somethingWentWrong });
    } finally {
      setConverting(false);
    }
  };

  const removeHours = async (m: PlaceMenu) => {
    setHoursError(null);
    try {
      await deletePlaceMenu(m);
      void menusQuery.refetch(true);
    } catch (e) {
      setHoursError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
    }
  };

  const removeMenu = async (m: PlaceMenu) => {
    setMenuError(null);
    try {
      await deletePlaceMenu(m);
      void menusQuery.refetch(true);
    } catch (e) {
      setMenuError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
    }
  };

  const remove = async () => {
    if (!user || !place) return;
    setBusy(true);
    try {
      await deleteReview(user.id, place.id);
      void refresh();
      router.replace(placeHref(slug, from));
    } catch (e) {
      setError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
      setBusy(false);
    }
  };

  if (placeQuery.loading || (more && !hydrated && !mineQuery.error)) {
    return (
      <Screen>
        <TopBar title={strings.review.title} onBack={back} />
        <Skeleton height={28} width="60%" />
        <Skeleton height={120} />
      </Screen>
    );
  }
  if (!place || place.status !== 'published') {
    return (
      <Screen>
        <TopBar title={strings.review.title} onBack={back} />
        <EmptyState icon="map-pin" title={strings.place.notFound} actionLabel={strings.notFound.home} onAction={() => router.replace('/')} />
      </Screen>
    );
  }
  if (workForbidden(place.laptop_hours, place.laptop_source)) {
    return (
      <Screen>
        <TopBar title={strings.review.title} onBack={back} />
        <EmptyState
          icon="slash"
          title={strings.review.workForbiddenTitle}
          body={noWorkNotice(place.no_work_reason, place.laptop_source).body}
          actionLabel={nextSlug ? strings.review.workForbiddenNext : strings.review.workForbiddenBack}
          onAction={nextSlug ? goNext : () => router.replace(placeHref(slug, from))}
        />
      </Screen>
    );
  }

  if (done) {
    const next = (nextQuery.data ?? []).filter((p) => p.id !== place.id).slice(0, 5);
    const reward = done.isNew
      ? reviewReward({ body: done.bodyText, first: done.first, photos: done.photosSent, facts: done.newFacts })
      : factsReward(done.newFacts);
    return (
      <Screen>
        <Head>
          <title>{`${strings.review.saved} · Cosurfing`}</title>
        </Head>
        <TopBar title={place.name} onBack={() => router.replace(placeHref(slug, from))} />
        <View style={styles.thanks}>
          <Text variant="title">
            {focused
              ? strings.review.moreSaved
              : photosGoLive
                ? strings.review.saved
                : done.isNew
                  ? strings.review.savedPending
                  : strings.review.editPendingNote}
          </Text>
        </View>
        {reward ? (
          <RewardSummary
            lines={reward.lines}
            total={reward.total}
            name={profile?.display_name ?? 'Cosurfer'}
            avatarPath={profile?.avatar_path ?? null}
            points={profile?.points ?? reward.total}
            pending={profile?.points_pending ?? 0}
            note={done.first && !photosGoLive ? strings.review.rewardPending : null}
            onContributeMore={done.isNew ? askMore : undefined}
            onProfile={user ? () => router.push(`/u/${user.id}`) : undefined}
          />
        ) : null}
        {done.photosSent > 0 ? <Notice tone="success" body={photosGoLive ? strings.photos.thanksLive(done.photosSent) : strings.photos.thanks(done.photosSent)} /> : null}
        {done.photosFailed > 0 ? (
          <Notice
            tone="danger"
            body={done.photoFailReason ? `${strings.review.photosFailed(done.photosFailed)} ${done.photoFailReason}` : strings.review.photosFailed(done.photosFailed)}
          />
        ) : null}

        {nextSlug ? (
          <>
            <View style={styles.block}>
              <Text variant="heading">{nextPlaceQuery.data ? strings.review.queueNext(nextPlaceQuery.data.name) : strings.review.nextTitle}</Text>
              <Text tone="muted">{strings.review.nextBody}</Text>
            </View>
            <Button title={strings.review.queueNextButton(queue.length)} icon="arrow-right" size="lg" fullWidth onPress={goNext} />
            <Button title={strings.review.nextSkip} variant="ghost" onPress={() => router.replace(placeHref(slug, from))} />
          </>
        ) : inQueue ? (
          <>
            <Notice tone="success" body={strings.review.queueFinished} />
            <Button title={strings.review.nextSkip} size="lg" fullWidth onPress={() => router.replace(placeHref(slug, from))} />
          </>
        ) : (
          <>
            <View style={styles.block}>
              <Text variant="heading">{strings.review.nextTitle}</Text>
              <Text tone="muted">{strings.review.nextBody}</Text>
            </View>
            {nextQuery.loading ? (
              <Skeleton height={160} />
            ) : next.length === 0 ? (
              <Notice tone="success" body={strings.review.nextNone} />
            ) : (
              <View style={styles.nextList}>
                {next.map((p) => (
                  <Pressable
                    key={p.id}
                    onPress={() => router.replace(withFrom(`/place/${p.slug}/review?src=quick`, from))}
                    accessibilityRole="button"
                    style={({ pressed }) => [styles.nextItem, pressed && styles.pressed]}
                  >
                    <View style={styles.nextText}>
                      <Text variant="bodyStrong" numberOfLines={1}>
                        {p.name}
                      </Text>
                      <View style={styles.nextMeta}>
                        <CategoryBadge category={p.category} />
                        {p.address ? (
                          <Text variant="caption" tone="muted" numberOfLines={1} style={styles.shrink}>
                            {p.address}
                          </Text>
                        ) : null}
                      </View>
                    </View>
                    <ScoreBadge score={p.work_score} size="sm" />
                    <Text variant="smallStrong" tone="accent">
                      {strings.place.rateThis}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}
            <Button title={strings.review.nextSkip} variant="ghost" onPress={() => router.replace(placeHref(slug, from))} />
          </>
        )}
      </Screen>
    );
  }

  const web = place.web_facts ?? {};
  const summaries = summarizeFacts(web, factsQuery.data ?? []);
  const factKeys = FACT_KEYS.filter(
    (k) => factAppliesTo(k, place.category) || summaries.some((s) => s.key === k) || myFactsQuery.data?.[k] !== undefined,
  );
  const lastPriceKey = [...factKeys].reverse().find((k) => PRICE_FACT_KEYS.includes(k)) ?? null;
  const myMenuPhotos = (menusQuery.data ?? []).filter((m) => m.kind !== 'hours' && m.is_own);
  const menuPhotosSection = (
    <View style={styles.block}>
      <Text variant="caption" tone="muted">
        {strings.review.menuPhotosHint}
      </Text>
      {myMenuPhotos.length > 0 ? (
        <MenuGallery showHint={false} menus={myMenuPhotos} onDelete={removeMenu} canDelete={() => true} />
      ) : null}
      {menuError ? <Notice tone="danger" body={menuError} /> : null}
      {menuSaved > 0 ? (
        <Notice tone="success" body={photosGoLive ? strings.review.menuSaved(menuSaved) : strings.review.menuSavedPending(menuSaved)} />
      ) : null}
      <Button
        title={menuBusy ?? strings.review.addMenuPhotos}
        icon="camera"
        variant="secondary"
        size="sm"
        loading={menuBusy !== null}
        disabled={menuBusy !== null}
        onPress={uploadMenus}
        style={styles.selfStart}
      />
    </View>
  );
  const confirmable = summaries.filter((s) => {
    const state = factKeys.includes(s.key) ? confirmState(facts, s, web) : null;
    return state !== null && state !== 'confirmed';
  });
  const he = strings.hours.editor;
  const setChoice = (key: FactKey, value: FactValue) =>
    setFacts((f) => {
      const choices = { ...f.choices };
      if (choices[key] === value) delete choices[key];
      else choices[key] = value;
      return { ...f, choices };
    });

  const columns = gridWidth > 0 ? Math.max(THUMB_MIN_COLUMNS, Math.floor((gridWidth + THUMB_GAP) / (THUMB_TARGET + THUMB_GAP))) : 0;
  const thumbSize = columns > 0 ? Math.floor((gridWidth - THUMB_GAP * (columns - 1)) / columns) : THUMB_TARGET;
  const photoProgress = preparing ? (
    <ProgressBar
      value={preparing.total > 0 ? preparing.done / preparing.total : 0}
      label={strings.photos.preparing(Math.min(preparing.done + 1, preparing.total), preparing.total)}
    />
  ) : batch ? (
    <View style={styles.block}>
      <ProgressBar
        value={(photos.length - batch.total + batch.finished) / Math.max(1, photos.length)}
        label={strings.review.photosUploaded(uploadedPhotos, photos.length)}
      />
      <Text variant="caption" tone="muted">
        {strings.photos.keepOpen}
      </Text>
    </View>
  ) : null;
  const photoFailNotice =
    saved && failedPhotos.length > 0 && !uploading ? (
      <Notice
        tone="danger"
        body={[strings.review.photosFailed(failedPhotos.length), uploads[failedPhotos[0]!]?.error, strings.review.photosRetryHint].filter(Boolean).join(' ')}
      />
    ) : null;

  const photosCard = (
    <View style={styles.card}>
      <View style={styles.block}>
        <View style={styles.labelRow}>
          <Text variant="bodyStrong">{`${strings.review.photos} (${strings.common.optional})`}</Text>
          {!own ? <PointsHint text={strings.review.pointsHintPhotos} /> : null}
        </View>
        <Text variant="caption" tone="muted">
          {strings.review.photosHint} {strings.review.photosMax(MAX_REVIEW_PHOTOS)}
        </Text>
      </View>
      {photos.length > 0 ? (
        <>
          <Text variant="caption" tone="muted">
            {strings.review.photosCount(photos.length, MAX_REVIEW_PHOTOS)}
          </Text>
          <View style={styles.thumbs} onLayout={(e) => setGridWidth(e.nativeEvent.layout.width)}>
            {photos.map((uri) => {
              const state = uploads[uri]?.status;
              return (
                <View key={uri} style={[styles.thumb, { width: thumbSize, height: thumbSize }]}>
                  <Image source={{ uri }} style={styles.thumbImage} contentFit="cover" />
                  {state === 'queued' || state === 'uploading' ? (
                    <View style={styles.thumbOverlay}>{state === 'uploading' ? <ActivityIndicator color={colors.surface} /> : null}</View>
                  ) : null}
                  {state === 'failed' ? (
                    <Pressable
                      onPress={() => void retryPhoto(uri)}
                      disabled={uploading}
                      accessibilityRole="button"
                      accessibilityLabel={strings.review.retryPhoto}
                      style={[styles.thumbOverlay, styles.thumbFailed]}
                    >
                      <Icon name="refresh-cw" size={18} color={colors.surface} />
                    </Pressable>
                  ) : null}
                  {state === 'done' ? (
                    <View style={styles.thumbDone}>
                      <Icon name="check" size={12} color={colors.surface} />
                    </View>
                  ) : state === 'queued' || state === 'uploading' ? null : (
                    <Pressable
                      onPress={() => setPhotos((p) => p.filter((u) => u !== uri))}
                      disabled={busy || uploading}
                      hitSlop={6}
                      accessibilityRole="button"
                      accessibilityLabel={strings.review.removePhoto}
                      style={styles.thumbRemove}
                    >
                      <Icon name="x" size={14} color={colors.surface} />
                    </Pressable>
                  )}
                </View>
              );
            })}
          </View>
        </>
      ) : null}
      {photoProgress}
      {photos.length < MAX_REVIEW_PHOTOS ? (
        <Button
          title={strings.review.addPhotos}
          icon="camera"
          variant="secondary"
          size="sm"
          onPress={addPhotos}
          loading={preparing !== null}
          disabled={busy || uploading}
          style={styles.selfStart}
        />
      ) : null}
      {photos.length > 0 ? (
        <Text variant="caption" tone="muted">
          {strings.photos.rules}
          {photosGoLive ? '' : ` ${strings.photos.reviewNote}`}
        </Text>
      ) : null}
      {photoError ? <Notice tone="danger" body={photoError} /> : null}
      {photoFailNotice}
    </View>
  );
  const submitTitle = uploading
    ? strings.review.photosUploadingButton(uploadedPhotos, photos.length)
    : preparing
      ? strings.review.photosPreparingButton
      : saved
        ? pendingPhotos.length > 0
          ? strings.review.photosRetry(pendingPhotos.length)
          : strings.review.photosDone
        : focused
          ? strings.review.moreSubmit
          : own
            ? strings.review.update
            : strings.review.submit;
  // While photos upload the button stays visible with its count instead of turning into a bare spinner.
  const submitButton = (
    <>
      <Button
        title={submitTitle}
        icon={uploading ? undefined : saved && pendingPhotos.length > 0 ? 'refresh-cw' : undefined}
        size="lg"
        fullWidth
        loading={busy && !uploading}
        disabled={uploading || preparing !== null}
        onPress={submit}
      />
      {saved && failedPhotos.length > 0 && !uploading ? (
        <Button title={strings.review.photosContinue} variant="ghost" onPress={() => void continueWithoutFailed()} disabled={busy} />
      ) : null}
    </>
  );

  return (
    <Screen>
      <Head>
        <title>{`Review · ${place.name} · Cosurfing`}</title>
      </Head>
      <TopBar title={focused ? strings.review.moreTitle : own ? strings.place.editReview : strings.place.writeReview} onBack={back} />
      <View style={styles.intro}>
        {inQueue ? (
          <Text variant="smallStrong" tone="accent">
            {strings.review.queueProgress(position, total)}
          </Text>
        ) : null}
        <CategoryBadge category={place.category} />
        <Text variant="title">{place.name}</Text>
        <Text tone="muted">{place.address ?? place.city.name}</Text>
        {!own ? (
          <Button
            title={strings.review.noWorkInstead}
            icon="slash"
            variant="ghost"
            size="sm"
            onPress={() => router.push(withFrom(`/place/${slug}/report?kind=no_work`, from))}
            style={styles.selfStart}
          />
        ) : null}
      </View>
      {!own && place.review_count === 0 ? <Notice tone="success" body={strings.review.pointsHintFirst} /> : null}

      {focused ? (
        <View style={styles.block}>
          <Text variant="heading">{strings.review.moreHeading}</Text>
          <Text variant="small" tone="muted">
            {strings.review.moreHint}
          </Text>
        </View>
      ) : (
        <View style={[styles.card, styles.essentials]}>
          <View style={styles.block}>
            <Text variant="heading">{strings.review.essentials}</Text>
            <Text variant="caption" tone="muted">
              {strings.review.essentialsHint}
            </Text>
          </View>
          <View style={styles.block}>
            <View style={styles.labelRow}>
              <Text variant="smallStrong">{strings.review.rating}</Text>
              {!own ? <PointsHint text={strings.review.pointsHintRating} /> : null}
            </View>
            <Text variant="caption" tone="muted">
              {strings.review.ratingHint}
            </Text>
            <View style={styles.starsRow}>
              <Stars value={form.rating} size={32} onChange={(v) => set('rating', v)} />
              {form.rating > 0 ? (
                <Text variant="small" tone="muted">
                  {form.rating} / 5
                </Text>
              ) : null}
            </View>
          </View>
          <Input
            label={strings.review.bodyLabel}
            value={form.body}
            onChangeText={(v) => set('body', v)}
            placeholder={strings.review.bodyPlaceholder}
            multiline
            maxLength={2000}
            error={error}
            hint={
              own
                ? `${form.body.trim().length} / 2000`
                : `${form.body.trim().length} / 2000 · ${strings.review.pointsHintText(form.body.trim().length, POINTS.longTextChars)}`
            }
          />
        </View>
      )}

      {focused ? null : (
        <>
          {photosCard}
          {submitButton}
          {factError ? <Notice tone="danger" body={strings.review.fixOptionalBelow} /> : null}

          <View style={styles.optionalHeader}>
            <Text variant="heading">{strings.review.optionalTitle}</Text>
            <Text variant="small" tone="muted">
              {strings.review.optionalHint}
            </Text>
          </View>
        </>
      )}

      <View style={styles.card}>
        <View style={styles.block}>
          <Text variant="bodyStrong">{strings.review.details}</Text>
          <Text variant="caption" tone="muted">
            {strings.review.detailsHint}
          </Text>
        </View>
        {DETAILS.map((d) => (
          <View key={d.key} style={styles.detailRow}>
            <Text variant="small" style={styles.detailLabel}>
              {d.label}
            </Text>
            <Stars
              value={form[d.key] ?? 0}
              size={24}
              onChange={(v) => set(d.key, form[d.key] === v ? null : v)}
            />
          </View>
        ))}
        <View style={styles.block}>
          <Text variant="small">{strings.review.callsOk}</Text>
          <View style={styles.chips}>
            <Chip label={strings.common.yes} icon="check" selected={form.calls_ok === true} onPress={() => set('calls_ok', form.calls_ok === true ? null : true)} />
            <Chip label={strings.common.no} icon="x" selected={form.calls_ok === false} onPress={() => set('calls_ok', form.calls_ok === false ? null : false)} />
          </View>
        </View>
      </View>

      <View style={styles.card}>
        <View style={styles.block}>
          <View style={styles.labelRow}>
            <Text variant="bodyStrong">{strings.review.facts}</Text>
            {!own || focused ? <PointsHint text={strings.review.pointsHintFacts} /> : null}
          </View>
          <Text variant="caption" tone="muted">
            {strings.review.factsHint}
          </Text>
        </View>
        {confirmable.length >= 2 ? (
          <Button
            title={strings.review.confirmAllFacts}
            icon="check-circle"
            variant="secondary"
            size="sm"
            onPress={() => {
              setFacts((f) => confirmable.reduce((d, s) => withConfirmedFact(d, s, web) ?? d, f));
              setFactError(null);
            }}
            style={styles.selfStart}
          />
        ) : null}
        {factKeys.map((key) => {
          const current = summaries.find((s) => s.key === key);
          const state = confirmState(facts, current, web);
          const currentRow = current ? (
            <CurrentValueRow
              text={strings.review.factsCurrently(current.display)}
              state={state}
              onConfirm={() => {
                setFacts((f) => withConfirmedFact(f, current, web) ?? f);
                if (factError?.key === key) setFactError(null);
              }}
            />
          ) : null;
          const label = strings.place.factLabels[key];
          const errorText = factError?.key === key ? (
            <Text variant="caption" tone="danger">
              {factError.message}
            </Text>
          ) : null;
          if (isPassKey(key)) {
            const currency = dayPassCurrency(web);
            const field = PASS_DRAFT_FIELD[key];
            const passBlock = (
              <View style={styles.passGroup}>
                <Text variant="bodyStrong">{`${label} (${currency})`}</Text>
                {key === 'day_pass' ? (
                  <>
                    <View style={styles.chips}>
                      <Chip
                        label={strings.review.dayPassFree}
                        selected={facts.dayFree}
                        onPress={() => {
                          setFacts((f) => ({ ...f, dayFree: !f.dayFree, dayPass: '' }));
                          if (factError?.key === key) setFactError(null);
                        }}
                      />
                    </View>
                  </>
                ) : null}
                {key === 'day_pass' && facts.dayFree ? null : (
                  <Input
                    value={facts[field]}
                    onChangeText={(v) => setFacts((f) => ({ ...f, [field]: v }))}
                    placeholder={strings.review.dayPassPlaceholder(currency)}
                    keyboardType="decimal-pad"
                    maxLength={10}
                    error={factError?.key === key ? factError.message : null}
                  />
                )}
                <View style={styles.passNote}>
                  <Input
                    label={strings.review.passNote}
                    value={facts[PASS_NOTE_FIELD[key]]}
                    onChangeText={(v) => setFacts((f) => ({ ...f, [PASS_NOTE_FIELD[key]]: v }))}
                    placeholder={strings.review.passNotePlaceholder}
                    maxLength={200}
                  />
                </View>
                {currentRow}
              </View>
            );
            return (
              <Fragment key={key}>
                {passBlock}
                {key === lastPriceKey ? menuPhotosSection : null}
              </Fragment>
            );
          }
          if (key === 'meeting_room_hour') {
            const currency = meetingRoomCurrency(web);
            return (
              <View key={key} style={styles.block}>
                <Input
                  label={`${label} (${currency})`}
                  value={facts.meetingHour}
                  onChangeText={(v) => setFacts((f) => ({ ...f, meetingHour: v }))}
                  placeholder={strings.review.meetingRoomPricePlaceholder(currency)}
                  hint={strings.review.meetingRoomHint}
                  keyboardType="decimal-pad"
                  maxLength={10}
                  error={factError?.key === key ? factError.message : null}
                />
                {currentRow}
              </View>
            );
          }
          if (key === 'meeting_room_details') {
            return (
              <View key={key} style={styles.block}>
                <Input
                  label={label}
                  value={facts.meetingDetails}
                  onChangeText={(v) => setFacts((f) => ({ ...f, meetingDetails: v }))}
                  placeholder={strings.review.meetingRoomDetailsPlaceholder}
                  multiline
                  maxLength={300}
                  error={factError?.key === key ? factError.message : null}
                />
                {currentRow}
              </View>
            );
          }
          if (key === 'laptop_hours') {
            return (
              <View key={key} style={styles.block}>
                <Text variant="small">{label}</Text>
                <Text variant="caption" tone="muted">
                  {he.reviewLaptopHint}
                </Text>
                {currentRow}
                {facts.laptop ? (
                  <>
                    <LaptopHoursEditor
                      value={facts.laptop}
                      onChange={(laptop) => setFacts((f) => ({ ...f, laptop }))}
                      hours={facts.hours ?? place.hours}
                    />
                    <Button
                      title={he.reviewRemove}
                      icon="x"
                      variant="ghost"
                      size="sm"
                      onPress={() => setFacts((f) => ({ ...f, laptop: null }))}
                      style={styles.selfStart}
                    />
                  </>
                ) : (
                  <Button
                    title={he.reviewLaptopAdd}
                    icon="monitor"
                    variant="secondary"
                    size="sm"
                    onPress={() => setFacts((f) => ({ ...f, laptop: fullLaptopWeek(null) }))}
                    style={styles.selfStart}
                  />
                )}
                {errorText}
              </View>
            );
          }
          if (key === 'opening_hours') {
            const myHoursPhotos = (menusQuery.data ?? []).filter((m) => m.kind === 'hours' && m.is_own);
            const currentHours = place.hours;
            return (
              <View key={key} style={styles.block}>
                <Text variant="small">{label}</Text>
                {currentRow}
                {facts.hours ? (
                  <>
                    <WeeklyHoursEditor
                      value={facts.hours}
                      onChange={(hours) => setFacts((f) => ({ ...f, hours }))}
                      category={place.category}
                    />
                    <Button
                      title={he.reviewRemove}
                      icon="x"
                      variant="ghost"
                      size="sm"
                      onPress={() => setFacts((f) => ({ ...f, hours: null }))}
                      style={styles.selfStart}
                    />
                  </>
                ) : (
                  <>
                    {facts.legacyHours ? (
                      <View style={styles.legacy}>
                        <Text variant="caption" tone="muted">
                          {he.reviewOldText(facts.legacyHours)}
                        </Text>
                        <View style={styles.chips}>
                          <Button
                            title={he.reviewConvert}
                            icon="refresh-cw"
                            variant="secondary"
                            size="sm"
                            loading={converting}
                            onPress={() => void convertLegacyHours()}
                          />
                          <Button
                            title={he.reviewRemove}
                            icon="x"
                            variant="ghost"
                            size="sm"
                            onPress={() => setFacts((f) => ({ ...f, legacyHours: null }))}
                          />
                        </View>
                      </View>
                    ) : null}
                    <View style={styles.chips}>
                      <Button
                        title={he.reviewAdd}
                        icon="clock"
                        variant="secondary"
                        size="sm"
                        onPress={() => setFacts((f) => ({ ...f, hours: presetHours(defaultPreset(place.category)) }))}
                      />
                      {currentHours ? (
                        <Button
                          title={he.reviewStartCurrent}
                          icon="copy"
                          variant="ghost"
                          size="sm"
                          onPress={() => setFacts((f) => ({ ...f, hours: normalizeWeek(currentHours) }))}
                        />
                      ) : null}
                    </View>
                  </>
                )}
                {errorText}
                <Text variant="caption" tone="muted">
                  {strings.review.hoursPhotosHint}
                </Text>
                {myHoursPhotos.length > 0 ? (
                  <MenuGallery kind="hours" showHint={false} menus={myHoursPhotos} onDelete={removeHours} canDelete={() => true} />
                ) : null}
                {hoursError ? <Notice tone="danger" body={hoursError} /> : null}
                {hoursSaved > 0 ? (
                  <Notice
                    tone="success"
                    body={photosGoLive ? strings.review.hoursSaved(hoursSaved) : strings.review.hoursSavedPending(hoursSaved)}
                  />
                ) : null}
                <Button
                  title={hoursBusy ?? strings.review.addHoursPhotos}
                  icon="camera"
                  variant="secondary"
                  size="sm"
                  loading={hoursBusy !== null}
                  disabled={hoursBusy !== null}
                  onPress={uploadHours}
                  style={styles.selfStart}
                />
              </View>
            );
          }
          return (
            <Fragment key={key}>
              <View style={styles.block}>
                <Text variant="small">{label}</Text>
                {currentRow}
                <View style={styles.chips}>
                  {factChoices(key, web).map((c) => (
                    <Chip
                      key={String(c.value)}
                      label={c.label}
                      selected={facts.choices[key] === c.value}
                      onPress={() => setChoice(key, c.value)}
                    />
                  ))}
                </View>
              </View>
              {key === lastPriceKey ? menuPhotosSection : null}
            </Fragment>
          );
        })}
        {lastPriceKey ? null : menuPhotosSection}
      </View>

      {error ? <Notice tone="danger" body={error} /> : null}
      {focused ? null : photoProgress}
      {focused ? null : photoFailNotice}
      {submitButton}
      {nextSlug ? (
        <Button title={strings.review.queueSkip} variant="ghost" icon="skip-forward" onPress={goNext} disabled={busy} />
      ) : null}
      {own && !focused ? <Button title={strings.review.delete} variant="danger" icon="trash-2" onPress={remove} disabled={busy} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  intro: {
    gap: spacing.xs,
    alignItems: 'flex-start',
  },
  block: {
    gap: spacing.xs,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  pointsHint: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colors.warningSoft,
  },
  pointsHintText: {
    color: colors.warning,
  },
  passGroup: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  passNote: {
    marginLeft: spacing.xs,
    paddingLeft: spacing.md,
    borderLeftWidth: 2,
    borderLeftColor: colors.accent,
  },
  starsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    alignSelf: 'flex-start',
  },
  card: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.bgSubtle,
    borderWidth: 1,
    borderColor: colors.border,
  },
  essentials: {
    backgroundColor: colors.surface,
    borderColor: colors.accent,
    borderWidth: 2,
  },
  optionalHeader: {
    gap: spacing.xs,
    paddingTop: spacing.lg,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    flexWrap: 'wrap',
  },
  detailLabel: {
    flexShrink: 1,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  thanks: {
    gap: spacing.md,
    alignItems: 'flex-start',
  },
  nextList: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  nextItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  pressed: {
    backgroundColor: colors.bgSubtle,
  },
  nextText: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  nextMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  shrink: {
    flexShrink: 1,
  },
  thumbs: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: THUMB_GAP,
  },
  thumb: {
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.bgMuted,
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  thumbOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.overlay,
  },
  thumbFailed: {
    backgroundColor: 'rgba(201, 71, 61, 0.7)',
  },
  thumbDone: {
    position: 'absolute',
    bottom: 4,
    right: 4,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.success,
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbRemove: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  selfStart: {
    alignSelf: 'flex-start',
  },
  legacy: {
    gap: spacing.xs,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  currentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  confirmed: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  confirmPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.accent,
  },
});
