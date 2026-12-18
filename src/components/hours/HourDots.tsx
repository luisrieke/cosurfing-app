import { useMemo, useRef, useState } from 'react';
import { type GestureResponderEvent, Platform, Pressable, StyleSheet, View, type ViewStyle } from 'react-native';

import { Text } from '@/components/ui';
import { DAY_KEYS, type DayKey, type HourCell, type HourGrid } from '@/lib/hours';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';

const ROW_H = 26;
const LABEL_W = 40;

export const cellColor: Record<HourCell, string> = {
  good: colors.hourGood,
  busy: colors.hourBusy,
  too_busy: colors.hourTooBusy,
  open: colors.surface,
  closed: colors.hourClosed,
};

export function Dot({ cell, size, ring }: { cell: HourCell; size: number; ring?: string | null }) {
  const dot: ViewStyle = {
    width: size,
    height: size,
    borderRadius: size / 2,
    backgroundColor: cellColor[cell],
    borderWidth: cell === 'open' ? 2 : 0,
    borderColor: colors.hourGood,
  };
  if (!ring) return <View style={dot} />;
  return (
    <View style={{ padding: 2, borderRadius: size, borderWidth: 2, borderColor: ring }}>
      <View style={dot} />
    </View>
  );
}

export type HourPick = { day: DayKey; hour: number };

/**
 * The week as a grid of dots: one row per weekday, one dot per hour from `span[0]` to `span[1]`.
 * Read-only grids call `onSelect` when a dot is tapped. Editable grids call `onPaint` for a tap and
 * for every dot a swipe passes over.
 */
export function HourDots({
  grid,
  span,
  today,
  nowHour,
  selected,
  onSelect,
  onPaint,
  onDayPress,
  dayActive,
}: {
  grid: HourGrid;
  span: [number, number];
  today?: DayKey | null;
  nowHour?: number | null;
  selected?: HourPick | null;
  onSelect?: (pick: HourPick) => void;
  onPaint?: (picks: HourPick[], gesture: 'tap' | 'drag') => void;
  onDayPress?: (day: DayKey) => void;
  dayActive?: DayKey | null;
}) {
  const [width, setWidth] = useState(0);
  const hours = useMemo(() => Array.from({ length: span[1] - span[0] }, (_, i) => span[0] + i), [span]);
  const cellW = width ? width / hours.length : 0;
  const size = Math.max(6, Math.min(16, Math.floor(cellW * 0.7)));
  const labelEvery = cellW >= 22 ? 2 : 3;

  const gesture = useRef({ x: 0, y: 0, pageX: 0, pageY: 0, last: null as HourPick | null, dragging: false });

  const pickAt = (x: number, y: number): HourPick | null => {
    if (!cellW) return null;
    const col = Math.floor(x / cellW);
    const row = Math.floor(y / ROW_H);
    if (col < 0 || col >= hours.length || row < 0 || row >= DAY_KEYS.length) return null;
    return { day: DAY_KEYS[row]!, hour: hours[col]! };
  };

  const paintHandlers = {
    onStartShouldSetResponder: () => true,
    onResponderTerminationRequest: () => !gesture.current.dragging,
    onResponderGrant: (e: GestureResponderEvent) => {
      const { locationX: x, locationY: y, pageX, pageY } = e.nativeEvent;
      gesture.current = { x, y, pageX, pageY, last: pickAt(x, y), dragging: false };
    },
    onResponderMove: (e: GestureResponderEvent) => {
      const st = gesture.current;
      const dx = e.nativeEvent.pageX - st.pageX;
      const dy = e.nativeEvent.pageY - st.pageY;
      if (!st.dragging) {
        if (Math.abs(dx) < 6 || Math.abs(dx) < Math.abs(dy)) return;
        st.dragging = true;
        if (st.last) onPaint?.([st.last], 'drag');
      }
      const pick = pickAt(st.x + dx, st.y + dy);
      const last = st.last;
      if (!pick || (last && pick.day === last.day && pick.hour === last.hour)) return;
      const picks: HourPick[] = [];
      if (last && last.day === pick.day) {
        const step = pick.hour > last.hour ? 1 : -1;
        for (let h = last.hour + step; h !== pick.hour + step; h += step) picks.push({ day: pick.day, hour: h });
      } else {
        picks.push(pick);
      }
      st.last = pick;
      onPaint?.(picks, 'drag');
    },
    onResponderRelease: () => {
      const st = gesture.current;
      if (!st.dragging && st.last) onPaint?.([st.last], 'tap');
      st.dragging = false;
    },
    onResponderTerminate: () => {
      gesture.current.dragging = false;
    },
  };

  const h = strings.hours;
  const g = h.grid;

  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <View style={{ width: LABEL_W }} />
        <View style={styles.cells}>
          {hours.map((hour) => (
            <View key={hour} style={styles.headCell}>
              {hour % labelEvery === 0 ? (
                <Text variant="caption" tone="faint" numberOfLines={1} style={styles.headText}>
                  {hour}
                </Text>
              ) : null}
            </View>
          ))}
        </View>
      </View>
      <View style={styles.body}>
        <View>
          {DAY_KEYS.map((d) => {
            const isToday = d === today;
            const label = (
              <Text
                variant={isToday || dayActive === d ? 'smallStrong' : 'small'}
                tone={isToday || dayActive === d ? 'default' : 'muted'}
              >
                {h.day[d]}
              </Text>
            );
            return onDayPress ? (
              <Pressable
                key={d}
                onPress={() => onDayPress(d)}
                accessibilityRole="button"
                accessibilityLabel={h.editor.copyTitle(h.dayLong[d])}
                style={[styles.dayLabel, dayActive === d && styles.dayLabelActive]}
              >
                {label}
              </Pressable>
            ) : (
              <View key={d} style={[styles.dayLabel, isToday && styles.dayLabelToday]}>
                {label}
              </View>
            );
          })}
        </View>
        <View
          style={styles.cellsBlock}
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          accessibilityLabel={g.gridLabel}
        >
          {DAY_KEYS.map((d) => (
            <View key={d} style={[styles.row, d === today && styles.todayRow]}>
              {width
                ? hours.map((hour) => {
                    const cell = grid[d][hour]!;
                    const isSelected = selected?.day === d && selected.hour === hour;
                    const isNow = d === today && hour === nowHour;
                    const ring = isSelected ? colors.text : isNow ? colors.sunny : null;
                    const dot = <Dot cell={cell} size={ring ? size - 4 : size} ring={ring} />;
                    return onSelect ? (
                      <Pressable
                        key={hour}
                        onPress={() => onSelect({ day: d, hour })}
                        accessibilityRole="button"
                        accessibilityLabel={`${g.hour(h.dayLong[d], `${hour}:00`, `${hour + 1}:00`)}: ${g.cell[cell]}`}
                        style={styles.cell}
                      >
                        {dot}
                      </Pressable>
                    ) : (
                      <View key={hour} style={styles.cell}>
                        {dot}
                      </View>
                    );
                  })
                : null}
            </View>
          ))}
          {onPaint ? <View style={[StyleSheet.absoluteFill, webPaintSurface]} {...paintHandlers} /> : null}
        </View>
      </View>
    </View>
  );
}

/** Lets the page scroll vertically on touch screens while horizontal swipes paint. */
const webPaintSurface = (Platform.OS === 'web' ? { touchAction: 'pan-y', cursor: 'pointer', userSelect: 'none' } : {}) as ViewStyle;

/** Colour key under a grid, for the kinds of dots it shows. */
export function DotLegend({ cells, labels }: { cells: HourCell[]; labels: Record<HourCell, string> }) {
  return (
    <View style={styles.legend}>
      {cells.map((c) => (
        <View key={c} style={styles.legendItem}>
          <Dot cell={c} size={10} />
          <Text variant="caption" tone="muted">
            {labels[c]}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 2,
  },
  body: {
    flexDirection: 'row',
  },
  row: {
    flexDirection: 'row',
    height: ROW_H,
    borderRadius: radius.sm,
  },
  todayRow: {
    backgroundColor: colors.bgMuted,
    borderTopLeftRadius: 0,
    borderBottomLeftRadius: 0,
  },
  cells: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-end',
    height: 16,
  },
  cellsBlock: {
    flex: 1,
  },
  headCell: {
    flex: 1,
    alignItems: 'center',
    overflow: 'visible',
  },
  headText: {
    fontSize: 10,
    lineHeight: 12,
  },
  dayLabel: {
    width: LABEL_W,
    height: ROW_H,
    justifyContent: 'center',
    paddingLeft: 2,
    borderRadius: radius.sm,
  },
  dayLabelToday: {
    backgroundColor: colors.bgMuted,
    borderTopRightRadius: 0,
    borderBottomRightRadius: 0,
  },
  dayLabelActive: {
    backgroundColor: colors.accentSoft,
  },
  cell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: spacing.md,
    rowGap: spacing.xs,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
});
