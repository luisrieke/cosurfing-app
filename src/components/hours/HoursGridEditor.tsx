import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Button, Text } from '@/components/ui';
import { DAY_KEYS, type DayKey, type HourCell, type HourGrid } from '@/lib/hours';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';

import { CopyDays } from './CopyDays';
import { Dot, type HourPick, HourDots } from './HourDots';

const BRUSHES: HourCell[] = ['good', 'busy', 'too_busy', 'open'];
const NIGHT_END = 6;

export type GridUpdate = (grid: HourGrid) => HourGrid;

/**
 * Laptop hours as a grid of dots to paint over the opening hours: pick a colour, then tap dots or
 * swipe along a day. Closed dots stay closed; opening hours come from photos of the sign.
 * `onChange` gets an update and the days it touches.
 */
export function HoursGridEditor({ value, onChange }: { value: HourGrid; onChange: (update: GridUpdate, days: DayKey[]) => void }) {
  const g = strings.hours.grid;
  const [brush, setBrush] = useState<HourCell>('good');
  const [night, setNight] = useState(() => DAY_KEYS.some((d) => value[d].slice(0, NIGHT_END).some((c) => c !== 'closed')));
  const [copyFrom, setCopyFrom] = useState<DayKey | null>(null);

  const span: [number, number] = night ? [0, 24] : [NIGHT_END, 24];

  const paint = (picks: HourPick[], gesture: 'tap' | 'drag') => {
    const open = picks.filter((p) => value[p.day][p.hour] !== 'closed');
    const first = open[0];
    if (!first) return;
    const days = [...new Set(open.map((p) => p.day))];
    onChange((grid) => {
      const cell = gesture === 'tap' && grid[first.day][first.hour] === brush ? 'open' : brush;
      const next = { ...grid };
      for (const d of days) next[d] = [...grid[d]];
      for (const p of open) if (next[p.day][p.hour] !== 'closed') next[p.day][p.hour] = cell;
      return next;
    }, days);
  };

  return (
    <View style={styles.wrap}>
      <Text variant="small" tone="muted">
        {g.editHint}
      </Text>
      <View style={styles.brushes} accessibilityRole="radiogroup">
        {BRUSHES.map((c) => {
          const selected = brush === c;
          return (
            <Pressable
              key={c}
              onPress={() => setBrush(c)}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={g.brush[c]}
              style={({ pressed }) => [styles.brush, selected && styles.brushOn, pressed && !selected && styles.brushPressed]}
            >
              <Dot cell={c} size={14} />
              <Text variant="smallStrong" style={{ color: selected ? colors.text : colors.textMuted }}>
                {g.brush[c]}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <HourDots grid={value} span={span} onPaint={paint} onDayPress={(d) => setCopyFrom(copyFrom === d ? null : d)} dayActive={copyFrom} />

      {copyFrom ? (
        <CopyDays
          from={copyFrom}
          onCancel={() => setCopyFrom(null)}
          onApply={(to) => {
            const from = copyFrom;
            onChange((grid) => {
              const next = { ...grid };
              for (const d of to) {
                next[d] = grid[d].map((c, hour) => (c === 'closed' ? 'closed' : grid[from][hour] === 'closed' ? 'open' : grid[from][hour]!));
              }
              return next;
            }, to);
            setCopyFrom(null);
          }}
        />
      ) : null}

      <Text variant="caption" tone="muted">
        {`${g.copyHint} ${g.wholeHours}`}
      </Text>
      <View style={styles.row}>
        <Button
          title={night ? g.hideNight : g.showNight}
          icon="moon"
          size="sm"
          variant="ghost"
          onPress={() => setNight(!night)}
        />
        <Button
          title={g.clearAll}
          icon="x"
          size="sm"
          variant="ghost"
          onPress={() =>
            onChange(
              (grid) => Object.fromEntries(DAY_KEYS.map((d) => [d, grid[d].map((c) => (c === 'closed' ? 'closed' : 'open'))])) as HourGrid,
              [...DAY_KEYS],
            )
          }
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: spacing.md,
  },
  brushes: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  brush: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  brushOn: {
    borderColor: colors.text,
    borderWidth: 2,
  },
  brushPressed: {
    backgroundColor: colors.bgMuted,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
});
