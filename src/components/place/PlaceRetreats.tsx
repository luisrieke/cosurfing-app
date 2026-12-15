import { StyleSheet, View } from 'react-native';

import { RetreatDateRow } from '@/components/map/RetreatSheet';
import { RatingDistribution } from '@/components/place/PlaceSections';
import { RetreatReviewItem } from '@/components/retreat/RetreatSections';
import { SignupGate } from '@/components/SignupGate';
import { TransparencyLink } from '@/components/TransparencyLink';
import { Badge, Card, ExternalLink, Notice, Section, Text } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { isSupabaseConfigured } from '@/lib/env';
import { getPlaceRetreats } from '@/lib/queries';
import { localIsoDate, retreatIsSoon, retreatRatingAverage, type RetreatReview } from '@/lib/retreats';
import { strings } from '@/lib/strings';
import { spacing } from '@/lib/theme';

/** Reviews of every pop-up held at a place, across all editions. Renders nothing without any. */
export function PlaceRetreatReviews({ reviews, signedIn }: { reviews: RetreatReview[]; signedIn: boolean }) {
  const s = strings.retreats;
  if (reviews.length === 0) return null;
  const visible = reviews.filter((r) => r.status === 'visible');
  const avg = retreatRatingAverage(reviews);
  const lockedTexts = reviews.filter((r) => r.is_locked && r.has_body).length;
  return (
    <Section title={s.placeReviews}>
      <View style={styles.reviews}>
        <Text variant="small" tone="muted">
          {s.placeReviewsHint}
        </Text>
        {visible.length > 0 ? <RatingDistribution reviews={visible} avg={avg} /> : null}
        {!signedIn && lockedTexts > 0 ? (
          <SignupGate title={strings.funnel.lockedReviewsTitle(lockedTexts)} body={strings.funnel.gateBody} />
        ) : null}
        <View>
          {reviews.map((r) => (
            <RetreatReviewItem key={r.id} review={r} otherEdition />
          ))}
        </View>
        <TransparencyLink label={strings.legal.reviewChecks} />
      </View>
    </Section>
  );
}

/**
 * Coming retreat dates at a place. Places that only open for retreats always show the block, with
 * a note while nothing is planned soon; other places only when a retreat is announced.
 */
export function PlaceRetreats({ placeId, retreatsOnly }: { placeId: string; retreatsOnly: boolean }) {
  const s = strings.retreats;
  const today = localIsoDate(new Date());
  const query = useQuery(`place-retreats:${placeId}:${today}`, () => getPlaceRetreats(placeId, today), isSupabaseConfigured);
  const retreats = query.data ?? [];
  if (query.loading || (!retreatsOnly && retreats.length === 0)) return null;
  const active = retreats.some((r) => retreatIsSoon(r, today));
  const names = new Set(retreats.map((r) => r.name));
  const links = [...new Set(retreats.map((r) => r.url ?? r.source_url).filter((u): u is string => Boolean(u)))];
  return (
    <View style={styles.wrap}>
      {!active && retreatsOnly ? (
        <Notice tone="info" title={s.nothingSoonTitle} body={retreats.length > 0 ? s.nothingSoonBody : s.nothingPlannedBody} />
      ) : null}
      {retreats.length > 0 ? (
        <Card style={styles.card}>
          <View style={styles.head}>
            <Badge label={s.badge} tone={active ? 'retreat' : 'neutral'} icon="calendar" />
            <Text variant="bodyStrong">{s.placeSection}</Text>
          </View>
          {retreats.map((r) => (
            <RetreatDateRow key={r.id} retreat={r} today={today} showName={names.size > 1 || retreats.length === 1} dimmed={!active} />
          ))}
          {links.map((url) => (
            <ExternalLink key={url} url={url} />
          ))}
        </Card>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: spacing.sm,
  },
  card: {
    gap: spacing.sm,
  },
  reviews: {
    gap: spacing.lg,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
});
