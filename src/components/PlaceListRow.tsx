import { Image } from 'expo-image';
import { Pressable, StyleSheet, View } from 'react-native';

import { pinColor } from '@/components/map/pinSvg';
import { SaveButton } from '@/components/SaveButton';
import { categoryIcon, categoryLabel, Icon, type IconName, Skeleton, Text } from '@/components/ui';
import { useSlowConnection } from '@/hooks/useSlowConnection';
import { formatMbps } from '@/lib/format';
import { workForbidden } from '@/lib/hours';
import { noWorkNotice } from '@/lib/placeReports';
import { strings } from '@/lib/strings';
import { colors, radius, scoreColor, spacing } from '@/lib/theme';
import type { PlaceCard, PlaceCategory } from '@/lib/types';

/** The one fact that best tells someone whether to go there, in the row's green line. */
function highlight(place: PlaceCard): { icon: IconName; label: string; tone: 'good' | 'muted' | 'bad' } | null {
  if (workForbidden(place.laptop_hours, place.laptop_source)) {
    return { icon: 'slash', label: noWorkNotice(place.no_work_reason, place.laptop_source).short, tone: 'bad' };
  }
  if (place.download_median_mbps !== null) return { icon: 'wifi', label: `${formatMbps(place.download_median_mbps)} Wi‑Fi`, tone: 'good' };
  if (place.power_outlets === 'plenty' || place.power_outlets === 'some') return { icon: 'battery-charging', label: strings.ranking.power, tone: 'good' };
  if (place.wifi === 'yes') return { icon: 'wifi', label: place.internet_fee === 'no' ? strings.ranking.freeWifi : strings.ranking.wifiYes, tone: 'good' };
  if (place.calls === 'yes') return { icon: 'video', label: strings.ranking.calls, tone: 'good' };
  if (place.outdoor_seating === 'yes') return { icon: 'sun', label: strings.map.outdoorSeating, tone: 'good' };
  if (place.wifi === 'no') return { icon: 'wifi-off', label: strings.ranking.wifiNo, tone: 'muted' };
  return null;
}

/** A place in a list: photo, name, category, its best fact, work score and a bookmark. */
export function PlaceListRow({
  place,
  selected = false,
  showCity = false,
  onPress,
}: {
  place: PlaceCard;
  selected?: boolean;
  /** Show the city next to the category, for lists across cities. */
  showCity?: boolean;
  onPress: () => void;
}) {
  const slow = useSlowConnection();
  const forbidden = workForbidden(place.laptop_hours, place.laptop_source);
  const tint = pinColor(place.category, forbidden);
  const full = slow ? null : place.cover_full_url;
  const fact = highlight(place);
  const factColor = fact?.tone === 'good' ? colors.success : fact?.tone === 'bad' ? colors.danger : colors.textMuted;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="link"
      accessibilityLabel={place.name}
      style={({ pressed, hovered }) => [styles.row, (hovered || selected) && styles.rowHover, pressed && styles.rowPressed]}
    >
      <View style={[styles.thumb, { backgroundColor: `${tint}18` }]}>
        {place.cover_preview_url || full ? (
          <>
            {place.cover_preview_url ? (
              <Image source={{ uri: place.cover_preview_url }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={6} />
            ) : null}
            {full ? (
              <Image
                source={{ uri: full }}
                style={StyleSheet.absoluteFill}
                contentFit="cover"
                transition={200}
                loading="lazy"
                priority="low"
                recyclingKey={place.id}
              />
            ) : null}
          </>
        ) : (
          <Icon name={categoryIcon(place.category)} size={26} color={tint} />
        )}
      </View>

      <View style={styles.body}>
        <Text variant="bodyStrong" numberOfLines={1}>
          {place.name}
        </Text>
        <View style={styles.line}>
          <Icon name={categoryIcon(place.category)} size={14} color={tint} />
          <Text variant="small" numberOfLines={1} style={[styles.shrink, { color: tint }]}>
            {categoryLabel(place.category as PlaceCategory)}
            {showCity && place.city ? <Text variant="small" tone="muted">{` · ${place.city.name}`}</Text> : null}
          </Text>
        </View>
        {fact ? (
          <View style={styles.line}>
            <Icon name={fact.icon} size={13} color={factColor} />
            <Text variant="caption" numberOfLines={1} style={[styles.shrink, { color: factColor }]}>
              {fact.label}
            </Text>
          </View>
        ) : null}
        <View style={styles.line}>
          <View style={[styles.scoreDot, { backgroundColor: scoreColor(place.work_score) }]} />
          <Text variant="caption" tone="muted" numberOfLines={1} style={styles.shrink}>
            {[strings.map.workScore(place.work_score), place.review_count > 0 ? strings.ranking.reviews(place.review_count) : strings.map.provisional].join(' · ')}
          </Text>
        </View>
      </View>

      <SaveButton placeId={place.id} placeName={place.name} />
    </Pressable>
  );
}

export function PlaceListRowSkeleton() {
  return (
    <View style={styles.row}>
      <Skeleton width={88} height={88} style={{ borderRadius: radius.md }} />
      <View style={[styles.body, { gap: spacing.sm }]}>
        <Skeleton width="70%" height={16} />
        <Skeleton width="40%" height={12} />
        <Skeleton width="55%" height={12} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
  },
  rowHover: {
    backgroundColor: colors.bgSubtle,
  },
  rowPressed: {
    backgroundColor: colors.bgMuted,
  },
  thumb: {
    width: 88,
    height: 88,
    borderRadius: radius.md,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  shrink: {
    flexShrink: 1,
  },
  scoreDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
});
