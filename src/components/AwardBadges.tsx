import { StyleSheet, View } from 'react-native';

import { Icon, Text } from '@/components/ui';
import { awardPeriodLabel, type LeaderboardAward } from '@/lib/gamification';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';

const s = strings.streaks;

/** Gold, silver and bronze for places 1 to 3. */
export const MEDAL_COLORS = [colors.star, '#A7A9AC', '#C88A5A'] as const;
const MEDAL_SOFT = ['#FFF3D1', '#EEEFF0', '#F6E6DA'] as const;
const MEDAL_TEXT = ['#8A5F00', '#55585C', '#7A4A26'] as const;

/** Permanent top-3 badges of finished months and years, as shown on a profile. */
export function AwardBadges({ awards }: { awards: LeaderboardAward[] }) {
  if (awards.length === 0) return null;
  return (
    <View style={styles.row}>
      {awards.map((a) => {
        const i = a.rank - 1;
        const period = awardPeriodLabel(a);
        return (
          <View
            key={`${a.period}:${a.period_start}`}
            accessible
            accessibilityLabel={s.awardA11y(a.rank, period, a.points)}
            style={[styles.badge, { backgroundColor: MEDAL_SOFT[i], borderColor: MEDAL_COLORS[i] }]}
          >
            <View style={[styles.medal, { backgroundColor: MEDAL_COLORS[i] }]}>
              <Icon name={a.period === 'year' ? 'trophy' : 'award'} size={12} color={colors.onAccent} />
            </View>
            <Text variant="smallStrong" style={{ color: MEDAL_TEXT[i] }}>
              {s.awardLabel(a.rank, period)}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingLeft: 3,
    paddingRight: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  medal: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
