import { usePathname, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet } from 'react-native';

import { Icon, Text } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { signUpHref } from '@/lib/funnel';
import { setUserBlock } from '@/lib/queries';
import { strings } from '@/lib/strings';
import { colors } from '@/lib/theme';

function confirmBlock(name: string, onYes: () => void) {
  const title = strings.blocks.confirmTitle(name);
  if (Platform.OS === 'web') {
    if (window.confirm(`${title}\n\n${strings.blocks.confirmBody}`)) onYes();
    return;
  }
  Alert.alert(title, strings.blocks.confirmBody, [
    { text: strings.common.cancel, style: 'cancel' },
    { text: strings.blocks.block, style: 'destructive', onPress: onYes },
  ]);
}

function showError() {
  if (Platform.OS === 'web') window.alert(strings.blocks.failed);
  else Alert.alert(strings.blocks.failed);
}

/** Blocks a member after a confirmation. Sits next to ReportButton wherever another member's content shows. */
export function BlockButton({ userId, name }: { userId: string; name: string }) {
  const { user } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [busy, setBusy] = useState(false);
  if (user?.id === userId) return null;

  const block = async () => {
    setBusy(true);
    try {
      await setUserBlock(userId, true);
    } catch {
      showError();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Pressable
      onPress={() => (user ? confirmBlock(name, () => void block()) : router.push(signUpHref(pathname)))}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={strings.blocks.blockLabel(name)}
      hitSlop={8}
      style={styles.row}
    >
      <Icon name="slash" size={13} color={colors.textFaint} />
      <Text variant="caption" tone="faint">
        {strings.blocks.block}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
});
