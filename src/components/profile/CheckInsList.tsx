import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon, Text } from '@/components/ui';
import { formatCheckInDates, groupCheckIns, type ProfileCheckIn } from '@/lib/checkIns';
import { retreatHref } from '@/lib/retreats';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';

const s = strings.checkIns;

/** A member's check-ins at places and pop-ups, under their travels: here now, going, been. */
export function CheckInsList({ items, today }: { items: ProfileCheckIn[]; today: string }) {
  const router = useRouter();
  if (items.length === 0) return null;
  const groups = groupCheckIns(items, today);
  const sections: { key: 'now' | 'upcoming' | 'past'; title: string }[] = [
    { key: 'now', title: s.now },
    { key: 'upcoming', title: s.upcoming },
    { key: 'past', title: s.profilePast },
  ];
  return (
    <View style={styles.wrap}>
      <Text variant="heading">{s.profileTitle}</Text>
      {sections.map(({ key, title }) =>
        groups[key].length > 0 ? (
          <View key={key} style={styles.group}>
            <Text variant="smallStrong" tone="muted" style={styles.groupTitle}>
              {title.toUpperCase()}
            </Text>
            {groups[key].map((c) => (
              <Pressable
                key={c.id}
                style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                onPress={() => router.push(c.kind === 'place' ? `/place/${c.slug}` : retreatHref(c.slug))}
                accessibilityRole="link"
              >
                <View style={[styles.icon, key === 'now' && styles.iconNow]}>
                  <Icon name={c.kind === 'place' ? 'map-pin' : 'calendar'} size={18} color={colors.textMuted} />
                </View>
                <View style={styles.text}>
                  <Text variant="bodyStrong" numberOfLines={1}>
                    {c.name}
                  </Text>
                  <Text variant="small" tone="muted">
                    {[formatCheckInDates(c), c.location].filter(Boolean).join(' · ')}
                  </Text>
                </View>
                <Icon name="chevron-right" size={18} color={colors.textFaint} />
              </Pressable>
            ))}
          </View>
        ) : null,
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.md, marginTop: spacing.lg },
  group: { gap: spacing.xs },
  groupTitle: { letterSpacing: 0.6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.md },
  pressed: { backgroundColor: colors.bgMuted },
  icon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bgMuted,
  },
  iconNow: { borderWidth: 2, borderColor: colors.accent },
  text: { flex: 1, minWidth: 0, gap: 1 },
});
