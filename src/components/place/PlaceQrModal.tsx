import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';

import { Icon, Text } from '@/components/ui';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import { qrSvg, svgDataUri } from '@/lib/venueLink';

/** Fast overlay with a scannable QR for the current place page. */
export function PlaceQrModal({
  name,
  url,
  visible,
  onClose,
}: {
  name: string;
  url: string;
  visible: boolean;
  onClose: () => void;
}) {
  const [svg, setSvg] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    void qrSvg(url).then((s) => {
      if (!cancelled) setSvg(s);
    });
    return () => {
      cancelled = true;
    };
  }, [url, visible]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={strings.common.close}>
        <Pressable style={styles.sheet} onPress={() => undefined}>
          <View style={styles.head}>
            <Text variant="heading" style={styles.title}>
              {strings.place.qrCodeTitle}
            </Text>
            <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel={strings.common.close}>
              <Icon name="x" size={20} color={colors.textMuted} />
            </Pressable>
          </View>
          <Text variant="smallStrong">{name}</Text>
          <View style={styles.qr}>
            {svg ? <Image source={{ uri: svgDataUri(svg) }} style={styles.qrImage} contentFit="contain" /> : null}
          </View>
          <Text variant="small" tone="muted" style={styles.hint}>
            {strings.place.qrCodeHint}
          </Text>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  sheet: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: spacing.xl,
    gap: spacing.md,
    alignItems: 'center',
  },
  head: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  title: {
    flex: 1,
  },
  qr: {
    width: 220,
    height: 220,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#FFFFFF',
    padding: spacing.sm,
  },
  qrImage: {
    width: '100%',
    height: '100%',
  },
  hint: {
    textAlign: 'center',
  },
});
