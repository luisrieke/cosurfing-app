import Head from 'expo-router/head';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';

import { AdminList, AdminRow, AdminShell } from '@/components/admin/AdminShell';
import { ContentReports } from '@/components/admin/ContentReports';
import { Badge, Button, Chip, Notice, Skeleton, Text } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { formatDateTime } from '@/lib/format';
import { NO_WORK_REASONS, REPORT_KINDS } from '@/lib/placeReports';
import { adminApplyReportName, adminApplyReportPin, adminGetReports, adminSetReportStatus } from '@/lib/queries';
import { strings } from '@/lib/strings';
import { spacing } from '@/lib/theme';

type Filter = 'open' | 'resolved' | 'all';

export default function AdminReports() {
  const router = useRouter();
  const { isAdmin } = useAuth();
  const reports = useQuery('admin-reports', adminGetReports, isAdmin);
  const [filter, setFilter] = useState<Filter>('open');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const rows = (reports.data ?? []).filter((r) => filter === 'all' || r.status === filter);

  const run = async (id: string, action: () => Promise<void>) => {
    setBusy(id);
    try {
      await action();
      await reports.refetch();
    } catch (e) {
      setError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
    } finally {
      setBusy(null);
    }
  };
  const setStatus = (id: string, status: 'open' | 'resolved') => run(id, () => adminSetReportStatus(id, status));

  return (
    <AdminShell title={strings.admin.reports}>
      <Head>
        <title>Reports · Admin · Cosurfing</title>
      </Head>
      <View style={styles.chips}>
        {(['open', 'resolved', 'all'] as Filter[]).map((f) => (
          <Chip key={f} label={f} selected={filter === f} onPress={() => setFilter(f)} />
        ))}
      </View>
      {error ? <Notice tone="danger" body={error} /> : null}
      <ContentReports filter={filter} />
      <Text variant="bodyStrong">{strings.admin.placeReports}</Text>
      {reports.loading && !reports.data ? (
        <Skeleton height={80} />
      ) : reports.error ? (
        <Notice tone="danger" body={reports.error.message} />
      ) : rows.length === 0 ? (
        <Text tone="muted">{strings.admin.noItems}</Text>
      ) : (
        <AdminList>
          {rows.map((r) => (
            <AdminRow
              key={r.id}
              title={r.place?.name ?? 'Deleted place'}
              subtitle={r.body}
              meta={
                <>
                  <Badge label={r.status} tone={r.status === 'open' ? 'danger' : 'success'} />
                  {r.kind !== 'other' ? (
                    <Badge
                      label={REPORT_KINDS[r.kind]?.label ?? r.kind}
                      tone={r.kind === 'no_work' ? 'danger' : r.kind === 'closed' ? 'warning' : 'accent'}
                    />
                  ) : null}
                  {r.kind === 'no_work' && r.reason ? <Badge label={NO_WORK_REASONS[r.reason].label} tone="danger" /> : null}
                  {r.kind === 'no_work' && r.place?.no_work_flag ? <Badge label={strings.admin.noWorkFlagShown} tone="warning" /> : null}
                  {r.lat != null && r.lng != null ? (
                    <Text
                      variant="caption"
                      tone="accent"
                      onPress={() => Linking.openURL(`https://www.openstreetmap.org/?mlat=${r.lat}&mlon=${r.lng}#map=19/${r.lat}/${r.lng}`)}
                    >
                      {strings.report.proposedPin(r.lat, r.lng)}
                    </Text>
                  ) : null}
                  {r.kind === 'name' && r.name ? (
                    <Text variant="caption" tone="accent">
                      {strings.report.proposedName(r.name)}
                    </Text>
                  ) : null}
                  <Text variant="caption" tone="faint">
                    {formatDateTime(r.created_at)}
                  </Text>
                </>
              }
              right={
                <View style={styles.rowActions}>
                  {r.place ? <Button title="Edit place" size="sm" variant="ghost" onPress={() => router.push(`/admin/places/${r.place!.id}`)} /> : null}
                  {r.status === 'open' && r.place && r.lat != null && r.lng != null ? (
                    <Button
                      title={strings.report.applyPin}
                      icon="map-pin"
                      size="sm"
                      loading={busy === r.id}
                      onPress={() => run(r.id, () => adminApplyReportPin({ id: r.id, place_id: r.place_id, lat: r.lat!, lng: r.lng! }))}
                    />
                  ) : null}
                  {r.status === 'open' && r.place && r.kind === 'name' && r.name ? (
                    <Button
                      title={strings.report.applyName}
                      icon="type"
                      size="sm"
                      loading={busy === r.id}
                      onPress={() => run(r.id, () => adminApplyReportName({ id: r.id, place_id: r.place_id, name: r.name! }))}
                    />
                  ) : null}
                  {r.status === 'open' && (r.kind === 'closed' || r.kind === 'no_work') ? (
                    <Button title={strings.admin.decideOnVerify} size="sm" variant="secondary" onPress={() => router.push('/admin/verify')} />
                  ) : r.status === 'open' ? (
                    <Button title={strings.admin.resolve} size="sm" variant="secondary" loading={busy === r.id} onPress={() => setStatus(r.id, 'resolved')} />
                  ) : (
                    <Button title={strings.admin.reopen} size="sm" variant="ghost" loading={busy === r.id} onPress={() => setStatus(r.id, 'open')} />
                  )}
                </View>
              }
            />
          ))}
        </AdminList>
      )}
    </AdminShell>
  );
}

const styles = StyleSheet.create({
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  rowActions: {
    flexDirection: 'column',
    gap: spacing.xs,
    alignItems: 'flex-end',
  },
});
