import Head from 'expo-router/head';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, Platform, ScrollView, StyleSheet, View } from 'react-native';

import { AdminShell } from '@/components/admin/AdminShell';
import { Badge, Button, Card, CategoryBadge, Chip, Notice, Skeleton, Text } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { formatDate, hostFromUrl } from '@/lib/format';
import {
  adminDiscoveryDecide,
  adminDiscoveryOverview,
  adminListDiscovery,
  adminSeedDiscovery,
  adminSetDiscoveryAutoPublish,
} from '@/lib/queries';
import { strings } from '@/lib/strings';
import { colors, spacing } from '@/lib/theme';
import type { DiscoveryCandidate, DiscoveryConfidence, DiscoveryStatus, PlaceCategory } from '@/lib/types';

type DiscoveryCategory = 'active' | 'hotel' | 'campus';

/** Campus candidates become libraries with a subtype. */
const badgeCategory = (c: DiscoveryCategory | PlaceCategory): PlaceCategory => (c === 'campus' ? 'library' : c);

const STATUSES: DiscoveryStatus[] = ['needs_review', 'published', 'insufficient', 'new', 'no_city', 'unverifiable', 'rejected', 'duplicate'];
const CATEGORIES: DiscoveryCategory[] = ['active', 'hotel', 'campus'];
const CONFIDENCE_TONE: Record<DiscoveryConfidence, 'success' | 'accent' | 'warning' | 'neutral'> = {
  high: 'success',
  medium: 'accent',
  low: 'warning',
  none: 'neutral',
};

function confirm(message: string, onYes: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(message)) onYes();
    return;
  }
  Alert.alert(message, undefined, [
    { text: strings.common.cancel, style: 'cancel' },
    { text: 'OK', onPress: onYes },
  ]);
}

function countsLine(counts: Record<string, number> | undefined): string {
  if (!counts) return '0';
  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .map(([status, n]) => `${strings.admin.discovery.status[status] ?? status} ${n}`)
    .join(' · ');
}

export default function AdminDiscovery() {
  const { isAdmin } = useAuth();
  const d = strings.admin.discovery;
  const [status, setStatus] = useState<DiscoveryStatus>('needs_review');
  const [category, setCategory] = useState<DiscoveryCategory | null>(null);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; body: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const overview = useQuery('admin-discovery-overview', adminDiscoveryOverview, isAdmin);
  const list = useQuery(`admin-discovery:${status}:${category}`, () => adminListDiscovery(status, category, 100, 0), isAdmin);
  const autoPublish = overview.data?.settings?.auto_publish === true;

  const run = async (key: string, task: () => Promise<string | void>) => {
    setBusy(key);
    setMessage(null);
    try {
      const done = await task();
      if (done) setMessage({ tone: 'success', body: done });
      await Promise.all([overview.refetch(), list.refetch()]);
    } catch (e) {
      setMessage({ tone: 'danger', body: e instanceof Error ? e.message : strings.common.somethingWentWrong });
    } finally {
      setBusy(null);
    }
  };

  const seed = (c: DiscoveryCategory, mode: 'world' | 'cities') =>
    confirm(d.seedConfirm(strings.explore[c], mode), () => void run(`seed:${c}:${mode}`, async () => d.seeded(await adminSeedDiscovery(c, mode))));

  return (
    <AdminShell title={d.title}>
      <Head>
        <title>Discovery · Admin · Cosurfing</title>
      </Head>
      <Text tone="muted">{d.hint}</Text>
      {message ? <Notice tone={message.tone} body={message.body} /> : null}

      <Card style={styles.card}>
        {overview.loading && !overview.data ? (
          <Skeleton height={80} />
        ) : overview.error ? (
          <Notice tone="danger" body={overview.error.message} />
        ) : (
          <>
            <Text variant="small">{autoPublish ? d.autoPublishOn : d.autoPublishOff}</Text>
            <View style={styles.actions}>
              <Button
                title={autoPublish ? d.turnAutoPublishOff : d.turnAutoPublishOn}
                size="sm"
                variant="secondary"
                loading={busy === 'auto'}
                onPress={() => void run('auto', () => adminSetDiscoveryAutoPublish(!autoPublish))}
              />
            </View>
            {CATEGORIES.map((c) => (
              <View key={c} style={styles.overviewRow}>
                <CategoryBadge category={badgeCategory(c)} subtype={c === 'campus' ? 'academic_library' : null} />
                <Text variant="small" tone="muted">
                  {`${d.candidates}: ${countsLine(overview.data?.candidates[c])}`}
                </Text>
                <Text variant="small" tone="muted">
                  {`${d.tiles}: ${countsLine(overview.data?.tiles[c])}`}
                </Text>
              </View>
            ))}
            <Text variant="smallStrong">{d.seedTitle}</Text>
            <Text variant="caption" tone="muted">
              {d.seedHint}
            </Text>
            <View style={styles.actions}>
              {CATEGORIES.flatMap((c) =>
                (['cities', 'world'] as const).map((mode) => (
                  <Button
                    key={`${c}:${mode}`}
                    title={d.seed(strings.explore[c], mode)}
                    size="sm"
                    variant="ghost"
                    loading={busy === `seed:${c}:${mode}`}
                    onPress={() => seed(c, mode)}
                  />
                )),
              )}
            </View>
          </>
        )}
      </Card>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {STATUSES.map((s) => (
          <Chip key={s} label={d.status[s] ?? s} selected={status === s} onPress={() => setStatus(s)} color={colors.text} />
        ))}
      </ScrollView>
      <View style={styles.chips}>
        <Chip label={d.allCategories} selected={category === null} onPress={() => setCategory(null)} color={colors.text} />
        {CATEGORIES.map((c) => (
          <Chip key={c} label={strings.explore[c]} selected={category === c} onPress={() => setCategory(c)} color={colors[badgeCategory(c)]} />
        ))}
      </View>

      {list.loading && !list.data ? (
        <Skeleton height={160} />
      ) : list.error ? (
        <Notice tone="danger" body={list.error.message} />
      ) : (list.data ?? []).length === 0 ? (
        <Text tone="muted">{strings.admin.noItems}</Text>
      ) : (
        (list.data ?? []).map((c) => (
          <CandidateCard key={c.id} candidate={c} busy={busy} onAction={(action) => void run(`${action}:${c.id}`, () => adminDiscoveryDecide(c.id, action))} />
        ))
      )}
    </AdminShell>
  );
}

function CandidateCard({
  candidate: c,
  busy,
  onAction,
}: {
  candidate: DiscoveryCandidate;
  busy: string | null;
  onAction: (action: 'approve' | 'reject' | 'requeue') => void;
}) {
  const router = useRouter();
  const d = strings.admin.discovery;
  const unverified = Array.isArray(c.facts.unverified) ? (c.facts.unverified as string[]) : [];
  return (
    <Card style={styles.card}>
      <View style={styles.head}>
        <Text variant="bodyStrong">{c.name}</Text>
        <Text variant="small" tone="muted">
          {[c.kind, c.address, c.city_name].filter(Boolean).join(' · ')}
        </Text>
      </View>
      <View style={styles.meta}>
        <CategoryBadge category={badgeCategory(c.category)} subtype={c.category === 'campus' ? 'academic_library' : null} />
        <Badge label={strings.place.evidenceConfidence[c.confidence] ?? c.confidence} tone={CONFIDENCE_TONE[c.confidence]} />
        <Badge label={d.score(c.evidence_score)} />
        <Badge label={c.source} />
        {c.verified_at ? <Badge label={formatDate(c.verified_at)} /> : null}
      </View>
      {c.status_reason ? (
        <Text variant="caption" tone="muted">
          {c.status_reason}
        </Text>
      ) : null}
      {c.last_error ? (
        <Text variant="caption" tone="muted">
          {c.last_error}
        </Text>
      ) : null}
      {c.evidence.length === 0 ? (
        <Text variant="small" tone="muted">
          {d.noEvidence}
        </Text>
      ) : (
        c.evidence.map((e) => (
          <View key={`${e.signal}|${e.url}|${e.source_kind}`} style={styles.evidence}>
            <Text variant="smallStrong">{`${e.signal} · ${e.source_kind}`}</Text>
            {e.snippet ? (
              <Text variant="small" tone="muted">
                {`“${e.snippet}”`}
              </Text>
            ) : null}
            <Text variant="caption" tone="accent" onPress={() => void Linking.openURL(e.url)}>
              {e.url}
            </Text>
          </View>
        ))
      )}
      {unverified.length > 0 ? (
        <Text variant="small" tone="muted">
          {`${d.unverified}: ${unverified.join(' · ')}`}
        </Text>
      ) : null}
      <View style={styles.actions}>
        {c.website ? <Button title={hostFromUrl(c.website)} size="sm" variant="ghost" icon="globe" onPress={() => void Linking.openURL(c.website!)} /> : null}
        {c.place_slug ? <Button title={d.openPlace} size="sm" variant="ghost" onPress={() => router.push(`/place/${c.place_slug}`)} /> : null}
        {c.status !== 'published' ? <Button title={d.approve} size="sm" loading={busy === `approve:${c.id}`} onPress={() => onAction('approve')} /> : null}
        {c.status !== 'rejected' ? (
          <Button title={d.reject} size="sm" variant="secondary" loading={busy === `reject:${c.id}`} onPress={() => onAction('reject')} />
        ) : null}
        {c.website ? <Button title={d.requeue} size="sm" variant="ghost" loading={busy === `requeue:${c.id}`} onPress={() => onAction('requeue')} /> : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.sm,
  },
  head: {
    gap: 2,
  },
  meta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  overviewRow: {
    gap: spacing.xs,
  },
  evidence: {
    gap: 2,
    paddingLeft: spacing.sm,
    borderLeftWidth: 2,
    borderLeftColor: colors.border,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
});
