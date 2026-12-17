import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon, Text } from '@/components/ui';
import { monthGrid, pickRangeDay, shiftMonth } from '@/lib/checkIns';
import { formatRetreatDates } from '@/lib/retreats';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';

const s = strings.checkIns;
const CELL = 40;

function monthOf(iso: string): { year: number; month: number } {
  return { year: Number(iso.slice(0, 4)), month: Number(iso.slice(5, 7)) };
}

/**
 * Month calendar for a stay: tap the first day, then the last day. Works the same on web and native
 * (no native picker), so a range is one gesture instead of two separate fields.
 */
export function DateRangeCalendar({
  startsOn,
  endsOn,
  today,
  maxDate,
  onChange,
}: {
  startsOn: string;
  endsOn: string;
  today: string;
  /** Last day that can be picked (inclusive). */
  maxDate?: string;
  onChange: (range: { starts_on: string; ends_on: string }) => void;
}) {
  const [view, setView] = useState(() => monthOf(startsOn || today));
  const [picking, setPicking] = useState<'start' | 'end'>('start');
  const cells = monthGrid(view.year, view.month);
  const prev = shiftMonth(view.year, view.month, -1);
  const next = shiftMonth(view.year, view.month, 1);
  const nextDisabled = maxDate ? `${next.year}-${String(next.month).padStart(2, '0')}-01` > maxDate : false;

  const tap = (day: string) => {
    const r = pickRangeDay({ starts_on: startsOn, ends_on: endsOn }, picking, day);
    setPicking(r.picking);
    onChange({ starts_on: r.starts_on, ends_on: r.ends_on });
  };

  // The shortcut chips change the range from outside: show its month.
  const [shown, setShown] = useState(`${startsOn}|${endsOn}`);
  if (shown !== `${startsOn}|${endsOn}`) {
    setShown(`${startsOn}|${endsOn}`);
    if (startsOn && picking === 'start') setView(monthOf(startsOn));
  }

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <Pressable
          onPress={() => setView(prev)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={s.prevMonth}
          style={styles.arrow}
        >
          <Icon name="chevron-left" size={18} color={colors.text} />
        </Pressable>
        <Text variant="bodyStrong">
          {s.months[view.month - 1]} {view.year}
        </Text>
        <Pressable
          onPress={() => setView(next)}
          disabled={nextDisabled}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={s.nextMonth}
          style={[styles.arrow, nextDisabled && styles.disabled]}
        >
          <Icon name="chevron-right" size={18} color={colors.text} />
        </Pressable>
      </View>
      <View style={styles.grid}>
        {s.weekdays.map((d) => (
          <View key={d} style={styles.cell}>
            <Text variant="caption" tone="muted">
              {d}
            </Text>
          </View>
        ))}
        {cells.map((day, i) => {
          if (!day) return <View key={`pad-${i}`} style={styles.cell} />;
          const disabled = Boolean(maxDate && day > maxDate);
          const edge = day === startsOn || day === endsOn;
          const inside = day > startsOn && day < endsOn;
          return (
            <Pressable
              key={day}
              onPress={() => tap(day)}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityState={{ selected: edge || inside, disabled }}
              accessibilityLabel={formatRetreatDates(day, day)}
              style={[styles.cell, inside && styles.inside]}
            >
              <View style={[styles.day, edge && styles.edge, day === today && !edge && styles.today]}>
                <Text
                  variant={edge || day === today ? 'smallStrong' : 'small'}
                  style={edge ? styles.edgeText : disabled ? styles.disabledText : undefined}
                >
                  {Number(day.slice(8))}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>
      <Text variant="small" tone="muted" align="center">
        {startsOn ? `${formatRetreatDates(startsOn, endsOn)} · ` : ''}
        {picking === 'end' ? s.pickEnd : s.pickStart}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing.sm, alignSelf: 'flex-start', width: CELL * 7, maxWidth: '100%' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  arrow: { padding: spacing.xs, borderRadius: radius.md },
  disabled: { opacity: 0.3 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, height: CELL, alignItems: 'center', justifyContent: 'center' },
  inside: { backgroundColor: colors.accentSoft },
  day: { width: CELL - 6, height: CELL - 6, borderRadius: (CELL - 6) / 2, alignItems: 'center', justifyContent: 'center' },
  edge: { backgroundColor: colors.accent },
  edgeText: { color: colors.onAccent },
  today: { borderWidth: 1, borderColor: colors.accent },
  disabledText: { color: colors.textFaint },
});
