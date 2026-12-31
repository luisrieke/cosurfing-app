import { StyleSheet, View } from 'react-native';

import { Button, Icon, Notice, Text } from '@/components/ui';
import { formatDate } from '@/lib/format';
import {
  DAY_KEYS,
  dayOfWeekMinute,
  type HoursFlag,
  type HoursSource,
  type HoursStatus,
  localClock,
  localWeekMinute,
  openStatus,
  type WeeklyHours,
} from '@/lib/hours';
import { formatDayIntervals, openStatusText } from '@/lib/hoursText';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';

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

/** Opening hours on the place page: open now, then the week as a plain list, one line per day. */
export function HoursCard({
  hours,
  status,
  source,
  flags,
  text,
  timezone,
  now,
  rules,
  updated,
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
  /** Free-text laptop rules from the listing. */
  rules: string | null;
  /** The member who last gave the hours; `name` is null for visitors without an account. */
  updated: { name: string | null; at: string } | null;
  onAdd?: () => void;
}) {
  const minute = localWeekMinute(now, timezone);
  const today = minute === null ? null : dayOfWeekMinute(minute);
  const structured = Boolean(hours);
  const showText = Boolean(text) && (!structured || flags.length > 0);
  const rulesText = rules ? <Text variant="small">{`${strings.place.laptopRules}: ${rules}`}</Text> : null;

  if (!hours && !text) {
    return (
      <View style={styles.card}>
        <Text tone="muted">{h.unknown}</Text>
        {rulesText}
        {onAdd ? <Button title={h.addHours} icon="clock" size="sm" variant="secondary" onPress={onAdd} style={styles.add} /> : null}
      </View>
    );
  }

  const st = hours ? openStatusText(openStatus(hours, minute), minute) : null;
  const byMember = source === 'community' && updated?.name ? h.updatedBy(updated.name, formatDate(updated.at)) : null;

  return (
    <View style={styles.card}>
      {st && minute !== null ? (
        <StatusRow label={st.label} detail={st.detail} color={toneColor[st.tone]} clock={localClock(now, timezone)} />
      ) : null}
      {hours && minute === null ? <Note icon="info" text={h.noTimezone} /> : null}
      {hours ? (
        <View style={styles.week}>
          {DAY_KEYS.map((d) => (
            <View key={d} style={styles.day}>
              <Text variant={d === today ? 'smallStrong' : 'small'} style={styles.dayName}>
                {h.dayLong[d]}
              </Text>
              <View>
                {(hours[d].length > 1 ? hours[d].map((i) => [i]) : [hours[d]]).map((intervals, i) => (
                  <Text key={i} variant={d === today ? 'smallStrong' : 'small'} tone={hours[d].length ? undefined : 'muted'}>
                    {formatDayIntervals(intervals)}
                  </Text>
                ))}
              </View>
            </View>
          ))}
        </View>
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
      {byMember ? (
        <Note icon="users" text={byMember} />
      ) : structured && source ? (
        <Note icon={source === 'team' || source === 'venue' ? 'check-circle' : source === 'community' ? 'users' : 'info'} text={h.source[source]} />
      ) : null}
      {rulesText}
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
  week: {
    gap: spacing.xs,
    maxWidth: 360,
  },
  day: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  dayName: {
    width: 110,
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
  add: {
    alignSelf: 'flex-start',
  },
});
