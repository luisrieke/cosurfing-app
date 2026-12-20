import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Icon, Notice, Text } from '@/components/ui';
import {
  DAY_MINUTES,
  dayOfWeekMinute,
  formatMinute,
  gridHourSpan,
  HOUR_CELLS,
  type HoursFlag,
  type HoursSource,
  type HoursStatus,
  hourGrid,
  isBusyAt,
  type LaptopHours,
  type LaptopSource,
  laptopDay,
  localClock,
  localWeekMinute,
  openStatus,
  type WeeklyHours,
  workStatus,
} from '@/lib/hours';
import { formatDayIntervals, formatLaptopDay, formatLaptopWeekSummary, openStatusText, workStatusText } from '@/lib/hoursText';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';

import { DotLegend, type HourPick, HourDots } from './HourDots';
import { toneColor } from './HoursStatusLine';

const h = strings.hours;

function StatusRow({ label, detail, color, clock }: { label: string; detail: string | null; color: string; clock: string | null }) {
  return (
    <View style={styles.status}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Text variant="bodyStrong" style={{ color }}>
        {label}
      </Text>
      {detail ? <Text tone="muted">{`· ${detail}`}</Text> : null}
      <View style={styles.spacer} />
      {clock ? (
        <Text variant="caption" tone="muted">
          {h.localTime(clock)}
        </Text>
      ) : null}
    </View>
  );
}

function Note({ icon, text }: { icon: 'info' | 'calendar' | 'check-circle' | 'users'; text: string }) {
  return (
    <View style={styles.note}>
      <Icon name={icon} size={13} color={colors.textMuted} />
      <Text variant="caption" tone="muted" style={styles.noteText}>
        {text}
      </Text>
    </View>
  );
}

/**
 * Opening and laptop hours on the place page: open now, laptops now, and the week as a grid of
 * dots (green: good for laptops, light green: busy but OK, orange: too busy, grey: closed). Laptop
 * hours are separate from the opening hours: open does not mean laptops are welcome, and unknown
 * stays unknown (an open ring).
 */
export function HoursCard({
  hours,
  status,
  source,
  flags,
  text,
  timezone,
  now,
  laptop,
  laptopSource,
  category,
  rules,
  onAdd,
}: {
  hours: WeeklyHours | null;
  status: HoursStatus | null;
  source: HoursSource | null;
  flags: HoursFlag[];
  /** Original listing text, or member text that could not be read. */
  text: string | null;
  timezone: string | null;
  now: Date;
  laptop: LaptopHours | null;
  laptopSource: LaptopSource | null;
  category: string;
  /** Free-text laptop rules from the listing, when there is no schedule. */
  rules: string | null;
  onAdd?: () => void;
}) {
  const [picked, setPicked] = useState<HourPick | null>(null);
  const coliving = category === 'coliving';
  const policy = coliving ? null : laptop;
  const minute = localWeekMinute(now, timezone);
  const today = minute === null ? null : dayOfWeekMinute(minute);
  const nowHour = minute === null ? null : Math.floor((minute % DAY_MINUTES) / 60);
  const clock = localClock(now, timezone);
  const structured = Boolean(hours);
  const showText = Boolean(text) && (!structured || flags.length > 0);
  const byDesign = !policy && category === 'coworking';
  const laptopKnown = Boolean(policy) || byDesign;

  const grid = useMemo(() => (hours ? hourGrid(hours, policy, coliving ? 'cafe' : category) : null), [hours, policy, coliving, category]);
  const span = useMemo(() => (grid ? gridHourSpan(grid) : ([8, 20] as [number, number])), [grid]);
  const shown = useMemo(() => {
    if (!grid) return [];
    const used = new Set(Object.values(grid).flat());
    return HOUR_CELLS.filter((c) => used.has(c));
  }, [grid]);

  if (!hours && !text) {
    return (
      <View style={styles.card}>
        <Text tone="muted">{h.unknown}</Text>
        {policy ? <Text variant="small">{`${h.laptopTitle}: ${formatLaptopWeekSummary(policy)}`}</Text> : null}
        {onAdd ? <Button title={h.addHours} icon="clock" size="sm" variant="secondary" onPress={onAdd} style={styles.add} /> : null}
      </View>
    );
  }

  const st = hours ? openStatusText(openStatus(hours, minute), minute) : null;
  const work =
    hours && laptopKnown && !coliving ? workStatusText(workStatus(hours, policy, category, minute), minute) : null;
  const busyNow = minute !== null && work && isBusyAt(policy, minute);
  const legend = coliving ? { ...h.grid.legend, open: h.grid.openOnly } : h.grid.legend;

  return (
    <View style={styles.card}>
      {st && minute !== null ? <StatusRow label={st.label} detail={st.detail} color={toneColor[st.tone]} clock={clock} /> : null}
      {work && minute !== null ? (
        <StatusRow label={work.label} detail={busyNow ? h.grid.busyNow : null} color={toneColor[work.tone]} clock={null} />
      ) : null}
      {hours && minute === null ? <Note icon="info" text={h.noTimezone} /> : null}
      {grid && hours ? (
        <>
          <HourDots grid={grid} span={span} today={today} nowHour={nowHour} selected={picked} onSelect={setPicked} />
          <DotLegend cells={shown} labels={legend} />
          <View style={styles.detail}>
            {picked ? (
              <>
                <Text variant="smallStrong">
                  {`${h.grid.hour(h.dayLong[picked.day], formatMinute(picked.hour * 60), formatMinute((picked.hour + 1) * 60))} · ${
                    coliving && grid[picked.day][picked.hour] === 'open' ? h.open : h.grid.cell[grid[picked.day][picked.hour]!]
                  }`}
                </Text>
                <Text variant="caption" tone="muted">
                  {h.grid.dayHours(formatDayIntervals(hours[picked.day]))}
                </Text>
                {policy && laptopDay(policy, picked.day).mode !== 'all' ? (
                  <Text variant="caption" tone="muted">
                    {h.grid.dayLaptop(formatLaptopDay(policy, picked.day))}
                  </Text>
                ) : null}
              </>
            ) : (
              <Text variant="caption" tone="muted">
                {h.grid.tapHint}
              </Text>
            )}
          </View>
        </>
      ) : null}
      {flags.includes('holidays') ? <Note icon="calendar" text={h.flagHolidays} /> : null}
      {flags.includes('date_exceptions') ? <Note icon="calendar" text={h.flagDateExceptions} /> : null}
      {showText ? (
        <View style={styles.listing}>
          <Text variant="caption" tone="muted">
            {structured ? h.originalText : h.asListed}
          </Text>
          <Text variant="small" selectable>
            {text}
          </Text>
        </View>
      ) : null}
      {!structured && status === 'needs_review' ? <Notice tone="info" body={h.needsReview} /> : null}
      {!structured && status === 'text_only' ? <Note icon="info" text={h.textOnly} /> : null}
      {structured && source ? <Note icon={source === 'team' || source === 'venue' ? 'check-circle' : source === 'community' ? 'users' : 'info'} text={h.source[source]} /> : null}
      {coliving ? null : policy && laptopSource ? (
        <Note icon={laptopSource === 'community' ? 'users' : 'check-circle'} text={`${h.laptopTitle}: ${h.laptopSource[laptopSource]}`} />
      ) : byDesign ? (
        <Note icon="check-circle" text={h.laptopByDesign} />
      ) : !policy ? (
        <View style={styles.laptopUnknown}>
          {rules ? <Text variant="small">{`${strings.place.laptopRules}: ${rules}`}</Text> : null}
          <Text variant="small" tone="muted">
            {h.laptopUnknown}
          </Text>
          {onAdd ? <Button title={h.laptopAdd} icon="monitor" size="sm" variant="secondary" onPress={onAdd} style={styles.add} /> : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  dot: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  spacer: {
    flex: 1,
  },
  detail: {
    gap: 2,
    minHeight: 20,
  },
  note: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  noteText: {
    flex: 1,
  },
  listing: {
    gap: 2,
    padding: spacing.sm,
    borderRadius: radius.sm,
    backgroundColor: colors.bgSubtle,
  },
  laptopUnknown: {
    gap: spacing.xs,
    paddingTop: spacing.xs,
  },
  add: {
    alignSelf: 'flex-start',
  },
});
