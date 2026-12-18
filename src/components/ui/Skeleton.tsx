import { useEffect, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, type ViewStyle } from 'react-native';

import { colors, radius } from '@/lib/theme';

interface SkeletonProps {
  width?: number | `${number}%`;
  height?: number;
  round?: boolean;
  style?: ViewStyle;
}

const useNativeDriver = Platform.OS !== 'web';

export function Skeleton({ width = '100%', height = 16, round, style }: SkeletonProps) {
  const [opacity] = useState(() => new Animated.Value(0.6));
  useEffect(() => {
    const fade = (toValue: number) =>
      Animated.timing(opacity, { toValue, duration: 800, easing: Easing.inOut(Easing.ease), useNativeDriver });
    const pulse = Animated.loop(Animated.sequence([fade(1), fade(0.6)]));
    pulse.start();
    return () => pulse.stop();
  }, [opacity]);
  return (
    <Animated.View
      style={[styles.base, { width, height, borderRadius: round ? height / 2 : radius.sm, opacity }, style]}
    />
  );
}

const styles = StyleSheet.create({
  base: {
    backgroundColor: colors.bgMuted,
  },
});
