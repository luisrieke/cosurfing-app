import Head from 'expo-router/head';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Linking, Platform, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';

import { CheckIns } from '@/components/CheckIns';
import { RankedPlaceRow } from '@/components/city/RankedPlaceRow';
import { HoursCard } from '@/components/hours';
import { InquiryButton } from '@/components/Inquiry';
import { PhotoGallery } from '@/components/PhotoGallery';
import { AddPhotos } from '@/components/place/AddPhotos';
import { InviteToReview } from '@/components/place/InviteToReview';
import { OwnerCta } from '@/components/place/OwnerCta';
import { VenueOffersSection } from '@/components/place/VenueOffers';
import { PlaceContact } from '@/components/place/PlaceContact';
import { PlaceEvidence } from '@/components/place/PlaceEvidence';
import { PlaceMapPreview } from '@/components/place/PlaceMapPreview';
import { PlaceQrModal } from '@/components/place/PlaceQrModal';
import { PlaceOrganizer } from '@/components/place/PlaceOrganizer';
import { PlaceRetreatReviews, PlaceRetreats } from '@/components/place/PlaceRetreats';
import { QuickRating } from '@/components/place/QuickRating';
import {
  DetailRatings,
  FactTable,
  MeetingRoomsCard,
  MenuGallery,
  MenuPriceList,
  OfferList,
  RatingDistribution,
  ScoreBreakdownCard,
  ScoreInfoModal,
  SpeedTestHistory,
  VenueFactsList,
  WifiNoteList,
  hardFacts,
  hoursText,
  mobileFacts,
  showMeetingRooms,
  wifiFacts,
  type FactVoting,
} from '@/components/place/PlaceSections';
import { ReviewItem, Stars } from '@/components/Reviews';
import { ScoreBadge } from '@/components/ScoreBadge';
import { SignupBanner } from '@/components/SignupBanner';
import { SignupGate } from '@/components/SignupGate';
import { TransparencyLink } from '@/components/TransparencyLink';
import { SignupInterstitial } from '@/components/SignupInterstitial';
import { SiteFooter } from '@/components/SiteFooter';
import { SaveButton } from '@/components/SaveButton';
import { SiteHeader, SiteHeaderSpacer } from '@/components/SiteHeader';
import { SpeedTestPanel } from '@/components/SpeedTest';
import { Button, CategoryBadge, EmptyState, ErrorState, Icon, IconButton, Notice, Section, Skeleton, Text, Toast } from '@/components/ui';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import { useContentLanguage } from '@/hooks/useContentLanguage';
import { useFactVoting } from '@/hooks/useFactVoting';
import { useNow } from '@/hooks/useNow';
import { usePlaceAbout } from '@/hooks/usePlaceAbout';
import { useQuery } from '@/hooks/useQuery';
import { useStarAutosave } from '@/hooks/useStarAutosave';
import { useStickySidebar } from '@/hooks/useStickySidebar';
import { useAuth } from '@/lib/auth';
import { hasNonGuestAccess } from '@/lib/categories';
import { env, isSupabaseConfigured } from '@/lib/env';
import { effectiveAccess, lastHoursUpdate, summarizeFacts } from '@/lib/facts';
import { factVotes } from '@/lib/factVotes';
import { displayAddress, formatDate, formatRating, hostFromUrl } from '@/lib/format';
import { retreatRatingAverage } from '@/lib/retreats';
import {
  canShowInterstitial,
  dismissInterstitial,
  firstPlaceViewToday,
  markInterstitialShown,
  recordPlaceView,
  signUpHref,
} from '@/lib/funnel';
import { openDirections } from '@/lib/geo';
import { workForbidden } from '@/lib/hours';
import { lastMapView, mapHref, placeHref, withFrom } from '@/lib/mapReturn';
import { noWorkNotice } from '@/lib/placeReports';
import { deletePlaceMenu, deleteWifiNote } from '@/lib/photoUpload';
import {
  deleteOffer,
  deleteSpeedTest,
  getCityRanking,
  getPlaceBySlug,
  getPlaceEvidence,
  getPlaceFacts,
  getMenuPrices,
  getPlaceMenus,
  getPlaceOffers,
  getPlacePhotos,
  getPlaceRank,
  getPlaceRatingStats,
  getPlaceRetreatReviews,
  getPlaceReviews,
  getPlaceSpeedTests,
  getPlaceWifiNotes,
  getReviewUnlockQuota,
  trackPlaceView,
  unlockReview,
  UnlockLimitError,
} from '@/lib/queries';
import { strings } from '@/lib/strings';
import { colors, layout, radius, spacing } from '@/lib/theme';
import {
  defaultRankingFilters,
  type PlaceCategory,
  type PlaceMenu,
  type PlaceOffer,
  type PlaceReportKind,
  type PlaceWifiNote,
  type SpeedTest,
  type SpeedTestKind,
  type YesNoUnknown,
} from '@/lib/types';

const INTERSTITIAL_AFTER_VIEWS = 2;
const INTERSTITIAL_DELAY_MS = 4_000;

const ALSO_IN: Record<PlaceCategory, (city: string) => string> = {
  coworking: strings.place.alsoIn,
  cafe: strings.place.alsoIn,
  library: strings.place.alsoIn,
  coliving: strings.place.alsoInColiving,
  active: strings.place.alsoInActive,
  hotel: strings.place.alsoInHotel,
};

function nonGuestBody(category: 'active' | 'hotel', value: YesNoUnknown, note: string | null): string {
  const p = strings.place;
  if (category === 'active') {
    return value === 'yes' ? p.activeBodyYes(note) : value === 'no' ? p.activeBodyNo(note) : p.activeBodyUnknown;
  }
  return value === 'yes' ? p.hotelBodyYes(note) : value === 'no' ? p.hotelBodyNo(note) : p.hotelBodyUnknown;
}

function confirm(message: string, onYes: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(message)) onYes();
    return;
  }
  Alert.alert(message, undefined, [
    { text: strings.common.cancel, style: 'cancel' },
    { text: strings.common.delete, style: 'destructive', onPress: onYes },
  ]);
}

export default function PlaceScreen() {
  const { slug, from } = useLocalSearchParams<{ slug: string; from?: string }>();
  const fromMap = from === 'map';
  const selfHref = placeHref(slug!, from);
  const router = useRouter();
  const { width } = useBreakpoint();
  const sticky = useStickySidebar();
  const now = useNow();
  const { user, isAdmin, ready } = useAuth();
  const [flash, setFlash] = useState<string | null>(null);
  const [interstitial, setInterstitial] = useState(false);
  const [unlocking, setUnlocking] = useState<string | null>(null);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [offerError, setOfferError] = useState<string | null>(null);
  const [wifiError, setWifiError] = useState<string | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [scoreInfo, setScoreInfo] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);

  const placeQuery = useQuery(`place:${slug}`, () => getPlaceBySlug(slug!), Boolean(slug) && isSupabaseConfigured);
  const place = placeQuery.data ?? null;
  const gateKey = `${isAdmin}:${user?.id ?? ''}`;
  const enabled = Boolean(place);
  const photosQuery = useQuery(`photos:${place?.id}:${gateKey}`, () => getPlacePhotos(place!.id), enabled);
  const reviewsQuery = useQuery(`reviews:${place?.id}:${gateKey}`, () => getPlaceReviews(place!.id), enabled);
  const popUpReviewsQuery = useQuery(`place-retreat-reviews:${place?.id}:${gateKey}`, () => getPlaceRetreatReviews(place!.id), enabled);
  const factsQuery = useQuery(`facts:${place?.id}:${gateKey}`, () => getPlaceFacts(place!.id), enabled);
  const factVoting = useFactVoting(place?.id, factsQuery.setData, factsQuery.refetch);
  const [voteSection, setVoteSection] = useState<'hard' | 'venue'>('hard');
  const offersQuery = useQuery(`offers:${place?.id}:${gateKey}`, () => getPlaceOffers(place!.id), enabled);
  const menusQuery = useQuery(`menus:${place?.id}:${gateKey}`, () => getPlaceMenus(place!.id), enabled);
  const menuPricesQuery = useQuery(`menu-prices:${place?.id}`, () => getMenuPrices(place!.id), enabled);
  const contentLanguage = useContentLanguage();
  const aboutQuery = usePlaceAbout(
    place?.id,
    enabled && Boolean(place?.description || place?.web_facts?.description),
  );
  const wifiNotesQuery = useQuery(`wifi-notes:${place?.id}:${gateKey}`, () => getPlaceWifiNotes(place!.id), enabled);
  const statsQuery = useQuery(`stats:${place?.id}:${gateKey}`, () => getPlaceRatingStats(place!.id), enabled && Boolean(user));
  const testsQuery = useQuery(`tests:${place?.id}:${gateKey}`, () => getPlaceSpeedTests(place!.id), enabled && Boolean(user));
  const quotaQuery = useQuery(`unlock-quota:${gateKey}`, getReviewUnlockQuota, Boolean(user));
  const placeId = place?.id;
  const rankQuery = useQuery(`rank:${place?.id}:${place?.work_score}`, () => getPlaceRank(place!.id), enabled);
  const coliving = place?.category === 'coliving';
  const nonGuest = place ? hasNonGuestAccess(place.category) : false;
  const moreCategory = place && nonGuest ? place.category : 'all';
  const moreQuery = useQuery(
    `more:${place?.city_id}:${moreCategory}`,
    () => getCityRanking(place!.city_id, { ...defaultRankingFilters, category: moreCategory }, 6),
    enabled,
  );
  const refetchStats = statsQuery.refetch;
  const starAutosave = useStarAutosave(user?.id, place?.id, 'quick', () => {
    void placeQuery.refetch(true);
    void reviewsQuery.refetch(true);
    void refetchStats(true);
  });
  const evidenceQuery = useQuery(
    `evidence:${place?.id}`,
    () => getPlaceEvidence(place!.id),
    enabled && (place?.source === 'discovery' || place?.category === 'active' || place?.category === 'hotel' || !!place?.subtype),
  );

  const refetchOffers = offersQuery.refetch;
  const refetchMenus = menusQuery.refetch;
  const refetchWifiNotes = wifiNotesQuery.refetch;
  const refetchPlace = placeQuery.refetch;
  const refetchFacts = factsQuery.refetch;
  const refetchPhotos = photosQuery.refetch;
  const refetchReviews = reviewsQuery.refetch;
  // Coming back from the review/costs/hours screens: pull fresh data quietly (no spinner).
  useFocusEffect(
    useCallback(() => {
      if (!placeId) return;
      void refetchOffers(true);
      void refetchMenus(true);
      void refetchWifiNotes(true);
      void refetchPlace(true);
      void refetchFacts(true);
      void refetchPhotos(true);
      void refetchReviews(true);
    }, [placeId, refetchOffers, refetchMenus, refetchWifiNotes, refetchPlace, refetchFacts, refetchPhotos, refetchReviews]),
  );

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 2500);
    return () => clearTimeout(t);
  }, [flash]);

  useEffect(() => {
    if (!placeId) return;
    void firstPlaceViewToday(placeId).then((first) => (first ? trackPlaceView(placeId) : undefined)).catch(() => undefined);
  }, [placeId]);

  // Visitors without an account get one sign-up interstitial from their second place on.
  useEffect(() => {
    if (!ready || user || !placeId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    void (async () => {
      const views = await recordPlaceView();
      if (cancelled || views < INTERSTITIAL_AFTER_VIEWS || !(await canShowInterstitial())) return;
      timer = setTimeout(() => {
        if (cancelled) return;
        markInterstitialShown();
        setInterstitial(true);
      }, INTERSTITIAL_DELAY_MS);
    })();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [ready, user, placeId]);

  const pageUrl = `${env.siteUrl}/place/${slug}`;
  const wide = width >= 1024;

  const share = async () => {
    if (!place) return;
    if (Platform.OS === 'web') {
      const nav = typeof navigator !== 'undefined' ? navigator : null;
      if (nav && 'share' in nav && typeof nav.share === 'function') {
        try {
          await nav.share({ title: place.name, url: pageUrl });
          return;
        } catch {
          /* fall through to clipboard */
        }
      }
      if (nav?.clipboard) {
        await nav.clipboard.writeText(pageUrl);
        setFlash(strings.common.linkCopied);
      }
      return;
    }
    await Share.share({ message: `${place.name} · ${pageUrl}`, url: pageUrl, title: place.name });
  };

  const requireUser = (next: string) => {
    if (user) return true;
    router.push(signUpHref(next));
    return false;
  };

  if (!isSupabaseConfigured) {
    return (
      <View style={styles.root}>
        <SiteHeader />
        <SiteHeaderSpacer />
        <Notice tone="warning" body={strings.common.backendNotConfigured} style={{ margin: spacing.lg }} />
      </View>
    );
  }

  if (placeQuery.loading) {
    return (
      <View style={styles.root}>
        <SiteHeader />
        <SiteHeaderSpacer />
        <View style={[styles.page, styles.skeletons]}>
          <Skeleton width="60%" height={32} />
          <Skeleton width="40%" height={16} />
          <Skeleton height={120} />
          <Skeleton height={320} />
        </View>
      </View>
    );
  }

  if (placeQuery.error) {
    return (
      <View style={styles.root}>
        <SiteHeader />
        <SiteHeaderSpacer />
        <ErrorState body={placeQuery.error.message} onAction={() => placeQuery.refetch()} />
      </View>
    );
  }

  if (!place) {
    return (
      <View style={styles.root}>
        <SiteHeader />
        <SiteHeaderSpacer />
        <EmptyState icon="map-pin" title={strings.place.notFound} actionLabel={strings.notFound.home} onAction={() => router.replace('/')} />
      </View>
    );
  }

  const reviews = reviewsQuery.data ?? [];
  const ownReview = reviews.find((r) => r.is_own);
  const lockedTexts = reviews.filter((r) => r.is_locked && r.has_body).length;
  const popUpReviews = popUpReviewsQuery.data ?? [];
  const popUpVisible = popUpReviews.filter((r) => r.status === 'visible').length;
  const popUpAvg = retreatRatingAverage(popUpReviews);
  const quota = quotaQuery.data ?? null;
  const canUnlock = Boolean(user && quota && !quota.unlimited && quota.remaining > 0);
  const photos = photosQuery.data ?? [];
  const canReview = place.status === 'published';
  const cityHref = `/${place.city.slug}` as const;
  const reviewHref = withFrom(`/place/${slug}/review` as const, from);
  const costsHref = withFrom(`/place/${slug}/costs` as const, from);
  const wifiHref = withFrom(`/place/${slug}/wifi` as const, from);
  const hoursHref = withFrom(`/place/${slug}/hours` as const, from);
  const wifiNotes = wifiNotesQuery.data ?? [];
  const lockedWifiNotes = wifiNotes.filter((n) => n.is_locked).length;
  const offers = offersQuery.data ?? [];
  const lockedOffers = offers.filter((o) => o.is_locked).length;
  const menus = (menusQuery.data ?? []).filter((m) => m.kind !== 'hours');
  const hoursPhotos = (menusQuery.data ?? []).filter((m) => m.kind === 'hours');
  const rank = rankQuery.data ?? null;
  const more = (moreQuery.data?.items ?? []).filter((p) => p.id !== place.id).slice(0, 5);
  const webFacts = place.web_facts ?? {};
  const venueFacts = summarizeFacts(webFacts, factsQuery.data ?? []);
  const access = effectiveAccess(place.access, venueFacts);
  const hardFactLines = hardFacts(place, venueFacts);
  const hardFactKeys = new Set(hardFactLines.flatMap((l) => (l.vote ? [l.vote.key] : [])));
  const hardFactsPending = hardFactLines.some((l) => l.vote && factVotes(factsQuery.data ?? [], l.vote.key).minePending);
  const voteFrom = (section: 'hard' | 'venue'): FactVoting['onVote'] =>
    canReview
      ? (key, value) => {
          setVoteSection(section);
          if (user) factVoting.vote(key, value);
          else requireUser(selfHref);
        }
      : undefined;
  const voteStatus = (section: 'hard' | 'venue') =>
    voteSection === section && (factVoting.status === 'saving' || factVoting.status === 'saved') ? (
      <View style={styles.voteStatus}>
        {factVoting.status === 'saved' ? <Icon name="check" size={14} color={colors.success} /> : null}
        <Text variant="caption" style={{ color: factVoting.status === 'saved' ? colors.success : colors.textMuted }}>
          {factVoting.status === 'saved' ? strings.place.hardFactsSaved : strings.place.hardFactsSaving}
        </Text>
      </View>
    ) : null;
  const accessNote = access === place.access ? place.access_note : null;
  const listingHours = hoursText(place, venueFacts);
  const showHours = !coliving || Boolean(place.hours || listingHours || hoursPhotos.length > 0);
  const about = aboutQuery.data;
  // The venue's own text stands in until the About text is written; one that says nothing is left out.
  const aboutLoading = about === undefined && !aboutQuery.error;
  const description = aboutLoading
    ? null
    : ((about?.status === 'ready' ? about[contentLanguage] : null) ??
      place.description ??
      (about?.status === 'unusable' ? null : (webFacts.description?.value ?? null)));
  const forbidden = workForbidden(place.laptop_hours, place.laptop_source);
  const inquirySubject = { id: place.id, slug: place.slug, name: place.name, city: place.city.name };
  const noWork = forbidden ? noWorkNotice(place.no_work_reason, place.laptop_source) : null;
  const contentWidth = Math.min(width, layout.maxWideWidth) - spacing.lg * 2 - (wide ? 340 + spacing.xl : 0);
  const galleryHeight = Math.min(Math.round(contentWidth * 0.56), 420);

  // Pops back to the map the user left (past any review or other screens opened since). After a reload the
  // map under this page never showed the user's view, so a fresh one opens on the place instead.
  const goCrumb = () => {
    if (!fromMap) return router.push(cityHref);
    const view = lastMapView();
    if (view) router.dismissTo(mapHref(view));
    else router.replace(mapHref({ lat: place.lat, lng: place.lng, zoom: 16 }));
  };

  const goReview = () => {
    if (requireUser(reviewHref)) router.push(reviewHref);
  };

  const goCosts = () => {
    if (requireUser(costsHref)) router.push(costsHref);
  };

  const goWifi = () => {
    if (requireUser(wifiHref)) router.push(wifiHref);
  };

  const goHours = () => {
    if (requireUser(hoursHref)) router.push(hoursHref);
  };

  const goReport = (kind?: PlaceReportKind) => {
    const href = withFrom(kind ? (`/place/${slug}/report?kind=${kind}` as const) : (`/place/${slug}/report` as const), from);
    if (requireUser(href)) router.push(href);
  };

  const mapPreview = <PlaceMapPreview place={place} onWrongPin={canReview ? () => goReport('location') : undefined} />;

  const removeOffer = async (offer: PlaceOffer) => {
    setOfferError(null);
    try {
      await deleteOffer(offer.id);
      await offersQuery.refetch(true);
    } catch (e) {
      setOfferError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
    }
  };

  const removeMenu = async (menu: PlaceMenu) => {
    setOfferError(null);
    try {
      await deletePlaceMenu(menu);
      await menusQuery.refetch(true);
    } catch (e) {
      setOfferError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
    }
  };

  const removeWifiNote = async (note: PlaceWifiNote) => {
    setWifiError(null);
    try {
      await deleteWifiNote(note);
      await wifiNotesQuery.refetch(true);
    } catch (e) {
      setWifiError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
    }
  };

  const unlock = async (reviewId: string) => {
    setUnlocking(reviewId);
    setUnlockError(null);
    try {
      const next = await unlockReview(reviewId);
      quotaQuery.setData(() => next);
      await reviewsQuery.refetch(true);
    } catch (e) {
      if (e instanceof UnlockLimitError) {
        setUnlockError(strings.place.unlockLimitReached);
        void quotaQuery.refetch(true);
      } else {
        setUnlockError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
      }
    } finally {
      setUnlocking(null);
    }
  };

  const scoreCard = (
    <View style={styles.scoreCard}>
      <View style={styles.scoreHead}>
        <ScoreBadge score={place.work_score} size="lg" />
        <View style={styles.scoreHeadText}>
          <View style={styles.scoreTitleRow}>
            <Text variant="bodyStrong">
              {strings.place.scoreTitle} {strings.place.scoreOutOf}
            </Text>
            {place.score_breakdown && !forbidden ? (
              <Pressable
                onPress={() => setScoreInfo(true)}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={strings.place.scoreInfo}
              >
                <Icon name="info" size={16} color={colors.textMuted} />
              </Pressable>
            ) : null}
          </View>
          {forbidden ? (
            <Text variant="caption" tone="muted">
              {strings.place.scoreWorkForbidden}
            </Text>
          ) : place.review_count === 0 ? (
            <Text variant="caption" tone="muted">
              {strings.place.scoreProvisional}
            </Text>
          ) : null}
          {rank !== null && !forbidden ? (
            <Pressable onPress={() => router.push(cityHref)} accessibilityRole="link">
              <Text variant="small" tone="accent">
                {(coliving ? strings.place.rankInColiving : strings.place.rankIn)(rank, place.city.name)}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>
      {coliving ? <InquiryButton subject={inquirySubject} hint={false} /> : null}
      {!forbidden && canReview ? (
        <View style={styles.quickRating}>
          <QuickRating
            key={`${place.id}:${user?.id ?? ''}`}
            placeId={place.id}
            userId={user?.id ?? null}
            ownReview={ownReview}
            autosave={starAutosave}
            onSignIn={(rating) => requireUser(withFrom(`/place/${slug}/review?rating=${rating}` as const, from))}
            onWriteReview={goReview}
          />
        </View>
      ) : null}
      {!coliving ? <InquiryButton subject={inquirySubject} variant="secondary" hint={false} /> : null}
      <View style={styles.cardActions}>
        <Button
          title={strings.common.directions}
          icon="navigation"
          variant="secondary"
          size="sm"
          onPress={() => openDirections(place, place.name)}
        />
      </View>
      {canReview ? (
        <View style={styles.flagActions}>
          {!forbidden ? (
            <Button title={strings.report.noWorkCta} icon="slash" variant="ghost" size="sm" onPress={() => goReport('no_work')} />
          ) : null}
          <Button title={strings.report.closedCta} icon="x-circle" variant="ghost" size="sm" onPress={() => goReport('closed')} />
        </View>
      ) : null}
    </View>
  );

  const onTestSaved = () => {
    void placeQuery.refetch(true);
    void testsQuery.refetch(true);
  };
  const removeSpeedTest = (test: SpeedTest) => {
    confirm(strings.place.confirmDeleteSpeedTest, async () => {
      setTestError(null);
      try {
        await deleteSpeedTest(test.id);
        await Promise.all([testsQuery.refetch(true), placeQuery.refetch(true)]);
      } catch (e) {
        setTestError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
      }
    });
  };
  const speedTest = <SpeedTestPanel placeId={place.id} onSaved={onTestSaved} />;
  const mobileSpeedTest = <SpeedTestPanel placeId={place.id} kind="mobile" countryCode={place.city.country_code} onSaved={onTestSaved} />;

  const testHistory = (kind: SpeedTestKind, count: number, empty: string) => {
    if (!user) {
      return count > 0 ? (
        <SignupGate compact title={strings.funnel.lockedSpeedTitle} body={strings.funnel.gateBody} />
      ) : (
        <Text tone="muted">{empty}</Text>
      );
    }
    if (testsQuery.loading && !testsQuery.data) return <Skeleton height={80} />;
    const tests = (testsQuery.data ?? []).filter((t) => (t.kind ?? 'wifi') === kind);
    if (tests.length === 0) return <Text tone="muted">{empty}</Text>;
    return (
      <>
        {testError ? <Notice tone="danger" body={testError} /> : null}
        <SpeedTestHistory tests={tests} onDelete={removeSpeedTest} canDelete={(t) => t.is_own} />
      </>
    );
  };

  return (
    <View style={styles.root}>
      <Head>
        <title>{`${place.name} · ${place.city.name} · Cosurfing`}</title>
        <meta
          name="description"
          content={
            description ??
            (coliving
              ? `${place.name}, a coliving in ${place.city.name}: workspace for residents, season, Wi‑Fi and reviews from remote workers.`
              : place.category === 'active'
                ? `${place.name} in ${place.city.name}: a sports venue to work from between sessions. Wi‑Fi, power outlets, access and opening hours.`
                : place.category === 'hotel'
                  ? `${place.name} in ${place.city.name}: a hotel lobby to work from. Wi‑Fi, power outlets, whether non-guests are welcome and reviews.`
                  : `${place.name} in ${place.city.name}: Wi‑Fi, power outlets, opening hours and reviews from remote workers.`)
          }
        />
      </Head>
      <SiteHeader />
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <SiteHeaderSpacer />
        <View style={styles.page}>
          <View style={styles.crumbs}>
            <Pressable onPress={goCrumb} accessibilityRole="link" style={styles.crumb}>
              <Icon name="arrow-left" size={14} color={colors.accent} />
              <Text variant="smallStrong" tone="accent">
                {fromMap ? strings.place.backToMap : strings.city.rankingTitle(place.city.name)}
              </Text>
            </Pressable>
            <View style={styles.crumbActions}>
              <IconButton icon="qr-code" accessibilityLabel={strings.place.qrCode} onPress={() => setQrOpen(true)} />
              <IconButton icon="share" accessibilityLabel={strings.common.share} onPress={share} />
              <SaveButton placeId={place.id} placeName={place.name} label />
            </View>
          </View>

          {flash ? <Notice tone="success" body={flash} /> : null}
          {place.status !== 'published' ? <Notice tone="warning" body={`${strings.admin.fields.status}: ${place.status}`} /> : null}

          <View style={styles.titleBlock}>
            <CategoryBadge category={place.category} subtype={place.subtype} />
            <Text variant="title">{place.name}</Text>
            {place.name_local && place.name_local !== place.name ? (
              <Text tone="muted">{place.name_local}</Text>
            ) : null}
            <View style={styles.metaRow}>
              {forbidden ? null : place.review_count > 0 && place.rating_avg !== null ? (
                <View style={styles.ratingRow}>
                  <Stars value={Math.round(Number(place.rating_avg))} size={14} />
                  <Text variant="smallStrong">{formatRating(place.rating_avg)}</Text>
                  <Text variant="small" tone="muted">
                    · {strings.place.reviewCount(place.review_count)}
                  </Text>
                </View>
              ) : popUpVisible > 0 && popUpAvg !== null ? (
                <View style={styles.ratingRow}>
                  <Stars value={Math.round(popUpAvg)} size={14} />
                  <Text variant="smallStrong">{formatRating(popUpAvg)}</Text>
                  <Text variant="small" tone="muted">
                    · {strings.retreats.placeReviewsShort(popUpVisible)}
                  </Text>
                </View>
              ) : (
                <Text variant="small" tone="muted">
                  {strings.ranking.noReviews}
                </Text>
              )}
              <Text variant="small" tone="muted">
                {forbidden ? '' : '· '}
                {displayAddress(place) ?? `${strings.place.address}: ${strings.common.unknown}`}
              </Text>
            </View>
          </View>

          {canReview && (place.closed_report_count ?? 0) > 0 ? (
            <View style={styles.notices}>
              <Notice tone="warning" title={strings.place.closedFlagTitle(place.closed_report_count!)} body={strings.place.closedFlagBody}>
                <Button
                  title={strings.place.closedFlagCta}
                  variant="ghost"
                  size="sm"
                  onPress={() => goReport('other')}
                  style={styles.selfStart}
                />
              </Notice>
            </View>
          ) : null}

          {noWork ? (
            <View style={styles.notices}>
              <Notice tone={noWork.tone} title={noWork.title} body={noWork.body} />
            </View>
          ) : place.no_work_flag ? (
            <View style={styles.notices}>
              <Notice
                tone={noWorkNotice(place.no_work_flag, null).tone}
                title={strings.place.noWorkFlagTitle[place.no_work_flag]}
                body={strings.place.noWorkFlagBody[place.no_work_flag]}
              >
                {canReview ? (
                  <Button
                    title={strings.place.noWorkFlagCta}
                    variant="ghost"
                    size="sm"
                    onPress={() => goReport('other')}
                    style={styles.selfStart}
                  />
                ) : null}
              </Notice>
            </View>
          ) : null}

          <PlaceOrganizer placeId={place.id} />

          <PlaceRetreats placeId={place.id} retreatsOnly={place.retreats_only} />

          {place.address_unconfirmed ? (
            <View style={styles.notices}>
              <Notice tone="warning" title={strings.place.addressUnconfirmedTitle} body={strings.place.addressUnconfirmedBody} />
            </View>
          ) : null}

          {!nonGuest && access === 'members' ? (
            <View style={styles.notices}>
              <Notice
                tone="warning"
                title={strings.place.membersOnlyTitle}
                body={accessNote ? `${strings.place.membersOnlyBody} ${accessNote}` : strings.place.membersOnlyBody}
              />
            </View>
          ) : null}

          {!nonGuest && access === 'application' ? (
            <View style={styles.notices}>
              <Notice
                tone="warning"
                title={strings.place.applicationOnlyTitle}
                body={accessNote ? `${strings.place.applicationOnlyBody} ${accessNote}` : strings.place.applicationOnlyBody}
              />
            </View>
          ) : null}

          {place.subtype && access !== 'members' ? (
            <View style={styles.notices}>
              <Notice
                tone={access === 'open' ? 'info' : 'warning'}
                title={strings.place.campusTitle}
                body={[strings.place.campusBody[access === 'open' || access === 'registration' ? access : 'unknown'], accessNote]
                  .filter(Boolean)
                  .join(' ')}
              />
            </View>
          ) : null}

          {coliving ? (
            <View style={styles.notices}>
              <Notice
                tone="warning"
                title={strings.place.colivingStayTitle}
                body={
                  place.non_guest_work === 'yes'
                    ? strings.place.colivingStayBodyDayPass(place.non_guest_note)
                    : strings.place.colivingStayBody
                }
              />
              <Notice
                tone="info"
                title={strings.place.colivingSeasonTitle}
                body={
                  place.season === 'seasonal'
                    ? strings.place.colivingSeasonal(place.season_note)
                    : strings.place.colivingSeasonBody
                }
              />
            </View>
          ) : null}

          {place.category === 'active' || place.category === 'hotel' ? (
            <View style={styles.notices}>
              <Notice
                tone={place.non_guest_work === 'no' ? 'warning' : 'info'}
                title={place.category === 'active' ? strings.place.activeTitle : strings.place.hotelTitle}
                body={nonGuestBody(place.category, place.non_guest_work, place.non_guest_note ?? accessNote)}
              />
            </View>
          ) : null}

          <View style={[styles.columns, wide && styles.columnsWide]}>
            <View style={styles.main}>
              {!forbidden ? (
                <>
                  {photos.length > 0 ? (
                    <View style={styles.gallery}>
                      <PhotoGallery
                        photos={photos}
                        category={place.category}
                        width={contentWidth}
                        height={galleryHeight}
                        loading={false}
                        onDeleted={() => void photosQuery.refetch(true)}
                        onSignIn={() => requireUser(`/place/${slug}`)}
                      />
                    </View>
                  ) : null}
                  {canReview ? (
                    <AddPhotos
                      placeId={place.id}
                      userId={user?.id ?? null}
                      onSignIn={() => requireUser(selfHref)}
                      onUploaded={() => void photosQuery.refetch(true)}
                    />
                  ) : null}
                </>
              ) : null}

              {!wide ? scoreCard : null}
              {!wide ? <Section title={strings.placeMap.title}>{mapPreview}</Section> : null}

              {!forbidden ? (
                <>
                  <Section
                    title={strings.place.hardFacts}
                    right={voteStatus('hard') ?? undefined}
                  >
                    <View style={styles.hardFacts}>
                      {canReview ? (
                        <Text variant="caption" tone="muted">
                          {strings.place.hardFactsHint}
                        </Text>
                      ) : null}
                      <FactTable
                        lines={hardFactLines}
                        onHelp={canReview ? goReview : undefined}
                        voting={{
                          entries: factsQuery.data ?? [],
                          onVote: voteFrom('hard'),
                        }}
                      />
                      {factVoting.status === 'error' && voteSection === 'hard' ? (
                        <Text variant="caption" tone="danger">
                          {strings.place.hardFactsError}
                        </Text>
                      ) : hardFactsPending ? (
                        <Text variant="caption" tone="muted">
                          {strings.place.hardFactsPending}
                        </Text>
                      ) : null}
                    </View>
                  </Section>

                  <VenueOffersSection key={place.id} placeId={place.id} />

                  {showHours ? (
                    <Section
                      title={strings.place.openingHours}
                      right={
                        canReview ? (
                          <Button title={strings.hours.edit} size="sm" variant="secondary" icon="edit-3" onPress={goHours} />
                        ) : undefined
                      }
                    >
                      <HoursCard
                        hours={place.hours}
                        status={place.hours_status}
                        source={place.hours_source}
                        flags={place.hours_flags ?? []}
                        text={listingHours}
                        timezone={place.city.timezone}
                        now={now}
                        rules={place.laptop_rules}
                        updated={lastHoursUpdate(factsQuery.data ?? [])}
                        onAdd={canReview ? goHours : undefined}
                      />
                      {hoursPhotos.length > 0 ? (
                        <View style={styles.hoursPhotos}>
                          <Text variant="smallStrong">{strings.hours.photos}</Text>
                          <MenuGallery kind="hours" menus={hoursPhotos} onDelete={removeMenu} canDelete={(m) => m.is_own || isAdmin} />
                        </View>
                      ) : null}
                    </Section>
                  ) : null}

                  <Section
                    title={strings.wifi.title}
                    right={
                      canReview ? (
                        <Button title={strings.wifi.addNote} size="sm" variant="secondary" icon="camera" onPress={goWifi} />
                      ) : undefined
                    }
                  >
                    <FactTable lines={wifiFacts(place, venueFacts)} onHelp={canReview ? goReview : undefined} />
                    <View style={styles.wifiBlock}>
                      <Text variant="smallStrong">{strings.wifi.notes}</Text>
                      {!user && lockedWifiNotes > 0 ? (
                        <SignupGate compact title={strings.wifi.lockedTitle(lockedWifiNotes)} body={strings.funnel.gateBody} />
                      ) : wifiNotes.length > 0 ? (
                        <>
                          {wifiError ? <Notice tone="danger" body={wifiError} /> : null}
                          <WifiNoteList notes={wifiNotes} onDelete={removeWifiNote} canDelete={(n) => n.is_own || isAdmin} />
                        </>
                      ) : (
                        <Text tone="muted">{strings.wifi.noNotes}</Text>
                      )}
                    </View>
                    {!wide ? speedTest : null}
                    <View style={styles.wifiBlock}>
                      <Text variant="smallStrong">{strings.wifi.speedTests}</Text>
                      {testHistory('wifi', place.speed_test_count, strings.place.speedTestsEmpty)}
                    </View>

                    <View style={[styles.wifiBlock, styles.mobileBlock]}>
                      <View style={styles.mobileHeader}>
                        <Text variant="bodyStrong">{strings.mobile.title}</Text>
                        <Text variant="small" tone="muted">
                          {strings.mobile.hint}
                        </Text>
                      </View>
                      <FactTable lines={mobileFacts(place)} />
                      {!wide ? mobileSpeedTest : null}
                      <Text variant="smallStrong">{strings.wifi.speedTests}</Text>
                      {testHistory('mobile', place.mobile_speed_test_count, strings.mobile.empty)}
                    </View>
                  </Section>

                  {showMeetingRooms(place, venueFacts) ? (
                    <Section
                      title={strings.place.meetingRooms.title}
                      right={
                        canReview ? (
                          <Button title={strings.place.meetingRooms.add} size="sm" variant="secondary" icon="edit-3" onPress={goReview} />
                        ) : undefined
                      }
                    >
                      <MeetingRoomsCard facts={venueFacts} onHelp={canReview ? goReview : undefined} />
                    </Section>
                  ) : null}

                  {venueFacts.some((f) => !hardFactKeys.has(f.key)) || canReview ? (
                    <Section
                      title={strings.place.venueFacts}
                      right={
                        canReview ? (
                          <Button title={strings.place.editFacts} size="sm" variant="secondary" icon="edit-3" onPress={goReview} />
                        ) : undefined
                      }
                    >
                      <VenueFactsList
                        facts={venueFacts}
                        web={webFacts}
                        category={place.category}
                        exclude={new Set([...hardFactKeys, 'opening_hours' as const])}
                        voting={{ entries: factsQuery.data ?? [], onVote: voteFrom('venue') }}
                        pendingNote={
                          (factsQuery.data ?? []).some(
                            (f) => f.is_own && (f.status === 'pending' || f.status === 'rejected' || f.pending_value != null || f.pending_delete),
                          )
                            ? strings.place.factsPending
                            : null
                        }
                      />
                      {voteSection === 'venue' && factVoting.status === 'error' ? (
                        <Text variant="caption" tone="danger">
                          {strings.place.hardFactsError}
                        </Text>
                      ) : (
                        voteStatus('venue')
                      )}
                    </Section>
                  ) : null}

                  {menus.length > 0 || canReview ? (
                    <Section
                      title={strings.costs.menu}
                      right={
                        canReview ? (
                          <Button title={strings.costs.addMenu} size="sm" variant="secondary" icon="camera" onPress={goCosts} />
                        ) : undefined
                      }
                    >
                      {menuPricesQuery.data?.length ? <MenuPriceList reads={menuPricesQuery.data} /> : null}
                      {menus.length > 0 ? (
                        <MenuGallery menus={menus} onDelete={removeMenu} canDelete={(m) => m.is_own || isAdmin} />
                      ) : (
                        <Text tone="muted">{strings.costs.noMenu}</Text>
                      )}
                    </Section>
                  ) : null}

                  {offers.length > 0 ? (
                    <Section title={strings.costs.offers}>
                      {!user && lockedOffers > 0 ? (
                        <SignupGate compact title={strings.costs.lockedOffersTitle(lockedOffers)} body={strings.funnel.gateBody} />
                      ) : null}
                      {offerError ? <Notice tone="danger" body={offerError} /> : null}
                      <OfferList offers={offers} onDelete={removeOffer} canDelete={(o) => o.is_own || isAdmin} />
                    </Section>
                  ) : null}

                  {canReview ? <OwnerCta place={place} /> : null}

                  {description ? (
                    <Section title={strings.place.about}>
                      <Text>{description}</Text>
                      {!place.description && webFacts.description ? (
                        <Text variant="caption" tone="faint">
                          {strings.place.sourceLabel}: {hostFromUrl(webFacts.description.url)}
                        </Text>
                      ) : null}
                    </Section>
                  ) : null}

                  <Section title={strings.place.scoreTitle}>
                    <ScoreBreakdownCard place={place} />
                  </Section>

                  <CheckIns target={{ placeId: place.id }} disabled={!canReview} />

                  <PlaceRetreatReviews reviews={popUpReviews} signedIn={Boolean(user)} />

                  <Section
                    title={strings.place.reviews}
                    right={
                      canReview ? (
                        <Button
                          title={ownReview ? strings.place.editReview : strings.place.writeReview}
                          size="sm"
                          variant="secondary"
                          icon="edit-3"
                          onPress={goReview}
                        />
                      ) : undefined
                    }
                  >
                    {reviewsQuery.loading && !reviewsQuery.data ? (
                      <View style={styles.skeletons}>
                        <Skeleton height={64} />
                        <Skeleton height={64} />
                      </View>
                    ) : reviewsQuery.error ? (
                      <Notice tone="danger" body={reviewsQuery.error.message} />
                    ) : reviews.length === 0 ? (
                      <View style={styles.firstReview}>
                        <Text variant="bodyStrong">{strings.funnel.rateTitle}</Text>
                        <Text variant="small" tone="muted">
                          {strings.place.noReviews}
                        </Text>
                        <Button title={strings.place.firstReviewCta} icon="star" onPress={goReview} style={styles.selfStart} />
                      </View>
                    ) : (
                      <View style={styles.reviews}>
                        <RatingDistribution reviews={reviews.filter((r) => r.status === 'visible')} avg={place.rating_avg} />
                        {!user && lockedTexts > 0 ? (
                          <SignupGate
                            title={strings.funnel.lockedReviewsTitle(lockedTexts)}
                            body={strings.funnel.lockedReviewsBody}
                          />
                        ) : null}
                        {unlockError ? <Notice tone="warning" body={unlockError} /> : null}
                        <View>
                          {reviews.map((r) => (
                            <ReviewItem
                              key={r.id}
                              review={r}
                              onUnlock={canUnlock && r.body_locked ? () => void unlock(r.id) : undefined}
                              unlocking={unlocking === r.id}
                            />
                          ))}
                        </View>
                        {user && ownReview && canReview ? (
                          <InviteToReview slug={place.slug} placeId={place.id} placeName={place.name} inviterId={user.id} compact />
                        ) : null}
                        <TransparencyLink label={strings.legal.reviewChecks} />
                      </View>
                    )}
                  </Section>

                  {reviews.length > 0 ? (
                    <Section title={strings.place.detailRatings}>
                      {!user ? (
                        <SignupGate compact title={strings.funnel.lockedDetailsTitle} body={strings.funnel.gateBody} />
                      ) : statsQuery.data ? (
                        <DetailRatings stats={statsQuery.data} />
                      ) : statsQuery.loading ? (
                        <Skeleton height={120} />
                      ) : (
                        <Text tone="muted">{strings.common.unknown}</Text>
                      )}
                    </Section>
                  ) : null}
                </>
              ) : null}

              {evidenceQuery.data && (evidenceQuery.data.evidence.length > 0 || evidenceQuery.data.unverified.length > 0) ? (
                <Section title={strings.place.evidenceTitle}>
                  <PlaceEvidence evidence={evidenceQuery.data} />
                </Section>
              ) : null}

              {more.length > 0 ? (
                <Section title={ALSO_IN[place.category](place.city.name)}>
                  <View>
                    {more.map((p) => (
                      <RankedPlaceRow
                        key={p.id}
                        place={p}
                        rank={moreQuery.data!.items.indexOf(p) + 1}
                        signedIn={Boolean(user)}
                        compact
                        timezone={place.city.timezone}
                        now={now}
                        onPress={() => router.push(`/place/${p.slug}`)}
                      />
                    ))}
                  </View>
                  <Button
                    title={strings.city.rankingTitle(place.city.name)}
                    variant="ghost"
                    iconRight="arrow-right"
                    onPress={() => router.push(cityHref)}
                    style={styles.selfStart}
                  />
                </Section>
              ) : null}

              {canReview ? (
                <View style={styles.correctionCard}>
                  <View style={styles.correctionText}>
                    <Text variant="bodyStrong">{strings.report.cardTitle}</Text>
                    <Text variant="small" tone="muted">
                      {strings.report.cardBody}
                    </Text>
                  </View>
                  <View style={styles.correctionActions}>
                    <Button title={strings.report.cardCta} icon="edit-3" variant="secondary" size="sm" onPress={() => goReport()} />
                    <Button title={strings.report.wrongNameCta} icon="type" variant="ghost" size="sm" onPress={() => goReport('name')} />
                  </View>
                </View>
              ) : null}

              {place.osm_type && place.osm_id ? (
                <View style={styles.footerLinks}>
                  <Text variant="caption" tone="faint">
                    {strings.place.osmAttribution}
                    {place.osm_seen_at ? ` · ${strings.place.checkedOn(formatDate(place.osm_seen_at))}` : ''}
                  </Text>
                  <Pressable
                    onPress={() => Linking.openURL(`https://www.openstreetmap.org/${place.osm_type}/${place.osm_id}`)}
                    accessibilityRole="link"
                    style={styles.inlineLink}
                  >
                    <Icon name="edit-2" size={13} color={colors.textMuted} />
                    <Text variant="caption" tone="muted">
                      {strings.place.editOnOsm}
                    </Text>
                  </Pressable>
                </View>
              ) : null}

              {!forbidden ? <PlaceContact place={place} onSuggest={() => goReport('contact')} /> : null}
            </View>

            {wide ? (
              <View style={[styles.side, sticky.style]} onLayout={sticky.onLayout}>
                {scoreCard}
                {mapPreview}
                {!forbidden ? speedTest : null}
                {!forbidden ? mobileSpeedTest : null}
              </View>
            ) : null}
          </View>
        </View>
        <SiteFooter />
      </ScrollView>
      <SignupBanner />
      <ScoreInfoModal place={place} visible={scoreInfo} onClose={() => setScoreInfo(false)} />
      <PlaceQrModal name={place.name} url={pageUrl} visible={qrOpen} onClose={() => setQrOpen(false)} />
      <SignupInterstitial
        visible={interstitial}
        onClose={() => {
          setInterstitial(false);
          void dismissInterstitial();
        }}
      />
      <Toast message={factVoting.status === 'saved' ? strings.place.hardFactsSavedToast : null} />
      <Toast message={starAutosave.status === 'saved' ? strings.place.ratingSavedToast : null} />
    </View>
  );
}

const styles = StyleSheet.create({
  hardFacts: {
    gap: spacing.sm,
  },
  voteStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  root: {
    flex: 1,
  },
  scroll: {
    alignItems: 'center',
    paddingBottom: 96,
  },
  page: {
    width: '100%',
    maxWidth: layout.maxWideWidth,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    gap: spacing.lg,
  },
  skeletons: {
    gap: spacing.md,
  },
  crumbs: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  crumb: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  crumbActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  notices: {
    gap: spacing.sm,
  },
  titleBlock: {
    gap: spacing.xs,
    alignItems: 'flex-start',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  columns: {
    gap: spacing.xl,
  },
  columnsWide: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  main: {
    flex: 1,
    minWidth: 0,
    gap: spacing.xl,
  },
  side: {
    width: 340,
    gap: spacing.lg,
  },
  gallery: {
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  scoreCard: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  scoreHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  scoreHeadText: {
    flex: 1,
    gap: 2,
  },
  scoreTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  quickRating: {
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  cardActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  flagActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  reviews: {
    gap: spacing.lg,
  },
  firstReview: {
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.accentSoft,
  },
  selfStart: {
    alignSelf: 'flex-start',
  },
  hoursPhotos: {
    gap: spacing.sm,
  },
  wifiBlock: {
    gap: spacing.sm,
  },
  mobileBlock: {
    paddingTop: spacing.lg,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  mobileHeader: {
    gap: 2,
  },
  correctionCard: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  correctionText: {
    gap: 2,
  },
  correctionActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  footerLinks: {
    gap: spacing.sm,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  inlineLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
  },
});
