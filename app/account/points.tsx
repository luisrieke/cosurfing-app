import Head from 'expo-router/head';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { PointsBreakdown, PointsHistoryList } from '@/components/points/PointsHistory';
import { RequireAuth } from '@/components/RequireAuth';
import { Button, Card, Notice, Screen, Section, Skeleton, Text, TopBar } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { confirmedPoints, levelFor } from '@/lib/levels';
import type { PointsHistoryEntry } from '@/lib/points';
import { getPointsBreakdown, getPointsHistory, POINTS_HISTORY_PAGE } from '@/lib/queries';
import { strings } from '@/lib/strings';
import { spacing } from '@/lib/theme';

export default function PointsHistoryRoute() {
  return (
    <RequireAuth title={strings.pointsHistory.title} message={strings.auth.title} redirect="/account/points">
      <PointsHistoryScreen />
    </RequireAuth>
  );
}

function PointsHistoryScreen() {
  const router = useRouter();
  const { user, profile } = useAuth();
  const points = profile?.points ?? 0;
  const pending = profile?.points_pending ?? 0;
  const level = levelFor(confirmedPoints(points, pending));

  const breakdown = useQuery(`points-breakdown:${user?.id}:${points}`, getPointsBreakdown, Boolean(user));
  const first = useQuery(`points-history:${user?.id}:${points}`, () => getPointsHistory(0), Boolean(user));
  const [more, setMore] = useState<PointsHistoryEntry[]>([]);
  const [moreFor, setMoreFor] = useState(first.data);
  const [loadingMore, setLoadingMore] = useState(false);
  const [done, setDone] = useState(false);

  // A fresh first page (new points) drops the pages loaded after it.
  if (moreFor !== first.data) {
    setMoreFor(first.data);
    setMore([]);
    setDone(false);
  }

  const entries = [...(first.data ?? []), ...more];
  const hasMore = !done && (first.data?.length ?? 0) === POINTS_HISTORY_PAGE;

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const page = await getPointsHistory(entries.length);
      setMore((m) => [...m, ...page]);
      if (page.length < POINTS_HISTORY_PAGE) setDone(true);
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <Screen>
      <Head>
        <title>Your points · Cosurfing</title>
      </Head>
      <TopBar title={strings.pointsHistory.title} onBack={() => (router.canGoBack() ? router.back() : router.replace('/account'))} />

      <Card style={styles.summary}>
        <Text variant="caption" tone="muted">
          {strings.pointsHistory.total}
        </Text>
        <Text variant="display">{points.toLocaleString('en-US')}</Text>
        <Text variant="small" tone="muted">
          {level.name}
          {pending > 0 ? ` · ${strings.levels.underReview(pending)}` : ''}
        </Text>
        <Text variant="caption" tone="faint">
          {strings.levels.howToEarn}
        </Text>
      </Card>

      <Section title={strings.pointsHistory.breakdown}>
        {breakdown.loading && !breakdown.data ? (
          <Skeleton height={160} />
        ) : breakdown.data && breakdown.data.length > 0 ? (
          <PointsBreakdown entries={breakdown.data} />
        ) : null}
      </Section>

      <Section title={strings.pointsHistory.history}>
        {first.error ? <Notice tone="danger">{strings.pointsHistory.failed}</Notice> : null}
        {first.loading && !first.data ? (
          <View style={styles.skeletons}>
            <Skeleton height={56} />
            <Skeleton height={56} />
            <Skeleton height={56} />
          </View>
        ) : entries.length === 0 && !first.error ? (
          <Text tone="muted">{strings.pointsHistory.empty}</Text>
        ) : (
          <PointsHistoryList entries={entries} />
        )}
        {hasMore ? (
          <Button title={strings.pointsHistory.loadMore} variant="secondary" size="sm" loading={loadingMore} onPress={loadMore} />
        ) : null}
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  summary: {
    gap: spacing.xs,
  },
  skeletons: {
    gap: spacing.sm,
  },
});
