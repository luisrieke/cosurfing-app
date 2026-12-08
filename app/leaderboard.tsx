import { useLocalSearchParams, usePathname, useRouter } from 'expo-router';
import Head from 'expo-router/head';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { MEDAL_COLORS } from '@/components/AwardBadges';
import { SignupBanner } from '@/components/SignupBanner';
import { SiteFooter } from '@/components/SiteFooter';
import { SiteHeader, SiteHeaderSpacer } from '@/components/SiteHeader';
import { StreakCard } from '@/components/StreakCard';
import { UserAvatar } from '@/components/UserBadge';
import { Badge, Button, ErrorState, Glass, glassSurface, Icon, Notice, Skeleton, Text } from '@/components/ui';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { env, isSupabaseConfigured } from '@/lib/env';
import { signUpHref } from '@/lib/funnel';
import type { LeaderboardEntry, LeaderboardPeriod } from '@/lib/gamification';
import { confirmedPoints, levelFor } from '@/lib/levels';
import { getLeaderboard } from '@/lib/queries';
import { strings } from '@/lib/strings';
import { colors, layout, radius, spacing } from '@/lib/theme';

const s = strings.streaks;
const SKELETON_KEYS = ['s1', 's2', 's3', 's4', 's5', 's6'];
const PERIODS: LeaderboardPeriod[] = ['month', 'year', 'all'];
const TAB_LABELS: Record<LeaderboardPeriod, string> = { month: s.tabMonth, year: s.tabYear, all: s.tabAll };
const EMPTY: Record<LeaderboardPeriod, string> = { month: s.emptyMonth, year: s.emptyYear, all: s.emptyAll };

export default function LeaderboardScreen() {
  const router = useRouter();
  const pathname = usePathname();
  const { isDesktop } = useBreakpoint();
  const { user } = useAuth();
  const params = useLocalSearchParams<{ period?: string }>();
  const period: LeaderboardPeriod = params.period === 'all' || params.period === 'year' ? params.period : 'month';
  const board = useQuery(`leaderboard:${period}:${user?.id ?? 'anon'}`, () => getLeaderboard(period, 50), isSupabaseConfigured);

  return (
    <View style={styles.root}>
      <Head>
        <title>{`${s.pageTitle} · Cosurfing`}</title>
        <meta name="description" content={s.metaDescription} />
        <link rel="canonical" href={`${env.siteUrl}/leaderboard`} />
      </Head>
      <SiteHeader back />
      <ScrollView contentContainerStyle={styles.scroll}>
        <SiteHeaderSpacer />
        <View style={styles.page}>
          <View style={styles.hero}>
            <Text variant={isDesktop ? 'display' : 'title'} role="heading" aria-level={1}>
              {s.pageTitle}
            </Text>
            <Text tone="muted">{s.pageSubtitle}</Text>
          </View>

          {!isSupabaseConfigured ? <Notice tone="warning" body={strings.common.backendNotConfigured} /> : null}

          {user ? (
            <StreakCard leaderboardLink={false} />
          ) : (
            <Button title={s.signUp} icon="user-plus" onPress={() => router.push(signUpHref(pathname))} style={styles.selfStart} />
          )}

          <View style={styles.tabs} accessibilityRole="tablist">
            {PERIODS.map((key) => {
              const selected = key === period;
              return (
                <Pressable
                  key={key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  onPress={() => router.setParams({ period: key === 'month' ? undefined : key })}
                  style={[styles.tab, selected && styles.tabSelected]}
                >
                  <Text variant="bodyStrong" style={{ color: selected ? colors.onAccent : colors.text }}>
                    {TAB_LABELS[key]}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Glass variant="strong" style={styles.list}>
            {board.loading && !board.data ? (
              SKELETON_KEYS.map((k) => <Skeleton key={k} height={52} />)
            ) : board.error ? (
              <ErrorState body={board.error.message} onAction={() => void board.refetch()} />
            ) : (board.data ?? []).length === 0 ? (
              <View style={styles.empty}>
                <Icon name="trophy" size={28} color={colors.star} />
                <Text tone="muted" align="center">
                  {EMPTY[period]}
                </Text>
              </View>
            ) : (
              board.data!.map((entry) => (
                <Row key={`${entry.rank}`} entry={entry} onPress={entry.user_id ? () => router.push(`/u/${entry.user_id}`) : undefined} />
              ))
            )}
          </Glass>

          <View style={styles.how}>
            <Text variant="heading" role="heading" aria-level={2}>
              {s.howTitle}
            </Text>
            {s.how.map((line) => (
              <View key={line} style={styles.howRow}>
                <Icon name="check" size={16} color={colors.accent} />
                <Text variant="small" tone="muted" style={styles.flex}>
                  {line}
                </Text>
              </View>
            ))}
          </View>
        </View>
        <SiteFooter />
      </ScrollView>
      <SignupBanner />
    </View>
  );
}

function Row({ entry, onPress }: { entry: LeaderboardEntry; onPress?: () => void }) {
  const level = levelFor(confirmedPoints(entry.total_points, entry.points_pending));
  const medal = entry.rank <= 3 ? MEDAL_COLORS[entry.rank - 1] : null;
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'link' : undefined}
      style={({ pressed }) => [styles.row, entry.is_me && styles.rowMe, pressed && styles.rowPressed]}
    >
      <View style={[styles.rank, medal ? { backgroundColor: medal } : null]}>
        <Text variant="smallStrong" style={{ color: medal ? colors.onAccent : colors.textMuted }}>
          {entry.rank}
        </Text>
      </View>
      <UserAvatar name={entry.display_name} path={entry.avatar_path} size={36} />
      <View style={styles.flex}>
        <View style={styles.nameRow}>
          <Text variant="bodyStrong" numberOfLines={1} style={styles.shrink}>
            {entry.display_name}
          </Text>
          {entry.is_me ? <Badge label={s.you} tone="accent" /> : null}
        </View>
        <Text variant="caption" tone="muted" numberOfLines={1}>
          {entry.is_guide ? `${level.name} · ${strings.levels.localGuide}` : level.name}
        </Text>
      </View>
      {entry.streak_weeks > 0 ? (
        <View style={styles.streak}>
          <Icon name="flame" size={14} color={colors.streak} />
          <Text variant="caption" style={{ color: colors.streak }}>
            {s.weeksShort(entry.streak_weeks)}
          </Text>
        </View>
      ) : null}
      <Text variant="bodyStrong" style={styles.points}>
        {s.pts(entry.points)}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  scroll: {
    alignItems: 'center',
    paddingBottom: 96,
  },
  page: {
    width: '100%',
    maxWidth: layout.maxContentWidth,
    paddingHorizontal: spacing.lg,
    gap: spacing.lg,
  },
  hero: {
    gap: spacing.sm,
    paddingTop: spacing.lg,
  },
  selfStart: {
    alignSelf: 'flex-start',
  },
  tabs: {
    ...glassSurface('strong'),
    flexDirection: 'row',
    alignSelf: 'flex-start',
    padding: 4,
    borderRadius: radius.pill,
    gap: 4,
  },
  tab: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
  },
  tabSelected: {
    backgroundColor: colors.accent,
  },
  list: {
    borderRadius: radius.lg,
    padding: spacing.sm,
    gap: spacing.xs,
  },
  empty: {
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.xl,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.sm,
    borderRadius: radius.md,
  },
  rowMe: {
    backgroundColor: colors.accentSoft,
  },
  rowPressed: {
    backgroundColor: colors.glass,
  },
  rank: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  shrink: {
    flexShrink: 1,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  streak: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colors.streakSoft,
  },
  points: {
    minWidth: 64,
    textAlign: 'right',
  },
  how: {
    gap: spacing.sm,
  },
  howRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
});
