import { Linking, Pressable, type StyleProp, StyleSheet, type ViewStyle } from 'react-native';

import { hostFromUrl } from '@/lib/format';
import { colors, spacing } from '@/lib/theme';

import { Icon } from './Icon';
import { Text } from './Text';

/**
 * Deliberately quiet link to a venue's or organizer's own website: people should compare and book
 * in the app, so this must never look like a call to action.
 */
export function ExternalLink({ url, label, style }: { url: string; label?: string; style?: StyleProp<ViewStyle> }) {
  const text = label ?? hostFromUrl(url);
  return (
    <Pressable
      onPress={() => void Linking.openURL(url)}
      accessibilityRole="link"
      accessibilityLabel={text}
      hitSlop={6}
      style={({ pressed }) => [styles.link, pressed && styles.pressed, style]}
    >
      <Icon name="external-link" size={11} color={colors.textFaint} />
      <Text variant="caption" tone="faint" numberOfLines={1} style={styles.text}>
        {text}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.xs,
    maxWidth: '100%',
  },
  text: {
    flexShrink: 1,
  },
  pressed: {
    opacity: 0.6,
  },
});
