import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { PlacesMap, type MapMarker } from '@/components/map';
import { ReportButton } from '@/components/ReportButton';
import { Stars } from '@/components/Reviews';
import { LevelMark, ProfileLink, UserAvatar } from '@/components/UserBadge';
import { Badge, Button, Icon, Text } from '@/components/ui';
import { formatDate, formatMoney } from '@/lib/format';
import { formatRetreatDates, RETREAT_RATING_KEYS, type Retreat, type RetreatDetailSummary, type RetreatReview } from '@/lib/retreats';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';

export function formatRetreatDetail(d: RetreatDetailSummary): string {
  const s = strings.retreats;
  if (d.key === 'group_size') return s.groupSizeValue(d.value);
  if (d.key === 'price') return formatMoney(d.value.amount, d.value.currency);
  return (s.detailChoices[d.key] as Record<string, string>)[d.value] ?? d.value;
}

/** Combined member answers, one row per detail. */
export function RetreatDetailsList({ details }: { details: RetreatDetailSummary[] }) {
  const s = strings.retreats;
  return (
    <View style={styles.box}>
      {details.map((d) => (
        <View key={d.key} style={styles.factRow}>
          <Text variant="small" tone="muted" style={styles.factLabel}>
            {s.detailLabels[d.key]}
          </Text>
          <View style={styles.factValue}>
            <Text variant="smallStrong">{formatRetreatDetail(d)}</Text>
            <Text variant="caption" tone="faint">
              {s.page.detailsAgree(d.agreeing, d.total)}
            </Text>
          </View>
        </View>
      ))}
    </View>
  );
}

/**
 * One pop-up review. `otherEdition` is set when the review was written for another edition at the
 * same place than the page it is shown on, so readers see which dates it is about.
 */
export function RetreatReviewItem({ review, otherEdition = false }: { review: RetreatReview; otherEdition?: boolean }) {
  const p = strings.retreats.page;
  const edition = `${review.retreat_name}, ${formatRetreatDates(review.retreat_starts_on, review.retreat_ends_on)}`;
  const attendedLabel = !otherEdition
    ? review.attended === 'earlier'
      ? p.attendedEarlier
      : p.attendedThis
    : review.attended === 'earlier'
      ? p.attendedEarlierThan(edition)
      : p.attendedOther(edition);
  const attended = (
    <View style={styles.attended}>
      <Icon name={review.attended === 'earlier' ? 'rotate-ccw' : 'calendar'} size={12} color={colors.retreat} />
      <Text variant="caption" style={[styles.attendedText, { color: colors.retreat }]}>
        {attendedLabel}
      </Text>
    </View>
  );

  if (review.is_locked) {
    return (
      <View style={styles.item}>
        <View style={styles.itemHeader}>
          <View style={[styles.avatar, styles.avatarLocked]}>
            <Icon name="lock" size={14} color={colors.textFaint} />
          </View>
          <View style={styles.itemHeaderText}>
            <Stars value={review.rating} size={14} />
            {attended}
          </View>
          <Text variant="caption" tone="faint">
            {formatDate(review.created_at)}
          </Text>
        </View>
        {review.has_body ? (
          <Text variant="small" tone="muted">
            {p.reviewLocked}
          </Text>
        ) : null}
      </View>
    );
  }

  const parts = strings.retreats.ratingParts;
  const shown = RETREAT_RATING_KEYS.filter((k) => review[k] !== null);
  const name = review.author_name ?? 'Cosurfer';
  return (
    <View style={styles.item}>
      <View style={styles.itemHeader}>
        <ProfileLink userId={review.author_id}>
          <UserAvatar name={name} path={review.author_avatar_path} />
          <View style={styles.itemHeaderText}>
            <Text variant="smallStrong">
              {name}
              {review.is_own ? (
                <Text variant="small" tone="muted">
                  {'  '}(you)
                </Text>
              ) : null}
            </Text>
            {review.author_points !== null ? (
              <LevelMark points={review.author_points} pending={review.author_points_pending ?? 0} guide={review.author_is_guide} />
            ) : null}
            <Stars value={review.rating} size={14} />
          </View>
        </ProfileLink>
        <Text variant="caption" tone="faint">
          {formatDate(review.created_at)}
        </Text>
        {!review.is_own ? <ReportButton type="retreat_review" id={review.id} /> : null}
      </View>
      {attended}
      {shown.length > 0 ? (
        <View style={styles.details}>
          {shown.map((k) => (
            <View key={k} style={styles.detail}>
              <Text variant="caption" tone="muted">
                {parts[k]}
              </Text>
              <Text variant="caption" style={styles.detailValue}>
                {review[k]}/5
              </Text>
            </View>
          ))}
        </View>
      ) : null}
      {review.body ? <Text>{review.body}</Text> : null}
      {review.status === 'pending' ? (
        <Text variant="caption" tone="muted">
          {strings.review.pendingNote}
        </Text>
      ) : null}
      {review.status === 'hidden' ? (
        <Text variant="caption" tone="danger">
          {strings.review.hiddenNote}
        </Text>
      ) : null}
      {review.status === 'rejected' ? (
        <Text variant="caption" tone="danger">
          {strings.review.rejectedNote}
        </Text>
      ) : null}
    </View>
  );
}

export function RetreatMapPreview({ retreat, height = 200 }: { retreat: Pick<Retreat, 'id' | 'name' | 'lat' | 'lng' | 'location_name'>; height?: number }) {
  const router = useRouter();
  const markers = useMemo<MapMarker[]>(
    () => [{ id: retreat.id, lat: retreat.lat, lng: retreat.lng, category: 'retreat', name: retreat.name }],
    [retreat.id, retreat.lat, retreat.lng, retreat.name],
  );
  const openMap = () => router.push(`/?lat=${retreat.lat}&lng=${retreat.lng}&zoom=14`);
  return (
    <View style={styles.mapCard}>
      <View style={[styles.mapWrap, { height }]}>
        <PlacesMap
          key={`${retreat.lat},${retreat.lng}`}
          center={{ lat: retreat.lat, lng: retreat.lng }}
          zoom={13}
          markers={markers}
          selectedId={retreat.id}
          onSelect={() => {}}
          userLocation={null}
          interactive={false}
          style={StyleSheet.absoluteFill}
        />
        <Pressable style={StyleSheet.absoluteFill} onPress={openMap} accessibilityRole="link" accessibilityLabel={strings.retreats.page.mapA11y(retreat.name)} />
      </View>
      <View style={styles.mapBody}>
        <View style={styles.attended}>
          <Icon name="map-pin" size={14} color={colors.textMuted} />
          <Text variant="small">{retreat.location_name}</Text>
        </View>
        <Button title={strings.retreats.page.showOnMap} icon="map" variant="secondary" size="sm" onPress={openMap} style={styles.selfStart} />
      </View>
    </View>
  );
}

export function RetreatBadge() {
  return <Badge label={strings.retreats.badge} tone="retreat" icon="calendar" />;
}

const styles = StyleSheet.create({
  box: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  factRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  factLabel: {
    width: 150,
  },
  factValue: {
    flex: 1,
    gap: 2,
  },
  item: {
    gap: spacing.sm,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  itemHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  itemHeaderText: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLocked: {
    backgroundColor: colors.bgMuted,
  },
  attended: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  attendedText: {
    flexShrink: 1,
  },
  details: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  detail: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colors.bgMuted,
  },
  detailValue: {
    fontWeight: '600',
    color: colors.text,
  },
  mapCard: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  mapWrap: {
    position: 'relative',
    backgroundColor: colors.bgMuted,
  },
  mapBody: {
    gap: spacing.sm,
    padding: spacing.md,
  },
  selfStart: {
    alignSelf: 'flex-start',
  },
});
