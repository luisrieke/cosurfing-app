import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { Badge, Button, Glass, Icon, IconButton, Notice, Text } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { getPlaceCover } from '@/lib/queries';
import { formatRetreatDates, retreatHref, retreatPhase, type Retreat, type RetreatSpot } from '@/lib/retreats';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';

/** How many dates the map card lists; the place page lists them all. */
const SHOWN_DATES = 2;

/** "Starts in 12 days", "On now · 3 more days"; null once it has ended. */
export function retreatPhaseLabel(retreat: Pick<Retreat, 'starts_on' | 'ends_on'>, today: string): string | null {
  const s = strings.retreats;
  const phase = retreatPhase(retreat, today);
  if (phase.kind === 'ended') return null;
  if (phase.kind === 'upcoming') return phase.days === 1 ? s.startsTomorrow : s.startsIn(phase.days);
  if (phase.daysLeft === 0) return s.lastDay;
  return retreat.starts_on === today ? s.startsToday : s.onNow(phase.daysLeft);
}

/** One date of a retreat: when, how soon, and a tap opens its page with reviews and details. */
export function RetreatDateRow({ retreat, today, showName, dimmed }: { retreat: Retreat; today: string; showName: boolean; dimmed?: boolean }) {
  const router = useRouter();
  const accent = dimmed ? colors.textMuted : colors.retreat;
  const content = (
    <>
      <Icon name="calendar" size={16} color={accent} />
      <View style={styles.dateText}>
        <Text variant="smallStrong" style={{ color: accent }} numberOfLines={1}>
          {formatRetreatDates(retreat.starts_on, retreat.ends_on)}
        </Text>
        <Text variant="caption" tone="muted" numberOfLines={1}>
          {[showName ? retreat.name : null, retreatPhaseLabel(retreat, today), retreat.price_note].filter(Boolean).join(' · ')}
        </Text>
      </View>
      <Icon name="chevron-right" size={16} color={colors.textMuted} />
    </>
  );
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${retreat.name}, ${formatRetreatDates(retreat.starts_on, retreat.ends_on)}`}
      onPress={() => router.push(retreatHref(retreat.slug))}
      style={({ pressed }) => [styles.dateRow, pressed && styles.pressed]}
    >
      {content}
    </Pressable>
  );
}

/**
 * Map card for a retreat spot: a place (or coordinate) with all its coming dates. A spot with
 * nothing planned soon stays, greyed, with a note instead of disappearing.
 */
export function RetreatSheet({
  spot,
  today,
  onClose,
  onOpenPlace,
}: {
  spot: RetreatSpot;
  today: string;
  onClose: () => void;
  onOpenPlace?: () => void;
}) {
  const s = strings.retreats;
  const router = useRouter();
  const next = spot.retreats[0] ?? null;
  const organizer = next?.organizer_ref ?? null;
  const organizerText = organizer ? null : (next?.organizer ?? null);
  const shown = spot.retreats.slice(0, SHOWN_DATES);
  const more = spot.retreats.length - shown.length;
  const tint = spot.active ? colors.retreat : colors.workForbidden;
  const cover = useQuery(`map-cover:${spot.place?.id}`, () => getPlaceCover(spot.place!.id), Boolean(spot.place));
  const coverData = cover.loading ? null : (cover.data ?? null);
  // Dates of differently named retreats (spring and autumn editions) keep their names.
  const showNames = spot.retreats.some((r) => r.name !== spot.name);
  // One way in: the pop-up page (which links on to its place), or the place page while nothing is planned.
  const open = next
    ? { title: s.viewRetreat, icon: 'arrow-right' as const, onPress: () => router.push(retreatHref(next.slug)) }
    : spot.place && onOpenPlace
      ? { title: s.placeLink, icon: 'chevron-right' as const, onPress: onOpenPlace }
      : null;
  return (
    <Glass variant="strong" style={styles.sheet}>
      <View style={styles.row}>
        <Pressable
          disabled={!open}
          onPress={open?.onPress}
          accessibilityRole="link"
          accessibilityLabel={open ? `${open.title}: ${spot.name}` : spot.name}
          style={({ pressed }) => [styles.row, styles.header, pressed && styles.pressed]}
        >
          <View style={[styles.thumb, { backgroundColor: spot.active ? colors.retreatSoft : colors.bgMuted }]}>
            {coverData ? (
              <Image
                source={{ uri: coverData.full_url ?? coverData.preview_url }}
                style={[StyleSheet.absoluteFill, !spot.active && styles.faded]}
                contentFit="cover"
                recyclingKey={spot.id}
              />
            ) : (
              <Icon name="calendar" size={26} color={tint} />
            )}
          </View>
          <View style={styles.text}>
            <Text variant="bodyStrong" numberOfLines={2}>
              {spot.name}
            </Text>
            <View style={styles.meta}>
              <Badge label={s.badge} tone={spot.active ? 'retreat' : 'neutral'} icon="calendar" />
              {spot.retreats.length > 1 ? (
                <Text variant="caption" tone="muted" numberOfLines={1}>
                  {s.datesCount(spot.retreats.length)}
                </Text>
              ) : null}
            </View>
            {next ? (
              <Text variant="caption" tone="muted" numberOfLines={1}>
                {[next.location_name, organizerText ? s.by(organizerText) : null].filter(Boolean).join(' · ')}
              </Text>
            ) : null}
          </View>
        </Pressable>
        <IconButton icon="x" accessibilityLabel={strings.common.close} onPress={onClose} size={32} style={styles.close} />
      </View>
      {!spot.active ? <Notice tone="info" title={s.nothingSoonTitle} body={next ? s.nothingSoonBody : s.nothingPlannedBody} /> : null}
      {shown.length > 0 ? (
        <View style={styles.dates}>
          {shown.map((r) => (
            <RetreatDateRow key={r.id} retreat={r} today={today} showName={showNames} dimmed={!spot.active} />
          ))}
          {more > 0 ? (
            <Text variant="caption" tone="muted">
              {s.moreDates(more)}
            </Text>
          ) : null}
        </View>
      ) : null}
      {spot.active && next?.description ? (
        <Text variant="small" numberOfLines={shown.length > 1 ? 2 : 3}>
          {next.description}
        </Text>
      ) : null}
      {organizer ? (
        <Pressable
          onPress={() => router.push(`/organizers/${organizer.slug}`)}
          accessibilityRole="link"
          accessibilityLabel={s.moreByOrganizer(organizer.name)}
          style={({ pressed }) => [styles.organizer, pressed && styles.pressed]}
        >
          <Icon name="users" size={16} color={colors.retreat} />
          <View style={styles.text}>
            <Text variant="caption" tone="muted">
              {s.organizedBy}
            </Text>
            <Text variant="bodyStrong" numberOfLines={1}>
              {organizer.name}
            </Text>
          </View>
          <Text variant="caption" style={{ color: colors.retreat }}>
            {s.moreRetreats}
          </Text>
          <Icon name="chevron-right" size={16} color={colors.retreat} />
        </Pressable>
      ) : null}
      {open ? (
        <View style={styles.actions}>
          <Button title={open.title} icon={open.icon} size="sm" onPress={open.onPress} />
        </View>
      ) : null}
    </Glass>
  );
}

const styles = StyleSheet.create({
  sheet: {
    width: '100%',
    maxWidth: 560,
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.lg,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  header: {
    flex: 1,
    minWidth: 0,
  },
  thumb: {
    width: 72,
    height: 72,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  faded: {
    opacity: 0.5,
  },
  text: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  meta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  close: {
    alignSelf: 'flex-start',
  },
  dates: {
    gap: spacing.xs,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.bgMuted,
  },
  dateText: {
    flex: 1,
    minWidth: 0,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  organizer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.retreatSoft,
  },
  pressed: {
    opacity: 0.7,
  },
});
