import Head from 'expo-router/head';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AdminList, AdminRow, AdminShell } from '@/components/admin/AdminShell';
import { Badge, Button, Notice, Skeleton, Text } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { formatDateTime } from '@/lib/format';
import { postPath } from '@/lib/posts';
import { adminDecideComment, adminGetPendingComments } from '@/lib/queries';
import { strings } from '@/lib/strings';
import { spacing } from '@/lib/theme';

const t = strings.admin.comments;

export default function AdminComments() {
  const router = useRouter();
  const { isAdmin } = useAuth();
  const pending = useQuery('admin-pending-comments', adminGetPendingComments, isAdmin);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const decide = async (id: string, decision: 'approve' | 'reject') => {
    setBusy(`${id}:${decision}`);
    setError(null);
    try {
      await adminDecideComment(id, decision);
      await pending.refetch();
    } catch (e) {
      setError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
    } finally {
      setBusy(null);
    }
  };

  const rows = pending.data ?? [];

  return (
    <AdminShell title={t.title}>
      <Head>
        <title>Comments · Admin · Cosurfing</title>
      </Head>
      {error ? <Notice tone="danger" body={error} /> : null}
      {pending.loading && !pending.data ? (
        <Skeleton height={80} />
      ) : pending.error ? (
        <Notice tone="danger" body={pending.error.message} />
      ) : rows.length === 0 ? (
        <Text tone="muted">{t.empty}</Text>
      ) : (
        <AdminList>
          {rows.map((c) => {
            const where = c.place_name ?? c.retreat_name;
            return (
              <AdminRow
                key={c.id}
                title={c.display_name}
                subtitle={c.body}
                meta={
                  <>
                    <Badge
                      label={c.ai_label ? (t.labels[c.ai_label] ?? c.ai_label) : t.notChecked}
                      tone={c.ai_label === 'unsure' || !c.ai_label ? 'warning' : 'danger'}
                    />
                    {c.ai_reason ? (
                      <Text variant="caption" tone="muted">
                        {c.ai_reason}
                      </Text>
                    ) : null}
                    {where ? (
                      <Text variant="caption" tone="faint">
                        {t.on(where)}
                      </Text>
                    ) : null}
                    <Text variant="caption" tone="faint">
                      {formatDateTime(c.created_at)}
                    </Text>
                  </>
                }
                right={
                  <View style={styles.rowActions}>
                    <Button title={t.approve} size="sm" variant="secondary" loading={busy === `${c.id}:approve`} onPress={() => decide(c.id, 'approve')} />
                    <Button title={t.reject} size="sm" variant="ghost" loading={busy === `${c.id}:reject`} onPress={() => decide(c.id, 'reject')} />
                    <Button title={strings.feed.postTitle} size="sm" variant="ghost" onPress={() => router.push(postPath(c.post_key) as never)} />
                  </View>
                }
              />
            );
          })}
        </AdminList>
      )}
    </AdminShell>
  );
}

const styles = StyleSheet.create({
  rowActions: {
    flexDirection: 'column',
    gap: spacing.xs,
    alignItems: 'flex-end',
  },
});
