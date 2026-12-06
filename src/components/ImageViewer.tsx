import { Image } from 'expo-image';
import { Modal, Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/ui';
import { strings } from '@/lib/strings';
import { radius, spacing } from '@/lib/theme';

/** Fullscreen photo overlay. Tapping the backdrop or the close button dismisses it. */
export function ImageViewer({ uri, onClose }: { uri: string | null; onClose: () => void }) {
  return (
    <Modal visible={uri !== null} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.viewer} onPress={onClose} accessibilityLabel={strings.common.close}>
        {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="contain" /> : null}
      </Pressable>
      <View style={styles.closeWrap} pointerEvents="box-none">
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={strings.common.close} hitSlop={12} style={styles.close}>
          <Icon name="x" size={22} color="#fff" />
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  viewer: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.92)',
  },
  closeWrap: {
    position: 'absolute',
    top: spacing.xl,
    right: spacing.lg,
  },
  close: {
    padding: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
});
