import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Button, Chip, Text } from '@/components/ui';
import {
  DAY_KEYS,
  type DayKey,
  defaultPreset,
  emptyGrid,
  type HourCell,
  type HourGrid,
  type HoursPreset,
  hourGrid,
  presetHours,
} from '@/lib/hours';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';

import { CopyDays } from './CopyDays';
import { Dot, type HourPick, HourDots } from './HourDots';

const LAPTOP_BRUSHES: HourCell[] = ['good', 'busy', 'too_busy', 'open', 'closed'];
const OPEN_BRUSHES: HourCell[] = ['open', 'closed'];
const PRESETS: HoursPreset[] = ['weekdays', 'daily', 'cafe', 'late', 'always'];
const NIGHT_END = 6;

export type GridUpdate = (grid: HourGrid) => HourGrid;

/**
 * Opening and laptop hours as a grid of dots to paint: pick a colour, then tap dots or swipe along
 * a day. `onChange` gets an update and the days it touches. Without laptops (`openOnly`, colivings)
 * the dots are only open or closed.
 */
export function HoursGridEditor({
  value,
  onChange,
  category,
  openOnly = false,
}: {
  value: HourGrid;
  onChange: (update: GridUpdate, days: DayKey[]) => void;
  category: string;
  openOnly?: boolean;
}) {
  const h = strings.hours;
  const g = h.grid;
  const brushes = openOnly ? OPEN_BRUSHES : LAPTOP_BRUSHES;
  const [brush, setBrush] = useState<HourCell>(openOnly ? 'open' : 'good');
  const [night, setNight] = useState(() => DAY_KEYS.some((d) => value[d].slice(0, NIGHT_END).some((c) => c !== 'closed')));
  const [copyFrom, setCopyFrom] = useState<DayKey | null>(null);

  const empty = DAY_KEYS.every((d) => value[d].every((c) => c === 'closed'));
  const span: [number, number] = night ? [0, 24] : [NIGHT_END, 24];

  const paint = (picks: HourPick[], gesture: 'tap' | 'drag') => {
    const first = picks[0];
    if (!first) return;
    const days = [...new Set(picks.map((p) => p.day))];
    onChange((grid) => {
      const cell = gesture === 'tap' && grid[first.day][first.hour] === brush ? 'closed' : brush;
      const next = { ...grid };
      for (const d of days) next[d] = [...grid[d]];
      for (const p of picks) next[p.day][p.hour] = cell;
      return next;
    }, days);
  };

  const label = (c: HourCell) => (openOnly && c === 'open' ? h.open : g.brush[c]);

  return (
    <View style={styles.wrap}>
      <Text variant="small" tone="muted">
        {g.editHint}
      </Text>
      <View style={styles.brushes} accessibilityRole="radiogroup">
        {brushes.map((c) => {
          const selected = brush === c;
          return (
            <Pressable
              key={c}
              onPress={() => setBrush(c)}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={label(c)}
              style={({ pressed }) => [styles.brush, selected && styles.brushOn, pressed && !selected && styles.brushPressed]}
            >
              <Dot cell={c} size={14} />
              <Text variant="smallStrong" style={{ color: selected ? colors.text : colors.textMuted }}>
                {label(c)}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {empty ? (
        <View style={styles.presets}>
          <Text variant="caption" tone="muted">
            {h.editor.presets}
          </Text>
          <View style={styles.row}>
            {[defaultPreset(category), ...PRESETS.filter((p) => p !== defaultPreset(category))].map((p) => (
              <Chip
                key={p}
                label={h.editor.preset[p]}
                onPress={() => {
                  const preset = hourGrid(presetHours(p), null, 'cafe');
                  if (DAY_KEYS.some((d) => preset[d].slice(0, NIGHT_END).some((c) => c !== 'closed'))) setNight(true);
                  onChange(() => preset, [...DAY_KEYS]);
                }}
              />
            ))}
          </View>
        </View>
      ) : null}

      <HourDots grid={value} span={span} onPaint={paint} onDayPress={(d) => setCopyFrom(copyFrom === d ? null : d)} dayActive={copyFrom} />

      {copyFrom ? (
        <CopyDays
          from={copyFrom}
          onCancel={() => setCopyFrom(null)}
          onApply={(to) => {
            const from = copyFrom;
            onChange((grid) => {
              const next = { ...grid };
              for (const d of to) next[d] = [...grid[from]];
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
        {!empty ? (
          <Button title={g.clearAll} icon="x" size="sm" variant="ghost" onPress={() => onChange(() => emptyGrid(), [...DAY_KEYS])} />
        ) : null}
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
  presets: {
    gap: spacing.xs,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
});
