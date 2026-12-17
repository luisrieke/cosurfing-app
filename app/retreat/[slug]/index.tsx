import Head from 'expo-router/head';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';

import { CheckIns } from '@/components/CheckIns';
import { InquiryButton } from '@/components/Inquiry';
import { retreatPhaseLabel } from '@/components/map/RetreatSheet';
import { RatingBars, RatingDistribution } from '@/components/place/PlaceSections';
import { RetreatBadge, RetreatDetailsList, RetreatMapPreview, RetreatReviewItem } from '@/components/retreat/RetreatSections';
import { Stars } from '@/components/Reviews';
import { SignupBanner } from '@/components/SignupBanner';
import { SignupGate } from '@/components/SignupGate';
import { SiteFooter } from '@/components/SiteFooter';
import { SiteHeader, SiteHeaderSpacer } from '@/components/SiteHeader';
import { TransparencyLink } from '@/components/TransparencyLink';
import { Button, EmptyState, ErrorState, ExternalLink, Icon, IconButton, Notice, Section, Skeleton, Text } from '@/components/ui';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import { useNow } from '@/hooks/useNow';
import { useQuery } from '@/hooks/useQuery';
import { useStickySidebar } from '@/hooks/useStickySidebar';
import { useAuth } from '@/lib/auth';
import { env, isSupabaseConfigured } from '@/lib/env';
import { formatRating, hostFromUrl } from '@/lib/format';
import { signUpHref } from '@/lib/funnel';
import { placeHref } from '@/lib/mapReturn';
import { getRetreatBySlug, getRetreatDetails, getRetreatReviews } from '@/lib/queries';
import {
  formatRetreatDates,
  localIsoDate,
  RETREAT_RATING_KEYS,
  retreatDetailRatings,
  retreatHref,
  retreatPhase,
  retreatRatingAverage,
  summarizeRetreatDetails,
} from '@/lib/retreats';
import { strings } from '@/lib/strings';
import { colors, layout, radius, spacing } from '@/lib/theme';

export default function RetreatScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const router = useRouter();
  const { width } = useBreakpoint();
  const sticky = useStickySidebar();
  const now = useNow();
  const today = localIsoDate(now);
  const { user, isAdmin } = useAuth();
  const [flash, setFlash] = useState<string | null>(null);

  const retreatQuery = useQuery(`retreat:${slug}:${isAdmin}`, () => getRetreatBySlug(slug!), Boolean(slug) && isSupabaseConfigured);
  const retreat = retreatQuery.data ?? null;
  const gateKey = `${user?.id ?? ''}:${isAdmin}`;
  const reviewsQuery = useQuery(`retreat-reviews:${retreat?.id}:${gateKey}`, () => getRetreatReviews(retreat!.id), Boolean(retreat));
  const detailsQuery = useQuery(`retreat-details:${retreat?.id}:${gateKey}`, () => getRetreatDetails(retreat!.id), Boolean(retreat));

  const retreatId = retreat?.id;
  const refetchReviews = reviewsQuery.refetch;
  const refetchDetails = detailsQuery.refetch;
  // Coming back from the review screen: pull fresh data quietly (no spinner).
  useFocusEffect(
    useCallback(() => {
      if (!retreatId) return;
      void refetchReviews(true);
      void refetchDetails(true);
    }, [retreatId, refetchReviews, refetchDetails]),
  );

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 2500);
    return () => clearTimeout(t);
  }, [flash]);

  const s = strings.retreats;
  const p = s.page;

  if (!isSupabaseConfigured) {
    return (
      <View style={styles.root}>
        <SiteHeader />
        <SiteHeaderSpacer />
        <Notice tone="warning" body={strings.common.backendNotConfigured} style={{ margin: spacing.lg }} />
      </View>
    );
  }

  if (retreatQuery.loading) {
    return (
      <View style={styles.root}>
        <SiteHeader />
        <SiteHeaderSpacer />
        <View style={[styles.page, styles.skeletons]}>
          <Skeleton width="60%" height={32} />
          <Skeleton width="40%" height={16} />
          <Skeleton height={160} />
          <Skeleton height={240} />
        </View>
      </View>
    );
  }

  if (retreatQuery.error) {
    return (
      <View style={styles.root}>
        <SiteHeader />
        <SiteHeaderSpacer />
        <ErrorState body={retreatQuery.error.message} onAction={() => retreatQuery.refetch()} />
      </View>
    );
  }

  if (!retreat) {
    return (
      <View style={styles.root}>
        <SiteHeader />
        <SiteHeaderSpacer />
        <EmptyState icon="calendar" title={p.notFound} actionLabel={strings.notFound.home} onAction={() => router.replace('/')} />
      </View>
    );
  }

  const selfHref = retreatHref(retreat.slug);
  const reviewHref = `${selfHref}/review` as const;
  const pageUrl = `${env.siteUrl}${selfHref}`;
  const wide = width >= 1024;
  const dates = formatRetreatDates(retreat.starts_on, retreat.ends_on);
  const phase = retreatPhaseLabel(retreat, today);
  const ended = retreatPhase(retreat, today).kind === 'ended';
  const reviews = reviewsQuery.data ?? [];
  const visible = reviews.filter((r) => r.status === 'visible');
  const ownReview = reviews.find((r) => r.is_own && r.retreat_id === retreat.id) ?? null;
  const spansEditions = reviews.some((r) => r.retreat_id !== retreat.id);
  const avg = retreatRatingAverage(reviews);
  const detailRatings = retreatDetailRatings(reviews);
  const detailEntries = detailsQuery.data ?? [];
  const details = summarizeRetreatDetails(detailEntries);
  const hasOwnDetails = detailEntries.some((d) => d.is_own);
  const lockedTexts = reviews.filter((r) => r.is_locked && r.has_body).length;
  const bookLink = retreat.url ?? retreat.source_url;

  const goReview = () => {
    if (user) router.push(reviewHref);
    else router.push(signUpHref(reviewHref));
  };

  const share = async () => {
    if (Platform.OS === 'web') {
      const nav = typeof navigator !== 'undefined' ? navigator : null;
      if (nav && 'share' in nav && typeof nav.share === 'function') {
        try {
          await nav.share({ title: retreat.name, url: pageUrl });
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
    await Share.share({ message: `${retreat.name} · ${pageUrl}`, url: pageUrl, title: retreat.name });
  };

  const back = () => (router.canGoBack() ? router.back() : router.replace(`/?lat=${retreat.lat}&lng=${retreat.lng}&zoom=12`));

  const actionCard = (
    <View style={styles.actionCard}>
      <View style={styles.actionHead}>
        <View style={styles.dateBox}>
          <Icon name="calendar" size={22} color={colors.retreat} />
        </View>
        <View style={styles.flex}>
          <Text variant="bodyStrong" style={{ color: colors.retreat }}>
            {dates}
          </Text>
          {phase ? (
            <Text variant="small" tone="muted">
              {phase}
            </Text>
          ) : (
            <Text variant="small" tone="muted">
              {p.ended}
            </Text>
          )}
        </View>
      </View>
      {retreat.price_note ? (
        <View style={styles.factLine}>
          <Icon name="tag" size={14} color={colors.textMuted} />
          <Text variant="small" style={styles.flex}>
            {retreat.price_note}
          </Text>
        </View>
      ) : null}
      {!ended ? (
        <InquiryButton subject={{ slug: `retreat/${retreat.slug}`, name: `${retreat.name} (${dates})`, city: retreat.location_name }} hint={false} />
      ) : null}
      <Button title={ownReview ? p.editReview : p.rate} icon="star" variant={ended ? 'primary' : 'secondary'} fullWidth onPress={goReview} />
      <Button title={hasOwnDetails ? p.editDetails : p.addDetails} icon="edit-3" variant="ghost" size="sm" onPress={goReview} style={styles.selfStart} />
      {bookLink && !ended ? <ExternalLink url={bookLink} /> : null}
    </View>
  );

  const mapPreview = <RetreatMapPreview retreat={retreat} />;

  return (
    <View style={styles.root}>
      <Head>
        <title>{`${retreat.name} · ${retreat.location_name} · Cosurfing`}</title>
        <meta name="description" content={retreat.description ?? p.metaDescription(retreat.name, retreat.location_name, dates)} />
      </Head>
      <SiteHeader />
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <SiteHeaderSpacer />
        <View style={styles.page}>
          <View style={styles.crumbs}>
            <Pressable onPress={back} accessibilityRole="link" style={styles.crumb}>
              <Icon name="arrow-left" size={14} color={colors.accent} />
              <Text variant="smallStrong" tone="accent">
                {strings.place.backToMap}
              </Text>
            </Pressable>
            <IconButton icon="share" accessibilityLabel={strings.common.share} onPress={share} />
          </View>

          {flash ? <Notice tone="success" body={flash} /> : null}
          {!retreat.published ? <Notice tone="warning" body={s.admin.hidden} /> : null}

          <View style={styles.titleBlock}>
            <RetreatBadge />
            <Text variant="title">{retreat.name}</Text>
            <View style={styles.metaRow}>
              {visible.length > 0 && avg !== null ? (
                <View style={styles.metaRow}>
                  <Stars value={Math.round(avg)} size={14} />
                  <Text variant="smallStrong">{formatRating(avg)}</Text>
                  <Text variant="small" tone="muted">
                    · {p.reviewCount(visible.length)} ·
                  </Text>
                </View>
              ) : null}
              <Text variant="small" tone="muted">
                {retreat.place ? (
                  <Text variant="small" style={styles.inlineLink} onPress={() => router.push(placeHref(retreat.place!.slug))}>
                    {retreat.place.name}
                  </Text>
                ) : null}
                {retreat.place ? ' · ' : null}
                {retreat.location_name}
                {retreat.organizer_ref ? (
                  <>
                    {' · '}
                    <Text variant="small" style={styles.inlineLink} onPress={() => router.push(`/organizers/${retreat.organizer_ref!.slug}`)}>
                      {s.by(retreat.organizer_ref.name)}
                    </Text>
                  </>
                ) : retreat.organizer ? (
                  ` · ${s.by(retreat.organizer)}`
                ) : null}
              </Text>
            </View>
          </View>

          {ended ? <Notice tone="info" title={p.ended} body={p.endedBody} /> : null}

          <View style={[styles.columns, wide && styles.columnsWide]}>
            <View style={styles.main}>
              {!wide ? actionCard : null}

              {retreat.description ? (
                <Section title={p.about}>
                  <Text>{retreat.description}</Text>
                  {retreat.source_url && retreat.source_url !== retreat.url ? (
                    <ExternalLink url={retreat.source_url} label={`${p.source}: ${hostFromUrl(retreat.source_url)}`} />
                  ) : null}
                </Section>
              ) : null}

              {!wide ? <Section title={p.location}>{mapPreview}</Section> : null}

              <CheckIns
                target={{ retreatId: retreat.id }}
                retreatDates={{ starts_on: retreat.starts_on, ends_on: retreat.ends_on }}
                disabled={!retreat.published}
              />

              <Section
                title={p.details}
                right={<Button title={hasOwnDetails ? p.editDetails : p.addDetails} size="sm" variant="secondary" icon="edit-3" onPress={goReview} />}
              >
                {detailsQuery.loading && !detailsQuery.data ? (
                  <Skeleton height={120} />
                ) : details.length > 0 ? (
                  <RetreatDetailsList details={details} />
                ) : (
                  <Text tone="muted">{p.detailsEmpty}</Text>
                )}
              </Section>

              <Section
                title={p.reviews}
                right={
                  reviews.length > 0 ? (
                    <Button title={ownReview ? p.editReview : p.writeReview} size="sm" variant="secondary" icon="edit-3" onPress={goReview} />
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
                    <Text variant="small" tone="muted">
                      {p.noReviews}
                    </Text>
                    <Button title={p.firstReview} icon="star" onPress={goReview} style={styles.selfStart} />
                  </View>
                ) : (
                  <View style={styles.reviews}>
                    {visible.length > 0 ? <RatingDistribution reviews={visible} avg={avg} /> : null}
                    {!user && lockedTexts > 0 ? (
                      <SignupGate title={strings.funnel.lockedReviewsTitle(lockedTexts)} body={strings.funnel.gateBody} />
                    ) : null}
                    {spansEditions && retreat.place ? (
                      <Text variant="small" tone="muted">
                        {p.sharedReviews(retreat.place.name)}
                      </Text>
                    ) : null}
                    <View>
                      {reviews.map((r) => (
                        <RetreatReviewItem key={r.id} review={r} otherEdition={r.retreat_id !== retreat.id} />
                      ))}
                    </View>
                    <TransparencyLink label={strings.legal.reviewChecks} />
                  </View>
                )}
              </Section>

              {user && Object.keys(detailRatings).length > 0 ? (
                <Section title={p.detailRatings}>
                  <RatingBars rows={RETREAT_RATING_KEYS.map((k) => ({ label: s.ratingParts[k], v: detailRatings[k]?.avg ?? null }))} />
                </Section>
              ) : null}
            </View>

            {wide ? (
              <View style={[styles.side, sticky.style]} onLayout={sticky.onLayout}>
                {actionCard}
                {mapPreview}
              </View>
            ) : null}
          </View>
        </View>
        <SiteFooter />
      </ScrollView>
      <SignupBanner />
    </View>
  );
}

const styles = StyleSheet.create({
  inlineLink: {
    color: colors.retreat,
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
  actionCard: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  actionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  dateBox: {
    width: 48,
    height: 48,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.retreatSoft,
  },
  factLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  flex: {
    flex: 1,
  },
  reviews: {
    gap: spacing.lg,
  },
  firstReview: {
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.retreatSoft,
  },
  selfStart: {
    alignSelf: 'flex-start',
  },
});
