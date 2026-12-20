import { useFocusEffect, usePathname, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Animated, type LayoutChangeEvent, Platform, Pressable, StyleSheet, View } from 'react-native';

import { Heart } from '@/components/profile/PhotoPostViewer';
import { Icon, Text } from '@/components/ui';
import { badgeCount } from '@/lib/activity';
import { useActivity } from '@/lib/activityContext';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';

const BUBBLE_MS = 6000;
const SHOW_DELAY_MS = 400;

/** The counts the bubble last popped up for, across every screen's header. */
let bubbleShownFor = '';

/** The heart in the header: opens the activity, with a red dot while something is new. */
export function ActivityHeart({ onLayout }: { onLayout?: (e: LayoutChangeEvent) => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const { counts } = useActivity();
  const total = counts.likes + counts.follows + counts.trips;
  const active = pathname === '/activity';
  return (
    <Pressable
      onLayout={onLayout}
      onPress={() => router.push('/activity')}
      accessibilityRole="link"
      accessibilityLabel={strings.nav.activityLabel(counts.likes, counts.follows, counts.trips)}
      style={({ pressed }) => [styles.button, pressed && { backgroundColor: colors.glass }]}
    >
      <Heart filled={active} size={22} color={colors.text} />
      {total > 0 && !active ? <View style={styles.dot} /> : null}
    </Pressable>
  );
}

/**
 * Pops up under the heart when new likes, followers or trip invites came in, like Instagram's
 * "♥ 4  👤 1" bubble, and fades out after a few seconds. `centerX` is the heart's center.
 */
export function ActivityBubble({ centerX, top }: { centerX: number | null; top: number }) {
  const router = useRouter();
  const pathname = usePathname();
  const { counts } = useActivity();
  const [focused, setFocused] = useState(false);
  const [shown, setShown] = useState(false);
  const [fade] = useState(() => new Animated.Value(0));
  const key = `${counts.likes}:${counts.follows}:${counts.trips}`;
  const total = counts.likes + counts.follows + counts.trips;
  const eligible = focused && total > 0 && pathname !== '/activity';

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );

  useEffect(() => {
    if (total === 0) bubbleShownFor = '';
    if (!eligible || bubbleShownFor === key) return;
    bubbleShownFor = key;
    const native = Platform.OS !== 'web';
    const show = setTimeout(() => {
      fade.setValue(0);
      setShown(true);
      Animated.timing(fade, { toValue: 1, duration: 200, useNativeDriver: native }).start();
    }, SHOW_DELAY_MS);
    const hide = setTimeout(() => {
      Animated.timing(fade, { toValue: 0, duration: 250, useNativeDriver: native }).start(() => setShown(false));
    }, SHOW_DELAY_MS + BUBBLE_MS);
    return () => {
      clearTimeout(show);
      clearTimeout(hide);
    };
  }, [eligible, key, total, fade]);

  if (!shown || !eligible || centerX === null) return null;
  return (
    <Animated.View pointerEvents="box-none" style={[styles.anchor, { left: centerX, top, opacity: fade }]}>
      <View style={styles.arrow} />
      <Pressable
        onPress={() => router.push('/activity')}
        accessibilityRole="link"
        accessibilityLabel={strings.nav.activityLabel(counts.likes, counts.follows, counts.trips)}
        style={styles.bubble}
      >
        {counts.likes > 0 ? (
          <View style={styles.count}>
            <Heart filled size={14} fillColor={colors.onAccent} />
            <Text variant="smallStrong" style={styles.countText}>
              {badgeCount(counts.likes)}
            </Text>
          </View>
        ) : null}
        {counts.follows > 0 ? (
          <View style={styles.count}>
            <Icon name="user" size={14} color={colors.onAccent} />
            <Text variant="smallStrong" style={styles.countText}>
              {badgeCount(counts.follows)}
            </Text>
          </View>
        ) : null}
        {counts.trips > 0 ? (
          <View style={styles.count}>
            <Icon name="map" size={14} color={colors.onAccent} />
            <Text variant="smallStrong" style={styles.countText}>
              {badgeCount(counts.trips)}
            </Text>
          </View>
        ) : null}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    position: 'absolute',
    top: 7,
    right: 7,
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: colors.danger,
    borderWidth: 1.5,
    borderColor: colors.surface,
  },
  anchor: {
    position: 'absolute',
    width: 0,
    alignItems: 'center',
    zIndex: 31,
  },
  arrow: {
    width: 12,
    height: 12,
    marginBottom: -7,
    backgroundColor: colors.danger,
    transform: [{ rotate: '45deg' }],
    borderRadius: 2,
  },
  bubble: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    borderRadius: radius.md,
    backgroundColor: colors.danger,
    minWidth: 56,
    justifyContent: 'center',
  },
  count: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  countText: {
    color: colors.onAccent,
  },
});
