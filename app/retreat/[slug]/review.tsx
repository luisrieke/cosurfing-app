import Head from 'expo-router/head';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, StyleSheet, View } from 'react-native';

import { RequireAuth } from '@/components/RequireAuth';
import { RetreatBadge } from '@/components/retreat/RetreatSections';
import { Stars } from '@/components/Reviews';
import { Button, Chip, EmptyState, Input, Notice, Screen, Skeleton, Text, TopBar } from '@/components/ui';
import { useNow } from '@/hooks/useNow';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { POINTS, reviewReward } from '@/lib/points';
import { deleteRetreatReview, getRetreatBySlug, getRetreatDetails, getRetreatReviews, saveRetreatDetails, upsertRetreatReview } from '@/lib/queries';
import {
  canReviewThisEdition,
  formatRetreatDates,
  localIsoDate,
  ownRetreatDetails,
  parseGroupSize,
  parsePriceAmount,
  RETREAT_CHOICE_KEYS,
  RETREAT_DETAIL_CHOICES,
  RETREAT_RATING_KEYS,
  retreatHref,
  type Retreat,
  type RetreatAttended,
  type RetreatChoiceKey,
  type RetreatDetailEntry,
  type RetreatDetailValues,
  type RetreatRatingKey,
  type RetreatReview,
} from '@/lib/retreats';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';

const CURRENCIES = ['EUR', 'USD', 'GBP'];

export default function RetreatReviewRoute() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  return (
    <RequireAuth title={strings.retreats.review.title} message={strings.retreats.review.signIn} redirect={`${retreatHref(slug!)}/review`}>
      <Loader key={slug} slug={slug!} />
    </RequireAuth>
  );
}

function Loader({ slug }: { slug: string }) {
  const router = useRouter();
  const { user } = useAuth();
  const retreatQuery = useQuery(`retreat:${slug}`, () => getRetreatBySlug(slug));
  const retreat = retreatQuery.data ?? null;
  const reviewsQuery = useQuery(`retreat-reviews:${retreat?.id}:${user?.id}`, () => getRetreatReviews(retreat!.id), Boolean(retreat && user));
  const detailsQuery = useQuery(`retreat-details:${retreat?.id}:${user?.id}`, () => getRetreatDetails(retreat!.id), Boolean(retreat && user));
  const back = () => (router.canGoBack() ? router.back() : router.replace(retreatHref(slug)));
  const title = strings.retreats.review.title;

  if (retreatQuery.loading || (retreat && (!reviewsQuery.data || !detailsQuery.data) && !reviewsQuery.error && !detailsQuery.error)) {
    return (
      <Screen>
        <TopBar title={title} onBack={back} />
        <Skeleton height={28} width="60%" />
        <Skeleton height={240} />
      </Screen>
    );
  }
  if (!retreat) {
    return (
      <Screen>
        <TopBar title={title} onBack={back} />
        <EmptyState icon="calendar" title={strings.retreats.page.notFound} actionLabel={strings.notFound.home} onAction={() => router.replace('/')} />
      </Screen>
    );
  }
  const loadError = retreatQuery.error ?? reviewsQuery.error ?? detailsQuery.error;
  if (loadError) {
    return (
      <Screen>
        <TopBar title={title} onBack={back} />
        <Notice tone="danger" body={loadError.message} />
      </Screen>
    );
  }
  return (
    <ReviewForm
      retreat={retreat}
      own={(reviewsQuery.data ?? []).find((r) => r.is_own && r.retreat_id === retreat.id) ?? null}
      othersLive={(reviewsQuery.data ?? []).filter((r) => !(r.is_own && r.retreat_id === retreat.id) && r.status === 'visible').length}
      details={detailsQuery.data ?? []}
      onBack={back}
    />
  );
}

type Ratings = Record<RetreatRatingKey, number | null>;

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

function PointsHint({ text }: { text: string }) {
  return (
    <View style={styles.pointsHint}>
      <Text variant="caption" style={styles.pointsHintText}>
        {text}
      </Text>
    </View>
  );
}

interface Done {
  message: string;
  points: number;
  /** The first review of this pop-up, still under review: the bonus comes when it goes live. */
  firstPending: boolean;
}

function ReviewForm({
  retreat,
  own,
  othersLive,
  details,
  onBack,
}: {
  retreat: Retreat;
  own: RetreatReview | null;
  othersLive: number;
  details: RetreatDetailEntry[];
  onBack: () => void;
}) {
  const router = useRouter();
  const { user } = useAuth();
  const today = localIsoDate(useNow());
  const started = canReviewThisEdition(retreat, today);
  const r = strings.retreats.review;
  const s = strings.retreats;

  const initialDetails = ownRetreatDetails(details);
  const [attended, setAttended] = useState<RetreatAttended>(own?.attended ?? (started ? 'this' : 'earlier'));
  const [rating, setRating] = useState(own?.rating ?? 0);
  const [body, setBody] = useState(own?.body ?? '');
  const [ratings, setRatings] = useState<Ratings>(() => {
    const out = {} as Ratings;
    for (const k of RETREAT_RATING_KEYS) out[k] = own?.[k] ?? null;
    return out;
  });
  const [choices, setChoices] = useState<Partial<Record<RetreatChoiceKey, string>>>(() => {
    const out: Partial<Record<RetreatChoiceKey, string>> = {};
    for (const k of RETREAT_CHOICE_KEYS) if (initialDetails[k]) out[k] = initialDetails[k];
    return out;
  });
  const [groupSize, setGroupSize] = useState(initialDetails.group_size ? String(initialDetails.group_size) : '');
  const [price, setPrice] = useState(initialDetails.price ? String(initialDetails.price.amount) : '');
  const [currency, setCurrency] = useState(initialDetails.price?.currency ?? 'EUR');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);

  const hadDetails = details.some((d) => d.is_own);
  const back = onBack;

  const submit = async () => {
    if (!user) return;
    setError(null);
    const text = body.trim();
    const anyRating = RETREAT_RATING_KEYS.some((k) => ratings[k] !== null);
    const reviewing = rating > 0 || text.length > 0 || anyRating;
    if (reviewing && rating === 0) return setError(r.pickRating);
    if (text.length > 0 && text.length < 3) return setError(r.minBody);
    if (attended === 'this' && !started) return setError(r.attendedNotStarted);

    const next: RetreatDetailValues = {};
    for (const k of RETREAT_CHOICE_KEYS) {
      const v = choices[k];
      if (v) (next as Record<string, string>)[k] = v;
    }
    if (groupSize.trim()) {
      const n = parseGroupSize(groupSize);
      if (n === null) return setError(r.invalidGroupSize);
      next.group_size = n;
    }
    if (price.trim()) {
      const amount = parsePriceAmount(price);
      if (amount === null) return setError(r.invalidPrice);
      const code = currency.trim().toUpperCase();
      if (!/^[A-Z]{3}$/.test(code)) return setError(r.invalidCurrency);
      next.price = { amount, currency: code };
    }
    const hasDetails = Object.keys(next).length > 0;
    if (!reviewing && !hasDetails && !hadDetails) return setError(r.needSomething);

    setBusy(true);
    try {
      if (reviewing) {
        await upsertRetreatReview(user.id, retreat.id, { attended, rating, body: text, ...ratings });
      }
      await saveRetreatDetails(retreat.id, next);
      const newDetails = (Object.keys(next) as (keyof RetreatDetailValues)[]).filter((k) => initialDetails[k] === undefined).length;
      if (reviewing) {
        const fresh = (await getRetreatReviews(retreat.id)).find((x) => x.is_own && x.retreat_id === retreat.id);
        const live = fresh?.status === 'visible';
        const first = !own && othersLive === 0;
        const points = own
          ? newDetails * POINTS.fact
          : reviewReward({ body: text, first: first && live, facts: newDetails }).total;
        setDone({ message: live ? r.saved : r.savedPending, points, firstPending: first && !live });
      } else {
        setDone({ message: r.detailsSaved, points: newDetails * POINTS.fact, firstPending: false });
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : '';
      setError(
        message.includes('retreat_not_started')
          ? r.attendedNotStarted
          : message.includes('review_hidden')
            ? strings.review.hiddenNote
            : message || strings.common.somethingWentWrong,
      );
    } finally {
      setBusy(false);
    }
  };

  const remove = () => {
    if (!own) return;
    confirm(r.deleteConfirm, async () => {
      setBusy(true);
      setError(null);
      try {
        await deleteRetreatReview(own.id);
        router.replace(retreatHref(retreat.slug));
      } catch (e) {
        setError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
        setBusy(false);
      }
    });
  };

  if (done) {
    return (
      <Screen>
        <TopBar title={retreat.name} onBack={() => router.replace(retreatHref(retreat.slug))} />
        <View style={styles.thanks}>
          <Notice tone="success" body={done.message} />
          {done.points > 0 ? (
            <View style={styles.block}>
              <Text variant="heading" style={styles.pointsHintText}>
                {strings.review.rewardTitle(done.points)}
              </Text>
              <Text variant="small" tone="muted">
                {strings.review.rewardBody}
              </Text>
            </View>
          ) : null}
          {done.firstPending ? (
            <Text variant="small" tone="muted">
              {strings.review.rewardPending}
            </Text>
          ) : null}
          <Button title={r.back} icon="arrow-left" onPress={() => router.replace(retreatHref(retreat.slug))} />
        </View>
      </Screen>
    );
  }

  const choice = (key: RetreatChoiceKey, value: string) =>
    setChoices((prev) => ({ ...prev, [key]: prev[key] === value ? undefined : value }));

  return (
    <Screen>
      <Head>
        <title>{`${r.title} · ${retreat.name} · Cosurfing`}</title>
      </Head>
      <TopBar title={own ? s.page.editReview : r.title} onBack={back} />
      <View style={styles.intro}>
        <RetreatBadge />
        <Text variant="title">{retreat.name}</Text>
        <Text tone="muted">{[formatRetreatDates(retreat.starts_on, retreat.ends_on), retreat.location_name].join(' · ')}</Text>
        <Text variant="small" tone="muted">
          {r.intro}
        </Text>
      </View>

      <View style={[styles.card, styles.essentials]}>
        <View style={styles.block}>
          <Text variant="smallStrong">{r.attended}</Text>
          <View style={styles.chips}>
            {started ? <Chip label={r.attendedThis} icon="calendar" selected={attended === 'this'} onPress={() => setAttended('this')} /> : null}
            <Chip label={r.attendedEarlier} icon="rotate-ccw" selected={attended === 'earlier'} onPress={() => setAttended('earlier')} />
          </View>
          {!started ? (
            <Text variant="caption" tone="muted">
              {r.attendedNotStarted}
            </Text>
          ) : null}
        </View>
        {!own && othersLive === 0 ? <Notice tone="success" body={r.pointsFirst} /> : null}
        <View style={styles.block}>
          <View style={styles.labelRow}>
            <Text variant="smallStrong">{r.rating}</Text>
            {!own ? <PointsHint text={strings.review.pointsHintRating} /> : null}
          </View>
          <Text variant="caption" tone="muted">
            {r.ratingHint}
          </Text>
          <View style={styles.starsRow}>
            <Stars value={rating} size={32} onChange={(v) => setRating(rating === v ? 0 : v)} />
            {rating > 0 ? (
              <Text variant="small" tone="muted">
                {rating} / 5
              </Text>
            ) : null}
          </View>
        </View>
        <Input
          label={r.bodyLabel}
          value={body}
          onChangeText={setBody}
          placeholder={r.bodyPlaceholder}
          multiline
          maxLength={2000}
          hint={
            own
              ? `${body.trim().length} / 2000`
              : `${body.trim().length} / 2000 · ${strings.review.pointsHintText(body.trim().length, POINTS.longTextChars)}`
          }
        />
        <View style={styles.block}>
          <Text variant="bodyStrong">{r.detailsTitle}</Text>
          <Text variant="caption" tone="muted">
            {r.detailsHint}
          </Text>
        </View>
        {RETREAT_RATING_KEYS.map((k) => (
          <View key={k} style={styles.detailRow}>
            <Text variant="small" style={styles.detailLabel}>
              {s.ratingParts[k]}
            </Text>
            <Stars value={ratings[k] ?? 0} size={24} onChange={(v) => setRatings((prev) => ({ ...prev, [k]: prev[k] === v ? null : v }))} />
          </View>
        ))}
      </View>

      <View style={styles.card}>
        <View style={styles.block}>
          <View style={styles.labelRow}>
            <Text variant="heading">{r.factsTitle}</Text>
            <PointsHint text={strings.review.pointsHintFacts} />
          </View>
          <Text variant="caption" tone="muted">
            {r.factsHint}
          </Text>
        </View>
        {RETREAT_CHOICE_KEYS.map((k) => (
          <View key={k} style={styles.block}>
            <Text variant="smallStrong">{s.detailLabels[k]}</Text>
            <View style={styles.chips}>
              {RETREAT_DETAIL_CHOICES[k].map((v) => (
                <Chip key={v} label={(s.detailChoices[k] as Record<string, string>)[v]!} selected={choices[k] === v} onPress={() => choice(k, v)} />
              ))}
            </View>
          </View>
        ))}
        <Input
          label={s.detailLabels.group_size}
          optional
          value={groupSize}
          onChangeText={setGroupSize}
          placeholder={r.groupSizePlaceholder}
          keyboardType="number-pad"
        />
        <Input
          label={s.detailLabels.price}
          optional
          value={price}
          onChangeText={setPrice}
          placeholder={r.pricePlaceholder}
          keyboardType="decimal-pad"
        />
        <View style={styles.block}>
          <Text variant="small">{r.currency}</Text>
          <View style={styles.chips}>
            {CURRENCIES.map((c) => (
              <Chip key={c} label={c} selected={currency === c} onPress={() => setCurrency(c)} />
            ))}
            <View style={styles.currencyInput}>
              <Input
                value={CURRENCIES.includes(currency) ? '' : currency}
                onChangeText={(v) => setCurrency(v.toUpperCase().slice(0, 3))}
                placeholder="CHF"
                autoCapitalize="characters"
                accessibilityLabel={r.currency}
              />
            </View>
          </View>
        </View>
      </View>

      {error ? <Notice tone="danger" body={error} /> : null}
      <Button title={r.submit} size="lg" fullWidth loading={busy} onPress={submit} />
      {own ? <Button title={r.delete} variant="danger" icon="trash-2" onPress={remove} disabled={busy} /> : null}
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
    borderColor: colors.retreat,
    borderWidth: 2,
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
    alignItems: 'center',
    gap: spacing.sm,
  },
  currencyInput: {
    width: 90,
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
  thanks: {
    gap: spacing.md,
    alignItems: 'flex-start',
  },
});
