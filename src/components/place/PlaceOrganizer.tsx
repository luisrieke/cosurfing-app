import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon, Text } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { isSupabaseConfigured } from '@/lib/env';
import { getPlaceOrganizers } from '@/lib/queries';
import { coverUrl } from '@/lib/storage';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';

/** "Run by Corners · All 8 places": links a place to the organizer or brand that runs it. */
export function PlaceOrganizer({ placeId }: { placeId: string }) {
  const s = strings.retreats.organizer;
  const router = useRouter();
  const query = useQuery(`place-organizers:${placeId}`, () => getPlaceOrganizers(placeId), isSupabaseConfigured);
  const organizers = query.data ?? [];
  if (organizers.length === 0) return null;
  return (
    <View style={styles.wrap}>
      {organizers.map((o) => (
        <Pressable
          key={o.id}
          onPress={() => router.push(`/organizers/${o.slug}`)}
          accessibilityRole="link"
          accessibilityLabel={`${s.runBy} ${o.name}, ${s.seeAll(o.place_count)}`}
          style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        >
          <View style={styles.icon}>
            {o.logo_url ? (
              <Image source={{ uri: coverUrl(o.logo_url, 96) }} style={styles.logo} contentFit="cover" accessibilityIgnoresInvertColors />
            ) : (
              <Icon name="users" size={18} color={colors.retreat} />
            )}
          </View>
          <View style={styles.text}>
            <Text variant="caption" tone="muted">
              {s.runBy}
            </Text>
            <Text variant="bodyStrong" numberOfLines={1}>
              {o.name}
            </Text>
          </View>
          <Text variant="caption" style={{ color: colors.retreat }}>
            {s.seeAll(o.place_count)}
          </Text>
          <Icon name="chevron-right" size={16} color={colors.retreat} />
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.retreatSoft,
  },
  icon: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bg,
    overflow: 'hidden',
  },
  logo: {
    width: 32,
    height: 32,
  },
  text: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  pressed: {
    opacity: 0.7,
  },
});
