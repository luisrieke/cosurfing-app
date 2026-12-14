import Head from 'expo-router/head';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';

import { AdminShell } from '@/components/admin/AdminShell';
import { Badge, Button, Card, Chip, Input, Notice, Skeleton, Text } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { formatDate, normalizeWebsite } from '@/lib/format';
import { NO_WORK_REASON_ORDER, NO_WORK_REASONS } from '@/lib/placeReports';
import { adminGetPlacesToVerify, adminReviewPlace, type PlaceFlagReport, type PlaceReviewDecision, type PlaceToVerify } from '@/lib/queries';
import { strings } from '@/lib/strings';
import { spacing } from '@/lib/theme';
import type { NoWorkReason } from '@/lib/types';

export default function AdminVerify() {
  const { isAdmin } = useAuth();
  const places = useQuery('admin-verify', adminGetPlacesToVerify, isAdmin);

  return (
    <AdminShell title={strings.admin.verify}>
      <Head>
        <title>Verify places · Admin · Cosurfing</title>
      </Head>
      <Text tone="muted">{strings.admin.verifyHint}</Text>
      {places.loading && !places.data ? (
        <Skeleton height={120} />
      ) : places.error ? (
        <Notice tone="danger" body={places.error.message} />
      ) : (places.data ?? []).length === 0 ? (
        <Text tone="muted">{strings.admin.noItems}</Text>
      ) : (
        (places.data ?? []).map((p) => <VerifyItem key={p.id} place={p} onDone={places.refetch} />)
      )}
    </AdminShell>
  );
}

function VerifyItem({ place, onDone }: { place: PlaceToVerify; onDone: () => Promise<unknown> | void }) {
  const router = useRouter();
  const [website, setWebsite] = useState('');
  const [busy, setBusy] = useState<PlaceReviewDecision | null>(null);
  const [error, setError] = useState<string | null>(null);
  const closedReports = place.reports.filter((r) => r.kind === 'closed');
  const noWorkReports = place.reports.filter((r) => r.kind === 'no_work');
  const askExists = place.status === 'needs_review' || closedReports.length > 0;
  const [reason, setReason] = useState<NoWorkReason>(() => place.no_work_flag ?? mostReported(noWorkReports));
  const mapsQuery = encodeURIComponent([place.name, place.address, place.city?.name].filter(Boolean).join(', '));

  const decide = async (decision: PlaceReviewDecision) => {
    const url = decision === 'exists' && website.trim() ? normalizeWebsite(website) : undefined;
    setBusy(decision);
    setError(null);
    try {
      await adminReviewPlace(place.id, decision, url ?? undefined, decision === 'no_work' ? reason : undefined);
      await onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card style={styles.card}>
      <View style={styles.head}>
        <Text variant="bodyStrong">{place.name}</Text>
        <Text variant="small" tone="muted">
          {[place.address, place.city?.name].filter(Boolean).join(' · ')}
        </Text>
      </View>
      <View style={styles.meta}>
        {place.status === 'needs_review' ? <Badge label={strings.admin.verifyHidden} tone="danger" /> : null}
        {place.review_reason ? <Badge label={strings.admin.reviewReasons[place.review_reason] ?? place.review_reason} tone="danger" /> : null}
        {closedReports.length > 0 ? <Badge label={strings.admin.closedReports(closedReports.length)} tone="warning" /> : null}
        {noWorkReports.length > 0 ? <Badge label={strings.admin.noWorkReports(noWorkReports.length)} tone="warning" /> : null}
        {place.no_work_flag ? <Badge label={strings.place.noWorkFlagTitle[place.no_work_flag]} tone="danger" /> : null}
      </View>
      {place.reports.map((r) => (
        <Text key={r.id} variant="small">
          {r.kind === 'no_work' && r.reason ? `${NO_WORK_REASONS[r.reason].label}: ` : ''}
          {strings.admin.reportLine(r.body, formatDate(r.created_at))}
        </Text>
      ))}
      {place.flagged_website ? (
        <Text variant="small" tone="muted">
          {strings.admin.oldWebsite(place.flagged_website)}
        </Text>
      ) : null}
      {place.osm_seen_at ? (
        <Text variant="small" tone="muted">
          {strings.admin.osmSeen(formatDate(place.osm_seen_at))}
        </Text>
      ) : null}
      <View style={styles.links}>
        <Button
          title="Google Maps"
          size="sm"
          variant="ghost"
          onPress={() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${mapsQuery}`)}
        />
        {place.flagged_website ? (
          <Button title="Open old website" size="sm" variant="ghost" onPress={() => Linking.openURL(place.flagged_website!)} />
        ) : null}
        <Button title="Open place" size="sm" variant="ghost" onPress={() => router.push(`/place/${place.slug}`)} />
        <Button title="Edit place" size="sm" variant="ghost" onPress={() => router.push(`/admin/places/${place.id}`)} />
      </View>
      {askExists ? (
        <Input
          label={strings.admin.newWebsite}
          value={website}
          onChangeText={setWebsite}
          placeholder="https://"
          autoCapitalize="none"
          keyboardType="url"
        />
      ) : null}
      {noWorkReports.length > 0 ? (
        <View style={styles.reasons}>
          <Text variant="smallStrong">{strings.admin.noWorkConfirmReason}</Text>
          <View style={styles.actions}>
            {NO_WORK_REASON_ORDER.map((r) => (
              <Chip key={r} label={NO_WORK_REASONS[r].label} icon={NO_WORK_REASONS[r].icon} selected={reason === r} onPress={() => setReason(r)} />
            ))}
          </View>
        </View>
      ) : null}
      {error ? <Notice tone="danger" body={error} /> : null}
      <View style={styles.actions}>
        {askExists ? (
          <>
            <Button title={strings.admin.placeExists} size="sm" loading={busy === 'exists'} onPress={() => decide('exists')} />
            <Button title={strings.admin.placeClosed} size="sm" variant="secondary" loading={busy === 'closed'} onPress={() => decide('closed')} />
          </>
        ) : null}
        {noWorkReports.length > 0 ? (
          <>
            <Button title={strings.admin.workOk} size="sm" loading={busy === 'work_ok'} onPress={() => decide('work_ok')} />
            <Button title={strings.admin.noWorkConfirm} size="sm" variant="secondary" loading={busy === 'no_work'} onPress={() => decide('no_work')} />
          </>
        ) : null}
      </View>
    </Card>
  );
}

function mostReported(reports: PlaceFlagReport[]): NoWorkReason {
  const counts = new Map<NoWorkReason, number>();
  for (const r of reports) if (r.reason) counts.set(r.reason, (counts.get(r.reason) ?? 0) + 1);
  let best: NoWorkReason = 'not_allowed';
  for (const [r, n] of counts) if (n > (counts.get(best) ?? 0)) best = r;
  return best;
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
  reasons: {
    gap: spacing.xs,
  },
  links: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
});
