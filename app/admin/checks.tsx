import Head from 'expo-router/head';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';

import { AdminShell } from '@/components/admin/AdminShell';
import { Badge, Button, Card, Notice, Skeleton, Text } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { formatDateTime } from '@/lib/format';
import { adminDecidePlaceCheckChange, adminGetPlaceChecks, adminQueuePlaceCheck, type PlaceCheck, type PlaceCheckChange } from '@/lib/queries';
import { strings } from '@/lib/strings';
import { spacing } from '@/lib/theme';

const t = strings.admin.checks;

const STATE_TONE = { applied: 'success', open: 'accent', accepted: 'success', dismissed: 'neutral', undone: 'neutral' } as const;

export default function AdminChecks() {
  const { isAdmin } = useAuth();
  const checks = useQuery('admin-place-checks', adminGetPlaceChecks, isAdmin);
  const rows = checks.data ?? [];
  const open = rows.filter((c) => c.open_count > 0);
  const recent = rows.filter((c) => c.open_count === 0);

  return (
    <AdminShell title={t.title}>
      <Head>
        <title>Background checks · Admin · Cosurfing</title>
      </Head>
      <Text tone="muted">{t.hint}</Text>
      {checks.loading && !checks.data ? (
        <Skeleton height={120} />
      ) : checks.error ? (
        <Notice tone="danger" body={checks.error.message} />
      ) : rows.length === 0 ? (
        <Text tone="muted">{t.empty}</Text>
      ) : (
        <>
          {open.length > 0 ? <Text variant="bodyStrong">{`${t.openHeading} · ${open.length}`}</Text> : null}
          {open.map((c) => (
            <CheckItem key={c.id} check={c} onChanged={checks.refetch} />
          ))}
          <Text variant="bodyStrong" style={open.length > 0 ? styles.heading : undefined}>
            {t.recentHeading}
          </Text>
          {recent.map((c) => (
            <CheckItem key={c.id} check={c} onChanged={checks.refetch} />
          ))}
        </>
      )}
    </AdminShell>
  );
}

function statusLine(c: PlaceCheck): string {
  if (c.status === 'pending') return [t.pending(formatDateTime(c.due_at)), c.error ? t.failed(c.error) : null].filter(Boolean).join(' · ');
  if (c.status === 'running') return t.running;
  if (c.status === 'failed') return t.failed(c.error ?? '—');
  return t.checkedAt(formatDateTime(c.checked_at));
}

function CheckItem({ check, onChanged }: { check: PlaceCheck; onChanged: () => Promise<unknown> | void }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [queued, setQueued] = useState(false);
  const maps = check.evidence?.google_maps;

  const run = async (key: string, action: () => Promise<unknown>) => {
    setBusy(key);
    setError(null);
    try {
      await action();
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card style={styles.card}>
      <View style={styles.head}>
        <Text variant="bodyStrong">{check.place_name}</Text>
        <Text variant="small" tone="muted">
          {[check.city_name, statusLine(check), check.reason === 'admin' ? t.byAdmin : null].filter(Boolean).join(' · ')}
        </Text>
      </View>

      {check.status === 'done' ? (
        <View style={styles.row}>
          {check.found_status ? (
            <Badge
              label={t.foundStatus[check.found_status] ?? check.found_status}
              tone={check.found_status === 'open' ? 'success' : check.found_status === 'unknown' ? 'neutral' : 'danger'}
            />
          ) : null}
          {check.place_status === 'archived' ? <Badge label={strings.admin.archived} tone="neutral" /> : null}
          {check.evidence?.osm_match ? <Badge label={t.osmMatch(check.evidence.osm_match)} /> : null}
        </View>
      ) : null}

      {check.summary ? <Text variant="small">{check.summary}</Text> : null}
      {check.confirmed.length > 0 ? (
        <Text variant="small" tone="muted">
          {t.confirmed(check.confirmed.map((f) => t.fields[f] ?? f).join(', '))}
        </Text>
      ) : null}
      {check.status === 'done' && check.changes.length === 0 ? (
        <Text variant="small" tone="muted">
          {t.nothingFound}
        </Text>
      ) : null}

      {check.changes.map((ch, i) => (
        <ChangeRow
          key={`${ch.field}-${i}`}
          change={ch}
          busy={busy}
          index={i}
          onDecide={(decision) => run(`${i}:${decision}`, () => adminDecidePlaceCheckChange(check.id, i, decision))}
        />
      ))}

      {maps === 'unavailable' ? (
        <Text variant="caption" tone="faint">
          {t.mapsUnavailable}
        </Text>
      ) : null}
      {error ? <Notice tone="danger" body={error} /> : null}
      {queued ? <Notice tone="success" body={t.queued} /> : null}

      <View style={styles.row}>
        <Button title={strings.admin.changesOpenPlace} size="sm" variant="ghost" onPress={() => router.push(`/place/${check.place_slug}`)} />
        <Button title={strings.admin.editPlace} size="sm" variant="ghost" onPress={() => router.push(`/admin/places/${check.place_id}`)} />
        {Array.isArray(maps) && maps[0] ? (
          <Button title="Google Maps" size="sm" variant="ghost" onPress={() => Linking.openURL(maps[0]!.uri)} />
        ) : null}
        {check.status !== 'pending' && check.status !== 'running' ? (
          <Button
            title={t.checkAgain}
            size="sm"
            variant="ghost"
            loading={busy === 'again'}
            onPress={() =>
              run('again', async () => {
                await adminQueuePlaceCheck(check.place_id);
                setQueued(true);
              })
            }
          />
        ) : null}
      </View>
    </Card>
  );
}

function ChangeRow({
  change,
  index,
  busy,
  onDecide,
}: {
  change: PlaceCheckChange;
  index: number;
  busy: string | null;
  onDecide: (decision: 'accept' | 'dismiss' | 'undo') => void;
}) {
  const from = change.from ?? t.empty_value;
  const sources = change.sources.map((s) => t.sources[s] ?? s).join(', ');
  return (
    <View style={styles.change}>
      <View style={styles.row}>
        <Badge label={t.states[change.state] ?? change.state} tone={STATE_TONE[change.state] ?? 'neutral'} />
        <Text variant="smallStrong">{t.fields[change.field] ?? change.field}</Text>
        <Text variant="caption" tone="muted">
          {`${sources} · ${change.confidence}`}
        </Text>
      </View>
      {change.field === 'status' ? null : (
        <Text variant="small" selectable>
          <Text variant="small" tone="muted">
            {from}
          </Text>
          {`  →  ${change.to}`}
        </Text>
      )}
      {change.urls.map((u) => (
        <Text key={u} variant="caption" tone="accent" onPress={() => Linking.openURL(u)} numberOfLines={1}>
          {u}
        </Text>
      ))}
      <View style={styles.row}>
        {change.state === 'open' ? (
          <>
            <Button title={t.accept} size="sm" loading={busy === `${index}:accept`} onPress={() => onDecide('accept')} />
            <Button title={t.dismiss} size="sm" variant="ghost" loading={busy === `${index}:dismiss`} onPress={() => onDecide('dismiss')} />
          </>
        ) : null}
        {change.state === 'applied' || change.state === 'accepted' ? (
          <Button title={t.undo} size="sm" variant="ghost" loading={busy === `${index}:undo`} onPress={() => onDecide('undo')} />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  heading: {
    marginTop: spacing.lg,
  },
  card: {
    gap: spacing.sm,
  },
  head: {
    gap: 2,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.xs,
  },
  change: {
    gap: 4,
    paddingTop: spacing.xs,
  },
});
