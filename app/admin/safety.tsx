import Head from 'expo-router/head';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AdminList, AdminRow, AdminShell } from '@/components/admin/AdminShell';
import { Badge, Button, Card, Chip, Notice, Skeleton, Text } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { formatDateTime } from '@/lib/format';
import { adminGetSafetyStats, type SafetyEvent, type SafetyMember } from '@/lib/queries';
import { strings } from '@/lib/strings';
import { spacing } from '@/lib/theme';

const PERIODS = [30, 90, null] as const;
const s = strings.admin.safety;

/** Who gets blocked and reported, and who blocks and reports. */
export default function AdminSafety() {
  const router = useRouter();
  const { isAdmin, user } = useAuth();
  const [days, setDays] = useState<number | null>(30);
  const stats = useQuery(`admin-safety:${user?.id}:${days ?? 'all'}`, () => adminGetSafetyStats(days), isAdmin);
  const data = stats.data;

  const against = (data?.members ?? [])
    .filter((m) => m.blocks_received + m.reports_received > 0)
    .sort((a, b) => b.blocks_received + b.reports_received - (a.blocks_received + a.reports_received));
  const by = (data?.members ?? [])
    .filter((m) => m.blocks_made + m.reports_made > 0)
    .sort((a, b) => b.blocks_made + b.reports_made - (a.blocks_made + a.reports_made));

  const open = (m: SafetyMember) => router.push(`/u/${m.user_id}`);

  return (
    <AdminShell title={s.title}>
      <Head>
        <title>Blocks and reports · Admin · Cosurfing</title>
      </Head>
      <Text tone="muted">{s.hint}</Text>
      <View style={styles.chips}>
        {PERIODS.map((p) => (
          <Chip key={p ?? 'all'} label={p ? s.lastDays(p) : s.allTime} selected={days === p} onPress={() => setDays(p)} />
        ))}
      </View>
      {stats.error ? <Notice tone="danger" body={stats.error.message} /> : null}
      {!data ? (
        stats.error ? null : <Skeleton height={160} />
      ) : (
        <>
          <Card style={styles.totals}>
            <Text variant="bodyStrong">{s.totals(data.blocks, data.reports)}</Text>
            <Text variant="small" tone="muted">
              {s.reportStatus(data.reports_open, data.reports_removed, data.reports_kept)}
            </Text>
            {data.reports_by_guests > 0 ? (
              <Text variant="small" tone="muted">
                {s.byGuests(data.reports_by_guests)}
              </Text>
            ) : null}
            <Button title={s.openReports} size="sm" variant="secondary" onPress={() => router.push('/admin/reports')} style={styles.selfStart} />
          </Card>

          <Text variant="bodyStrong">{s.against}</Text>
          {against.length === 0 ? (
            <Text tone="muted">{s.empty}</Text>
          ) : (
            <AdminList>
              {against.map((m) => (
                <AdminRow
                  key={m.user_id}
                  title={m.display_name}
                  subtitle={m.email}
                  onPress={() => open(m)}
                  meta={
                    <>
                      {m.blocks_received > 0 ? <Badge label={s.blockedBy(m.blocks_received)} tone="danger" /> : null}
                      {m.reports_received > 0 ? <Badge label={s.reported(m.reports_received)} tone="warning" /> : null}
                      {m.reports_upheld > 0 ? <Badge label={s.upheld(m.reports_upheld)} tone="danger" /> : null}
                    </>
                  }
                />
              ))}
            </AdminList>
          )}

          <Text variant="bodyStrong">{s.by}</Text>
          {by.length === 0 ? (
            <Text tone="muted">{s.empty}</Text>
          ) : (
            <AdminList>
              {by.map((m) => (
                <AdminRow
                  key={m.user_id}
                  title={m.display_name}
                  subtitle={m.email}
                  onPress={() => open(m)}
                  meta={
                    <>
                      {m.reports_made > 0 ? <Badge label={s.reportsMade(m.reports_made)} tone="accent" /> : null}
                      {m.reports_made_upheld > 0 ? <Badge label={s.upheld(m.reports_made_upheld)} tone="success" /> : null}
                      {m.blocks_made > 0 ? <Badge label={s.blocksMade(m.blocks_made)} tone="neutral" /> : null}
                    </>
                  }
                />
              ))}
            </AdminList>
          )}

          <Text variant="bodyStrong">{s.recent}</Text>
          {data.events.length === 0 ? (
            <Text tone="muted">{s.empty}</Text>
          ) : (
            <AdminList>
              {data.events.map((e, i) => (
                <AdminRow
                  key={`${e.created_at}:${i}`}
                  icon={e.kind === 'block' ? 'slash' : 'flag'}
                  title={eventTitle(e)}
                  subtitle={e.reason ? strings.contentReport.reasons[e.reason] : null}
                  onPress={e.kind === 'report' ? () => router.push('/admin/reports') : e.target_id ? () => router.push(`/u/${e.target_id}`) : undefined}
                  meta={
                    <>
                      {e.status ? <Badge label={e.status} tone={e.status === 'open' ? 'warning' : e.status === 'removed' ? 'danger' : 'success'} /> : null}
                      <Text variant="caption" tone="faint">
                        {formatDateTime(e.created_at)}
                      </Text>
                    </>
                  }
                />
              ))}
            </AdminList>
          )}
        </>
      )}
    </AdminShell>
  );
}

function eventTitle(e: SafetyEvent): string {
  const actor = e.actor_name ?? s.guest;
  const target = e.target_name ?? s.unknownMember;
  if (e.kind === 'block' || !e.target_type) return s.blockEvent(actor, target);
  return s.reportEvent(actor, strings.contentReport.targets[e.target_type], target);
}

const styles = StyleSheet.create({
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  totals: {
    gap: spacing.xs,
  },
  selfStart: {
    alignSelf: 'flex-start',
    marginTop: spacing.xs,
  },
});
