import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/ui';
import { localWeekMinute, openStatus, type WeeklyHours } from '@/lib/hours';
import { openStatusText, type StatusTone } from '@/lib/hoursText';
import { colors, spacing } from '@/lib/theme';

export const toneColor: Record<StatusTone, string> = {
  success: colors.success,
  warning: colors.warning,
  danger: colors.danger,
  muted: colors.textMuted,
};

/**
 * "● Open · closes 18:00" in the place's local time. Renders nothing when the hours or the time
 * zone are unknown.
 */
export function HoursStatusLine({
  hours,
  timezone,
  now,
}: {
  hours: WeeklyHours | null;
  timezone: string | null;
  now: Date;
}) {
  const minute = localWeekMinute(now, timezone);
  const open = openStatus(hours, minute);
  if (open.kind === 'unknown') return null;
  const text = openStatusText(open, minute);

  return (
    <View style={styles.row}>
      <View style={[styles.dot, { backgroundColor: toneColor[text.tone] }]} />
      <Text variant="caption" numberOfLines={1} style={styles.text}>
        <Text variant="caption" style={{ color: toneColor[text.tone], fontWeight: '600' }}>
          {text.label}
        </Text>
        {text.detail ? <Text variant="caption" tone="muted">{` · ${text.detail}`}</Text> : null}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
    minWidth: 0,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  text: {
    flexShrink: 1,
  },
});
