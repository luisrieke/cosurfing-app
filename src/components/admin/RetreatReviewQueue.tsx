import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AdminList, AdminRow } from '@/components/admin/AdminShell';
import { Stars } from '@/components/Reviews';
import { Badge, Button, Notice, Skeleton, Text } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { formatDateTime } from '@/lib/format';
import { adminGetRetreatReviews, adminSetRetreatReviewStatus } from '@/lib/queries';
import { retreatHref } from '@/lib/retreats';
import { strings } from '@/lib/strings';
import { spacing } from '@/lib/theme';

const TONE = { visible: 'success', pending: 'warning', hidden: 'danger', rejected: 'danger' } as const;

/** Retreat reviews from members who are not trusted yet wait here; visible ones can be hidden again. */
export function RetreatReviewQueue() {
  const router = useRouter();
  const { isAdmin, user } = useAuth();
  const a = strings.retreats.admin;
  const reviews = useQuery(`admin-retreat-reviews:${user?.id}`, adminGetRetreatReviews, isAdmin);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rows = reviews.data ?? [];
  const pending = rows.filter((r) => r.status === 'pending').length;

  const setStatus = async (id: string, status: 'visible' | 'hidden' | 'rejected') => {
    setBusy(id);
    setError(null);
    try {
      await adminSetRetreatReviewStatus(id, status);
      await reviews.refetch(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <Text variant="heading">{a.reviews}</Text>
        {pending > 0 ? <Badge label={a.reviewsPending(pending)} tone="warning" /> : null}
      </View>
      {error ? <Notice tone="danger" body={error} /> : null}
      {reviews.loading && !reviews.data ? (
        <Skeleton height={80} />
      ) : reviews.error ? (
        <Notice tone="danger" body={reviews.error.message} />
      ) : rows.length === 0 ? (
        <Text tone="muted">{a.reviewsEmpty}</Text>
      ) : (
        <AdminList>
          {rows.map((r) => (
            <AdminRow
              key={r.id}
              icon="star"
              title={`${r.retreat_name} · ${r.author_name}`}
              subtitle={[r.attended === 'earlier' ? strings.retreats.page.attendedEarlier : strings.retreats.page.attendedThis, r.body]
                .filter(Boolean)
                .join(' · ')}
              meta={
                <>
                  <Stars value={r.rating} size={12} />
                  <Badge label={r.status} tone={TONE[r.status]} />
                  <Text variant="caption" tone="faint">
                    {formatDateTime(r.updated_at)}
                  </Text>
                </>
              }
              right={
                <View style={styles.rowActions}>
                  <Button title="View" size="sm" variant="ghost" onPress={() => router.push(retreatHref(r.retreat_slug))} />
                  {r.status !== 'visible' ? (
                    <Button title={a.approve} size="sm" variant="secondary" loading={busy === r.id} onPress={() => void setStatus(r.id, 'visible')} />
                  ) : null}
                  {r.status === 'pending' ? (
                    <Button title={a.reject} size="sm" variant="ghost" loading={busy === r.id} onPress={() => void setStatus(r.id, 'rejected')} />
                  ) : null}
                  {r.status === 'visible' ? (
                    <Button title={strings.admin.hide} size="sm" variant="secondary" loading={busy === r.id} onPress={() => void setStatus(r.id, 'hidden')} />
                  ) : null}
                </View>
              }
            />
          ))}
        </AdminList>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: spacing.md,
    paddingTop: spacing.lg,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  rowActions: {
    flexDirection: 'column',
    gap: spacing.xs,
    alignItems: 'flex-end',
  },
});
