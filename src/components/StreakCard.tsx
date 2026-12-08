import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Button, Card, Icon, Skeleton, Text } from '@/components/ui';
import { useMyProgress } from '@/hooks/useMyProgress';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { daysLeftInWeek, type MyProgress, nextMilestone, streakState } from '@/lib/gamification';
import { getCityById } from '@/lib/queries';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';

const s = strings.streaks;

function streakLine(p: MyProgress): string {
  const state = streakState(p);
  if (state === 'safe') return s.streakSafe;
  if (state === 'at_risk') return s.streakAtRisk(daysLeftInWeek());
  return s.streakNone;
}

function rankLine(rank: number, gap: number | null, label: (rank: number) => string): string {
  return rank === 1 ? label(1) : `${label(rank)} · ${s.gap(gap ?? 1, rank - 1)}`;
}

function rankLines(p: MyProgress): string[] {
  if (!p.ranked) return [s.adminNotRanked];
  const lines: string[] = [];
  if (p.month_rank === null) lines.push(s.unrankedMonth);
  else if (p.month_rank === 1) lines.push(`${s.rankMonth(1)} · ${s.leading}`);
  else lines.push(rankLine(p.month_rank, p.month_gap, s.rankMonth));
  if (p.year_rank !== null) lines.push(rankLine(p.year_rank, p.year_gap, s.rankYear));
  if (p.all_rank !== null) lines.push(rankLine(p.all_rank, p.all_gap, s.rankAll));
  return lines;
}

export function StreakFlame({ weeks, active, size = 44 }: { weeks: number; active: boolean; size?: number }) {
  const lit = weeks > 0;
  return (
    <View
      style={[
        styles.flame,
        { width: size, height: size, borderRadius: size / 2 },
        { backgroundColor: lit ? (active ? colors.streak : colors.streakSoft) : colors.bgMuted },
      ]}
    >
      <Icon name="flame" size={size * 0.48} color={lit ? (active ? colors.onAccent : colors.streak) : colors.textFaint} />
    </View>
  );
}

/**
 * Weekly streak and leaderboard position of the signed-in user. `compact` is the version under
 * the thank-you card after a contribution.
 */
export function StreakCard({ compact = false, leaderboardLink = true }: { compact?: boolean; leaderboardLink?: boolean }) {
  const router = useRouter();
  const { profile } = useAuth();
  const progress = useMyProgress();
  const homeCityId = profile?.home_city_id ?? null;
  const homeCity = useQuery(`home-city:${homeCityId}`, () => getCityById(homeCityId!), Boolean(homeCityId) && !compact);

  if (progress.loading && !progress.data) return <Skeleton height={compact ? 88 : 160} />;
  const p = progress.data;
  if (!p) return null;

  const state = streakState(p);
  const milestone = nextMilestone(p.streak_weeks);
  const ranks = rankLines(p);

  const body = (
    <>
      <View style={styles.head}>
        <StreakFlame weeks={p.streak_weeks} active={p.active_this_week} size={compact ? 40 : 52} />
        <View style={styles.flex}>
          <Text variant={compact ? 'bodyStrong' : 'heading'}>{s.streakTitle(p.streak_weeks)}</Text>
          <Text variant="small" tone={state === 'at_risk' ? 'danger' : 'muted'}>
            {streakLine(p)}
          </Text>
        </View>
      </View>

      {!compact && milestone !== null ? (
        <View style={styles.milestone}>
          <View style={styles.milestoneHead}>
            <Text variant="caption" tone="muted">
              {s.nextBadge(milestone)}
            </Text>
            {p.best_streak > 0 ? (
              <Text variant="caption" tone="muted">
                {s.best(p.best_streak)}
              </Text>
            ) : null}
          </View>
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${Math.max(4, (p.streak_weeks / milestone) * 100)}%` }]} />
          </View>
        </View>
      ) : null}

      <View style={styles.ranks}>
        {ranks.map((line) => (
          <View key={line} style={styles.rankRow}>
            <Icon name="trophy" size={16} color={colors.star} />
            <Text variant="smallStrong" style={styles.flex}>
              {line}
            </Text>
          </View>
        ))}
      </View>

      <View style={styles.actions}>
        {!compact && state !== 'safe' ? (
          <Button
            title={s.contribute}
            icon="star"
            size="sm"
            onPress={() => router.push(homeCity.data ? `/${homeCity.data.slug}/rate` : '/cities')}
          />
        ) : null}
        {leaderboardLink ? (
          <Button title={s.seeLeaderboard} icon="trophy" variant="secondary" size="sm" onPress={() => router.push('/leaderboard')} />
        ) : null}
      </View>
    </>
  );

  if (compact) return <View style={[styles.gap, styles.compact]}>{body}</View>;
  return <Card style={styles.gap}>{body}</Card>;
}

const styles = StyleSheet.create({
  gap: {
    gap: spacing.md,
  },
  compact: {
    alignSelf: 'stretch',
    padding: spacing.lg,
    borderRadius: radius.md,
    backgroundColor: colors.streakSoft,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  flame: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  milestone: {
    gap: spacing.xs,
  },
  milestoneHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  track: {
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.bgMuted,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    backgroundColor: colors.streak,
  },
  ranks: {
    gap: spacing.xs,
  },
  rankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
});
