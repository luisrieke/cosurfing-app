import { useEffect, useState } from 'react';
import { Animated, Platform, StyleSheet, View } from 'react-native';

import { colors, radius, spacing } from '@/lib/theme';

import { glassSurface } from './Glass';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export type ToastTone = 'success' | 'danger';

const toneIcon: Record<ToastTone, IconName> = { success: 'check', danger: 'alert-circle' };
const toneColor: Record<ToastTone, string> = { success: colors.success, danger: colors.danger };

/**
 * Short confirmation that pops up at the bottom of the screen while `message` is set.
 * Render it last in a screen's root view so it floats above the content.
 */
export function Toast({ message, tone = 'success' }: { message: string | null; tone?: ToastTone }) {
  const [anim] = useState(() => new Animated.Value(0));
  const [shown, setShown] = useState<{ message: string; tone: ToastTone } | null>(null);
  // Keeps the last message on screen while it fades out.
  if (message && (shown?.message !== message || shown.tone !== tone)) setShown({ message, tone });

  useEffect(() => {
    const native = Platform.OS !== 'web';
    if (message) {
      Animated.spring(anim, { toValue: 1, useNativeDriver: native, friction: 7, tension: 120 }).start();
      return;
    }
    Animated.timing(anim, { toValue: 0, duration: 200, useNativeDriver: native }).start(({ finished }) => {
      if (finished) setShown(null);
    });
  }, [message, tone, anim]);

  if (!shown) return null;
  return (
    <View pointerEvents="none" style={styles.anchor}>
      <Animated.View
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        style={[
          styles.toast,
          glassSurface('ink'),
          {
            opacity: anim,
            transform: [
              { translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) },
              { scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) },
            ],
          },
        ]}
      >
        <View style={[styles.badge, { backgroundColor: toneColor[shown.tone] }]}>
          <Icon name={toneIcon[shown.tone]} size={14} color={colors.onAccent} />
        </View>
        <Text variant="smallStrong" style={styles.text}>
          {shown.message}
        </Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  anchor: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    bottom: spacing.xl,
    alignItems: 'center',
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    maxWidth: 420,
    paddingVertical: spacing.sm,
    paddingLeft: spacing.sm,
    paddingRight: spacing.lg,
    borderRadius: radius.pill,
  },
  badge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    color: colors.onAccent,
    flexShrink: 1,
  },
});
