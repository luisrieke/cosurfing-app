import { useRouter } from 'expo-router';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { Badge, Button, Glass, Icon, IconButton, Text } from '@/components/ui';
import { formatRetreatDates, retreatPhase, type Retreat } from '@/lib/retreats';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';

/** "Starts in 12 days", "On now · 3 more days"; null once it has ended. */
export function retreatPhaseLabel(retreat: Pick<Retreat, 'starts_on' | 'ends_on'>, today: string): string | null {
  const s = strings.retreats;
  const phase = retreatPhase(retreat, today);
  if (phase.kind === 'ended') return null;
  if (phase.kind === 'upcoming') return phase.days === 1 ? s.startsTomorrow : s.startsIn(phase.days);
  if (phase.daysLeft === 0) return s.lastDay;
  return retreat.starts_on === today ? s.startsToday : s.onNow(phase.daysLeft);
}

/** Map card for a selected retreat: dates first, since they are what makes it a retreat. */
export function RetreatSheet({ retreat, today, onClose }: { retreat: Retreat; today: string; onClose: () => void }) {
  const router = useRouter();
  const phase = retreatPhaseLabel(retreat, today);
  const link = retreat.url ?? retreat.source_url;
  const organizer = retreat.organizer_ref;
  const organizerText = organizer ? null : retreat.organizer;
  return (
    <Glass variant="strong" style={styles.sheet}>
      <View style={styles.row}>
        <View style={styles.thumb}>
          <Icon name="calendar" size={26} color={colors.retreat} />
        </View>
        <View style={styles.text}>
          <Text variant="bodyStrong" numberOfLines={2}>
            {retreat.name}
          </Text>
          <View style={styles.meta}>
            <Badge label={strings.retreats.badge} tone="retreat" icon="calendar" />
            <Text variant="caption" style={{ color: colors.retreat }} numberOfLines={1}>
              {formatRetreatDates(retreat.starts_on, retreat.ends_on)}
            </Text>
          </View>
          {phase ? (
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {phase}
            </Text>
          ) : null}
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {[retreat.location_name, organizerText ? strings.retreats.by(organizerText) : null, retreat.price_note]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </View>
        <IconButton icon="x" accessibilityLabel={strings.common.close} onPress={onClose} size={32} style={styles.close} />
      </View>
      {retreat.description ? (
        <Text variant="small" numberOfLines={3}>
          {retreat.description}
        </Text>
      ) : null}
      {organizer ? (
        <Pressable
          onPress={() => router.push(`/organizers/${organizer.slug}`)}
          accessibilityRole="link"
          accessibilityLabel={strings.retreats.moreByOrganizer(organizer.name)}
          style={({ pressed }) => [styles.organizer, pressed && styles.pressed]}
        >
          <Icon name="users" size={16} color={colors.retreat} />
          <View style={styles.text}>
            <Text variant="caption" tone="muted">
              {strings.retreats.organizedBy}
            </Text>
            <Text variant="bodyStrong" numberOfLines={1}>
              {organizer.name}
            </Text>
          </View>
          <Text variant="caption" style={{ color: colors.retreat }}>
            {strings.retreats.moreRetreats}
          </Text>
          <Icon name="chevron-right" size={16} color={colors.retreat} />
        </Pressable>
      ) : null}
      {link ? <Button title={strings.retreats.details} icon="external-link" size="sm" onPress={() => void Linking.openURL(link)} /> : null}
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
  thumb: {
    width: 72,
    height: 72,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.retreatSoft,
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
