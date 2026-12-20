import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { Badge, Icon, type IconName, Text } from '@/components/ui';
import { formatTimeAgo } from '@/lib/format';
import type { PointsBreakdownEntry, PointsHistoryEntry, PointsKind } from '@/lib/points';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';

export const POINTS_KIND_ICONS: Record<PointsKind, IconName> = {
  review: 'star',
  retreat_review: 'sun',
  retreat_details: 'check-square',
  photos: 'camera',
  suggestion: 'plus-circle',
  speed_test: 'wifi',
  facts: 'check-square',
  menu: 'book-open',
  offers: 'tag',
};

function entryTitle(e: PointsHistoryEntry): string {
  const kind = strings.pointsHistory.kinds[e.kind];
  return e.item_count > 1 ? strings.pointsHistory.items[e.kind](e.item_count) : kind;
}

/** One row: what was done, where, when, and the points it earned. */
export function PointsHistoryRow({ entry, border }: { entry: PointsHistoryEntry; border?: boolean }) {
  const router = useRouter();
  const where = entry.place_name ?? entry.retreat_name;
  const href = entry.place_slug ? `/place/${entry.place_slug}` : entry.retreat_slug ? `/retreat/${entry.retreat_slug}` : null;
  const meta = [where, formatTimeAgo(entry.created_at)].filter(Boolean).join(' · ');
  const body = (
    <>
      <View style={styles.icon}>
        <Icon name={POINTS_KIND_ICONS[entry.kind]} size={16} color={colors.textMuted} />
      </View>
      <View style={styles.flex}>
        <Text variant="smallStrong" numberOfLines={1}>
          {entryTitle(entry)}
          {entry.first ? (
            <Text variant="caption" tone="muted">{` · ${strings.pointsHistory.firstBonus}`}</Text>
          ) : null}
        </Text>
        <Text variant="caption" tone="muted" numberOfLines={1}>
          {meta}
        </Text>
      </View>
      <View style={styles.right}>
        <Text variant="bodyStrong" tone={entry.pending ? 'muted' : 'success'}>{`+${entry.points}`}</Text>
        {entry.pending ? <Badge label={strings.pointsHistory.underReview} /> : null}
      </View>
    </>
  );
  if (!href) return <View style={[styles.row, border && styles.border]}>{body}</View>;
  return (
    <Pressable
      onPress={() => router.push(href)}
      accessibilityRole="link"
      style={({ pressed, hovered }) => [styles.row, border && styles.border, (pressed || hovered) && styles.rowActive]}
    >
      {body}
    </Pressable>
  );
}

/** Rows grouped under month headings with the points earned that month. */
export function PointsHistoryList({ entries, byMonth = true }: { entries: PointsHistoryEntry[]; byMonth?: boolean }) {
  if (!byMonth) {
    return (
      <View>
        {entries.map((e, i) => (
          <PointsHistoryRow key={`${e.kind}:${e.created_at}:${i}`} entry={e} border={i > 0} />
        ))}
      </View>
    );
  }
  const months: { key: string; label: string; total: number; rows: PointsHistoryEntry[] }[] = [];
  for (const e of entries) {
    const d = new Date(e.created_at);
    const key = `${d.getFullYear()}-${d.getMonth()}`;
    let m = months[months.length - 1];
    if (!m || m.key !== key) {
      m = { key, label: d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }), total: 0, rows: [] };
      months.push(m);
    }
    m.total += e.points;
    m.rows.push(e);
  }
  return (
    <View style={styles.months}>
      {months.map((m) => (
        <View key={m.key}>
          <View style={styles.monthHead}>
            <Text variant="smallStrong" tone="muted">
              {m.label}
            </Text>
            <Text variant="smallStrong" tone="muted">
              {strings.pointsHistory.monthTotal(m.total)}
            </Text>
          </View>
          <View style={styles.card}>
            {m.rows.map((e, i) => (
              <PointsHistoryRow key={`${e.kind}:${e.created_at}:${i}`} entry={e} border={i > 0} />
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

/** Points per kind, with a bar for each kind's share of the total. */
export function PointsBreakdown({ entries }: { entries: PointsBreakdownEntry[] }) {
  const total = entries.reduce((sum, e) => sum + e.points, 0) || 1;
  return (
    <View style={styles.card}>
      {entries.map((e, i) => (
        <View key={e.kind} style={[styles.breakRow, i > 0 && styles.border]}>
          <View style={styles.icon}>
            <Icon name={POINTS_KIND_ICONS[e.kind]} size={16} color={colors.textMuted} />
          </View>
          <View style={styles.flex}>
            <View style={styles.breakHead}>
              <Text variant="smallStrong" style={styles.flex} numberOfLines={1}>
                {strings.pointsHistory.kinds[e.kind]}
                <Text variant="caption" tone="muted">{` · ${strings.pointsHistory.items[e.kind](e.items)}`}</Text>
              </Text>
              <Text variant="smallStrong">{e.points.toLocaleString('en-US')}</Text>
            </View>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${Math.max(2, (e.points / total) * 100)}%` }]} />
            </View>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  months: {
    gap: spacing.lg,
  },
  monthHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xs,
    paddingBottom: spacing.sm,
  },
  card: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  rowActive: {
    backgroundColor: colors.bgMuted,
  },
  border: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  icon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.bgMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  right: {
    alignItems: 'flex-end',
    gap: 2,
  },
  breakRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  breakHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  track: {
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.bgMuted,
    marginTop: 6,
    overflow: 'hidden',
  },
  fill: {
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.accent,
  },
});
