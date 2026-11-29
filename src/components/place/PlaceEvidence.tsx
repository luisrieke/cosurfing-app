import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { Badge, Icon, Text } from '@/components/ui';
import { formatDate } from '@/lib/format';
import { strings } from '@/lib/strings';
import { colors, spacing } from '@/lib/theme';
import type { DiscoveryConfidence, PlaceEvidence as Evidence, PlaceEvidenceItem } from '@/lib/types';

const CONFIDENCE_TONE: Record<DiscoveryConfidence, 'success' | 'accent' | 'warning' | 'neutral'> = {
  high: 'success',
  medium: 'accent',
  low: 'warning',
  none: 'neutral',
};

function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** The quotes behind a place the discovery pipeline added, each linking to the page it came from. */
export function PlaceEvidence({ evidence }: { evidence: Evidence }) {
  const s = strings.place;
  const seen = new Set<string>();
  const items = evidence.evidence.filter((e) => {
    const key = `${e.signal}|${e.url}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return (
    <View style={styles.root}>
      <View style={styles.head}>
        <Badge label={s.evidenceConfidence[evidence.confidence] ?? evidence.confidence} tone={CONFIDENCE_TONE[evidence.confidence]} icon="shield" />
      </View>
      <Text variant="small" tone="muted">
        {evidence.listing ? s.evidenceListing : s.evidenceIntro(evidence.verified_at ? formatDate(evidence.verified_at) : null)}
      </Text>
      {items.map((e) => (
        <EvidenceRow key={`${e.signal}|${e.url}`} item={e} />
      ))}
      {evidence.unverified.length > 0 ? (
        <View style={styles.unverified}>
          <Text variant="smallStrong">{s.evidenceUnverifiedTitle}</Text>
          {evidence.unverified.map((u) => (
            <View key={u} style={styles.row}>
              <Icon name="help-circle" size={14} color={colors.warning} />
              <Text variant="small" tone="muted" style={styles.flex}>
                {u}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function EvidenceRow({ item }: { item: PlaceEvidenceItem }) {
  const negative = item.kind === 'penalty' || item.kind === 'blocker';
  return (
    <View style={styles.row}>
      <Icon name={negative ? 'alert-triangle' : 'check-circle'} size={14} color={negative ? colors.warning : colors.success} />
      <View style={styles.flex}>
        <Text variant="smallStrong">{item.label}</Text>
        {item.snippet ? (
          <Text variant="small" tone="muted">
            {`“${item.snippet}”`}
          </Text>
        ) : null}
        <Pressable
          onPress={() => void Linking.openURL(item.url)}
          accessibilityRole="link"
          accessibilityLabel={`${strings.place.evidenceOpenSource}: ${host(item.url)}`}
          hitSlop={6}
        >
          <Text variant="caption" tone="accent">
            {`${strings.place.evidenceSourceKind[item.source_kind] ?? item.source_kind} · ${host(item.url)}`}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: spacing.md,
  },
  head: {
    flexDirection: 'row',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  flex: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  unverified: {
    gap: spacing.sm,
  },
});
